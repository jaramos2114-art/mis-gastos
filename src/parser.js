// Lee las alertas de BAC Credomatic (El Salvador) y devuelve un movimiento.
// Funciona con el HTML del correo o con su versión de texto.

// Sube este número cuando el lector aprenda algo nuevo: la app vuelve a leer todos los correos.
const PARSER_VERSION = 2;

const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', copy: '©', deg: '°', ordm: 'º' };

function htmlToText(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|td|th|tr|div|li|h\d|table|center)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&([a-zA-Z]+);/g, (m, n) => ENTITIES[n] ?? m);
}

// Convierte el cuerpo en líneas limpias (sin vacíos, sin tablas de texto).
function toLines(body) {
  const text = /<html|<table|<td/i.test(body) ? htmlToText(body) : body;
  return text
    .split(/[\r\n|\t]+/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l && !/^-+$/.test(l));
}

function num(s) {
  return Number(String(s).replace(/,/g, ''));
}

const AMOUNT_RE = /^(?:([A-Z]{3})\s*)?([\d,]+(?:\.\d+)?)(?:\s*([A-Z]{3}))?$/;
// BAC a veces escribe la hora sin ceros: "16:7:43".
const TIME = '(\\d{1,2}):(\\d{1,2})(?::(\\d{1,2}))?';

function isoLocal(y, mo, d, h = 0, mi = 0, s = 0) {
  const p = (n) => String(Number(n)).padStart(2, '0');
  return `${y}-${p(mo)}-${p(d)}T${p(h)}:${p(mi)}:${p(s)}`;
}

const titleCase = (s) => s.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());

function holderOf(flat) {
  const m = flat.match(/(?:Estimado\/a:|Hola)\s+([A-ZÁÉÍÓÚÑ ]{5,}?)\s*,?\s+(?:Se acaba|Ha hecho|Ha recibido|,)/);
  return m ? m[1].trim() : null;
}

// --- Alerta PRF (compra aprobada) y Alerta Rechazo (compra denegada) ---
function parseCardAlert(lines, flat) {
  const card = flat.match(/tarjeta\s+(\w+)\s+terminada en\s+(\d{4})/i);
  const iCom = lines.findIndex((l) => /^Comercio$/i.test(l));
  const iFecha = lines.findIndex((l) => /^Fecha y hora$/i.test(l));
  if (iCom < 0 || iFecha < 0) return null;

  let merchant = null, amount = null, currency = 'USD';
  for (const l of lines.slice(iCom + 1, iFecha)) {
    if (/^Monto$/i.test(l)) continue;
    const m = l.match(AMOUNT_RE);
    if (m && amount === null) {
      amount = num(m[2]);
      currency = m[1] || m[3] || 'USD';
    } else if (!merchant) {
      merchant = l;
    }
  }
  const d = flat.match(new RegExp(`(\\d{4})\\/(\\d{1,2})\\/(\\d{1,2})-${TIME}`));
  if (amount === null || !merchant || !d) return null;

  const iTipo = lines.findIndex((l) => /^Tipo de (la )?compra$/i.test(l));
  let purchaseType = null;
  if (iTipo >= 0) {
    purchaseType = lines.slice(iTipo + 1, iTipo + 4).find((l) => !/^(Estado|Aprobada|Denegada)$/i.test(l)) || null;
  }

  const denied = /denegar|Denegada|Rechazo/i.test(flat);
  const cardTxt = card ? `${card[1].toUpperCase()} terminada en ${card[2]}` : null;
  return {
    type: denied ? 'rechazo' : 'compra',
    status: denied ? 'Denegada' : 'Aprobada',
    merchant,
    amount,
    currency,
    date: isoLocal(d[1], d[2], d[3], d[4], d[5], d[6] || 0),
    card: card ? `${card[1].toUpperCase()} ${card[2]}` : null,
    reason: denied ? 'Fondos insuficientes' : null,
    holder: holderOf(flat),
    details: {
      'Qué fue': denied ? 'Compra rechazada por fondos insuficientes' : 'Compra con tarjeta',
      'Comercio': merchant,
      'Tarjeta': cardTxt,
      'Tipo de compra': purchaseType,
      'Estado': denied ? 'Denegada' : 'Aprobada',
    },
  };
}

// --- Notificación Movimiento Monetario (transferencias enviadas) ---
function parseTransfer(lines, flat) {
  const amt = flat.match(/monto de\s+([\d,]+(?:\.\d+)?)\s*([A-Z]{3})?/i)
    || flat.match(/transferencia por\s+([A-Z]{3})\s*([\d,]+(?:\.\d+)?)/i);
  if (!amt) return null;
  const [amount, currency] = /^\d/.test(amt[1]) ? [num(amt[1]), amt[2] || 'USD'] : [num(amt[2]), amt[1]];
  const d = flat.match(new RegExp(`Fecha\\s+(\\d{1,2})\\/(\\d{1,2})\\/(\\d{4}) a las ${TIME}`, 'i'));
  if (!d) return null;
  const acct = flat.match(/número\s+\*+(\d{3,4})/i);
  const deposit = /Ha recibido un depósito|depósito en cajero/i.test(flat);
  const received = deposit || /Ha recibido una transferencia/i.test(flat);
  const dest = flat.match(/Enviada a\s+(.+?)\s+(?:Fecha|Monto)/i);

  let merchant = 'Transferencia enviada';
  if (deposit) merchant = 'Depósito en cajero automático';
  else if (received) merchant = 'Transferencia recibida';
  else if (dest) merchant = `Transferencia a ${titleCase(dest[1])}`;

  return {
    type: received ? 'ingreso' : 'transferencia',
    status: 'Aprobada',
    merchant,
    amount,
    currency: currency.toUpperCase(),
    date: isoLocal(d[3], d[2], d[1], d[4], d[5], d[6] || 0),
    card: acct ? `Cuenta *${acct[1]}` : null,
    reason: null,
    holder: holderOf(flat),
    details: {
      'Qué fue': deposit ? 'Depósito en cajero a tu cuenta' : received ? 'Transferencia recibida' : 'Transferencia enviada desde tu cuenta',
      [received ? 'Cuenta que recibió' : 'Cuenta de origen']: acct ? `*${acct[1]}` : null,
      'Destino': received ? null : dest ? titleCase(dest[1]) : 'BAC no indica el destino en este correo',
    },
  };
}

// --- Notificación de Transferencia Local (trae destinatario y su cuenta) ---
function parseLocalTransfer(lines, flat) {
  const payee = flat.match(/Estimado\(a\)\s+(.+?)\s*:\s*BAC/i);
  const payer = flat.match(/comunica que\s+(.+?)\s+realizó una transferencia/i);
  const acct = flat.match(/cuenta\s+N\S*\s*\*+(\d{3,4})/i);
  const d = flat.match(new RegExp(`el día\\s+(\\d{1,2})-(\\d{1,2})-(\\d{4})\\s+a las\\s+${TIME}`, 'i'));
  const amt = flat.match(/monto de\s+([\d,]+(?:\.\d+)?)\s*([A-Z]{3})?/i);
  if (!payee || !d || !amt) return null;
  const concept = flat.match(/por concepto de:\s*(.*?)\s*(?:El número de referencia|Muchas Gracias)/i);
  const ref = flat.match(/número de referencia es\s+(\d+)/i);
  return {
    type: 'transferencia_local',
    status: 'Aprobada',
    payee: payee[1].trim(),
    payer: payer ? payer[1].trim() : null,
    payeeAccount: acct ? acct[1] : null,
    amount: num(amt[1]),
    currency: (amt[2] || 'USD').toUpperCase(),
    date: isoLocal(d[3], d[2], d[1], d[4], d[5], d[6] || 0),
    concept: concept && concept[1] ? concept[1] : null,
    reference: ref ? ref[1] : null,
  };
}

// --- Retiro sin tarjeta retirado ---
function parseCashless(lines, flat) {
  const amt = flat.match(/Monto:\s*([\d,]+(?:\.\d+)?)\s*([A-Z]{3})/i);
  const d = flat.match(new RegExp(`se retiró el dinero:\\s*(\\d{1,2})\\/(\\d{1,2})\\/(\\d{4})\\s+${TIME}`, 'i'));
  if (!amt || !d) return null;
  const place = flat.match(/Lugar donde se retiró el dinero:\s*(.+?)\s+Muchas gracias/i);
  return {
    type: 'retiro',
    status: 'Aprobada',
    merchant: place ? `Retiro sin tarjeta – ${place[1].trim()}` : 'Retiro sin tarjeta',
    amount: num(amt[1]),
    currency: amt[2].toUpperCase(),
    date: isoLocal(d[3], d[2], d[1], d[4], d[5], d[6] || 0),
    card: null,
    reason: null,
    holder: null,
    details: {
      'Qué fue': 'Retiro de efectivo sin tarjeta',
      'Lugar': place ? place[1].trim() : null,
    },
  };
}

/**
 * @param {{subject?: string, body: string}} email
 * @returns movimiento o null si el correo no es un movimiento
 */
function parseBacEmail({ subject = '', body }) {
  if (!body) return null;
  const lines = toLines(body);
  const flat = lines.join(' ');

  if (/Creación de retiro|Contraseña|Bloqueo|Código de seguridad|Cambio de contraseña/i.test(subject)) return null;
  if (/Retiro sin tarjeta retirado/i.test(subject) || /Retiro sin tarjeta exitoso/i.test(flat)) return parseCashless(lines, flat);
  if (/Transferencia Local/i.test(flat) || /^Notificación de Transferencia$/i.test(subject.trim())) return parseLocalTransfer(lines, flat);
  if (/Movimiento Monetario|Depósito/i.test(subject) || /transferencia por|depósito por/i.test(flat)) {
    const t = parseTransfer(lines, flat);
    if (t) return t;
  }
  if (/terminada en/i.test(flat)) return parseCardAlert(lines, flat);
  return null;
}

/**
 * Une cada "Transferencia Local" con su "Movimiento Monetario" (mismo monto, ±3 min),
 * para que la transferencia aparezca una sola vez y con su destino.
 * Si el destinatario es el titular, se registra como dinero recibido.
 */
function mergeLocalTransfers(txs, holderName) {
  const near = (a, b) => a.amount === b.amount && Math.abs(new Date(a.date) - new Date(b.date)) <= 3 * 60 * 1000;
  const locals = txs.filter((t) => t.type === 'transferencia_local');
  let rest = txs.filter((t) => t.type !== 'transferencia_local');
  const holder = (holderName || '').toUpperCase();

  // Caso inverso: la transferencia local ya estaba guardada sola y ahora llega su "Movimiento Monetario".
  const standalone = rest.filter((t) => t.fromLocal);
  rest = rest.filter((t) => {
    if (t.fromLocal || t.payeeAccount || (t.type !== 'transferencia' && t.type !== 'ingreso')) return true;
    const owner = standalone.find((s) => near(s, t));
    if (!owner) return true;
    owner.linkedIds = [...new Set([...(owner.linkedIds || []), t.id])];
    owner.card = owner.card || t.card;
    owner.details = { ...t.details, ...owner.details };
    return false;
  });

  for (const l of locals) {
    const toMe = holder && l.payee.toUpperCase() === holder;
    const match = rest.find((t) => (t.type === 'transferencia' || t.type === 'ingreso') && !t.payeeAccount && near(t, l));
    const extra = {
      payeeAccount: l.payeeAccount,
      merchant: toMe ? `Transferencia de ${titleCase(l.payer || 'otra cuenta')}` : `Transferencia a ${titleCase(l.payee)}`,
    };
    const details = {
      'Qué fue': toMe ? 'Transferencia recibida' : 'Transferencia a otra persona',
      [toMe ? 'Enviada por' : 'Destinatario']: titleCase(toMe ? l.payer || '' : l.payee),
      'Cuenta de destino': l.payeeAccount ? `*${l.payeeAccount}` : null,
      'Concepto': l.concept,
      'Referencia': l.reference,
    };
    if (match) {
      Object.assign(match, extra, { type: toMe ? 'ingreso' : match.type });
      match.details = { ...match.details, ...details };
      match.linkedIds = [...(match.linkedIds || []), l.id];
    } else {
      rest.push({ ...l, ...extra, type: toMe ? 'ingreso' : 'transferencia', card: null, reason: null, details, fromLocal: true });
    }
  }
  return rest;
}

module.exports = { parseBacEmail, mergeLocalTransfers, toLines, htmlToText, PARSER_VERSION };
