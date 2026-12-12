// Zero-dependency HTTP server: JSON API + static web app.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STOCKS } from '../core/stocks.js';
import { STRATEGIES } from '../core/strategies.js';
import { analyzeStock, rankPicks } from '../core/analyzer.js';
import { getCandles } from './data.js';
import { withAccount } from './paperStore.js';
import * as paper from '../core/paper.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const PORT = Number(process.env.PORT) || 3000;
const SCAN_CACHE_MS = 10 * 60 * 1000;
let scanCache = null;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webmanifest': 'application/manifest+json',
};

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, {
    'Content-Type': type,
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': type === 'application/json' ? 'no-store' : 'public, max-age=300',
  });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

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
  const ranked = rankPicks(ok).map(({ chart, allStrategies, ...rest }) => rest); // slim payload
  const v = {
    generatedAt: new Date().toISOString(),
    scanned: STOCKS.length,
    failed: all.filter((a) => a.error).map((a) => a.symbol),
    dataSource: [...new Set(ok.map((a) => a.dataSource))].join(','),
    picks: ranked,
  };
  scanCache = { t: Date.now(), v };
  return v;
}

async function readJSON(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 1e5) throw Object.assign(new Error('Request body too large'), { status: 413 });
  }
  try { return body ? JSON.parse(body) : {}; } catch { throw Object.assign(new Error('Invalid JSON'), { status: 400 }); }
}

const badRequest = (msg) => Object.assign(new Error(msg), { status: 400 });

// Re-check every open paper position against the latest candles (auto stoploss/target exits).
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

async function handlePaper(req, url) {
  const p = url.pathname;
  if (p === '/api/paper' && req.method === 'GET') {
    return withAccount(async (acc) => {
      const justClosed = await refreshPaper(acc);
      return { ...paper.summarize(acc), justClosed };
    });
  }
  if (p === '/api/paper/preview' && req.method === 'GET') {
    const symbol = String(url.searchParams.get('symbol') || '').toUpperCase();
    if (!/^[A-Z0-9&\-_]{1,20}$/.test(symbol)) throw badRequest('Invalid symbol');
    const riskPct = Number(url.searchParams.get('riskPct')) || 1;
    const a = await analyze(symbol);
    return withAccount(async (acc) => {
      await refreshPaper(acc);
      const s = paper.summarize(acc);
      const entry = a.quote.close, stoploss = a.tradePlan.stoploss;
      const qty = paper.suggestQty({ equity: s.equity, cash: s.cash, entry, stoploss, riskPct });
      return {
        symbol, entry, stoploss, target: a.tradePlan.target1, riskPct, qty,
        capitalRequired: Math.round(qty * entry * 100) / 100,
        maxLoss: Math.round(qty * (entry - stoploss) * 100) / 100,
        cash: s.cash, equity: s.equity,
        alreadyHeld: acc.positions.some((x) => x.symbol === symbol),
      };
    });
  }
  if (p === '/api/paper/orders' && req.method === 'POST') {
    const body = await readJSON(req);
    const symbol = String(body.symbol || '').toUpperCase().replace(/\.NS$/, '');
    if (!/^[A-Z0-9&\-_]{1,20}$/.test(symbol)) throw badRequest('Invalid symbol');
    const a = await analyze(symbol);
    const t = a.tradePlan;
    const entry = a.quote.close;
    const stoploss = body.stoploss != null ? Number(body.stoploss) : t.stoploss;
    const target = body.target != null ? Number(body.target) : t.target1;
    return withAccount(async (acc) => {
      await refreshPaper(acc);
      const s = paper.summarize(acc);
      const qty = body.qty != null
        ? Number(body.qty)
        : paper.suggestQty({ equity: s.equity, cash: s.cash, entry, stoploss, riskPct: Number(body.riskPct) || 1 });
      if (!qty) throw badRequest('Suggested quantity is 0 - not enough virtual cash or risk budget');
      try {
        const position = paper.openPosition(acc, {
          symbol, qty, entry, stoploss, target, date: a.asOf,
          strategy: a.strategy.name, winChancePct: a.winChancePct, maxHoldDays: a.strategy.maxHoldDays,
        });
        return { position, dataSource: a.dataSource };
      } catch (e) { throw badRequest(e.message); }
    });
  }
  const close = p.match(/^\/api\/paper\/positions\/(\d+)\/close$/);
  if (close && req.method === 'POST') {
    const id = Number(close[1]);
    return withAccount(async (acc) => {
      const pos = acc.positions.find((x) => x.id === id);
      if (!pos) throw Object.assign(new Error('Position not found'), { status: 404 });
      const { candles } = await getCandles(pos.symbol);
      const auto = paper.updatePosition(acc, id, candles);
      if (auto) return { trade: auto };
      const last = candles.at(-1);
      return { trade: paper.closePosition(acc, id, { price: last.close, date: last.date, reason: 'manual' }) };
    });
  }
  if (p === '/api/paper/reset' && req.method === 'POST') {
    const body = await readJSON(req);
    const capital = Number(body.capital) || 1_000_000;
    if (capital < 10_000 || capital > 1e10) throw badRequest('Capital must be between 10,000 and 10,000,000,000');
    return withAccount((acc) => {
      Object.keys(acc).forEach((k) => delete acc[k]);
      Object.assign(acc, paper.createAccount(capital));
      return paper.summarize(acc);
    });
  }
  return undefined;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  try {
    if (req.method === 'OPTIONS') return send(res, 204, '');
    if (p.startsWith('/api/paper')) {
      const out = await handlePaper(req, url);
      if (out !== undefined) return send(res, 200, out);
      return send(res, 404, { error: 'Not found' });
    }
    if (p === '/api/health') return send(res, 200, { ok: true });
    if (p === '/api/stocks') return send(res, 200, STOCKS);
    if (p === '/api/strategies') {
      return send(res, 200, STRATEGIES.map(({ signal, ...s }) => s));
    }
    if (p === '/api/scan') {
      const limit = Math.min(Number(url.searchParams.get('limit')) || 10, STOCKS.length);
      const data = await scan();
      return send(res, 200, { ...data, picks: data.picks.slice(0, limit) });
    }
    const m = p.match(/^\/api\/analyze\/([A-Za-z0-9&\-_.]{1,20})$/);
    if (m) return send(res, 200, await analyze(decodeURIComponent(m[1]).toUpperCase()));
    if (p.startsWith('/api/')) return send(res, 404, { error: 'Not found' });

    // static files
    const file = path.join(ROOT, p === '/' ? 'index.html' : path.normalize(p));
    if (!file.startsWith(ROOT)) return send(res, 403, 'Forbidden', 'text/plain');
    const body = await fs.readFile(file).catch(() => null);
    if (!body) return send(res, 404, 'Not found', 'text/plain');
    return send(res, 200, body, MIME[path.extname(file)] || 'application/octet-stream');
  } catch (err) {
    if (!err.status) console.error(err);
    return send(res, err.status || 500, { error: err.message });
  }
});

server.listen(PORT, () => console.log(`Stock Strategy Analyzer running on http://localhost:${PORT}`));
