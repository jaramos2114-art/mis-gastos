// Período de gastos: por defecto el mes del 1 al último día. Si el usuario elige
// otro día de inicio (por ejemplo el 15, día de pago), cada período va del 15 de
// un mes al 14 del siguiente. La clave de un período es "AAAA-MM" del mes en que empieza.
const pad = (n) => String(n).padStart(2, '0');
let cycleDay = 1;

function setCycleDay(n) {
  const d = Math.round(Number(n));
  cycleDay = d >= 1 && d <= 28 ? d : 1;
  return cycleDay;
}
const getCycleDay = () => cycleDay;

const keyOf = (y, m) => { const d = new Date(y, m - 1, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };

function periodOf(iso) {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  const d = Number(iso.slice(8, 10));
  return d >= cycleDay ? keyOf(y, m) : keyOf(y, m - 1);
}

function periodStart(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, cycleDay);
}

function periodDays(key) {
  const [y, m] = key.split('-').map(Number);
  const start = new Date(y, m - 1, cycleDay);
  const next = new Date(y, m, cycleDay);
  return Math.round((next - start) / 86400000);
}

// Día dentro de su período, empezando en 0.
function dayIndex(iso) {
  const start = periodStart(periodOf(iso));
  const day = new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  return Math.round((day - start) / 86400000);
}

const toIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const currentPeriod = (today = new Date()) => periodOf(toIso(today));

function shiftPeriod(key, delta) {
  const [y, m] = key.split('-').map(Number);
  return keyOf(y, m + delta);
}

module.exports = { setCycleDay, getCycleDay, periodOf, periodStart, periodDays, dayIndex, currentPeriod, shiftPeriod, toIso };
