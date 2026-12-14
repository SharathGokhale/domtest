// Deterministic synthetic daily candles, for offline demo and development. Not real prices.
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

// The random walk starts on a fixed date, so a given date always gets the same
// price (paper trades stay consistent from one day to the next).
const DEMO_START = Date.UTC(2023, 0, 2);

export function demoCandles(symbol, days = 500, today = new Date()) {
  const rand = rng(hash(symbol));
  let price = 200 + rand() * 3800;
  const vol = 0.012 + rand() * 0.015;
  const baseVolume = 1e6 + rand() * 9e6;
  let drift = (rand() - 0.4) * 0.002;
  const out = [];
  const end = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const dates = [];
  for (let t = DEMO_START; t <= end; t += 86400000) {
    const day = new Date(t).getUTCDay();
    if (day !== 0 && day !== 6) dates.push(new Date(t).toISOString().slice(0, 10));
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
  return out.slice(-days);
}
