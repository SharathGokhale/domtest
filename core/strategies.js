// Long-only swing-trading strategies evaluated on daily candles.
// Each strategy's `signal(ctx, i)` returns true when a buy setup completes
// on bar i (entry is taken at the open of bar i + 1).
//
// slAtr  : stoploss distance in multiples of ATR(14)
// rr     : reward-to-risk ratio used for the target
// maxHold: bars after which an open trade is closed at market

import * as ind from './indicators.js';

export function buildContext(candles) {
  const o = candles.map((c) => c.open);
  const h = candles.map((c) => c.high);
  const l = candles.map((c) => c.low);
  const c = candles.map((c) => c.close);
  const v = candles.map((c) => c.volume);
  return {
    o, h, l, c, v,
    ema9: ind.ema(c, 9),
    ema20: ind.ema(c, 20),
    ema21: ind.ema(c, 21),
    ema50: ind.ema(c, 50),
    sma200: ind.sma(c, 200),
    rsi14: ind.rsi(c, 14),
    rsi2: ind.rsi(c, 2),
    macd: ind.macd(c),
    bb: ind.bollinger(c, 20, 2),
    atr14: ind.atr(h, l, c, 14),
    hi20: ind.highest(h, 20),
    hi52w: ind.highest(h, Math.min(250, h.length)),
    lo52w: ind.lowest(l, Math.min(250, l.length)),
    volSma20: ind.sma(v, 20),
    st: ind.supertrend(h, l, c, 10, 3),
  };
}

const ok = (...xs) => xs.every((x) => x != null && !Number.isNaN(x));

export const STRATEGIES = [
  {
    id: 'ema_crossover',
    name: 'EMA 20/50 Crossover',
    style: 'Trend following',
    description: 'Buy when the 20-day EMA crosses above the 50-day EMA, confirming a new medium-term uptrend.',
    slAtr: 2, rr: 2, maxHold: 30,
    signal: (x, i) =>
      ok(x.ema20[i], x.ema50[i], x.ema20[i - 1], x.ema50[i - 1]) &&
      x.ema20[i - 1] <= x.ema50[i - 1] && x.ema20[i] > x.ema50[i],
  },
  {
    id: 'rsi_pullback',
    name: 'RSI Oversold in Uptrend',
    style: 'Mean reversion',
    description: 'Buy when RSI(14) climbs back above 35 from oversold while price stays above the 200-day SMA.',
    slAtr: 1.5, rr: 1.5, maxHold: 15,
    signal: (x, i) =>
      ok(x.rsi14[i], x.rsi14[i - 1], x.sma200[i]) &&
      x.c[i] > x.sma200[i] && x.rsi14[i - 1] < 35 && x.rsi14[i] >= 35,
  },
  {
    id: 'macd_momentum',
    name: 'MACD Bullish Crossover',
    style: 'Momentum',
    description: 'Buy when the MACD line crosses above its signal line while price is above the 50-day EMA.',
    slAtr: 1.5, rr: 2, maxHold: 20,
    signal: (x, i) =>
      ok(x.macd.line[i], x.macd.signal[i], x.macd.line[i - 1], x.macd.signal[i - 1], x.ema50[i]) &&
      x.macd.line[i - 1] <= x.macd.signal[i - 1] && x.macd.line[i] > x.macd.signal[i] && x.c[i] > x.ema50[i],
  },
  {
    id: 'bollinger_bounce',
    name: 'Bollinger Band Bounce',
    style: 'Mean reversion',
    description: 'Buy when price closes back inside the lower Bollinger Band after closing below it.',
    slAtr: 1.5, rr: 1.5, maxHold: 15,
    signal: (x, i) =>
      ok(x.bb.lower[i], x.bb.lower[i - 1]) &&
      x.c[i - 1] < x.bb.lower[i - 1] && x.c[i] > x.bb.lower[i],
  },
  {
    id: 'breakout_20d',
    name: '20-Day Breakout with Volume',
    style: 'Breakout',
    description: 'Buy when price closes above the prior 20-day high on at least 1.5x average volume.',
    slAtr: 2, rr: 2, maxHold: 25,
    signal: (x, i) =>
      ok(x.hi20[i - 1], x.volSma20[i]) &&
      x.c[i] > x.hi20[i - 1] && x.v[i] > 1.5 * x.volSma20[i],
  },
  {
    id: 'supertrend',
    name: 'Supertrend (10, 3) Flip',
    style: 'Trend following',
    description: 'Buy when the Supertrend indicator flips from bearish to bullish.',
    slAtr: 2, rr: 2.5, maxHold: 30,
    signal: (x, i) => x.st.up[i] === true && x.st.up[i - 1] === false,
  },
  {
    id: 'ema_pullback',
    name: 'Pullback to 21 EMA',
    style: 'Trend pullback',
    description: 'In a strong uptrend (21 EMA > 50 EMA > 200 SMA), buy when price dips to the 21 EMA and closes green.',
    slAtr: 1.5, rr: 2, maxHold: 20,
    signal: (x, i) =>
      ok(x.ema21[i], x.ema50[i], x.sma200[i]) &&
      x.ema21[i] > x.ema50[i] && x.ema50[i] > x.sma200[i] &&
      x.l[i] <= x.ema21[i] && x.c[i] > x.ema21[i] && x.c[i] > x.o[i],
  },
  {
    id: 'rsi2_dip',
    name: 'RSI(2) Short-term Dip',
    style: 'Mean reversion',
    description: 'Buy a sharp 1-3 day dip (RSI(2) < 10) in a stock trading above its 200-day SMA.',
    slAtr: 1.5, rr: 1.2, maxHold: 10,
    signal: (x, i) =>
      ok(x.rsi2[i], x.sma200[i]) && x.c[i] > x.sma200[i] && x.rsi2[i] < 10,
  },
];
