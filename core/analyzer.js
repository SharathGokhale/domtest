import { STRATEGIES, buildContext } from './strategies.js';
import { backtest, strategyScore } from './backtest.js';
import { findStock, SECTOR_NOTES } from './stocks.js';

const SIGNAL_LOOKBACK = 3; // a signal in the last N sessions counts as "active"
const round = (x, d = 2) => (x == null || !Number.isFinite(x) ? x : Math.round(x * 10 ** d) / 10 ** d);
// NSE tick size is 0.05 for most stocks above Rs 1 (older rule, still a safe rounding).
const tick = (x) => Math.round(x * 20) / 20;

export function analyzeStock(symbol, candles, { dataSource = 'unknown' } = {}) {
  if (!candles || candles.length < 220) {
    throw new Error(`Not enough price history for ${symbol} (need ~1 year of daily data)`);
  }
  const info = findStock(symbol);
  const dates = candles.map((c) => c.date);
  const ctx = buildContext(candles);
  const n = candles.length;
  const last = n - 1;

  // 1. Backtest every strategy on this stock's own history.
  const results = STRATEGIES.map((s) => {
    const stats = backtest(ctx, s, dates);
    let lastSignalIdx = -1;
    for (let i = last; i >= 1; i--) if (s.signal(ctx, i)) { lastSignalIdx = i; break; }
    const signalActive = lastSignalIdx >= 0 && last - lastSignalIdx < SIGNAL_LOOKBACK;
    return {
      strategy: s,
      stats,
      score: strategyScore(stats),
      lastSignalDate: lastSignalIdx >= 0 ? dates[lastSignalIdx] : null,
      signalActive,
    };
  }).sort((a, b) => b.score - a.score);

  // 2. Choose: best profitable strategy that has a live signal; otherwise the
  //    historically best strategy (action = WATCH, wait for its signal).
  const profitable = results.filter((r) => Number.isFinite(r.score) && r.score > 0);
  const active = profitable.find((r) => r.signalActive);
  const chosen = active || results[0];
  const action = active ? 'BUY' : profitable.length ? 'WATCH' : 'AVOID';

  // 3. Trade plan from the latest candle, using the chosen strategy's risk model.
  const close = ctx.c[last];
  const atr = ctx.atr14[last];
  const risk = chosen.strategy.slAtr * atr;
  const entry = tick(close);
  const stoploss = tick(entry - risk);
  const target1 = tick(entry + chosen.strategy.rr * risk);
  const target2 = tick(entry + (chosen.strategy.rr + 1) * risk);

  const quote = {
    date: dates[last],
    open: round(ctx.o[last]),
    high: round(ctx.h[last]),
    low: round(ctx.l[last]),
    close: round(close),
    prevClose: round(ctx.c[last - 1]),
    change: round(close - ctx.c[last - 1]),
    changePct: round(((close - ctx.c[last - 1]) / ctx.c[last - 1]) * 100),
    volume: ctx.v[last],
    week52High: round(ctx.hi52w[last]),
    week52Low: round(ctx.lo52w[last]),
  };

  const indicators = {
    rsi14: round(ctx.rsi14[last], 1),
    ema20: round(ctx.ema20[last]),
    ema50: round(ctx.ema50[last]),
    sma200: round(ctx.sma200[last]),
    atr14: round(atr),
    atrPct: round((atr / close) * 100),
    macdHist: round(ctx.macd.hist[last], 3),
    supertrendUp: ctx.st.up[last],
  };

  const { pros, cons } = prosAndCons(info, ctx, last, chosen);

  const fmt = (r) => ({
    id: r.strategy.id,
    name: r.strategy.name,
    style: r.strategy.style,
    description: r.strategy.description,
    stoplossRule: `${r.strategy.slAtr} x ATR(14) below entry`,
    targetRule: `${r.strategy.rr}:1 reward-to-risk`,
    maxHoldDays: r.strategy.maxHold,
    trades: r.stats.trades,
    wins: r.stats.wins,
    losses: r.stats.losses,
    winRate: round(r.stats.winRate, 1),
    winProbability: round(r.stats.winProbability, 1),
    avgReturnPct: round(r.stats.avgReturnPct),
    expectancyPct: round(r.stats.expectancyPct),
    profitFactor: Number.isFinite(r.stats.profitFactor) ? round(r.stats.profitFactor) : null,
    totalReturnPct: round(r.stats.totalReturnPct, 1),
    maxDrawdownPct: round(r.stats.maxDrawdownPct, 1),
    avgHoldDays: round(r.stats.avgHoldDays, 1),
    lastSignalDate: r.lastSignalDate,
    signalActive: r.signalActive,
    score: Number.isFinite(r.score) ? round(r.score, 3) : null,
  });

  return {
    symbol: info.symbol,
    name: info.name,
    sector: info.sector,
    exchange: 'NSE',
    dataSource,
    asOf: dates[last],
    historyDays: n,
    action,
    quote,
    strategy: fmt(chosen),
    winChancePct: round(chosen.stats.winProbability, 1),
    tradePlan: {
      entry,
      stoploss,
      target1,
      target2,
      riskPerShare: round(entry - stoploss),
      riskPct: round(((entry - stoploss) / entry) * 100),
      reward1Pct: round(((target1 - entry) / entry) * 100),
      reward2Pct: round(((target2 - entry) / entry) * 100),
      riskReward: `1:${chosen.strategy.rr}`,
      note: {
        BUY: `Fresh "${chosen.strategy.name}" signal. Enter near ${entry}, exit fully if price trades below ${stoploss}.`,
        WATCH: `No fresh signal. Levels are indicative - wait for the "${chosen.strategy.name}" setup before entering.`,
        AVOID: 'No strategy was profitable on this stock historically. Levels shown are for reference only.',
      }[action],
    },
    indicators,
    pros,
    cons,
    allStrategies: results.map(fmt),
    chart: candles.slice(-120).map((c, k) => ({
      date: c.date,
      close: round(c.close),
      ema20: round(ctx.ema20[n - 120 + k]),
      ema50: round(ctx.ema50[n - 120 + k]),
    })),
  };
}

function prosAndCons(info, x, i, chosen) {
  const pros = [], cons = [];
  const c = x.c[i];
  const pct = (a, b) => ((a - b) / b) * 100;

  if (x.sma200[i] != null) {
    if (c > x.sma200[i]) pros.push(`Trading ${pct(c, x.sma200[i]).toFixed(1)}% above its 200-day average - long-term uptrend intact`);
    else cons.push(`Trading ${Math.abs(pct(c, x.sma200[i])).toFixed(1)}% below its 200-day average - long-term downtrend`);
  }
  if (x.ema50[i] != null && x.sma200[i] != null) {
    if (x.ema50[i] > x.sma200[i]) pros.push('50-day EMA above 200-day SMA (bullish "golden cross" structure)');
    else cons.push('50-day EMA below 200-day SMA (bearish "death cross" structure)');
  }
  const r = x.rsi14[i];
  if (r != null) {
    if (r > 70) cons.push(`RSI ${r.toFixed(0)} - overbought, risk of a short-term pullback`);
    else if (r < 30) cons.push(`RSI ${r.toFixed(0)} - oversold, selling pressure is strong`);
    else if (r >= 45 && r <= 65) pros.push(`RSI ${r.toFixed(0)} - healthy momentum, not overbought`);
  }
  const fromHigh = pct(c, x.hi52w[i]);
  if (fromHigh > -5) pros.push(`Within ${Math.abs(fromHigh).toFixed(1)}% of its 52-week high - relative strength`);
  else if (fromHigh < -30) cons.push(`${Math.abs(fromHigh).toFixed(0)}% below its 52-week high - weak price action`);

  if (i >= 63) {
    const r3m = pct(c, x.c[i - 63]);
    if (r3m > 10) pros.push(`Strong 3-month momentum (+${r3m.toFixed(1)}%)`);
    else if (r3m < -10) cons.push(`Negative 3-month momentum (${r3m.toFixed(1)}%)`);
  }
  const atrPct = (x.atr14[i] / c) * 100;
  if (atrPct < 1.8) pros.push(`Low volatility (ATR ${atrPct.toFixed(1)}% of price) - tighter stoploss possible`);
  else if (atrPct > 3.5) cons.push(`High volatility (ATR ${atrPct.toFixed(1)}% of price) - wider stoploss and bigger swings`);

  const vol5 = x.v.slice(i - 4, i + 1).reduce((a, b) => a + b, 0) / 5;
  if (x.volSma20[i] && vol5 > 1.3 * x.volSma20[i]) {
    if (c >= x.c[i - 5]) pros.push('Rising volume on up-moves - signs of accumulation');
    else cons.push('Heavy volume on down-moves - signs of distribution');
  }
  if (x.st.up[i] === true) pros.push('Supertrend is bullish');
  else if (x.st.up[i] === false) cons.push('Supertrend is bearish');

  const s = chosen.stats;
  if (s.winRate >= 55) pros.push(`"${chosen.strategy.name}" won ${s.wins} of ${s.trades} past trades on this stock`);
  else if (s.trades > 0) cons.push(`"${chosen.strategy.name}" won only ${s.wins} of ${s.trades} past trades on this stock`);
  if (s.trades < 6) cons.push(`Small backtest sample (${s.trades} trades) - win chance is less reliable`);
  if (s.maxDrawdownPct > 15) cons.push(`Strategy suffered a ${s.maxDrawdownPct.toFixed(0)}% drawdown in the backtest`);

  const note = SECTOR_NOTES[info.sector];
  if (note) { pros.push(`Sector (${info.sector}): ${note.pro}`); cons.push(`Sector (${info.sector}): ${note.con}`); }
  return { pros, cons };
}

// Rank a batch of analyses: actionable BUYs first, then by win chance x expectancy.
export function rankPicks(analyses) {
  const rankScore = (a) =>
    ({ BUY: 1000, WATCH: 500, AVOID: 0 }[a.action] ?? 0) +
    (a.strategy.score ?? -100) * (a.winChancePct / 100) * 10 +
    a.winChancePct / 100;
  return [...analyses].sort((a, b) => rankScore(b) - rankScore(a));
}
