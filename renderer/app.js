/* global Chart */
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const fmt = (n) => `$${(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const COLORS = {
  'Comida y restaurantes': '#8b5cf6', 'Supermercado': '#34d399', 'Gasolina': '#60a5fa',
  'Tiendas de conveniencia': '#fbbf24', 'Transporte (Uber, parqueo)': '#22d3ee',
  'Compras en línea': '#f472b6', 'Suscripciones y apps': '#c4b5fd', 'Servicios (luz, agua, tel.)': '#2dd4bf',
  'Salud': '#fb7185', 'Entretenimiento': '#e879f9', 'Efectivo': '#a3e635', 'Transferencias': '#94a3b8', 'Otros': '#6b6585',
};
const TYPE_LABEL = { compra: 'Compra', transferencia: 'Transferencia', retiro: 'Retiro', rechazo: 'Rechazada', ingreso: 'Ingreso' };
const SPEND_CATS = Object.keys(COLORS);

const now = new Date();
let month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
let state = null;
let dash = null;
let plan = null;
let places = null;
let monthSet = false;
const cycle = () => (state ? state.settings.cycleDay || 1 : 1);
const openRows = new Set();
let charts = {};
let view = 'resumen';

// ---------- navegación ----------
function show(v) {
  view = v;
  $$('.nav').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
  $$('.view').forEach((s) => (s.hidden = s.id !== `view-${v}`));
  $('#viewTitle').textContent = $(`.nav[data-view="${v}"] span`).textContent.trim();
  $('.month-picker').style.visibility = v === 'config' || v === 'lugares' ? 'hidden' : 'visible';
}
$$('.nav').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));
document.addEventListener('click', (e) => {
  const go = e.target.closest('[data-goto]');
  if (go) { e.preventDefault(); show(go.dataset.goto); }
  const link = e.target.closest('[data-link]');
  if (link) { e.preventDefault(); window.api.openExternal(link.dataset.link); }
});

function shift(delta) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  refresh();
}
$('#prevMonth').addEventListener('click', () => shift(-1));
$('#nextMonth').addEventListener('click', () => shift(1));

function periodRange(ym) {
  const [y, m] = ym.split('-').map(Number);
  return [new Date(y, m - 1, cycle()), new Date(y, m, cycle() - 1)];
}

function monthName(ym, short = false) {
  const [y, m] = ym.split('-').map(Number);
  if (cycle() !== 1) {
    const [a, b] = periodRange(ym);
    const d = (x) => x.toLocaleDateString('es', { day: 'numeric', month: 'short' }).replace('.', '');
    return short ? d(a) : `${d(a)} – ${d(b)} ${b.getFullYear()}`;
  }
  const s = new Date(y, m - 1, 1).toLocaleDateString('es', short ? { month: 'short' } : { month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function banner(text, kind = '') {
  const b = $('#banner');
  if (!text) { b.hidden = true; return; }
  b.textContent = text;
  b.className = `banner ${kind}`;
  b.hidden = false;
}

function showAlerts(alerts) {
  if (alerts && alerts.length) banner(alerts.map((a) => `${a.title}. ${a.body}`).join('  ·  '));
}

// ---------- carga ----------
async function refresh() {
  state = await window.api.state();
  if (!monthSet) { month = state.settings.currentPeriod; monthSet = true; }
  dash = await window.api.dashboard(month);
  plan = await window.api.plan();
  places = await window.api.places();
  $('#monthLabel').textContent = monthName(month);
  renderResumen();
  renderMovimientos();
  renderPresupuestos();
  renderConsejos();
  renderConfig();
  renderMoney();
  renderBalanceForm();
  renderLugares();
  const ls = state.settings.lastSync;
  if (ls && !$('#syncBtn').disabled) $('#syncText').textContent = `Última sincronización: ${new Date(ls).toLocaleString('es')}`;
}

// ---------- resumen ----------
let chartMode = 'mes';
const isSpend = (t) => t.type !== 'rechazo' && t.type !== 'ingreso' && !['Ingreso', 'No es gasto'].includes(t.category);
const shiftYm = (ym, k) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + k, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const daysIn = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); };

Chart.defaults.color = '#a39bbd';
Chart.defaults.font.family = '"Segoe UI", system-ui, sans-serif';
Chart.defaults.borderColor = 'rgba(255,255,255,.06)';

function purpleFill(ctx) {
  const { chartArea, ctx: c } = ctx.chart;
  if (!chartArea) return 'rgba(139,92,246,.3)';
  const g = c.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
  g.addColorStop(0, 'rgba(139,92,246,.55)');
  g.addColorStop(1, 'rgba(139,92,246,0)');
  return g;
}

function cumulative(ym, days) {
  const per = new Array(days).fill(0);
  for (const t of state.transactions) if (t.period === ym && isSpend(t) && t.dayIdx < days) per[t.dayIdx] += t.amount;
  let acc = 0;
  return per.map((v) => Math.round((acc += v) * 100) / 100);
}

function renderTrend() {
  let data, title;
  const tooltip = { backgroundColor: '#f5f3ff', titleColor: '#2e1065', bodyColor: '#2e1065', padding: 10, cornerRadius: 10, displayColors: false,
    callbacks: { label: (c) => `${c.dataset.label}: ${fmt(c.parsed.y)}` } };
  if (chartMode === 'mes') {
    title = cycle() === 1 ? 'Gasto acumulado del mes' : `Gasto acumulado del período (${monthName(month)})`;
    const cur = cumulative(month, dash.days);
    const prev = cumulative(shiftYm(month, -1), dash.prevDays);
    const curShown = dash.isCurrent ? cur.slice(0, dash.dayNow) : cur;
    const [start] = periodRange(month);
    const labels = Array.from({ length: Math.max(cur.length, prev.length) }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i).getDate());
    data = { labels, datasets: [
      { label: monthName(month, true), data: curShown, borderColor: '#a78bfa', backgroundColor: purpleFill, fill: true, tension: 0.35, borderWidth: 2.5,
        pointRadius: (c) => (c.dataIndex === curShown.length - 1 ? 5 : 0), pointBackgroundColor: '#ede9fe', pointBorderColor: '#a78bfa', pointBorderWidth: 2 },
      { label: monthName(shiftYm(month, -1), true), data: prev, borderColor: 'rgba(163,155,189,.45)', borderDash: [5, 5], borderWidth: 1.5, pointRadius: 0, fill: false, tension: 0.35 },
    ] };
  } else {
    title = 'Gasto de los últimos 6 meses';
    data = { labels: dash.trend.map((t) => monthName(t.month, true)), datasets: [
      { label: 'Gasto', data: dash.trend.map((t) => t.total), borderColor: '#a78bfa', backgroundColor: purpleFill, fill: true, tension: 0.35, borderWidth: 2.5,
        pointRadius: 4, pointBackgroundColor: '#ede9fe', pointBorderColor: '#a78bfa' },
    ] };
  }
  $('#chartTitle').textContent = title;
  if (charts.trend) charts.trend.destroy();
  charts.trend = new Chart($('#trendChart'), {
    type: 'line', data,
    options: {
      maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
      plugins: { legend: { display: chartMode === 'mes', position: 'top', align: 'end', labels: { boxWidth: 10, boxHeight: 2 } }, tooltip },
      scales: {
        y: { beginAtZero: true, ticks: { callback: (v) => `$${v}` }, grid: { color: 'rgba(255,255,255,.05)' }, border: { display: false } },
        x: { grid: { display: false }, border: { display: false }, ticks: { maxTicksLimit: chartMode === 'mes' ? 10 : 6 } },
      },
    },
  });
}

$('#chartMode').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-mode]');
  if (!b) return;
  chartMode = b.dataset.mode;
  $$('#chartMode button').forEach((x) => x.classList.toggle('active', x === b));
  renderTrend();
});

function sparkline(values) {
  const max = Math.max(...values, 0.01);
  const w = 90, h = 28;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - 3 - (v / max) * (h - 6)}`).join(' ');
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="#34d399" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

function renderResumen() {
  $('#emptyState').hidden = !(state.transactions.length === 0 && !state.settings.hasPassword);
  $('#heroMonth').textContent = cycle() === 1 ? `en ${monthName(month).toLowerCase()}` : `del ${monthName(month).replace(' – ', ' al ')}`;
  const b = state.settings.balance;
  $('#heroLeft').hidden = !b;
  if (b) $('#heroLeft').innerHTML = `Te quedan <strong class="${b.current < 0 ? 'up' : 'down'}">${b.current < 0 ? '-' : ''}${fmt(Math.abs(b.current))}</strong> · gastaste ${fmt(b.outflow)} desde que registraste tu dinero (${fmtDate(b.date)})`;
  $('#kTotal').textContent = fmt(dash.total);
  $('#kCount').textContent = `${dash.count} movimientos${dash.income ? ` · entraron ${fmt(dash.income)}` : ''}`;

  if (dash.prevSameDay > 0) {
    const diff = dash.total - dash.prevSameDay;
    const pct = Math.round((diff / dash.prevSameDay) * 100);
    // Gastar menos es bueno: verde cuando baja.
    $('#kVs').textContent = `${pct > 0 ? '▲' : pct < 0 ? '▼' : '•'} ${Math.abs(pct)}% (${diff >= 0 ? '+' : '-'}${fmt(Math.abs(diff))})`;
    $('#kVs').className = `pill ${pct > 0 ? 'bad' : 'good'}`;
    $('#kVsSub').textContent = cycle() === 1 ? 'contra el mes pasado a la misma fecha' : 'contra el período anterior a la misma altura';
  } else {
    $('#kVs').textContent = '—'; $('#kVs').className = 'pill';
    $('#kVsSub').textContent = 'sin datos del mes pasado';
  }
  $('#heroSave').textContent = fmt(plan ? plan.potentialSavings : 0);
  $('#heroSaveSub').textContent = plan && plan.potentialSavings ? `al mes · ${fmt(plan.potentialSavings * 12)} al año` : 'al mes según tu plan';
  $('#kProj').textContent = fmt(dash.projection);

  const totalBudget = dash.budgets.reduce((a, b) => a + b.limit, 0);
  if (totalBudget) {
    const left = totalBudget - dash.budgets.reduce((a, b) => a + b.spent, 0);
    $('#kBudget').textContent = `${left < 0 ? '-' : ''}${fmt(Math.abs(left))}`;
    $('#kBudget').className = left < 0 ? 'neg' : '';
    $('#kBudgetSub').textContent = `de ${fmt(totalBudget)} en ${dash.budgets.length} categorías`;
  } else {
    $('#kBudget').textContent = '—'; $('#kBudget').className = '';
    $('#kBudgetSub').innerHTML = '<a href="#" class="link" data-goto="presupuestos">Define tus presupuestos</a>';
  }

  renderTrend();

  // Dona
  const cats = Object.entries(dash.byCategory).sort((a, b) => b[1] - a[1]);
  $('#donutTotal').textContent = fmt(dash.total);
  $('#donutLabel').textContent = cycle() === 1 ? 'Total del mes' : 'Total del período';
  const data = {
    labels: cats.map(([c]) => c),
    datasets: [{ data: cats.map(([, v]) => v), backgroundColor: cats.map(([c]) => COLORS[c] || '#6b6585'), borderWidth: 3, borderColor: '#16122b', hoverOffset: 6 }],
  };
  if (charts.cat) { charts.cat.data = data; charts.cat.update(); } else {
    charts.cat = new Chart($('#catChart'), {
      type: 'doughnut', data,
      options: { cutout: '70%', maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => ` ${c.label}: ${fmt(c.parsed)}` } } } },
    });
  }
  $('#catLegend').innerHTML = cats.length
    ? cats.map(([c, v]) => `<li><span class="dot" style="background:${COLORS[c] || '#6b6585'}"></span><span class="name">${esc(c)}</span><span class="pct">${Math.round((v / dash.total) * 100)}%</span><span class="amt">${fmt(v)}</span></li>`).join('')
    : '<li class="muted">Sin gastos en este mes.</li>';

  // Comercios con mini gráfica de 6 meses
  const months6 = Array.from({ length: 6 }, (_, i) => shiftYm(month, i - 5));
  $('#topMerchants').innerHTML = dash.topMerchants.length
    ? dash.topMerchants.map((m) => {
      const same = state.transactions.filter((t) => isSpend(t) && t.merchant.toUpperCase().replace(/^(WOMPI|PAYPAL|SQ|DLO|DLOCAL|MP)\s*\*\s*/, '').replace(/\s+/g, ' ').trim() === m.merchant);
      const cat = same[0] ? same[0].category : 'Otros';
      const series = months6.map((ym) => same.filter((t) => t.period === ym).reduce((a, t) => a + t.amount, 0));
      const color = COLORS[cat] || '#6b6585';
      return `<li>
        <span class="avatar" style="background:${color}22;color:${color};border-color:${color}55">${esc(m.merchant.replace(/[^A-Z0-9ÁÉÍÓÚÑ]/gi, '').charAt(0) || '?')}</span>
        <span class="h-name">${esc(m.merchant)}<small>${esc(cat)}</small></span>
        ${sparkline(series)}
        <span class="h-amt">${fmt(m.total)}</span>
        <span class="pill soft">${m.count} ${m.count === 1 ? 'vez' : 'veces'}</span>
      </li>`;
    }).join('')
    : '<li class="muted">Sin gastos en este mes.</li>';

  $('#budgetMini').innerHTML = budgetBars(dash.budgets.slice(0, 5))
    || '<p class="muted">Aún no tienes presupuestos. Ve a <a href="#" class="link" data-goto="consejos">Consejos y plan</a> y aplica los sugeridos con un clic.</p>';
}

function budgetBars(list) {
  return list.map((b) => {
    const cls = b.pct >= 100 ? 'over' : b.pct >= 80 ? 'warn' : '';
    const left = b.limit - b.spent;
    return `<div class="bar-row"><div class="top"><span>${esc(b.category)}</span><span class="small ${b.pct >= 100 ? 'up' : 'muted'}">${fmt(b.spent)} de ${fmt(b.limit)} · ${left >= 0 ? `quedan ${fmt(left)}` : `te pasaste ${fmt(-left)}`}</span></div><div class="bar ${cls}"><span style="width:${Math.min(b.pct, 100)}%"></span></div></div>`;
  }).join('');
}

// ---------- movimientos ----------
function catOptions(selected, includeExcluded = true) {
  return state.categories
    .filter((c) => includeExcluded || !['Ingreso', 'No es gasto'].includes(c))
    .map((c) => `<option ${c === selected ? 'selected' : ''}>${esc(c)}</option>`).join('');
}

function renderMovimientos() {
  const f = $('#filterCat');
  const cur = f.value;
  f.innerHTML = `<option value="">Todas las categorías</option>${catOptions(cur)}`;
  f.value = cur;
  $('#manualForm [name=category]').innerHTML = catOptions('Comida y restaurantes', false);

  const q = $('#search').value.trim().toUpperCase();
  const rows = state.transactions.filter((t) => t.period === month
    && (!q || t.merchant.toUpperCase().includes(q) || (t.note || '').toUpperCase().includes(q))
    && (!f.value || t.category === f.value)
    && ($('#showRejected').checked || t.type !== 'rechazo'));

  $('#txEmpty').hidden = rows.length > 0;
  $('#txBody').innerHTML = rows.map((t) => {
    const d = new Date(t.date);
    const type = t.source === 'manual' ? '<span class="tag manual">Manual</span>' : `<span class="tag ${t.type}">${TYPE_LABEL[t.type] || t.type}</span>`;
    const del = t.source === 'manual' ? `<button class="btn ghost small" data-del="${esc(t.id)}" title="Borrar">✕</button>` : '';
    const open = openRows.has(t.id);
    const sub = [t.note ? `📝 ${t.note}` : null, t.payeeAccount ? `A cuenta *${t.payeeAccount}` : null, t.card].filter(Boolean)[0];
    const est = t.estimated ? '<span class="tag est" title="BAC no dice si fue combustible o tienda. Se estimó por el monto: montos redondos o de $15+ = gasolina.">estimado</span>' : '';
    return `<tr class="tx ${t.type === 'rechazo' ? 'rejected' : ''} ${open ? 'open' : ''}" data-row="${esc(t.id)}">
      <td>${d.toLocaleDateString('es', { day: '2-digit', month: 'short' })}<span class="sub">${d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}</span></td>
      <td><span class="caret">${open ? '▾' : '▸'}</span> ${esc(t.merchant)}${sub ? `<span class="sub">${esc(sub)}</span>` : ''}</td>
      <td>${type}</td>
      <td>${t.type === 'rechazo' ? '<span class="muted small">No cuenta</span>' : `<select data-id="${esc(t.id)}">${catOptions(t.category)}</select>${est}`}</td>
      <td class="num">${t.category === 'Ingreso' ? '+' : ''}${fmt(t.amount)}</td>
      <td>${del}</td></tr>${open ? detailRow(t) : ''}`;
  }).join('');
}

function detailRow(t) {
  const d = new Date(t.date);
  const info = {
    'Fecha y hora': d.toLocaleString('es', { dateStyle: 'full', timeStyle: 'short' }),
    'Monto': `${fmt(t.amount)} ${t.currency || ''}`,
    ...(t.details || {}),
    'Categoría': `${t.category}${t.estimated ? ' (estimada por el monto)' : ''}`,
  };
  if (t.source === 'manual') info['Qué fue'] = 'Gasto registrado a mano';
  const items = Object.entries(info).filter(([, v]) => v)
    .map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
  const hint = t.type === 'transferencia' && !t.payeeAccount
    ? '<p class="muted small">BAC no incluye la cuenta de destino en este correo. Escribe aquí a quién o para qué fue y la app lo usará en tu plan.</p>' : '';
  return `<tr class="detail"><td colspan="6">
    <dl class="facts">${items}</dl>
    ${hint}
    <div class="note-row"><input class="note" data-note="${esc(t.id)}" maxlength="300" placeholder="Agrega una nota (ej. pago de alquiler, regalo para mamá)" value="${esc(t.note || '')}">
    <button class="btn small" data-save-note="${esc(t.id)}">Guardar nota</button><span class="muted small" data-note-msg="${esc(t.id)}"></span></div>
  </td></tr>`;
}

['#search', '#filterCat', '#showRejected'].forEach((s) => $(s).addEventListener('input', renderMovimientos));

$('#txBody').addEventListener('change', async (e) => {
  const sel = e.target.closest('select[data-id]');
  if (!sel) return;
  const tx = state.transactions.find((t) => t.id === sel.dataset.id);
  const dlg = $('#catDialog');
  $('#catDialogText').textContent = `¿Cambiar a "${sel.value}" todas las compras de ${tx.merchant}, también las futuras?`;
  dlg.showModal();
  dlg.addEventListener('close', async () => {
    if (dlg.returnValue === 'cancel' || !dlg.returnValue) { sel.value = tx.category; return; }
    const r = await window.api.setCategory({ id: tx.id, category: sel.value, applyToMerchant: dlg.returnValue === 'all' });
    showAlerts(r.alerts);
    refresh();
  }, { once: true });
});

$('#txBody').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-del]');
  if (b) {
    if (confirm('¿Borrar este gasto manual?')) { await window.api.deleteManual(b.dataset.del); refresh(); }
    return;
  }
  const save = e.target.closest('[data-save-note]');
  if (save) return saveNote(save.dataset.saveNote);
  if (e.target.closest('select, input, button, .detail')) return;
  const row = e.target.closest('tr[data-row]');
  if (row) {
    const id = row.dataset.row;
    if (openRows.has(id)) openRows.delete(id); else openRows.add(id);
    renderMovimientos();
  }
});

$('#txBody').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('input[data-note]')) saveNote(e.target.dataset.note);
});

async function saveNote(id) {
  const input = $(`input[data-note="${CSS.escape(id)}"]`);
  await window.api.updateTx({ id, note: input.value });
  const tx = state.transactions.find((t) => t.id === id);
  if (tx) tx.note = input.value.trim();
  const msg = $(`[data-note-msg="${CSS.escape(id)}"]`);
  if (msg) msg.textContent = 'Guardada ✓';
  plan = await window.api.plan();
  renderConsejos();
}

$('#addManualBtn').addEventListener('click', () => {
  const form = $('#manualForm');
  form.hidden = false;
  const d = new Date();
  form.date.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  form.merchant.focus();
});
$('#cancelManual').addEventListener('click', () => { $('#manualForm').hidden = true; });
$('#manualForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const r = await window.api.addManual({ date: f.date.value, merchant: f.merchant.value, amount: f.amount.value, category: f.category.value });
  if (!r.ok) return banner(r.error, 'error');
  f.reset(); f.hidden = true;
  showAlerts(r.alerts);
  refresh();
});

// ---------- presupuestos ----------
function renderPresupuestos() {
  const form = $('#budgetForm');
  if (!form.dataset.ready || !form.contains(document.activeElement)) {
    form.innerHTML = SPEND_CATS.map((c) => `<label><span><span class="dot" style="display:inline-block;width:9px;height:9px;border-radius:3px;background:${COLORS[c]};margin-right:6px"></span>${esc(c)}</span><input type="number" min="0" step="1" placeholder="Sin límite" data-cat="${esc(c)}" value="${state.budgets[c] ?? ''}"></label>`).join('');
    form.dataset.ready = '1';
  }
  $('#budgetFull').innerHTML = budgetBars(dash.budgets) || '<p class="muted">Define al menos un límite para ver tu avance.</p>';
}

$('#budgetForm').addEventListener('submit', (e) => e.preventDefault());
$('#saveBudgets').addEventListener('click', async () => {
  const b = {};
  $$('#budgetForm input').forEach((i) => { if (i.value) b[i.dataset.cat] = Number(i.value); });
  const r = await window.api.saveBudgets(b);
  $('#budgetSaved').textContent = 'Guardado ✓';
  setTimeout(() => { $('#budgetSaved').textContent = ''; }, 2500);
  showAlerts(r.alerts);
  refresh();
});

// ---------- consejos ----------
const tipCard = (t) => `<div class="card tip ${t.level}"><div class="tip-head"><h3>${esc(t.title)}</h3>${t.saving ? `<span class="save">Ahorro posible ${fmt(t.saving)}/mes</span>` : ''}</div><p>${esc(t.text)}</p></div>`;

function renderConsejos() {
  const tips = dash.tips;
  const warn = plan.actions.filter((t) => t.level !== 'info').length;
  $('#tipsBadge').hidden = !warn;
  $('#tipsBadge').textContent = warn;

  const ms = plan.months.map((m) => monthName(m, true)).reverse().join(', ');
  $('#planBasis').textContent = plan.partial
    ? 'Aún no hay un mes completo registrado; el plan usa el mes en curso y mejorará con más datos.'
    : `Basado en tus movimientos de ${ms} (promedio mensual).`;
  $('#pAvg').textContent = fmt(plan.avgTotal);
  $('#pIncome').textContent = plan.income ? fmt(plan.income) : '—';
  $('#pIncomeSub').innerHTML = plan.incomeSource ? `según ${esc(plan.incomeSource)}` : '<a href="#" data-goto="config">Escribe tu ingreso mensual</a>';
  $('#pSave').textContent = fmt(plan.potentialSavings);
  $('#pSaveSub').textContent = plan.potentialSavings ? `${fmt(plan.potentialSavings * 12)} al año si aplicas el plan` : 'sin recortes claros por ahora';

  const { needs, wants, other } = plan.split;
  const tot = needs + wants + other || 1;
  $('#pSplit').innerHTML = `
    <div class="split-bar"><span class="needs" style="width:${(needs / tot) * 100}%"></span><span class="wants" style="width:${(wants / tot) * 100}%"></span><span class="other" style="width:${(other / tot) * 100}%"></span></div>
    <div class="split-legend"><span><i class="needs"></i>Necesidades ${fmt(needs)}</span><span><i class="wants"></i>Gustos ${fmt(wants)}</span><span><i class="other"></i>Otros (transferencias, efectivo) ${fmt(other)}</span></div>`;

  $('#planActions').innerHTML = plan.actions.length
    ? plan.actions.map(tipCard).join('')
    : '<div class="card muted">Con tus datos actuales no vemos cambios urgentes. Sigue registrando y vuelve en unas semanas.</div>';

  $('#suggestBody').innerHTML = plan.suggestedBudgets.map((b) => `<tr>
      <td><span class="dot" style="display:inline-block;width:9px;height:9px;border-radius:3px;background:${COLORS[b.category] || '#b9bec7'};margin-right:6px"></span>${esc(b.category)} <span class="muted small">· ${b.kind}</span></td>
      <td class="num">${fmt(b.avg)}</td><td class="num"><strong>${fmt(b.suggested)}</strong></td>
      <td class="num muted">${b.current ? fmt(b.current) : '—'}</td></tr>`).join('');
  $('#suggestCard').hidden = !plan.suggestedBudgets.length;

  $('#tipsList').innerHTML = tips.length
    ? tips.map(tipCard).join('')
    : '<div class="card muted">Cuando tengas movimientos este mes, aquí verás alertas del mes.</div>';
  $('#tipsMonth').textContent = monthName(month);
}

$('#applySuggested').addEventListener('click', async () => {
  if (!confirm('¿Reemplazar tus presupuestos por los sugeridos? Podrás ajustarlos después en Presupuestos.')) return;
  const b = { ...state.budgets };
  for (const s of plan.suggestedBudgets) b[s.category] = s.suggested;
  const r = await window.api.saveBudgets(b);
  $('#budgetForm').dataset.ready = '';
  showAlerts(r.alerts);
  banner('Presupuestos sugeridos aplicados. Puedes ajustarlos en Presupuestos.', 'ok');
  refresh();
});

// ---------- configuración ----------
function renderConfig() {
  const f = $('#settingsForm');
  if (f.contains(document.activeElement)) return;
  f.email.value = state.settings.email;
  f.password.placeholder = state.settings.hasPassword ? '•••• guardada (deja vacío para no cambiarla)' : 'xxxx xxxx xxxx xxxx';
  f.since.value = state.settings.since;
  f.autoSyncMinutes.value = String(state.settings.autoSyncMinutes);
  f.monthlyIncome.value = state.settings.monthlyIncome || '';
  $('#disconnectBtn').hidden = !state.settings.hasPassword;
  $('#reimportBtn').hidden = !state.settings.hasPassword;
}

$('#reimportBtn').addEventListener('click', async () => {
  if (!confirm('¿Volver a leer todos tus correos de BAC? Tus notas y las categorías que cambiaste se conservan.')) return;
  doSync({ full: true });
});

$('#settingsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  if (!f.password.value && !state.settings.hasPassword) return ($('#settingsMsg').textContent = 'Falta la contraseña de aplicación.');
  const hadPassword = state.settings.hasPassword;
  const r = await window.api.saveSettings({ email: f.email.value, password: f.password.value, since: f.since.value, autoSyncMinutes: f.autoSyncMinutes.value, monthlyIncome: f.monthlyIncome.value });
  f.password.value = '';
  if (!r.ok) return ($('#settingsMsg').textContent = r.error);
  $('#settingsMsg').textContent = 'Guardado.';
  await refresh();
  if (!hadPassword || f.dataset.dirtyGmail) doSync();
  delete f.dataset.dirtyGmail;
});

$('#disconnectBtn').addEventListener('click', async () => {
  if (!confirm('¿Quitar la contraseña de aplicación de esta computadora? Tus movimientos guardados se conservan.')) return;
  await window.api.disconnect();
  refresh();
});

// ---------- sincronización ----------
async function doSync(opts) {
  const btn = $('#syncBtn');
  btn.disabled = true;
  btn.classList.add('primary');
  const r = await window.api.sync(opts);
  btn.disabled = false;
  if (!r.ok) banner(r.error, 'error');
  else if (r.alerts && r.alerts.length) showAlerts(r.alerts);
  else if (r.added) banner(`Se importaron ${r.added} movimientos nuevos.`, 'ok');
  refresh();
}
$('#syncBtn').addEventListener('click', () => doSync());
['email', 'password', 'since'].forEach((n) => $('#settingsForm').elements[n].addEventListener('input', () => { $('#settingsForm').dataset.dirtyGmail = '1'; }));
// ---------- dinero actual ----------
const fmtDate = (iso) => new Date(iso).toLocaleDateString('es', { day: 'numeric', month: 'short' });

function renderMoney() {
  const b = state.settings.balance;
  if (!b) {
    $('#kMoney').textContent = '—';
    $('#kMoney').className = '';
    $('#kMoneySub').innerHTML = '<a href="#" class="link" data-goto-balance>Escribe cuánto tienes hoy</a>';
    return;
  }
  $('#kMoney').textContent = `${b.current < 0 ? '-' : ''}${fmt(Math.abs(b.current))}`;
  $('#kMoney').className = b.current < 0 ? 'neg' : '';
  const parts = [`desde ${fmtDate(b.date)}: ${fmt(b.amount)}`];
  if (b.inflow) parts.push(`+${fmt(b.inflow)}`);
  if (b.outflow) parts.push(`-${fmt(b.outflow)}`);
  const days = b.daysLeft !== null ? ` · te alcanza para unos ${b.daysLeft} días` : '';
  $('#kMoneySub').textContent = parts.join(' ') + days;
}

function renderBalanceForm() {
  const f = $('#balanceForm');
  const b = state.settings.balance;
  if (document.activeElement !== f.amount) f.amount.value = b ? b.amount : '';
  f.cardFromAccount.checked = b ? b.cardFromAccount : true;
  $('#cycleDay').value = String(cycle());
  $('#clearBalance').hidden = !b;
  $('#balanceMsg').textContent = b
    ? `Registrado el ${new Date(b.date).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' })}. Hoy calculamos ${fmt(b.current)} (${b.count} movimientos desde entonces).`
    : '';
}

$('#balanceForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  if (f.amount.value === '') return ($('#balanceMsg').textContent = 'Escribe cuánto tienes hoy.');
  const r = await window.api.saveBalance({ amount: f.amount.value, cardFromAccount: f.cardFromAccount.checked });
  if (!r.ok) return ($('#balanceMsg').textContent = r.error);
  banner('Guardamos tu dinero actual. Desde ahora lo ajustamos con tus movimientos.', 'ok');
  refresh();
});
$('#balanceForm').cardFromAccount.addEventListener('change', async (e) => {
  if (!state.settings.balance) return;
  await window.api.saveBalanceMode(e.target.checked);
  refresh();
});
$('#cycleDay').addEventListener('change', async (e) => {
  const r = await window.api.saveCycle(Number(e.target.value));
  monthSet = false;
  banner(r.cycleDay === 1 ? 'Listo: tu mes va del 1 al último día.' : `Listo: cada mes va del ${r.cycleDay} al ${r.cycleDay - 1} del mes siguiente.`, 'ok');
  refresh();
});
$('#clearBalance').addEventListener('click', async () => {
  if (!confirm('¿Quitar tu dinero actual? Dejaremos de mostrarlo en el Resumen.')) return;
  await window.api.saveBalance({ amount: null });
  refresh();
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('[data-goto-balance]')) return;
  e.preventDefault();
  show('config');
  $('#balanceCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
  setTimeout(() => $('#balanceForm').amount.focus(), 300);
});

// ---------- lugares y ofertas ----------
const KIND = { cashback: 'Cashback', cupon: 'Cupón', promocion: 'Promoción' };

function offerCard(o, why = '') {
  return `<div class="offer ${o.exact ? 'exact' : ''}">
    <div class="top"><span class="prov">${esc(o.proveedor)}</span><span class="kind ${o.tipo}">${KIND[o.tipo] || ''}</span></div>
    <h4>${esc(o.titulo)}</h4>
    <p>${esc(o.detalle)}</p>
    ${why ? `<span class="why">${esc(why)}</span>` : ''}
    <button class="btn small" data-link="${esc(o.url)}">Ver en la página oficial ↗</button>
  </div>`;
}

function renderLugares() {
  if (!places) return;
  const byId = Object.fromEntries(places.all.map((o) => [o.id, o]));
  $('#placesDays').textContent = places.days;
  $('#offersChecked').textContent = places.revisado ? `Ofertas revisadas el ${new Date(places.revisado + 'T12:00:00').toLocaleDateString('es', { dateStyle: 'long' })}.` : '';

  const matched = places.places.filter((p) => p.offers.length).length;
  $('#offersBadge').hidden = !matched;
  $('#offersBadge').textContent = matched;

  $('#offersForYou').innerHTML = places.forYou.length
    ? places.forYou.map((o) => offerCard(o, o.exact ? 'Compras en este lugar' : `Gastaste ${fmt(o.spent)} en ${o.categorias.join(' / ')} en ${places.days} días`)).join('')
    : '<p class="muted">Todavía no encontramos ofertas para tus categorías. Revisa las páginas de abajo.</p>';

  const q = ($('#placeSearch').value || '').trim().toUpperCase();
  const list = places.places.filter((p) => !q || p.merchant.includes(q));
  $('#placesList').innerHTML = list.length
    ? list.map((p) => {
      const color = COLORS[p.category] || '#6b6585';
      const chips = p.offers.length
        ? p.offers.map((id) => byId[id]).filter(Boolean).map((o) => `<button class="chip" data-link="${esc(o.url)}" title="${esc(o.detalle)}">${KIND[o.tipo]}: ${esc(o.titulo)}</button>`).join('')
        : '<span class="chip none">Sin ofertas conocidas</span>';
      return `<li>
        <span class="avatar" style="background:${color}22;color:${color};border-color:${color}55">${esc(p.merchant.replace(/[^A-Z0-9ÁÉÍÓÚÑ]/gi, '').charAt(0) || '?')}</span>
        <span class="h-name">${esc(p.merchant)}<small>${esc(p.category)}</small></span>
        <span class="meta"><strong>${fmt(p.total)}</strong>${p.visits} ${p.visits === 1 ? 'vez' : 'veces'}</span>
        <span class="meta"><strong>${fmtDate(p.last)}</strong>última vez</span>
        <span class="chips">${chips}</span>
      </li>`;
    }).join('')
    : `<li class="muted">${q ? 'Ningún lugar coincide.' : 'Sin compras en los últimos días.'}</li>`;

  $('#offersGeneral').innerHTML = places.general.map((o) => offerCard(o)).join('');
}
$('#placeSearch').addEventListener('input', renderLugares);

window.api.onSyncStatus((s) => {
  $('#syncText').textContent = s.text;
  $('#syncBtn').disabled = s.running;
  $('#syncBtn').textContent = s.running ? 'Sincronizando…' : 'Sincronizar Gmail';
});
window.api.onDataChanged(refresh);
window.api.onUpdateStatus((s) => { $("#updateText").hidden = !s; $("#updateText").textContent = s; });

show('resumen');
refresh();
