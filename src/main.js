const { app, BrowserWindow, ipcMain, Notification, safeStorage, shell, net } = require('electron');
const path = require('path');
const crypto = require('crypto');
const { Store } = require('./store');
const { fetchBacMovements } = require('./gmail');
const { CATEGORIES, RENAMED, classify, merchantKey } = require('./categorize');
const { mergeLocalTransfers, PARSER_VERSION } = require('./parser');
const { dashboard, budgetStatus, improvementPlan } = require('./insights');
const { setupUpdates } = require('./updater');
const { balanceStatus } = require('./money');
const { setCycleDay, getCycleDay, currentPeriod, periodOf, dayIndex } = require('./period');
const { Offers, placesWithOffers, isAllowedUrl } = require('./offers');

let win;
let store;
let offers;
let syncing = false;
let timer = null;

const pad = (n) => String(n).padStart(2, '0');
const thisMonth = () => currentPeriod();

function sixMonthsAgo() {
  const d = new Date();
  d.setMonth(d.getMonth() - 6, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
}

function getPassword() {
  const enc = store.data.settings.passwordEnc;
  if (!enc) return '';
  try {
    return safeStorage.decryptString(Buffer.from(enc, 'base64'));
  } catch {
    return '';
  }
}

function recategorize() {
  for (const t of store.data.transactions) {
    if (t.manualCategory) { t.category = RENAMED[t.category] || t.category; t.estimated = false; continue; }
    const c = classify(t, store.data.merchantCategories);
    t.category = c.category;
    t.estimated = c.estimated;
  }
}

// Migra datos de la versión 1 (categoría "Transporte y gasolina").
function migrate() {
  const d = store.data;
  for (const [oldName, newName] of Object.entries(RENAMED)) {
    if (d.budgets[oldName] !== undefined) {
      d.budgets[newName] = (d.budgets[newName] || 0) + d.budgets[oldName];
      delete d.budgets[oldName];
    }
    for (const k of Object.keys(d.merchantCategories)) {
      if (d.merchantCategories[k] === oldName) d.merchantCategories[k] = newName;
    }
  }
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

// Avisa cuando un presupuesto llega al 80% y al 100% (una vez por mes).
function checkBudgets() {
  const month = thisMonth();
  const fired = [];
  for (const b of budgetStatus(store.data.transactions, store.data.budgets, month)) {
    for (const level of [100, 80]) {
      const key = `${month}|${b.category}|${level}`;
      if (b.pct >= level && !store.data.alertsSent[key]) {
        store.data.alertsSent[key] = true;
        if (level === 100) store.data.alertsSent[`${month}|${b.category}|80`] = true;
        const title = level === 100 ? `Te pasaste del presupuesto de ${b.category}` : `Vas en ${b.pct}% de ${b.category}`;
        const body = `Llevas $${b.spent.toFixed(2)} de $${b.limit.toFixed(2)} este mes.`;
        if (Notification.isSupported()) new Notification({ title, body }).show();
        fired.push({ title, body });
        break;
      }
    }
  }
  if (fired.length) store.save();
  return fired;
}

async function sync(opts = {}) {
  if (syncing) return { ok: false, error: 'Ya se está sincronizando.' };
  const { email, since } = store.data.settings;
  const password = getPassword();
  if (!email || !password) return { ok: false, error: 'Primero conecta tu Gmail en Configuración.' };

  syncing = true;
  const d = store.data;
  // Si el lector mejoró, vuelve a leer todos los correos (conserva notas y categorías tuyas).
  const full = (d.settings.parserVersion || 1) < PARSER_VERSION || opts.full;
  send('sync-status', { running: true, text: full ? 'Actualizando todos tus movimientos…' : 'Conectando con Gmail…' });
  try {
    const known = full ? new Set() : new Set([
      ...d.transactions.flatMap((t) => [t.id, ...(t.linkedIds || [])]),
      ...d.ignoredIds,
    ]);
    const { found, ignoredIds } = await fetchBacMovements({
      email,
      password,
      since: new Date(`${since || sixMonthsAgo()}T00:00:00`),
      knownIds: known,
      onProgress: (text) => send('sync-status', { running: true, text }),
    });

    // Nombre del titular (para saber si una transferencia local es para ti o de ti).
    if (!d.settings.holderName) {
      const h = found.find((t) => t.holder);
      if (h) d.settings.holderName = h.holder;
    }

    const before = new Set(d.transactions.map((t) => t.id));
    let base = d.transactions;
    if (full) {
      const old = new Map(d.transactions.map((t) => [t.id, t]));
      const keepUser = (t) => {
        const o = old.get(t.id);
        if (o) {
          if (o.note) t.note = o.note;
          if (o.manualCategory) { t.manualCategory = true; t.category = o.category; }
        }
        return t;
      };
      base = d.transactions.filter((t) => t.source === 'manual');
      found.forEach(keepUser);
      d.ignoredIds = [];
    }
    d.transactions = mergeLocalTransfers([...base, ...found], d.settings.holderName);
    d.ignoredIds.push(...ignoredIds);
    d.settings.parserVersion = PARSER_VERSION;
    recategorize();
    d.settings.lastSync = new Date().toISOString();
    store.save();
    const added = d.transactions.filter((t) => !before.has(t.id)).length;
    const alerts = checkBudgets();
    const text = added ? `Listo: ${added} movimientos nuevos.` : 'Listo: no hay movimientos nuevos.';
    send('sync-status', { running: false, text });
    return { ok: true, added, alerts };
  } catch (err) {
    let msg = err.message || String(err);
    if (err.authenticationFailed || /AUTHENTICATIONFAILED|Invalid credentials/i.test(msg)) {
      msg = 'Gmail rechazó el acceso. Revisa tu correo y la contraseña de aplicación.';
    } else if (/ENOTFOUND|ETIMEDOUT|ECONNREFUSED/.test(msg)) {
      msg = 'No hay conexión con Gmail. Revisa tu internet.';
    }
    send('sync-status', { running: false, text: msg, error: true });
    return { ok: false, error: msg };
  } finally {
    syncing = false;
  }
}

function scheduleAutoSync() {
  clearInterval(timer);
  const min = Number(store.data.settings.autoSyncMinutes) || 0;
  if (min > 0) timer = setInterval(() => sync().then(() => send('data-changed')), min * 60 * 1000);
}

function publicState() {
  const s = store.data.settings;
  return {
    categories: CATEGORIES,
    settings: {
      email: s.email,
      hasPassword: Boolean(s.passwordEnc),
      since: s.since || sixMonthsAgo(),
      autoSyncMinutes: s.autoSyncMinutes,
      lastSync: s.lastSync,
      monthlyIncome: s.monthlyIncome || 0,
      cycleDay: getCycleDay(),
      currentPeriod: currentPeriod(),
      balance: balanceStatus(store.data.transactions, s.balance),
      needsFullUpdate: Boolean(s.passwordEnc) && (s.parserVersion || 1) < PARSER_VERSION,
    },
    budgets: store.data.budgets,
    transactions: [...store.data.transactions].sort((a, b) => b.date.localeCompare(a.date)).map((t) => ({ ...t, period: periodOf(t.date), dayIdx: dayIndex(t.date) })),
  };
}

function registerIpc() {
  ipcMain.handle('state', () => publicState());
  ipcMain.handle('dashboard', (_e, month) => dashboard(store.data.transactions, store.data.budgets, month || thisMonth()));
  ipcMain.handle('sync', (_e, opts) => sync(opts || {}));
  ipcMain.handle('plan', () => improvementPlan(store.data.transactions, store.data.budgets, store.data.settings.monthlyIncome || 0));

  ipcMain.handle('places', () => placesWithOffers(store.data.transactions, offers.doc));
  ipcMain.handle('save-balance', (_e, { amount, cardFromAccount }) => {
    const s = store.data.settings;
    if (amount === null || amount === '') {
      delete s.balance;
    } else {
      const n = Math.round(Number(amount) * 100) / 100;
      if (!Number.isFinite(n) || n < 0 || n > 10000000) return { ok: false, error: 'Escribe un monto válido.' };
      const d = new Date();
      const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
      s.balance = { amount: n, date, cardFromAccount: cardFromAccount !== false };
    }
    store.save();
    return { ok: true };
  });
  ipcMain.handle('save-cycle', (_e, day) => {
    store.data.settings.cycleDay = setCycleDay(day);
    store.save();
    return { ok: true, cycleDay: getCycleDay() };
  });
  ipcMain.handle('save-balance-mode', (_e, cardFromAccount) => {
    const b = store.data.settings.balance;
    if (b) { b.cardFromAccount = Boolean(cardFromAccount); store.save(); }
    return { ok: true };
  });

  ipcMain.handle('update-tx', (_e, { id, note }) => {
    const tx = store.data.transactions.find((t) => t.id === id);
    if (!tx) return { ok: false };
    tx.note = String(note || '').trim().slice(0, 300);
    store.save();
    return { ok: true };
  });

  ipcMain.handle('save-settings', (_e, { email, password, since, autoSyncMinutes, monthlyIncome }) => {
    const s = store.data.settings;
    if (typeof email === 'string') s.email = email.trim();
    if (password) {
      if (!safeStorage.isEncryptionAvailable()) return { ok: false, error: 'Windows no permite cifrar la contraseña en este equipo.' };
      s.passwordEnc = safeStorage.encryptString(password.replace(/\s+/g, '')).toString('base64');
    }
    if (since) s.since = since;
    if (autoSyncMinutes !== undefined) s.autoSyncMinutes = Number(autoSyncMinutes) || 0;
    if (monthlyIncome !== undefined) s.monthlyIncome = Math.max(0, Number(monthlyIncome) || 0);
    store.save();
    scheduleAutoSync();
    return { ok: true };
  });

  ipcMain.handle('disconnect', () => {
    store.data.settings.passwordEnc = '';
    store.save();
    return { ok: true };
  });

  ipcMain.handle('set-category', (_e, { id, category, applyToMerchant }) => {
    const tx = store.data.transactions.find((t) => t.id === id);
    if (!tx) return { ok: false };
    if (applyToMerchant) {
      store.data.merchantCategories[merchantKey(tx.merchant)] = category;
      for (const t of store.data.transactions) {
        if (merchantKey(t.merchant) === merchantKey(tx.merchant)) delete t.manualCategory;
      }
      recategorize();
    } else {
      tx.category = category;
      tx.manualCategory = true;
    }
    store.save();
    return { ok: true, alerts: checkBudgets() };
  });

  ipcMain.handle('add-manual', (_e, { date, merchant, amount, category }) => {
    const value = Number(amount);
    if (!merchant || !(value > 0) || !date) return { ok: false, error: 'Completa fecha, descripción y monto.' };
    store.data.transactions.push({
      id: `manual-${crypto.randomUUID()}`,
      type: 'compra', status: 'Aprobada', source: 'manual',
      merchant: merchant.trim(), amount: Math.round(value * 100) / 100, currency: 'USD',
      date: `${date}T12:00:00`, card: 'Efectivo / manual', category, manualCategory: true,
    });
    store.save();
    return { ok: true, alerts: checkBudgets() };
  });

  ipcMain.handle('delete-manual', (_e, id) => {
    store.data.transactions = store.data.transactions.filter((t) => !(t.id === id && t.source === 'manual'));
    store.save();
    return { ok: true };
  });

  ipcMain.handle('save-budgets', (_e, budgets) => {
    const clean = {};
    for (const [k, v] of Object.entries(budgets)) if (Number(v) > 0) clean[k] = Math.round(Number(v) * 100) / 100;
    store.data.budgets = clean;
    store.save();
    return { ok: true, alerts: checkBudgets() };
  });

  ipcMain.handle('open-external', (_e, url) => {
    if (/^https:\/\/(myaccount\.google\.com|support\.google\.com)\//.test(url) || isAllowedUrl(url)) shell.openExternal(url);
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: 'Mis Gastos',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    backgroundColor: '#0c0a1a',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

// Misma carpeta de datos instalada o no (%APPDATA%\mis-gastos) y mismo id que el instalador,
// para que funcionen las notificaciones de Windows.
if (!process.env.MIS_GASTOS_KEEP_USERDATA) app.setPath('userData', path.join(app.getPath('appData'), 'mis-gastos'));
app.setAppUserModelId('com.misgastos.app');
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(() => {
  store = new Store(app.getPath('userData'));
  migrate();
  setCycleDay(store.data.settings.cycleDay || 1);
  offers = new Offers(app.getPath('userData'));
  recategorize();
  registerIpc();
  createWindow();
  scheduleAutoSync();
  setupUpdates(() => win, (text) => send('update-status', text));
  offers.refresh((u, o) => net.fetch(u, o)).then((changed) => { if (changed) send('data-changed'); });
  win.webContents.once('did-finish-load', () => {
    checkBudgets();
    if (getPassword()) sync().then(() => send('data-changed'));
  });
});

app.on('window-all-closed', () => app.quit());
