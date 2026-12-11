// Pruebas con copias (nombre anonimizado) de alertas reales de BAC.
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseBacEmail, mergeLocalTransfers } = require('../src/parser');
const { categorize, classify } = require('../src/categorize');
const { dashboard, recurring, improvementPlan } = require('../src/insights');

const PRF_HTML = `<!DOCTYPE html><html><head><meta charset="UTF-8"></head><body><table>
<tr><td><p>Estimado/a: CLIENTE EJEMPLO</p></td></tr>
<tr><td><p>Se acaba de realizar una compra con tu tarjeta <strong>MASTERCARD</strong> terminada en <strong>4321</strong></p></td></tr>
<tr><td><p><strong>Detalles del movimiento:</strong></p></td></tr>
<tr><td><table>
 <tr><td><img src="x.png"/></td><td><img src="y.png"/></td></tr>
 <tr><td><p><strong>Comercio</strong></p></td><td><p><strong>Monto</strong></p></td></tr>
 <tr bgcolor="#F2F2F2"><td><p>
   WOMPI*TEXACO CENTRO
 </p></td><td><p>
   25.00
 </p></td></tr></table>
 <table><tr><td><p><strong>Fecha y hora</strong></p></td></tr><tr><td><p>2026/12/07-15:52:32</p></td></tr></table>
</td></tr>
<tr><td><p><strong>Tipo de la compra</strong></p></td><td><p><strong>Estado</strong></p></td></tr>
<tr><td><p>Tarjeta Presente</p></td><td><p>Aprobada</p></td></tr>
<tr><td><p><strong>Si no reconoces la transacción</strong> anterior</p></td></tr>
<!-- Fin --><tr><td>&nbsp;</td></tr></table></body></html>`;

const PRF_TEXT = ` Logo BAC Credomatic\t\n \t\nEstimado/a: CLIENTE EJEMPLO\n\nSe acaba de realizar una compra con tu tarjeta MASTERCARD terminada en\n4321\n\nDetalles del movimiento:\n\n \t \t\nComercio\n\nMonto\n\nWOMPI*TEXACO CENTRO\n\n25.00\n\n \t\nFecha y hora\n\n2026/12/07-15:52:32\n\n \t \t\nTipo de la compra\n\nEstado\n\nTarjeta Presente\n\nAprobada\n`;

const REJECT_TEXT = ` Logo BAC Credomatic\t\n \t\nEstimado/a: CLIENTE EJEMPLO\n\nSe acaba de denegar una compra con tu tarjeta MASTERCARD terminada en\n4321 por fondos insuficientes:\n\nDetalles del movimiento:\n\n \t \t\nComercio\nPOPEYES CENTRO\n\nMonto\nUSD 10\n\nFecha y hora\n2026/11/28-12:03:34\n\n \t \t\nTipo de compra\nTarjeta Presente\n\nEstado\nDenegada\n`;

const TRANSFER_TEXT = `| |\n| |\n\n| |\n| Hola CLIENTE EJEMPLO , | |\n| Ha hecho una transferencia por | USD 7.00 |\n\n| ------------------------------ |\n| Estimado(a) CLIENTE EJEMPLO BAC Credomatic le informa que se ha realizado una transferencia en su cuenta en USD, número *****1111, por un monto de 7.00 USD. |\n\n| |\n| Enviada por | CLIENTE EJEMPLO A su cuenta BAC Credomatic |\n| Fecha | 9/12/2026 a las 13:21:42 |\n| Monto enviado | 7.00 USD. |\n`;

const CASH_TEXT = `| |\n| Aviso: Retiro sin tarjeta exitoso Estimado(a) CLIENTE EJEMPLO : BAC le informa se retiró éxitosamente dinero sin tarjeta para el código que usted creó con las siguientes características: Monto: 10.00 USD Fecha y hora en qué se retiró el dinero: 3/12/2026 11:28:47 Descripción del código creado: RETIRO SIN TARJETA Lugar donde se retiró el dinero: AG.CENTRO Muchas gracias. |\n`;

test('compra aprobada (HTML)', () => {
  const t = parseBacEmail({ subject: 'Alerta PRF BAC Credomatic', body: PRF_HTML });
  assert.deepEqual(
    { type: t.type, merchant: t.merchant, amount: t.amount, date: t.date, card: t.card, status: t.status },
    { type: 'compra', merchant: 'WOMPI*TEXACO CENTRO', amount: 25, date: '2026-12-07T15:52:32', card: 'MASTERCARD 4321', status: 'Aprobada' },
  );
  assert.equal(categorize(t), 'Gasolina');
  assert.equal(t.details['Tipo de compra'], 'Tarjeta Presente');
});

test('compra aprobada (texto)', () => {
  const t = parseBacEmail({ subject: 'Alerta PRF BAC Credomatic', body: PRF_TEXT });
  assert.equal(t.amount, 25);
  assert.equal(t.merchant, 'WOMPI*TEXACO CENTRO');
});

test('compra rechazada por fondos insuficientes', () => {
  const t = parseBacEmail({ subject: 'Alerta Rechazo Fondos Insuficientes BAC Credomatic', body: REJECT_TEXT });
  assert.equal(t.type, 'rechazo');
  assert.equal(t.merchant, 'POPEYES CENTRO');
  assert.equal(t.amount, 10);
  assert.equal(t.currency, 'USD');
  assert.equal(t.date, '2026-11-28T12:03:34');
});

test('transferencia', () => {
  const t = parseBacEmail({ subject: 'Notificación Movimiento Monetario', body: TRANSFER_TEXT });
  assert.equal(t.type, 'transferencia');
  assert.equal(t.amount, 7);
  assert.equal(t.date, '2026-12-09T13:21:42');
  assert.equal(t.card, 'Cuenta *1111');
});

test('retiro sin tarjeta', () => {
  const t = parseBacEmail({ subject: 'Retiro sin tarjeta retirado', body: CASH_TEXT });
  assert.equal(t.type, 'retiro');
  assert.equal(t.amount, 10);
  assert.equal(t.date, '2026-12-03T11:28:47');
  assert.equal(t.merchant, 'Retiro sin tarjeta – AG.CENTRO');
  assert.equal(categorize(t), 'Efectivo');
});

test('ignora correos que no son movimientos', () => {
  assert.equal(parseBacEmail({ subject: 'Creación de retiro sin tarjeta', body: CASH_TEXT }), null);
  assert.equal(parseBacEmail({ subject: 'Contraseña temporal', body: 'Su contraseña es...' }), null);
});

test('resumen, presupuestos y consejos', () => {
  const mk = (date, merchant, amount, type = 'compra') => {
    const t = { id: date + merchant, date, merchant, amount, type, currency: 'USD' };
    t.category = categorize(t);
    return t;
  };
  const txs = [
    mk('2026-11-05T10:00:00', 'NETFLIX.COM', 9.99), mk('2026-12-05T10:00:00', 'NETFLIX.COM', 9.99),
    mk('2026-11-03T10:00:00', 'POPEYES', 20), mk('2026-12-02T10:00:00', 'POPEYES', 60),
    mk('2026-12-03T09:00:00', 'WOMPI*TEXACO', 25),
    mk('2026-12-04T09:00:00', 'POPEYES', 10, 'rechazo'),
    ...[1, 2, 3, 4, 5, 6].map((d) => mk(`2026-12-0${d}T08:00:00`, `CAFE ${d}`, 2.5)),
  ];
  const d = dashboard(txs, { 'Comida y restaurantes': 80 }, '2026-12', new Date(2026, 11, 10));
  assert.equal(d.total, 9.99 + 60 + 25 + 15);
  assert.equal(d.rejected, 1);
  assert.equal(d.budgets[0].spent, 75);
  assert.equal(d.budgets[0].pct, 94);
  assert.deepEqual(recurring(txs).map((r) => r.merchant), ['NETFLIX.COM']);
  const titles = d.tips.map((t) => t.title).join(' | ');
  assert.match(titles, /gastos hormiga/);
  assert.match(titles, /rechazada/);
  assert.match(titles, /se repiten/);
});

const TRANSFER_ODD_TIME = TRANSFER_TEXT.replace('9/12/2026 a las 13:21:42', '30/11/2026 a las 16:7:43');
const LOCAL_TEXT = `| Notificación de Transferencia Local Estimado(a) PERSONA DESTINO : BAC Credomatic le comunica que CLIENTE EJEMPLO realizó una transferencia electrónica a su cuenta N° *****2222. La transferencia se realizó el día 13-05-2026 a las 10:03:50 horas; por un monto de 10.00 USD , por concepto de: El número de referencia es 100200300 Muchas Gracias. |`;
const MOV_FOR_LOCAL = TRANSFER_TEXT.replace(/7\.00/g, '10.00').replace('9/12/2026 a las 13:21:42', '13/5/2026 a las 10:3:53');
const DEPOSIT_TEXT = `| Hola CLIENTE EJEMPLO , | |\n| Ha recibido un depósito por | USD 80.00 |\n| Estimado(a) cliente CLIENTE EJEMPLO BAC Credomatic le informa que se ha realizado un depósito en cajero automómatico a su cuenta en USD, número *****1111, por un monto de 80.00 . |\n| Fecha | 30/7/2026 a las 13:45:38 |\n`;

test('hora sin ceros (16:7:43)', () => {
  const t = parseBacEmail({ subject: 'Notificación Movimiento Monetario', body: TRANSFER_ODD_TIME });
  assert.equal(t.date, '2026-11-30T16:07:43');
  assert.equal(t.holder, 'CLIENTE EJEMPLO');
});

test('depósito en cajero = ingreso', () => {
  const t = parseBacEmail({ subject: 'Depósito en cajero automático', body: DEPOSIT_TEXT });
  assert.equal(t.type, 'ingreso');
  assert.equal(t.amount, 80);
  assert.equal(t.date, '2026-07-30T13:45:38');
  assert.equal(categorize(t), 'Ingreso');
});

test('transferencia local se une a su movimiento y trae el destino', () => {
  const mov = { ...parseBacEmail({ subject: 'Notificación Movimiento Monetario', body: MOV_FOR_LOCAL }), id: 'm1' };
  const loc = { ...parseBacEmail({ subject: 'Notificación de Transferencia', body: LOCAL_TEXT }), id: 'l1' };
  assert.equal(loc.payeeAccount, '2222');
  assert.equal(loc.reference, '100200300');
  const out = mergeLocalTransfers([structuredClone(mov), structuredClone(loc)], 'CLIENTE EJEMPLO');
  assert.equal(out.length, 1);
  assert.equal(out[0].merchant, 'Transferencia a Persona Destino');
  assert.equal(out[0].payeeAccount, '2222');
  assert.equal(out[0].details['Cuenta de destino'], '*2222');
  assert.deepEqual(out[0].linkedIds, ['l1']);
  // Orden inverso: la local llegó primero y quedó sola.
  const alone = mergeLocalTransfers([structuredClone(loc)], 'CLIENTE EJEMPLO');
  const again = mergeLocalTransfers([...alone, structuredClone(mov)], 'CLIENTE EJEMPLO');
  assert.equal(again.length, 1);
  assert.deepEqual(again[0].linkedIds, ['m1']);
});

test('gasolinera: combustible o tienda según el monto', () => {
  assert.deepEqual(classify({ type: 'compra', merchant: 'WOMPI*TEXACO CENTRO', amount: 20 }), { category: 'Gasolina', estimated: true });
  assert.deepEqual(classify({ type: 'compra', merchant: 'PUMA NORTE', amount: 3.75 }), { category: 'Tiendas de conveniencia', estimated: true });
  assert.deepEqual(classify({ type: 'compra', merchant: 'STAR MART TEXACO', amount: 20 }), { category: 'Tiendas de conveniencia', estimated: false });
  assert.equal(categorize({ type: 'compra', merchant: 'UBER TRIP', amount: 4.6 }), 'Transporte (Uber, parqueo)');
  assert.equal(categorize({ type: 'compra', merchant: 'X', amount: 20 }, { X: 'Transporte y gasolina' }), 'Gasolina');
});

test('plan de mejora con recortes concretos', () => {
  const mk = (date, merchant, amount, type = 'compra', extra = {}) => {
    const t = { id: date + merchant + amount, date, merchant, amount, type, currency: 'USD', ...extra };
    t.category = categorize(t);
    return t;
  };
  const txs = [];
  for (const m of ['09', '10', '11']) {
    txs.push(mk(`2026-${m}-05T10:00:00`, 'NETFLIX.COM', 9.99));
    txs.push(mk(`2026-${m}-02T10:00:00`, 'TEXACO CENTRO', 30));
    for (let d = 10; d < 20; d++) txs.push(mk(`2026-${m}-${d}T13:00:00`, 'POPEYES', 8));
    for (let d = 10; d < 16; d++) txs.push(mk(`2026-${m}-${d}T08:00:00`, 'PUMA CENTRO', 2.5));
    txs.push(mk(`2026-${m}-20T08:00:00`, 'Transferencia enviada', 40, 'transferencia'));
  }
  txs.push(mk('2026-10-21T12:00:00', 'POPEYES', 10, 'rechazo'));
  const p = improvementPlan(txs, {}, 400, new Date(2026, 11, 10));
  assert.deepEqual(p.months, ['2026-11', '2026-10', '2026-09']);
  assert.equal(p.avgByCategory['Comida y restaurantes'], 80);
  assert.equal(p.avgByCategory['Tiendas de conveniencia'], 15);
  const titles = p.actions.map((a) => a.title).join(' | ');
  assert.match(titles, /Comida fuera/);
  assert.match(titles, /conveniencia/);
  assert.match(titles, /suscripciones/);
  assert.match(titles, /sin identificar/);
  assert.match(titles, /rechazadas/);
  assert.ok(p.potentialSavings >= 20 + 7.5);
  const food = p.suggestedBudgets.find((b) => b.category === 'Comida y restaurantes');
  assert.equal(food.suggested, 65);
});
