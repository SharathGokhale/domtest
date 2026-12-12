// Paper-trading engine (pure functions on a plain account object).
// Long-only, delivery-style positions with a stoploss and a target.
// Exits are evaluated on daily candles after the entry date, using the same
// conservative rules as the backtester (stoploss first if a bar hits both).

export const COST_PCT_PER_SIDE = 0.075; // brokerage + STT + charges, approx.
const r2 = (x) => Math.round(x * 100) / 100;

export function createAccount(capital = 1_000_000) {
  return {
    startingCapital: capital,
    cash: capital,
    createdAt: new Date().toISOString(),
    nextId: 1,
    positions: [],   // open
    trades: [],      // closed
  };
}

// Quantity that risks `riskPct` of current equity between entry and stoploss,
// capped by available cash.
export function suggestQty({ equity, cash, entry, stoploss, riskPct = 1 }) {
  const riskPerShare = entry - stoploss;
  if (!(riskPerShare > 0) || !(entry > 0)) return 0;
  const byRisk = Math.floor((equity * riskPct) / 100 / riskPerShare);
  const byCash = Math.floor(cash / (entry * (1 + COST_PCT_PER_SIDE / 100)));
  return Math.max(0, Math.min(byRisk, byCash));
}

export function openPosition(acc, o) {
  const { symbol, qty, entry, stoploss, target, date } = o;
  if (!Number.isInteger(qty) || qty <= 0) throw new Error('Quantity must be a positive whole number');
  if (!(stoploss < entry)) throw new Error('Stoploss must be below the entry price');
  if (!(target > entry)) throw new Error('Target must be above the entry price');
  if (acc.positions.some((p) => p.symbol === symbol)) throw new Error(`You already hold a paper position in ${symbol}`);
  const cost = qty * entry;
  const charges = (cost * COST_PCT_PER_SIDE) / 100;
  if (cost + charges > acc.cash) throw new Error(`Not enough virtual cash (need ₹${r2(cost + charges)}, have ₹${r2(acc.cash)})`);
  acc.cash = r2(acc.cash - cost - charges);
  const pos = {
    id: acc.nextId++,
    symbol, qty, entry, stoploss, target,
    entryDate: date,
    openedAt: new Date().toISOString(),
    entryCharges: r2(charges),
    strategy: o.strategy || null,
    winChancePct: o.winChancePct ?? null,
    maxHoldDays: o.maxHoldDays ?? null,
    lastPrice: entry,
    lastPriceDate: date,
  };
  acc.positions.push(pos);
  return pos;
}

export function closePosition(acc, id, { price, date, reason = 'manual' }) {
  const idx = acc.positions.findIndex((p) => p.id === id);
  if (idx < 0) throw new Error('Position not found');
  const p = acc.positions[idx];
  const proceeds = p.qty * price;
  const exitCharges = (proceeds * COST_PCT_PER_SIDE) / 100;
  acc.cash = r2(acc.cash + proceeds - exitCharges);
  const pnl = r2(proceeds - p.qty * p.entry - p.entryCharges - exitCharges);
  const trade = {
    ...p,
    exit: r2(price), exitDate: date, closedAt: new Date().toISOString(), reason,
    exitCharges: r2(exitCharges),
    pnl,
    pnlPct: r2((pnl / (p.qty * p.entry)) * 100),
    win: pnl > 0,
  };
  delete trade.lastPrice; delete trade.lastPriceDate;
  acc.positions.splice(idx, 1);
  acc.trades.push(trade);
  return trade;
}

// Walk candles after the entry date; close on stoploss / target / time limit,
// otherwise mark to market at the latest close. Returns the closed trade or null.
export function updatePosition(acc, id, candles) {
  const p = acc.positions.find((x) => x.id === id);
  if (!p) return null;
  const after = candles.filter((c) => c.date > p.entryDate);
  for (let k = 0; k < after.length; k++) {
    const c = after[k];
    if (c.open <= p.stoploss) return closePosition(acc, id, { price: c.open, date: c.date, reason: 'stoploss' });
    if (c.low <= p.stoploss) return closePosition(acc, id, { price: p.stoploss, date: c.date, reason: 'stoploss' });
    if (c.open >= p.target) return closePosition(acc, id, { price: c.open, date: c.date, reason: 'target' });
    if (c.high >= p.target) return closePosition(acc, id, { price: p.target, date: c.date, reason: 'target' });
    if (p.maxHoldDays && k + 1 >= p.maxHoldDays) return closePosition(acc, id, { price: c.close, date: c.date, reason: 'time' });
  }
  const last = candles.at(-1);
  if (last) { p.lastPrice = r2(last.close); p.lastPriceDate = last.date; }
  return null;
}

export function summarize(acc) {
  const positions = acc.positions.map((p) => {
    const value = p.qty * p.lastPrice;
    const pnl = value - p.qty * p.entry - p.entryCharges;
    return { ...p, value: r2(value), pnl: r2(pnl), pnlPct: r2((pnl / (p.qty * p.entry)) * 100) };
  });
  const invested = positions.reduce((s, p) => s + p.qty * p.entry, 0);
  const marketValue = positions.reduce((s, p) => s + p.value, 0);
  const unrealized = positions.reduce((s, p) => s + p.pnl, 0);
  const realized = acc.trades.reduce((s, t) => s + t.pnl, 0);
  const equity = acc.cash + marketValue;
  const wins = acc.trades.filter((t) => t.win).length;
  const withChance = acc.trades.filter((t) => t.winChancePct != null);
  return {
    startingCapital: acc.startingCapital,
    createdAt: acc.createdAt,
    cash: r2(acc.cash),
    invested: r2(invested),
    marketValue: r2(marketValue),
    equity: r2(equity),
    realizedPnl: r2(realized),
    unrealizedPnl: r2(unrealized),
    totalPnl: r2(equity - acc.startingCapital),
    totalPnlPct: r2(((equity - acc.startingCapital) / acc.startingCapital) * 100),
    closedTrades: acc.trades.length,
    wins,
    losses: acc.trades.length - wins,
    winRate: acc.trades.length ? r2((wins / acc.trades.length) * 100) : null,
    predictedWinRate: withChance.length
      ? r2(withChance.reduce((s, t) => s + t.winChancePct, 0) / withChance.length)
      : null,
    positions,
    trades: [...acc.trades].reverse(),
  };
}
