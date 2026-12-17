const jwt = require('jsonwebtoken');
const db = require('../db/database');

const DEV_SECRET = 'legema_dev_secret_change_me';
const JWT_SECRET = process.env.JWT_SECRET || DEV_SECRET;
const IS_PROD = process.env.NODE_ENV === 'production';

// En production, on refuse de démarrer avec un secret absent, de démonstration ou trop court :
// n'importe qui pourrait sinon fabriquer un jeton "admin".
if (IS_PROD && (JWT_SECRET === DEV_SECRET || JWT_SECRET.startsWith('change_this') || JWT_SECRET.length < 32)) {
  throw new Error('JWT_SECRET manquant ou trop faible (32 caractères minimum) : définissez-le dans .env avant de démarrer en production.');
}
if (!process.env.JWT_SECRET) {
  console.warn('⚠ JWT_SECRET non défini : secret de développement utilisé (interdit en production).');
}

const getUser = db.prepare('SELECT id, name, email, role, active FROM users WHERE id = ?');

function signToken(user) {
  return jwt.sign({ id: user.id, role: user.role }, JWT_SECRET, { expiresIn: '7d', algorithm: 'HS256' });
}

function readToken(req) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  try {
    const payload = jwt.verify(header.slice(7), JWT_SECRET, { algorithms: ['HS256'] });
    // Le compte est relu à chaque requête (requête indexée, < 0,1 ms) : un compte supprimé
    // ou désactivé perd l'accès immédiatement, et un changement de rôle s'applique tout de suite.
    const user = getUser.get(payload.id);
    return user && user.active ? user : null;
  } catch (_) {
    return null;
  }
}

function requireAuth(req, res, next) {
  const user = readToken(req);
  if (!user) return res.status(401).json({ error: 'Session invalide ou expirée.' });
  req.user = user;
  next();
}

/** Renseigne req.user si un jeton valide est fourni, sans l'exiger. */
function optionalAuth(req, res, next) {
  req.user = readToken(req);
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Accès refusé.' });
    }
    next();
  };
}

module.exports = { requireAuth, optionalAuth, requireRole, signToken };
