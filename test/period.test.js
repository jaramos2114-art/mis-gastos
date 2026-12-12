const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../src/period');
const { dashboard } = require('../src/insights');

test('período del 15 al 14', () => {
  P.setCycleDay(15);
  try {
    assert.equal(P.periodOf('2026-12-14T23:00:00'), '2026-11');
    assert.equal(P.periodOf('2026-12-15T00:00:00'), '2026-12');
    assert.equal(P.periodOf('2027-01-03T10:00:00'), '2026-12');
    assert.equal(P.periodDays('2026-12'), 31);
    assert.equal(P.periodDays('2027-01'), 31);
    assert.equal(P.periodDays('2027-02'), 28);
    assert.equal(P.dayIndex('2026-12-15T08:00:00'), 0);
    assert.equal(P.dayIndex('2027-01-14T08:00:00'), 30);
    assert.equal(P.currentPeriod(new Date(2026, 11, 11)), '2026-11');
    assert.equal(P.currentPeriod(new Date(2026, 11, 15)), '2026-12');

    const tx = (date, amount) => ({ date, amount, type: 'compra', merchant: 'X', category: 'Otros' });
    const txs = [tx('2026-12-10T10:00:00', 10), tx('2026-12-16T10:00:00', 20), tx('2026-11-20T10:00:00', 7), tx('2026-11-17T10:00:00', 3)];
    const d = dashboard(txs, {}, '2026-12', new Date(2026, 11, 17));
    assert.equal(d.total, 20);
    assert.equal(d.isCurrent, true);
    assert.equal(d.dayNow, 3);
    assert.equal(d.prevSameDay, 3); // del período anterior solo cuenta hasta el día 3 (15–17 nov)
    assert.equal(d.prevTotal, 20);
  } finally {
    P.setCycleDay(1);
  }
});

test('día de inicio inválido vuelve al 1', () => {
  assert.equal(P.setCycleDay(31), 1);
  assert.equal(P.setCycleDay('x'), 1);
  assert.equal(P.periodOf('2026-12-01T00:00:00'), '2026-12');
});
