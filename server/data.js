// Market-data provider.
//  DATA_SOURCE=yahoo : only live data from Yahoo Finance (NSE symbols, suffix .NS)
//  DATA_SOURCE=demo  : only synthetic demo data (offline, deterministic)
//  DATA_SOURCE=auto  : (default) try Yahoo, fall back to demo data if unreachable

import { demoCandles } from '../core/demo.js';

export { demoCandles };

const MODE = (process.env.DATA_SOURCE || 'auto').toLowerCase();
const CACHE_MS = 10 * 60 * 1000;
const cache = new Map();

export async function getCandles(symbol) {
  const key = symbol.toUpperCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < CACHE_MS) return hit.v;

  let result;
  if (MODE === 'demo') {
    result = { candles: demoCandles(key), source: 'demo' };
  } else {
    try {
      result = { candles: await fetchYahoo(key), source: 'yahoo' };
    } catch (err) {
      if (MODE === 'yahoo') throw err;
      console.warn(`[data] Yahoo fetch failed for ${key} (${err.message}); using demo data`);
      result = { candles: demoCandles(key), source: 'demo' };
    }
  }
  cache.set(key, { t: Date.now(), v: result });
  return result;
}

async function fetchYahoo(symbol) {
  const ySymbol = encodeURIComponent(`${symbol}.NS`);
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${ySymbol}?range=2y&interval=1d&includePrePost=false`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (stock-strategy-analyzer)' },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  const r = json?.chart?.result?.[0];
  if (!r) throw new Error(json?.chart?.error?.description || 'symbol not found');
  const q = r.indicators.quote[0];
  const candles = [];
  r.timestamp.forEach((ts, i) => {
    const [o, h, l, c, v] = [q.open[i], q.high[i], q.low[i], q.close[i], q.volume[i]];
    if ([o, h, l, c].some((x) => x == null)) return;
    // IST date
    const date = new Date((ts + 5.5 * 3600) * 1000).toISOString().slice(0, 10);
    candles.push({ date, open: o, high: h, low: l, close: c, volume: v ?? 0 });
  });
  if (candles.length < 50) throw new Error('insufficient data');
  return candles;
}
