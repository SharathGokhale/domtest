// Market-data provider.
//  DATA_SOURCE=yahoo : only live data from Yahoo Finance (NSE symbols, suffix .NS)
//  DATA_SOURCE=demo  : only synthetic demo data (offline, deterministic)
//  DATA_SOURCE=auto  : (default) try Yahoo, fall back to demo data if unreachable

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

// ---- Deterministic synthetic data (for offline demo / development) ----
function hash(str) {
  let h = 2166136261;
  for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}
function rng(seed) {
  let s = seed || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}
function gauss(rand) {
  const u = Math.max(rand(), 1e-12), v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function demoCandles(symbol, days = 500) {
  const rand = rng(hash(symbol));
  let price = 200 + rand() * 3800;
  const vol = 0.012 + rand() * 0.015;
  const baseVolume = 1e6 + rand() * 9e6;
  let drift = (rand() - 0.4) * 0.002;
  const out = [];
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  const dates = [];
  while (dates.length < days) {
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) dates.unshift(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() - 1);
  }
  for (const date of dates) {
    if (rand() < 0.02) drift = (rand() - 0.45) * 0.003; // regime change
    const open = price * (1 + gauss(rand) * vol * 0.3);
    const close = open * (1 + drift + gauss(rand) * vol);
    const high = Math.max(open, close) * (1 + Math.abs(gauss(rand)) * vol * 0.5);
    const low = Math.min(open, close) * (1 - Math.abs(gauss(rand)) * vol * 0.5);
    const volume = Math.round(baseVolume * (0.5 + rand()) * (1 + Math.abs(close - open) / open / vol));
    out.push({ date, open, high, low, close, volume });
    price = close;
  }
  return out;
}
