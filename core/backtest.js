// Bar-by-bar backtester for long-only ATR-based stoploss/target trades.
//
// Rules (deliberately conservative):
//  * Signal on bar i -> enter at the OPEN of bar i+1.
//  * Stoploss = entry - slAtr * ATR(14) at signal bar; target = entry + rr * risk.
//  * If a bar touches both stoploss and target, the stoploss is assumed hit first.
//  * A gap below the stop exits at the open (slippage is modelled).
//  * After `maxHold` bars the trade is closed at that bar's close.
//  * Round-trip cost (brokerage + STT + charges) is deducted from every trade.

export const ROUND_TRIP_COST_PCT = 0.15;

export function backtest(ctx, strategy, dates) {
  const { o, h, l, c, atr14 } = ctx;
  const n = c.length;
  const trades = [];
  let i = 1;
  while (i < n - 1) {
    if (!strategy.signal(ctx, i) || atr14[i] == null) { i++; continue; }
    const entryIdx = i + 1;
    const entry = o[entryIdx];
    const risk = strategy.slAtr * atr14[i];
    const stop = entry - risk;
    const target = entry + strategy.rr * risk;
    let exitIdx = null, exit = null, reason = null;
    for (let j = entryIdx; j < n; j++) {
      if (j > entryIdx && o[j] <= stop) { exitIdx = j; exit = o[j]; reason = 'stoploss'; break; }
      if (l[j] <= stop) { exitIdx = j; exit = stop; reason = 'stoploss'; break; }
      if (j > entryIdx && o[j] >= target) { exitIdx = j; exit = o[j]; reason = 'target'; break; }
      if (h[j] >= target) { exitIdx = j; exit = target; reason = 'target'; break; }
      if (j - entryIdx + 1 >= strategy.maxHold) { exitIdx = j; exit = c[j]; reason = 'time'; break; }
    }
    if (exitIdx == null) break; // trade still open at the end of data - not counted
    const retPct = ((exit - entry) / entry) * 100 - ROUND_TRIP_COST_PCT;
    trades.push({
      entryDate: dates?.[entryIdx], exitDate: dates?.[exitIdx],
      entry, exit, stop, target, reason,
      returnPct: retPct, win: retPct > 0, bars: exitIdx - entryIdx + 1,
    });
    i = exitIdx + 1;
  }
  return summarize(trades);
}

export function summarize(trades) {
  const wins = trades.filter((t) => t.win);
  const losses = trades.filter((t) => !t.win);
  const sum = (a) => a.reduce((s, t) => s + t.returnPct, 0);
  const grossWin = sum(wins);
  const grossLoss = -sum(losses);
  let equity = 1, peak = 1, maxDD = 0;
  for (const t of trades) {
    equity *= 1 + t.returnPct / 100;
    peak = Math.max(peak, equity);
    maxDD = Math.max(maxDD, (peak - equity) / peak);
  }
  const n = trades.length;
  const winRate = n ? (wins.length / n) * 100 : 0;
  // Laplace-smoothed probability: avoids claiming 100% on 2 lucky trades.
  const winProbability = ((wins.length + 1) / (n + 2)) * 100;
  const avgWin = wins.length ? grossWin / wins.length : 0;
  const avgLoss = losses.length ? grossLoss / losses.length : 0;
  const p = winProbability / 100;
  const expectancyPct = p * avgWin - (1 - p) * avgLoss;
  return {
    trades: n,
    wins: wins.length,
    losses: losses.length,
    winRate,
    winProbability,
    avgReturnPct: n ? sum(trades) / n : 0,
    avgWinPct: avgWin,
    avgLossPct: avgLoss,
    expectancyPct,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : 0,
    totalReturnPct: (equity - 1) * 100,
    maxDrawdownPct: maxDD * 100,
    avgHoldDays: n ? trades.reduce((s, t) => s + t.bars, 0) / n : 0,
    recentTrades: trades.slice(-5),
  };
}

// Ranking score: smoothed expectancy, discounted when the sample is small.
export function strategyScore(stats) {
  if (stats.trades < 3) return -Infinity;
  const confidence = Math.min(1, stats.trades / 10);
  return stats.expectancyPct * confidence;
}
