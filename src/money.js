// Dinero actual: parte del monto que escribe el usuario y lo ajusta con los
// movimientos posteriores a esa fecha.

const isOutflow = (t, cardFromAccount) => {
  if (t.source === 'manual') return false; // el efectivo ya salió con el retiro
  if (t.type === 'transferencia' || t.type === 'retiro') return true;
  if (t.type === 'compra') return cardFromAccount;
  return false;
};

function balanceStatus(txs, balance, now = new Date()) {
  if (!balance || typeof balance.amount !== 'number' || !balance.date) return null;
  const cardFromAccount = balance.cardFromAccount !== false;
  let inflow = 0;
  let outflow = 0;
  let count = 0;
  for (const t of txs) {
    if (t.date <= balance.date) continue;
    if (t.type === 'ingreso') { inflow += t.amount; count++; }
    else if (isOutflow(t, cardFromAccount)) { outflow += t.amount; count++; }
  }
  const current = Math.round((balance.amount + inflow - outflow) * 100) / 100;

  // Ritmo de gasto: salidas de los últimos 30 días.
  const from = new Date(now);
  from.setDate(from.getDate() - 30);
  const pad = (n) => String(n).padStart(2, '0');
  const fromIso = `${from.getFullYear()}-${pad(from.getMonth() + 1)}-${pad(from.getDate())}`;
  const last30 = txs.filter((t) => t.date >= fromIso && isOutflow(t, cardFromAccount)).reduce((a, t) => a + t.amount, 0);
  const perDay = last30 / 30;
  const daysLeft = perDay > 0 && current > 0 ? Math.floor(current / perDay) : null;

  return {
    amount: balance.amount,
    date: balance.date,
    cardFromAccount,
    inflow: Math.round(inflow * 100) / 100,
    outflow: Math.round(outflow * 100) / 100,
    count,
    current,
    perDay: Math.round(perDay * 100) / 100,
    daysLeft,
  };
}

module.exports = { balanceStatus, isOutflow };
