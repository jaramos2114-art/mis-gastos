const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const { balanceStatus } = require('../src/money');
const { validate, placesWithOffers, isAllowedUrl } = require('../src/offers');

const txs = [
  { date: '2026-12-01T10:00:00', type: 'compra', amount: 99, merchant: 'ANTES', category: 'Otros' },
  { date: '2026-12-05T09:00:00', type: 'compra', amount: 20, merchant: 'JUAN VALDEZ ESCALON', category: 'Comida y restaurantes' },
  { date: '2026-12-06T09:00:00', type: 'transferencia', amount: 15, merchant: 'Transferencia enviada', category: 'Transferencias' },
  { date: '2026-12-07T09:00:00', type: 'ingreso', amount: 80, merchant: 'Depósito', category: 'Ingreso' },
  { date: '2026-12-08T09:00:00', type: 'rechazo', amount: 10, merchant: 'X', category: 'Otros' },
  { date: '2026-12-08T10:00:00', type: 'compra', amount: 5, merchant: 'Mercado', category: 'Otros', source: 'manual' },
  { date: '2026-12-09T09:00:00', type: 'compra', amount: 30, merchant: 'SUPER SELECTOS', category: 'Supermercado' },
];

test('dinero actual: suma ingresos y resta gastos posteriores', () => {
  const b = balanceStatus(txs, { amount: 200, date: '2026-12-04T00:00:00' }, new Date(2026, 11, 10));
  assert.equal(b.current, 200 + 80 - 20 - 15 - 30);
  assert.equal(b.count, 4);
  assert.ok(b.daysLeft > 0);
  const credit = balanceStatus(txs, { amount: 200, date: '2026-12-04T00:00:00', cardFromAccount: false }, new Date(2026, 11, 10));
  assert.equal(credit.current, 200 + 80 - 15);
  assert.equal(balanceStatus(txs, undefined), null);
});

test('ofertas: el archivo incluido es válido y solo usa páginas permitidas', () => {
  const doc = validate(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'ofertas.json'), 'utf8')));
  assert.ok(doc && doc.ofertas.length >= 5);
  assert.ok(doc.ofertas.every((o) => isAllowedUrl(o.url)));
  assert.equal(isAllowedUrl('https://evil.example.com/x'), false);
  assert.equal(isAllowedUrl('http://n1co.com/'), false);
  const bad = validate({ revisado: '2026-12-11', ofertas: [{ id: 'x', tipo: 'cupon', url: 'https://evil.example.com' }] });
  assert.equal(bad, null);
});

test('lugares recientes con sus ofertas', () => {
  const doc = validate(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'ofertas.json'), 'utf8')));
  const r = placesWithOffers(txs, doc, new Date(2026, 11, 10));
  assert.deepEqual(r.places.map((p) => p.merchant), ['SUPER SELECTOS', 'Mercado'.toUpperCase(), 'JUAN VALDEZ ESCALON', 'ANTES']);
  const jv = r.places.find((p) => p.merchant.startsWith('JUAN VALDEZ'));
  assert.deepEqual(jv.offers, ['n1cocupones-juan-valdez']);
  assert.equal(r.forYou[0].id, 'n1cocupones-juan-valdez');
  assert.ok(r.forYou.some((o) => o.id === 'bac-walmart'));
  assert.ok(r.general.some((o) => o.id === 'bac-promociones'));
});
