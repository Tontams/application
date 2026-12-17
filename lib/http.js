// Utilitaires communs : erreurs HTTP et validation des entrées.

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const fail = (status, message) => { throw new HttpError(status, message); };

// Enveloppe un handler pour que toute exception (synchrone ou async)
// parte vers le gestionnaire d'erreurs Express au lieu de faire planter la requête.
const wrap = (fn) => (req, res, next) => {
  try {
    const out = fn(req, res, next);
    if (out && typeof out.catch === 'function') out.catch(next);
  } catch (err) { next(err); }
};

/** Entier strictement positif (identifiant SQL…) ou null. */
function toId(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Nombre fini >= min (et <= max), sinon null. */
function toNumber(value, { min = 0, max = Infinity, integer = false } = {}) {
  if (value === '' || value === null || value === undefined || typeof value === 'boolean') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  if (integer && !Number.isInteger(n)) return null;
  return n;
}

/** Chaîne nettoyée, tronquée à max caractères ; '' si absente. */
function str(value, max = 255) {
  if (value === null || value === undefined) return '';
  return String(value).trim().slice(0, max);
}

function normalizeEmail(email) { return str(email, 254).toLowerCase(); }
const isEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

/** Téléphone : chiffres, espaces, +, -, (). Entre 8 et 15 chiffres. */
function normalizePhone(phone) {
  const s = str(phone, 30);
  if (!/^[+\d\s().-]+$/.test(s)) return null;
  const digits = s.replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15 ? s.replace(/\s+/g, ' ') : null;
}

/**
 * Coordonnées de livraison facultatives : { lat, lng, accuracy, source } ou null.
 * Les deux coordonnées vont ensemble ; une seule fournie est une erreur.
 */
function parseLocation(body) {
  const hasLat = body.delivery_lat !== undefined && body.delivery_lat !== null && body.delivery_lat !== '';
  const hasLng = body.delivery_lng !== undefined && body.delivery_lng !== null && body.delivery_lng !== '';
  if (!hasLat && !hasLng) return null;
  const lat = toNumber(body.delivery_lat, { min: -90, max: 90 });
  const lng = toNumber(body.delivery_lng, { min: -180, max: 180 });
  if (lat === null || lng === null) fail(400, 'Position de livraison invalide.');
  const accuracy = toNumber(body.delivery_accuracy, { min: 0, max: 100000 });
  const source = body.location_source === 'gps' ? 'gps' : 'carte';
  // 6 décimales ≈ 10 cm : inutile (et indiscret) de stocker davantage.
  const round = (n) => Math.round(n * 1e6) / 1e6;
  return { lat: round(lat), lng: round(lng), accuracy: source === 'gps' && accuracy !== null ? Math.round(accuracy) : null, source };
}

module.exports = { parseLocation, HttpError, fail, wrap, toId, toNumber, str, normalizeEmail, isEmail, normalizePhone };
