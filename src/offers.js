// Ofertas revisadas a mano desde páginas oficiales. La app trae una copia y,
// si hay internet, descarga la lista más reciente del repositorio (sin esperar
// a una nueva versión de la app).
const fs = require('fs');
const path = require('path');
const { merchantKey } = require('./categorize');

const REMOTE_URL = 'https://raw.githubusercontent.com/jaramos2114-art/mis-gastos/main/data/ofertas.json';
const ALLOWED_HOSTS = ['www.baccredomatic.com', 'baccredomatic.com', 'n1co.com', 'www.n1co.com', 'n1cocupones.com', 'www.n1cocupones.com', 'www.bancocuscatlan.com', 'bancocuscatlan.com'];
const TYPES = ['cashback', 'cupon', 'promocion'];

const isAllowedUrl = (u) => {
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && ALLOWED_HOSTS.includes(url.hostname);
  } catch {
    return false;
  }
};

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').map((x) => x.slice(0, 80)).slice(0, 30) : []);

// Acepta solo lo que esperamos: un archivo dañado o raro no rompe la app.
function validate(doc) {
  if (!doc || !Array.isArray(doc.ofertas) || !/^\d{4}-\d{2}-\d{2}$/.test(doc.revisado || '')) return null;
  const ofertas = doc.ofertas
    .filter((o) => o && typeof o.id === 'string' && isAllowedUrl(o.url) && TYPES.includes(o.tipo))
    .slice(0, 200)
    .map((o) => ({
      id: str(o.id, 80),
      proveedor: str(o.proveedor, 60),
      tipo: o.tipo,
      titulo: str(o.titulo, 140),
      detalle: str(o.detalle, 500),
      categorias: list(o.categorias),
      comercios: list(o.comercios).map((c) => c.toUpperCase()),
      url: o.url,
    }));
  return ofertas.length ? { revisado: doc.revisado, ofertas } : null;
}

function readJson(file) {
  try {
    return validate(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    return null;
  }
}

class Offers {
  constructor(userDataDir) {
    this.cacheFile = path.join(userDataDir, 'ofertas.json');
    const bundled = readJson(path.join(__dirname, '..', 'data', 'ofertas.json'));
    const cached = readJson(this.cacheFile);
    this.doc = [bundled, cached].filter(Boolean).sort((a, b) => b.revisado.localeCompare(a.revisado))[0] || { revisado: '', ofertas: [] };
  }

  async refresh(fetchFn) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 10000);
      const res = await fetchFn(REMOTE_URL, { signal: ctrl.signal, cache: 'no-store' });
      clearTimeout(t);
      if (!res.ok) return false;
      const doc = validate(await res.json());
      if (!doc || doc.revisado < this.doc.revisado) return false;
      const changed = JSON.stringify(doc) !== JSON.stringify(this.doc);
      this.doc = doc;
      fs.writeFileSync(this.cacheFile, JSON.stringify(doc));
      return changed;
    } catch {
      return false;
    }
  }
}

const SPEND_TYPES = new Set(['compra']);

// Lugares donde compraste en los últimos `days` días, con las ofertas que les aplican.
function placesWithOffers(txs, doc, today = new Date(), days = 60) {
  const from = new Date(today);
  from.setDate(from.getDate() - days);
  const pad = (n) => String(n).padStart(2, '0');
  const fromIso = `${from.getFullYear()}-${pad(from.getMonth() + 1)}-${pad(from.getDate())}`;

  const places = new Map();
  for (const t of txs) {
    if (!SPEND_TYPES.has(t.type) || t.date < fromIso || ['Ingreso', 'No es gasto'].includes(t.category)) continue;
    const key = merchantKey(t.merchant);
    const p = places.get(key) || { merchant: key, category: t.category, visits: 0, total: 0, last: '' };
    p.visits++;
    p.total += t.amount;
    if (t.date > p.last) { p.last = t.date; p.category = t.category; }
    places.set(key, p);
  }

  const specific = doc.ofertas.filter((o) => o.categorias.length || o.comercios.length);
  const general = doc.ofertas.filter((o) => !o.categorias.length && !o.comercios.length);
  const byCategory = {};

  const result = [...places.values()].map((p) => {
    p.total = Math.round(p.total * 100) / 100;
    byCategory[p.category] = (byCategory[p.category] || 0) + p.total;
    const exact = specific.filter((o) => o.comercios.some((c) => p.merchant.includes(c)));
    return { ...p, offers: exact.map((o) => o.id) };
  }).sort((a, b) => b.last.localeCompare(a.last));

  // Ofertas de las categorías en que más gastas, de mayor a menor gasto.
  const forYou = specific
    .map((o) => ({
      ...o,
      exact: result.some((p) => p.offers.includes(o.id)),
      spent: Math.round(o.categorias.reduce((a, c) => a + (byCategory[c] || 0), 0) * 100) / 100,
    }))
    .filter((o) => o.exact || o.spent > 0)
    .sort((a, b) => (b.exact - a.exact) || (b.spent - a.spent));

  return { revisado: doc.revisado, days, places: result, forYou, general, all: doc.ofertas };
}

module.exports = { Offers, placesWithOffers, validate, isAllowedUrl, REMOTE_URL };
