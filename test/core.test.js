import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sma, ema, rsi, atr } from '../core/indicators.js';
import { backtest } from '../core/backtest.js';
import { analyzeStock, rankPicks } from '../core/analyzer.js';
import { demoCandles } from '../core/demo.js';

test('sma / ema basics', () => {
  assert.deepEqual(sma([1, 2, 3, 4], 2), [null, 1.5, 2.5, 3.5]);
  const e = ema([1, 2, 3, 4, 5], 3);
  assert.equal(e[2], 2);
  assert.equal(e[4], 4);
});

test('rsi is 100 for a steadily rising series and in [0,100] otherwise', () => {
  const up = Array.from({ length: 30 }, (_, i) => 100 + i);
  assert.equal(rsi(up, 14).at(-1), 100);
  const mixed = demoCandles('X').map((c) => c.close);
  for (const v of rsi(mixed).filter((v) => v != null)) assert.ok(v >= 0 && v <= 100);
});

test('atr of constant-range candles equals the range', () => {
  const h = Array(20).fill(110), l = Array(20).fill(100), c = Array(20).fill(105);
  assert.equal(atr(h, l, c, 14).at(-1), 10);
});

test('backtest: stoploss hit before target on the same bar counts as a loss', () => {
  // Signal on bar 1 -> entry at open of bar 2 (100). Bar 2 touches both stop (95) and target (110).
  const ctx = { o: [100, 100, 100, 100], h: [100, 100, 120, 100], l: [100, 100, 80, 100], c: [100, 100, 100, 100], atr14: [5, 5, 5, 5] };
  const r = backtest(ctx, { signal: (_, i) => i === 1, slAtr: 1, rr: 2, maxHold: 5 });
  assert.equal(r.trades, 1);
  assert.equal(r.wins, 0);
});

test('analyzeStock returns a consistent trade plan', () => {
  const a = analyzeStock('TCS', demoCandles('TCS'), { dataSource: 'demo' });
  assert.ok(['BUY', 'WATCH', 'AVOID'].includes(a.action));
  assert.ok(a.tradePlan.stoploss < a.tradePlan.entry);
  assert.ok(a.tradePlan.target1 > a.tradePlan.entry);
  assert.ok(a.tradePlan.target2 > a.tradePlan.target1);
  assert.ok(a.winChancePct > 0 && a.winChancePct < 100);
  assert.equal(a.allStrategies.length, 8);
  assert.ok(a.pros.length + a.cons.length > 0);
  assert.equal(a.chart.length, 120);
});

test('rankPicks puts BUY signals first', () => {
  const list = ['INFY', 'SBIN', 'ITC', 'ONGC', 'CIPLA', 'WIPRO'].map((s) => analyzeStock(s, demoCandles(s)));
  const ranked = rankPicks(list);
  const order = { BUY: 0, WATCH: 1, AVOID: 2 };
  for (let i = 1; i < ranked.length; i++) assert.ok(order[ranked[i - 1].action] <= order[ranked[i].action]);
});

test('rejects too-short history', () => {
  assert.throws(() => analyzeStock('X', demoCandles('X').slice(0, 100)), /Not enough/);
});

test('demo prices for a date do not change as days pass', () => {
  const a = demoCandles('INFY', 500, new Date(2026, 11, 10));
  const b = demoCandles('INFY', 500, new Date(2026, 11, 14));
  const pick = (arr) => arr.find((c) => c.date === '2026-12-09').close;
  assert.equal(pick(a), pick(b));
});
