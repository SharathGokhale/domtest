import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as paper from '../core/paper.js';

const bar = (date, open, high, low, close) => ({ date, open, high, low, close, volume: 1 });
const order = { symbol: 'TEST', qty: 10, entry: 100, stoploss: 95, target: 110, date: '2026-01-01', winChancePct: 60 };

test('opening a position deducts cost plus charges', () => {
  const acc = paper.createAccount(100000);
  paper.openPosition(acc, order);
  assert.equal(acc.cash, 100000 - 1000 - 0.75);
  assert.throws(() => paper.openPosition(acc, order), /already hold/);
  assert.throws(() => paper.openPosition(acc, { ...order, symbol: 'X', qty: 10000 }), /Not enough/);
  assert.throws(() => paper.openPosition(acc, { ...order, symbol: 'Y', stoploss: 101 }), /Stoploss/);
});

test('target hit closes the trade at the target', () => {
  const acc = paper.createAccount(100000);
  const p = paper.openPosition(acc, order);
  const t = paper.updatePosition(acc, p.id, [bar('2026-01-01', 100, 100, 100, 100), bar('2026-01-02', 101, 111, 99, 108)]);
  assert.equal(t.reason, 'target');
  assert.equal(t.exit, 110);
  assert.ok(t.win);
  assert.equal(acc.positions.length, 0);
});

test('stoploss wins ties and gaps exit at the open', () => {
  let acc = paper.createAccount(100000);
  let p = paper.openPosition(acc, order);
  let t = paper.updatePosition(acc, p.id, [bar('2026-01-02', 100, 112, 94, 100)]);
  assert.equal(t.reason, 'stoploss');
  assert.equal(t.exit, 95);

  acc = paper.createAccount(100000);
  p = paper.openPosition(acc, order);
  t = paper.updatePosition(acc, p.id, [bar('2026-01-02', 90, 92, 88, 91)]);
  assert.equal(t.exit, 90);
  assert.ok(!t.win);
});

test('candles on/before the entry date are ignored; open positions are marked to market', () => {
  const acc = paper.createAccount(100000);
  const p = paper.openPosition(acc, order);
  assert.equal(paper.updatePosition(acc, p.id, [bar('2026-01-01', 100, 120, 80, 100), bar('2026-01-02', 100, 104, 97, 103)]), null);
  const s = paper.summarize(acc);
  assert.equal(s.positions[0].lastPrice, 103);
  assert.ok(s.unrealizedPnl > 0);
});

test('time exit after maxHoldDays', () => {
  const acc = paper.createAccount(100000);
  const p = paper.openPosition(acc, { ...order, maxHoldDays: 2 });
  const t = paper.updatePosition(acc, p.id, [bar('2026-01-02', 100, 101, 99, 100), bar('2026-01-03', 100, 102, 99, 101)]);
  assert.equal(t.reason, 'time');
  assert.equal(t.exit, 101);
});

test('suggestQty sizes by risk and caps by cash', () => {
  assert.equal(paper.suggestQty({ equity: 1e6, cash: 1e6, entry: 100, stoploss: 95, riskPct: 1 }), 2000);
  assert.equal(paper.suggestQty({ equity: 1e6, cash: 50000, entry: 100, stoploss: 95, riskPct: 1 }), 499);
  assert.equal(paper.suggestQty({ equity: 1e6, cash: 1e6, entry: 100, stoploss: 100 }), 0);
});
