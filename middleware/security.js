// En-têtes de sécurité et limitation de débit, sans dépendance externe.

const CSP = [
  "default-src 'self'",
  "script-src 'self'",                                   // aucun script injecté ne peut s'exécuter
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  // Tuiles de carte OpenStreetMap (géolocalisation des livraisons)
  "img-src 'self' data: https://tile.openstreetmap.org",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

function securityHeaders(req, res, next) {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // geolocation=(self) : le site peut demander la position du client (point de livraison).
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  next();
}

/**
 * Limiteur en mémoire à fenêtre fixe.
 * Suffisant pour une instance unique ; pour plusieurs instances, utiliser un stockage partagé (Redis).
 */
function createLimiter({ windowMs, max, message }) {
  const hits = new Map(); // clé -> { count, reset }
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
  }, windowMs).unref();

  const entry = (key) => {
    const now = Date.now();
    let e = hits.get(key);
    if (!e || e.reset <= now) { e = { count: 0, reset: now + windowMs }; hits.set(key, e); }
    return e;
  };
  return {
    /** true si la clé a dépassé la limite (sans incrémenter). */
    blocked(key) { const e = hits.get(key); return !!e && e.reset > Date.now() && e.count >= max; },
    hit(key) { entry(key).count++; },
    reset(key) { hits.delete(key); },
    retryAfter(key) { const e = hits.get(key); return e ? Math.ceil((e.reset - Date.now()) / 1000) : 0; },
    /** Middleware : compte chaque requête par IP. */
    middleware(req, res, next) {
      const key = req.ip;
      const e = entry(key);
      e.count++;
      if (e.count > max) {
        res.setHeader('Retry-After', Math.ceil((e.reset - Date.now()) / 1000));
        return res.status(429).json({ error: message });
      }
      next();
    },
  };
}

module.exports = { securityHeaders, createLimiter };
