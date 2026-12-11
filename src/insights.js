// Cálculos del resumen, presupuestos y sugerencias de ahorro.
const { EXCLUDED, NEEDS, WANTS, merchantKey } = require('./categorize');

const monthOf = (iso) => iso.slice(0, 7);
const money = (n) => `$${n.toFixed(2)}`;
const round = (n) => Math.round(n * 100) / 100;

function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function daysInMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

// Gastos reales: aprobados y fuera de las categorías excluidas.
function spending(txs) {
  return txs.filter((t) => t.type !== 'rechazo' && t.type !== 'ingreso' && !EXCLUDED.has(t.category));
}

function sum(txs) {
  return round(txs.reduce((a, t) => a + t.amount, 0));
}

function byCategory(txs) {
  const out = {};
  for (const t of txs) out[t.category] = round((out[t.category] || 0) + t.amount);
  return out;
}

function budgetStatus(txs, budgets, month) {
  const spent = byCategory(spending(txs).filter((t) => monthOf(t.date) === month));
  return Object.entries(budgets)
    .filter(([, limit]) => limit > 0)
    .map(([category, limit]) => {
      const s = spent[category] || 0;
      return { category, limit, spent: s, pct: Math.round((s / limit) * 100) };
    })
    .sort((a, b) => b.pct - a.pct);
}

// Comercios que se repiten en varios meses con un monto parecido.
function recurring(txs) {
  const groups = {};
  for (const t of spending(txs)) {
    if (t.type !== 'compra') continue;
    (groups[merchantKey(t.merchant)] ||= []).push(t);
  }
  const out = [];
  for (const [key, list] of Object.entries(groups)) {
    const months = new Set(list.map((t) => monthOf(t.date)));
    if (months.size < 2) continue;
    const amounts = list.map((t) => t.amount);
    const avg = amounts.reduce((a, b) => a + b, 0) / amounts.length;
    const steady = amounts.every((a) => Math.abs(a - avg) <= avg * 0.15);
    if (steady && list.length <= months.size + 1) {
      out.push({ merchant: key, monthly: round(avg), months: months.size });
    }
  }
  return out.sort((a, b) => b.monthly - a.monthly);
}

function dashboard(txs, budgets, month, today = new Date()) {
  const spend = spending(txs);
  const cur = spend.filter((t) => monthOf(t.date) === month);
  const prevMonth = shiftMonth(month, -1);
  const prev = spend.filter((t) => monthOf(t.date) === prevMonth);

  const isCurrent = month === `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  const dayNow = isCurrent ? today.getDate() : daysInMonth(month);
  const prevSameDay = prev.filter((t) => Number(t.date.slice(8, 10)) <= dayNow);
  const total = sum(cur);
  const projection = isCurrent && dayNow > 0 ? round((total / dayNow) * daysInMonth(month)) : total;

  // Últimos 6 meses
  const trend = [];
  for (let i = 5; i >= 0; i--) {
    const m = shiftMonth(month, -i);
    trend.push({ month: m, total: sum(spend.filter((t) => monthOf(t.date) === m)) });
  }

  const merchants = {};
  for (const t of cur) {
    const k = merchantKey(t.merchant);
    merchants[k] ||= { merchant: k, total: 0, count: 0 };
    merchants[k].total = round(merchants[k].total + t.amount);
    merchants[k].count++;
  }

  return {
    month,
    total,
    count: cur.length,
    prevTotal: sum(prev),
    prevSameDay: sum(prevSameDay),
    projection,
    income: sum(txs.filter((t) => t.category === 'Ingreso' && monthOf(t.date) === month)),
    rejected: txs.filter((t) => t.type === 'rechazo' && monthOf(t.date) === month).length,
    byCategory: byCategory(cur),
    trend,
    topMerchants: Object.values(merchants).sort((a, b) => b.total - a.total).slice(0, 5),
    budgets: budgetStatus(txs, budgets, month),
    tips: tips(txs, month, { total, prevSameDay: sum(prevSameDay), projection, isCurrent }),
  };
}

function tips(txs, month, ctx) {
  const out = [];
  const spend = spending(txs);
  const cur = spend.filter((t) => monthOf(t.date) === month);
  const cats = byCategory(cur);

  // Ritmo contra el mes pasado
  if (ctx.prevSameDay > 0) {
    const diff = ctx.total - ctx.prevSameDay;
    const pct = Math.round((diff / ctx.prevSameDay) * 100);
    if (pct >= 15) {
      out.push({ level: 'warn', title: `Vas ${pct}% arriba del mes pasado`,
        text: `A estas alturas del mes pasado llevabas ${money(ctx.prevSameDay)} y ahora llevas ${money(ctx.total)}.${ctx.isCurrent ? ` Si sigues así cerrarás el mes en unos ${money(ctx.projection)}.` : ''}` });
    } else if (pct <= -10) {
      out.push({ level: 'good', title: `Vas ${Math.abs(pct)}% abajo del mes pasado`,
        text: `Llevas ${money(Math.abs(diff))} menos que el mes pasado a la misma fecha. ¡Bien!` });
    }
  }

  // Categoría que creció contra el promedio de los 3 meses anteriores
  const hist = {};
  for (let i = 1; i <= 3; i++) {
    const m = shiftMonth(month, -i);
    for (const [c, v] of Object.entries(byCategory(spend.filter((t) => monthOf(t.date) === m)))) {
      hist[c] = (hist[c] || 0) + v / 3;
    }
  }
  const growth = Object.entries(cats)
    .filter(([c, v]) => hist[c] > 10 && v > hist[c] * 1.3)
    .sort((a, b) => (b[1] - hist[b[0]]) - (a[1] - hist[a[0]]))[0];
  if (growth) {
    out.push({ level: 'warn', title: `${growth[0]} subió este mes`,
      text: `Llevas ${money(growth[1])} y tu promedio de los últimos 3 meses es ${money(hist[growth[0]])}.` });
  }

  // Gastos hormiga
  const ants = cur.filter((t) => t.type === 'compra' && t.amount < 5);
  if (ants.length >= 5) {
    const s = sum(ants);
    out.push({ level: 'info', title: `${ants.length} gastos hormiga este mes (${money(s)})`,
      text: `Son compras de menos de $5. Por separado no se notan, pero si las reduces a la mitad ahorras unos ${money(s / 2)} al mes (${money(s * 6)} al año).` });
  }

  // Comida fuera de casa
  const food = cats['Comida y restaurantes'] || 0;
  if (ctx.total > 0 && food / ctx.total > 0.25) {
    out.push({ level: 'info', title: `Comer fuera es el ${Math.round((food / ctx.total) * 100)}% de tu gasto`,
      text: `Llevas ${money(food)} en comida y restaurantes. Cocinar o llevar comida dos días más por semana suele recortar entre 20% y 30% de este rubro.` });
  }

  // Suscripciones / pagos recurrentes
  const rec = recurring(txs);
  if (rec.length) {
    const monthly = rec.reduce((a, r) => a + r.monthly, 0);
    out.push({ level: 'info', title: `${rec.length} pagos que se repiten cada mes (${money(monthly)}/mes)`,
      text: `${rec.slice(0, 5).map((r) => `${r.merchant} (${money(r.monthly)})`).join(', ')}. Al año son ${money(monthly * 12)}: revisa si todos te siguen sirviendo.` });
  }

  // Compras rechazadas por fondos insuficientes
  const rejected = txs.filter((t) => t.type === 'rechazo' && monthOf(t.date) === month);
  if (rejected.length) {
    out.push({ level: 'warn', title: `${rejected.length} compra(s) rechazada(s) por fondos insuficientes`,
      text: 'Te quedaste sin saldo en algún momento del mes. Apartar un colchón fijo apenas te pagan ayuda a que no vuelva a pasar.' });
  }

  // Efectivo
  const cash = cats['Efectivo'] || 0;
  if (cash > 0 && ctx.total > 0 && cash / ctx.total > 0.15) {
    out.push({ level: 'info', title: `Sacaste ${money(cash)} en efectivo`,
      text: 'Lo que pagas en efectivo no aparece en tus alertas. Agrega a mano los gastos grandes en efectivo para ver el panorama completo.' });
  }

  // Posibles cobros duplicados
  const sorted = [...cur].sort((a, b) => a.date.localeCompare(b.date));
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1], b = sorted[i];
    if (a.type === 'compra' && b.type === 'compra' && a.merchant === b.merchant && a.amount === b.amount
      && (new Date(b.date) - new Date(a.date)) < 10 * 60 * 1000) {
      out.push({ level: 'warn', title: 'Posible cobro duplicado',
        text: `${a.merchant}: dos cargos de ${money(a.amount)} con minutos de diferencia (${a.date.slice(0, 16).replace('T', ' ')}). Revisa que no sea un error.` });
      break;
    }
  }

  if (!out.length && cur.length) {
    out.push({ level: 'good', title: 'Todo en orden', text: 'No encontramos nada fuera de lo normal este mes.' });
  }
  return out;
}

module.exports = { dashboard, budgetStatus, recurring, spending, shiftMonth, monthOf, improvementPlan: require('./plan').improvementPlan };
