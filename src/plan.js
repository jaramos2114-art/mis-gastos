// Plan de mejora: mira tus últimos meses completos y propone cambios concretos con su ahorro estimado.
const { NEEDS, WANTS, merchantKey } = require('./categorize');

const money = (n) => `$${n.toFixed(2)}`;
const round = (n) => Math.round(n * 100) / 100;
const to5 = (n) => Math.max(5, Math.round(n / 5) * 5);
const ceil5 = (n) => Math.max(5, Math.ceil(n / 5) * 5);
const monthOf = (iso) => iso.slice(0, 7);

const PER_WEEK = 4.33;

function ym(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function improvementPlan(txs, budgets = {}, monthlyIncome = 0, today = new Date()) {
  const { spending, recurring, shiftMonth } = require('./insights');
  const current = ym(today);
  const spend = spending(txs);

  // Meses completos con datos (hasta 3). Si no hay, usa el mes actual.
  const months = [];
  for (let i = 1; i <= 12 && months.length < 3; i++) {
    const m = shiftMonth(current, -i);
    if (spend.some((t) => monthOf(t.date) === m)) months.push(m);
  }
  const partial = months.length === 0;
  if (partial) months.push(current);
  const n = months.length;
  const inRange = (t) => months.includes(monthOf(t.date));
  const S = spend.filter(inRange);

  const avgBy = {};
  for (const t of S) avgBy[t.category] = (avgBy[t.category] || 0) + t.amount / n;
  const avgTotal = round(S.reduce((a, t) => a + t.amount, 0) / n);

  const depositAvg = round(txs.filter((t) => t.category === 'Ingreso' && inRange(t)).reduce((a, t) => a + t.amount, 0) / n);
  const income = monthlyIncome > 0 ? monthlyIncome : depositAvg;
  const incomeSource = monthlyIncome > 0 ? 'tu ingreso mensual' : depositAvg > 0 ? 'los depósitos que vimos en tus correos' : null;

  let needs = 0, wants = 0, other = 0;
  for (const [c, v] of Object.entries(avgBy)) {
    if (NEEDS.has(c)) needs += v; else if (WANTS.has(c)) wants += v; else other += v;
  }

  const actions = [];
  const add = (a) => actions.push({ ...a, saving: round(a.saving || 0) });
  const count = (cat) => S.filter((t) => t.category === cat).length / n;
  const ticket = (cat) => { const c = S.filter((t) => t.category === cat); return c.length ? c.reduce((a, t) => a + t.amount, 0) / c.length : 0; };

  // 1. Gastas más de lo que entra
  if (income > 0 && avgTotal > income) {
    add({ level: 'bad', title: `Estás gastando más de lo que entra (${money(avgTotal)} vs ${money(income)} al mes)`,
      text: `Te faltan unos ${money(avgTotal - income)} cada mes. Empieza por los recortes de abajo hasta que tus gastos queden por debajo de tu ingreso.`,
      saving: 0 });
  }

  // 2. Comida fuera
  const food = avgBy['Comida y restaurantes'] || 0;
  if (food >= 15) {
    const weekly = food / PER_WEEK;
    add({ level: 'warn', title: `Comida fuera: ${money(food)} al mes (${Math.round(count('Comida y restaurantes'))} compras, ${money(ticket('Comida y restaurantes'))} en promedio)`,
      text: `Ponte un tope de ${money(to5(weekly * 0.8))} por semana para comer fuera y cocina o lleva comida dos días más. Bajarlo 25% te deja unos ${money(food * 0.25)} al mes.`,
      saving: food * 0.25 });
  }

  // 3. Tiendas de conveniencia
  const conv = avgBy['Tiendas de conveniencia'] || 0;
  if (conv >= 8) {
    add({ level: 'warn', title: `Tiendas de gasolinera y conveniencia: ${money(conv)} al mes (${Math.round(count('Tiendas de conveniencia'))} compras)`,
      text: `Estas tiendas suelen cobrar más que el supermercado por lo mismo. Compra bebidas y snacks en el súper una vez por semana; recortar a la mitad te ahorra unos ${money(conv * 0.5)} al mes. Ojo: en las gasolineras la app estima qué fue combustible y qué fue tienda por el monto; corrígelo si alguna está mal.`,
      saving: conv * 0.5 });
  }

  // 4. Compras en línea
  const online = avgBy['Compras en línea'] || 0;
  if (online >= 15) {
    const top = topMerchant(S, 'Compras en línea');
    add({ level: 'warn', title: `Compras en línea: ${money(online)} al mes${top ? ` (sobre todo ${top})` : ''}`,
      text: 'Usa la regla de las 48 horas: deja lo que quieras comprar en el carrito dos días antes de pagar. La mayoría de compras impulsivas no pasan esa espera. Meta: 30% menos.',
      saving: online * 0.3 });
  }

  // 5. Suscripciones
  const rec = recurring(txs.filter(inRange));
  const subs = rec.filter((r) => S.some((t) => merchantKey(t.merchant) === r.merchant && t.category === 'Suscripciones y apps'));
  if (subs.length) {
    const total = subs.reduce((a, r) => a + r.monthly, 0);
    const cheapest = [...subs].sort((a, b) => a.monthly - b.monthly)[0];
    add({ level: 'info', title: `${subs.length} suscripciones que pagas cada mes (${money(total)}/mes, ${money(total * 12)}/año)`,
      text: `${subs.map((r) => `${r.merchant} ${money(r.monthly)}`).join(', ')}. Revisa cuál usaste menos el último mes y cancélala; aunque sea solo una, como ${cheapest.merchant}, son ${money(cheapest.monthly * 12)} al año.`,
      saving: cheapest.monthly });
  }

  // 6. Gastos hormiga
  const ants = S.filter((t) => t.type === 'compra' && t.amount < 5);
  const antsMonthly = ants.reduce((a, t) => a + t.amount, 0) / n;
  if (antsMonthly >= 15) {
    add({ level: 'info', title: `Gastos hormiga: ${Math.round(ants.length / n)} compras de menos de $5 al mes (${money(antsMonthly)})`,
      text: `Por separado no se notan. Si las bajas a la mitad son ${money(antsMonthly / 2)} al mes, ${money(antsMonthly * 6)} al año.`,
      saving: antsMonthly / 2 });
  }

  // 7. Fines de semana
  const disc = S.filter((t) => WANTS.has(t.category));
  const weekend = disc.filter((t) => [0, 6].includes(new Date(t.date).getDay())).reduce((a, t) => a + t.amount, 0);
  const discTotal = disc.reduce((a, t) => a + t.amount, 0);
  if (discTotal > 40 && weekend / discTotal > 0.45) {
    add({ level: 'info', title: `El ${Math.round((weekend / discTotal) * 100)}% de tus gustos se van en fin de semana`,
      text: `Decide el viernes cuánto vas a gastar el fin de semana (por ejemplo ${money(to5((weekend / n / PER_WEEK) * 0.8))}) y sácalo aparte. Cuando se acaba, se acaba.`,
      saving: (weekend / n) * 0.15 });
  }

  // 8. Transferencias sin identificar
  const transfers = S.filter((t) => t.category === 'Transferencias');
  const unknown = transfers.filter((t) => !t.note && !t.payeeAccount);
  if (unknown.length) {
    add({ level: 'info', title: `${unknown.length} transferencias sin identificar (${money(unknown.reduce((a, t) => a + t.amount, 0))})`,
      text: `BAC no dice a qué cuenta fueron. Ábrelas en Movimientos y ponles una nota (por ejemplo "pago tarjeta", "mamá", "alquiler"). Así el plan sabrá si son gastos fijos o algo que puedes recortar.${avgTotal && (avgBy['Transferencias'] || 0) / avgTotal > 0.3 ? ` Son el ${Math.round(((avgBy['Transferencias'] || 0) / avgTotal) * 100)}% de todo lo que sale de tu cuenta.` : ''}`,
      saving: 0 });
  }

  // 9. Efectivo
  const cash = avgBy['Efectivo'] || 0;
  if (cash >= 20) {
    add({ level: 'info', title: `Sacas ${money(cash)} en efectivo al mes`,
      text: 'Ese dinero desaparece del radar. Anota en la app (botón "Gasto en efectivo") en qué lo gastas, al menos lo de más de $5, para saber si conviene recortarlo.',
      saving: 0 });
  }

  // 10. Compras rechazadas
  const rejected = txs.filter((t) => t.type === 'rechazo' && inRange(t)).length;
  if (rejected) {
    add({ level: 'warn', title: `${rejected} compra(s) rechazadas por falta de fondos en ${n === 1 ? 'el último mes' : `los últimos ${n} meses`}`,
      text: `Te estás quedando en cero antes de que entre dinero. Arma un colchón de ${money(ceil5(avgTotal / PER_WEEK))} (una semana de gastos) que no toques, y revisa tu saldo antes de compras grandes.`,
      saving: 0 });
  }

  // 11. Ahorro según ingreso (regla 50/30/20)
  if (income > 0) {
    const savingNow = income - avgTotal;
    if (savingNow >= 0 && savingNow < income * 0.1) {
      add({ level: 'warn', title: `Ahorras menos del 10% de ${incomeSource}`,
        text: `Te sobran unos ${money(savingNow)} al mes. Apenas te paguen, pasa ${money(ceil5(income * 0.1))} a una cuenta de ahorro antes de gastar; con los recortes de arriba alcanza.`,
        saving: 0 });
    }
    if (wants / income > 0.3) {
      add({ level: 'info', title: `Tus gustos son el ${Math.round((wants / income) * 100)}% de tu ingreso`,
        text: `Una guía común es 50% necesidades, 30% gustos y 20% ahorro. Para llegar al 30% tendrías que bajar gustos a ${money(income * 0.3)} al mes.`,
        saving: 0 });
    }
  }

  // Presupuestos sugeridos
  const suggestedBudgets = Object.entries(avgBy)
    .filter(([c, v]) => v >= 5 && !['Transferencias', 'Efectivo', 'Otros'].includes(c))
    .map(([c, v]) => ({
      category: c,
      avg: round(v),
      suggested: WANTS.has(c) ? to5(v * 0.8) : NEEDS.has(c) ? ceil5(v) : to5(v * 0.9),
      current: budgets[c] || null,
      kind: WANTS.has(c) ? 'gusto' : NEEDS.has(c) ? 'necesidad' : 'otro',
    }))
    .sort((a, b) => b.avg - a.avg);

  if (!Object.keys(budgets).length && suggestedBudgets.length) {
    add({ level: 'info', title: 'Aún no tienes presupuestos',
      text: 'Abajo tienes presupuestos sugeridos según tu propio historial (gustos 20% abajo de tu promedio, necesidades igual). Aplícalos con un clic y la app te avisará cuando te acerques al límite.',
      saving: 0 });
  }

  const order = { bad: 0, warn: 1, info: 2 };
  actions.sort((a, b) => order[a.level] - order[b.level] || b.saving - a.saving);

  return {
    months,
    partial,
    avgTotal,
    income: round(income),
    incomeSource,
    split: { needs: round(needs), wants: round(wants), other: round(other) },
    avgByCategory: Object.fromEntries(Object.entries(avgBy).map(([c, v]) => [c, round(v)]).sort((a, b) => b[1] - a[1])),
    potentialSavings: round(actions.reduce((a, x) => a + x.saving, 0)),
    actions,
    suggestedBudgets,
  };
}

function topMerchant(txs, cat) {
  const by = {};
  for (const t of txs.filter((x) => x.category === cat)) by[merchantKey(t.merchant)] = (by[merchantKey(t.merchant)] || 0) + t.amount;
  const top = Object.entries(by).sort((a, b) => b[1] - a[1])[0];
  return top ? top[0] : null;
}

module.exports = { improvementPlan };
