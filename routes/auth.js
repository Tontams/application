const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db/database');
const { requireAuth, signToken } = require('../middleware/auth');
const { createLimiter } = require('../middleware/security');
const { wrap, fail, str, normalizeEmail, isEmail, normalizePhone } = require('../lib/http');

const router = express.Router();

// Limites : 8 échecs de connexion par (IP + email) sur 15 min — clé combinée pour ne pas
// bloquer tout un quartier derrière la même IP d'opérateur mobile (NAT) —, et 60 requêtes
// d'authentification par IP sur 15 min pour freiner le spam d'inscriptions.
const loginFailures = createLimiter({ windowMs: 15 * 60 * 1000, max: 8 });
const authLimiter = createLimiter({ windowMs: 15 * 60 * 1000, max: 60, message: 'Trop de tentatives. Réessayez dans quelques minutes.' });

// Hash factice pour que la durée de réponse soit la même que l'email existe ou non.
const DUMMY_HASH = bcrypt.hashSync('legema-dummy-password', 10);

const stmt = {
  exists: db.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE OR phone = ?'),
  insert: db.prepare(`INSERT INTO users (name, email, phone, password_hash, role, address, city)
    VALUES (?, ?, ?, ?, ?, ?, ?)`),
  byEmail: db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE'),
  publicById: db.prepare('SELECT id, name, email, phone, role, address, city, language FROM users WHERE id = ?'),
  touchLogin: db.prepare(`UPDATE users SET last_login_at = datetime('now') WHERE id = ?`),
};

// POST /api/auth/register
router.post('/register', authLimiter.middleware, wrap(async (req, res) => {
  const name = str(req.body.name, 100);
  const email = normalizeEmail(req.body.email);
  const phone = normalizePhone(req.body.phone);
  const password = typeof req.body.password === 'string' ? req.body.password : '';

  if (!name || !email || !req.body.phone || !password) fail(400, 'Nom, email, téléphone et mot de passe sont requis.');
  if (!isEmail(email)) fail(400, 'Adresse email invalide.');
  if (!phone) fail(400, 'Numéro de téléphone invalide.');
  if (password.length < 8) fail(400, 'Le mot de passe doit contenir au moins 8 caractères.');
  if (password.length > 128) fail(400, 'Mot de passe trop long.');

  if (stmt.exists.get(email, phone)) fail(409, 'Un compte existe déjà avec cet email ou ce téléphone.');

  const role = ['client', 'restaurant'].includes(req.body.role) ? req.body.role : 'client';
  const hash = await bcrypt.hash(password, 10); // asynchrone : ne bloque pas le serveur
  const info = stmt.insert.run(name, email, phone, hash, role, str(req.body.address, 255) || null, str(req.body.city, 80) || 'Ouagadougou');

  const user = stmt.publicById.get(info.lastInsertRowid);
  res.status(201).json({ user, token: signToken(user) });
}));

// POST /api/auth/login
router.post('/login', authLimiter.middleware, wrap(async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  if (!email || !password) fail(400, 'Email et mot de passe requis.');

  const key = `${req.ip}|${email}`;
  if (loginFailures.blocked(key)) {
    res.setHeader('Retry-After', loginFailures.retryAfter(key));
    fail(429, 'Trop de tentatives de connexion. Réessayez dans 15 minutes.');
  }

  const user = stmt.byEmail.get(email);
  const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok || !user.active) {
    loginFailures.hit(key);
    fail(401, 'Identifiants incorrects.');
  }
  loginFailures.reset(key);
  stmt.touchLogin.run(user.id);
  res.json({ user: stmt.publicById.get(user.id), token: signToken(user) });
}));

// GET /api/auth/me
router.get('/me', requireAuth, (req, res) => {
  const user = stmt.publicById.get(req.user.id);
  if (!user) return res.status(404).json({ error: 'Utilisateur introuvable.' });
  res.json({ user });
});

module.exports = router;
