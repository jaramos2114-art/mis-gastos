// Categorías y reglas automáticas. El usuario puede corregir cualquier
// comercio y la app recuerda su elección (merchantCategories).

const CATEGORIES = [
  'Comida y restaurantes',
  'Supermercado',
  'Gasolina',
  'Tiendas de conveniencia',
  'Transporte (Uber, parqueo)',
  'Compras en línea',
  'Suscripciones y apps',
  'Servicios (luz, agua, tel.)',
  'Salud',
  'Entretenimiento',
  'Efectivo',
  'Transferencias',
  'Otros',
  'Ingreso',
  'No es gasto',
];

// Categorías que no cuentan como gasto.
const EXCLUDED = new Set(['Ingreso', 'No es gasto']);

// Necesidades y gustos (para el plan de mejora).
const NEEDS = new Set(['Supermercado', 'Gasolina', 'Transporte (Uber, parqueo)', 'Servicios (luz, agua, tel.)', 'Salud']);
const WANTS = new Set(['Comida y restaurantes', 'Tiendas de conveniencia', 'Compras en línea', 'Suscripciones y apps', 'Entretenimiento']);

// Nombres viejos → nuevos (versión 1 tenía "Transporte y gasolina").
const RENAMED = { 'Transporte y gasolina': 'Gasolina' };

const GAS_STATIONS = ['TEXACO', 'PUMA', 'SHELL', 'ESSO', 'GASOLINERA', 'ESTACION', 'ESTACIÓN', ' UNO ', 'ALBA ', 'GAS STATION', 'SERVICENTRO'];
const CONVENIENCE = ['TIENDA', 'STAR MART', 'STARMART', ' MART', 'ON THE RUN', '7-ELEVEN', '7 ELEVEN', 'CIRCLE K', 'SUPER 7', ' SHOP', 'SELECT ', 'MINIMARKET', 'MINI MARKET', 'MINISUPER', 'CONVENIENCIA', 'OXXO'];

const RULES = [
  ['Tiendas de conveniencia', CONVENIENCE],
  ['Transporte (Uber, parqueo)', ['UBER', 'INDRIVER', 'DIDI', 'PARQUEO', 'PARKING', 'PEAJE', 'TAXI', 'BUS ', 'AUTOLOTE', 'TALLER', 'LLANTA', 'REPUESTO']],
  ['Comida y restaurantes', ['POPEYES', 'MCDONALD', 'PIZZA', 'BURGER', 'CAMPERO', 'WENDY', 'SUBWAY', 'KFC', 'STARBUCKS', 'JUAN VALDEZ', 'CAFE', 'COFFEE', 'RESTAUR', 'PUPUS', 'TACO', 'DOMINO', 'CAESARS', 'BIGGEST', 'DONUT', 'PAPA JOHN', 'CHURCH', 'HUGO', 'PEDIDOSYA', 'MARISCO', 'SUSHI', 'POLLO', 'TORTAS', 'PANADERIA', 'PASTELERIA']],
  ['Supermercado', ['SELECTOS', 'WALMART', 'DESPENSA', 'PRICESMART', 'LA COLONIA', 'SUPERMERCADO', 'SUPER ', 'DOLLARCITY']],
  ['Compras en línea', ['TEMU', 'AMAZON', 'AMZN', 'SHEIN', 'ALIEXPRESS', 'EBAY', 'MERCADOLIBRE']],
  ['Suscripciones y apps', ['NETFLIX', 'SPOTIFY', 'DISNEY', 'HBO', 'YOUTUBE', 'GOOGLE', 'APPLE', 'ICLOUD', 'ELEVEN', 'OPENAI', 'CHATGPT', 'ANTHROPIC', 'CLAUDE', 'CANVA', 'MICROSOFT', 'ADOBE', 'PRIME VIDEO', 'PLAYSTATION', 'XBOX', 'PATREON', 'STRIPE']],
  ['Servicios (luz, agua, tel.)', ['CLARO', 'TIGO', 'DIGICEL', 'MOVISTAR', 'CAESS', 'DELSUR', ' AES ', ' ANDA ', ' EEO ', 'CLESA', 'INTERNET', 'CABLE']],
  ['Salud', ['FARMACIA', 'FARMA', 'SAN NICOLAS', 'HOSPITAL', 'CLINICA', 'LABORATORIO', 'DENTAL', 'MEDIC', 'OPTICA']],
  ['Entretenimiento', ['CINEMARK', 'CINEPOLIS', 'STEAM', 'NINTENDO', 'BAR ', 'BOLICHE', 'TICKET', 'EVENTO']],
];

function merchantKey(merchant) {
  return String(merchant || '')
    .toUpperCase()
    .replace(/^(WOMPI|PAYPAL|SQ|DLO|DLOCAL|MP)\s*\*\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * En las gasolineras BAC no dice si fue combustible o la tienda.
 * Montos redondos ($10, $20, $25.00) o de $15 en adelante → gasolina;
 * montos con centavos y menores → tienda de conveniencia. Es un estimado.
 */
function gasStationGuess(amount) {
  const round = Math.abs(amount - Math.round(amount)) < 0.001;
  return round || amount >= 15 ? 'Gasolina' : 'Tiendas de conveniencia';
}

function isGasStation(merchant) {
  const hay = ` ${String(merchant || '').toUpperCase()} `;
  return GAS_STATIONS.some((w) => hay.includes(w));
}

/** @returns {{category: string, estimated: boolean}} */
function classify(tx, merchantCategories = {}) {
  const key = merchantKey(tx.merchant);
  const saved = merchantCategories[key];
  if (saved) return { category: RENAMED[saved] || saved, estimated: false };
  if (tx.type === 'ingreso') return { category: 'Ingreso', estimated: false };
  if (tx.type === 'retiro') return { category: 'Efectivo', estimated: false };
  if (tx.type === 'transferencia') return { category: 'Transferencias', estimated: false };
  const hay = ` ${String(tx.merchant || '').toUpperCase()} `;
  if (isGasStation(tx.merchant) && !CONVENIENCE.some((w) => hay.includes(w))) {
    return { category: gasStationGuess(tx.amount), estimated: true };
  }
  for (const [cat, words] of RULES) {
    if (words.some((w) => hay.includes(w))) return { category: cat, estimated: false };
  }
  return { category: 'Otros', estimated: false };
}

function categorize(tx, merchantCategories = {}) {
  return classify(tx, merchantCategories).category;
}

module.exports = { CATEGORIES, EXCLUDED, NEEDS, WANTS, RENAMED, categorize, classify, merchantKey, isGasStation };
