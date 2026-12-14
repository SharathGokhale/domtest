// Transport-agnostic API. The Node server and the standalone browser build
// both call `handle`, so they behave identically.
//
// deps.getCandles(symbol) -> { candles, source }
// deps.withAccount(fn)    -> runs fn(account) with exclusive access, persists changes

import { STOCKS } from './stocks.js';
import { STRATEGIES } from './strategies.js';
import { analyzeStock, rankPicks } from './analyzer.js';
import * as paper from './paper.js';

const SCAN_CACHE_MS = 10 * 60 * 1000;
const SYMBOL_RE = /^[A-Z0-9&\-_]{1,20}$/;

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (msg) => new ApiError(400, msg);
const r2 = (x) => Math.round(x * 100) / 100;

export function createApi({ getCandles, withAccount }) {
  let scanCache = null;

  async function analyze(symbol) {
    const { candles, source } = await getCandles(symbol);
    return analyzeStock(symbol, candles, { dataSource: source });
  }

  async function mapLimit(items, limit, fn) {
    const out = new Array(items.length);
    let next = 0;
    await Promise.all(Array.from({ length: limit }, async () => {
      while (next < items.length) {
        const k = next++;
        try { out[k] = await fn(items[k]); } catch (e) { out[k] = { error: e.message, symbol: items[k].symbol }; }
      }
    }));
    return out;
  }

  async function scan() {
    if (scanCache && Date.now() - scanCache.t < SCAN_CACHE_MS) return scanCache.v;
    const all = await mapLimit(STOCKS, 6, (s) => analyze(s.symbol));
    const ok = all.filter((a) => !a.error);
    const v = {
      generatedAt: new Date().toISOString(),
      scanned: STOCKS.length,
      failed: all.filter((a) => a.error).map((a) => a.symbol),
      dataSource: [...new Set(ok.map((a) => a.dataSource))].join(','),
      picks: rankPicks(ok).map(({ chart, allStrategies, ...rest }) => rest), // slim payload
    };
    scanCache = { t: Date.now(), v };
    return v;
  }

  // Re-check open paper positions against the latest candles (auto stoploss/target exits).
  async function refreshPaper(acc) {
    const closed = [];
    for (const p of [...acc.positions]) {
      try {
        const { candles } = await getCandles(p.symbol);
        const t = paper.updatePosition(acc, p.id, candles);
        if (t) closed.push(t);
      } catch (e) { console.warn(`[paper] could not update ${p.symbol}: ${e.message}`); }
    }
    return closed;
  }

  const symbolOf = (v) => {
    const s = String(v || '').toUpperCase().replace(/\.NS$/, '');
    if (!SYMBOL_RE.test(s)) throw bad('Invalid symbol');
    return s;
  };

  async function handle(method, pathname, query = new URLSearchParams(), body = {}) {
    const p = pathname;
    if (method === 'GET') {
      if (p === '/api/health') return { ok: true };
      if (p === '/api/stocks') return STOCKS;
      if (p === '/api/strategies') return STRATEGIES.map(({ signal, ...s }) => s);
      if (p === '/api/scan') {
        const limit = Math.min(Number(query.get('limit')) || 10, STOCKS.length);
        const data = await scan();
        return { ...data, picks: data.picks.slice(0, limit) };
      }
      const m = p.match(/^\/api\/analyze\/([^/]{1,40})$/);
      if (m) return analyze(symbolOf(decodeURIComponent(m[1])));

      if (p === '/api/paper') {
        return withAccount(async (acc) => ({ ...paper.summarize(acc), justClosed: await refreshPaper(acc) }));
      }
      if (p === '/api/paper/preview') {
        const symbol = symbolOf(query.get('symbol'));
        const riskPct = Number(query.get('riskPct')) || 1;
        const a = await analyze(symbol);
        return withAccount(async (acc) => {
          await refreshPaper(acc);
          const s = paper.summarize(acc);
          const entry = a.quote.close, stoploss = a.tradePlan.stoploss;
          const qty = paper.suggestQty({ equity: s.equity, cash: s.cash, entry, stoploss, riskPct });
          return {
            symbol, entry, stoploss, target: a.tradePlan.target1, riskPct, qty,
            capitalRequired: r2(qty * entry), maxLoss: r2(qty * (entry - stoploss)),
            cash: s.cash, equity: s.equity,
            alreadyHeld: acc.positions.some((x) => x.symbol === symbol),
          };
        });
      }
    }

    if (method === 'POST') {
      if (p === '/api/paper/orders') {
        const symbol = symbolOf(body.symbol);
        const a = await analyze(symbol);
        const entry = a.quote.close;
        const stoploss = body.stoploss != null ? Number(body.stoploss) : a.tradePlan.stoploss;
        const target = body.target != null ? Number(body.target) : a.tradePlan.target1;
        return withAccount(async (acc) => {
          await refreshPaper(acc);
          const s = paper.summarize(acc);
          const qty = body.qty != null
            ? Number(body.qty)
            : paper.suggestQty({ equity: s.equity, cash: s.cash, entry, stoploss, riskPct: Number(body.riskPct) || 1 });
          if (!qty) throw bad('Suggested quantity is 0 - not enough virtual cash or risk budget');
          try {
            const position = paper.openPosition(acc, {
              symbol, qty, entry, stoploss, target, date: a.asOf,
              strategy: a.strategy.name, winChancePct: a.winChancePct, maxHoldDays: a.strategy.maxHoldDays,
            });
            return { position, dataSource: a.dataSource };
          } catch (e) { throw bad(e.message); }
        });
      }
      const close = p.match(/^\/api\/paper\/positions\/(\d+)\/close$/);
      if (close) {
        const id = Number(close[1]);
        return withAccount(async (acc) => {
          const pos = acc.positions.find((x) => x.id === id);
          if (!pos) throw new ApiError(404, 'Position not found');
          const { candles } = await getCandles(pos.symbol);
          const auto = paper.updatePosition(acc, id, candles);
          if (auto) return { trade: auto };
          const last = candles.at(-1);
          return { trade: paper.closePosition(acc, id, { price: last.close, date: last.date, reason: 'manual' }) };
        });
      }
      if (p === '/api/paper/reset') {
        const capital = Number(body.capital) || 1_000_000;
        if (capital < 10_000 || capital > 1e10) throw bad('Capital must be between 10,000 and 10,000,000,000');
        return withAccount((acc) => {
          Object.keys(acc).forEach((k) => delete acc[k]);
          Object.assign(acc, paper.createAccount(capital));
          return paper.summarize(acc);
        });
      }
    }
    throw new ApiError(404, 'Not found');
  }

  return { handle };
}
