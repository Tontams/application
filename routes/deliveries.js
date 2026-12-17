const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('../db/database');
const { requireAuth, requireRole } = require('../middleware/auth');
const { wrap, fail, toId, str, normalizeEmail, isEmail, normalizePhone } = require('../lib/http');
const { applyStatus, DELIVERY_STATUSES } = require('../lib/orderStatus');

const router = express.Router();
router.use(requireAuth, requireRole('admin')); // toutes les routes ci-dessous sont réservées à l'admin

const stmt = {
  // Une seule requête agrégée au lieu de 2 requêtes par livreur (N+1).
  livreurs: db.prepare(`
    SELECT u.id, u.name, u.email, u.phone, u.city, u.created_at,
           COUNT(CASE WHEN o.delivery_status IN ('NON_LIVRE','EN_COURS') AND o.status != 'annulee' THEN 1 END) AS active_deliveries,
           COUNT(CASE WHEN o.delivery_status = 'LIVRE' THEN 1 END) AS delivered_count
    FROM users u
    LEFT JOIN orders o ON o.livreur_id = u.id
    WHERE u.role = 'livreur' AND u.active = 1
    GROUP BY u.id
    ORDER BY u.name`),
  exists: db.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE OR phone = ?'),
  insertLivreur: db.prepare(`INSERT INTO users (name, email, phone, password_hash, role, city) VALUES (?, ?, ?, ?, 'livreur', 'Ouagadougou')`),
  livreur: db.prepare(`SELECT id, name, email, phone FROM users WHERE id = ? AND role = 'livreur' AND active = 1`),
  pending: db.prepare(`SELECT COUNT(*) AS c FROM orders WHERE livreur_id = ? AND delivery_status != 'LIVRE' AND status != 'annulee'`),
  history: db.prepare('SELECT COUNT(*) AS c FROM orders WHERE livreur_id = ?'),
  deleteUser: db.prepare('DELETE FROM users WHERE id = ?'),
  deactivate: db.prepare('UPDATE users SET active = 0 WHERE id = ?'),
  order: db.prepare('SELECT * FROM orders WHERE id = ?'),
  assign: db.prepare(`UPDATE orders SET livreur_id = ?, updated_at = datetime('now') WHERE id = ?`),
  track: db.prepare('INSERT INTO delivery_tracking (order_id, status, note) VALUES (?, ?, ?)'),
  detail: db.prepare(`SELECT o.*, l.name AS livreur_name FROM orders o LEFT JOIN users l ON o.livreur_id = l.id WHERE o.id = ?`),
};

// GET /api/deliveries?status=&livreur_id=
router.get('/', (req, res) => {
  const { status } = req.query;
  const livreurId = toId(req.query.livreur_id);
  let sql = `SELECT o.id, o.order_ref, o.status, o.delivery_status, o.total,
                    o.delivery_address, o.delivery_city, o.delivery_type, o.created_at,
                    o.delivery_lat, o.delivery_lng, o.delivery_accuracy, o.location_source,
                    u.name AS customer_name, u.phone AS customer_phone,
                    l.id AS livreur_id, l.name AS livreur_name, l.phone AS livreur_phone
             FROM orders o
             JOIN users u ON o.user_id = u.id
             LEFT JOIN users l ON o.livreur_id = l.id
             WHERE o.status NOT IN ('en_attente', 'annulee')`; // rien à livrer tant que ce n'est pas payé
  const params = [];
  if (DELIVERY_STATUSES.includes(status)) { sql += ' AND o.delivery_status = ?'; params.push(status); }
  if (livreurId) { sql += ' AND o.livreur_id = ?'; params.push(livreurId); }
  sql += ' ORDER BY o.created_at DESC, o.id DESC';
  res.json({ deliveries: db.prepare(sql).all(...params) });
});

// GET /api/deliveries/livreurs — liste des livreurs avec leur charge
router.get('/livreurs', (req, res) => {
  res.json({ livreurs: stmt.livreurs.all() });
});

// POST /api/deliveries/livreurs — créer un compte livreur
router.post('/livreurs', wrap(async (req, res) => {
  const name = str(req.body.name, 100);
  const email = normalizeEmail(req.body.email);
  const phone = normalizePhone(req.body.phone);
  if (!name || !email || !req.body.phone) fail(400, 'Nom, email et téléphone du livreur sont requis.');
  if (!isEmail(email)) fail(400, 'Adresse email invalide.');
  if (!phone) fail(400, 'Numéro de téléphone invalide.');
  if (stmt.exists.get(email, phone)) fail(409, 'Un compte existe déjà avec cet email ou ce téléphone.');

  // Mot de passe fourni (8+ caractères) ou mot de passe temporaire aléatoire, montré une seule fois à l'admin.
  const given = typeof req.body.password === 'string' && req.body.password.length >= 8 ? req.body.password : null;
  const password = given || crypto.randomBytes(9).toString('base64url');
  const info = stmt.insertLivreur.run(name, email, phone, await bcrypt.hash(password, 10));

  res.status(201).json({ livreur: stmt.livreur.get(info.lastInsertRowid), temp_password: given ? undefined : password });
}));

// DELETE /api/deliveries/livreurs/:id
// Suppression définitive si le livreur n'a jamais livré ; sinon désactivation (l'historique des
// commandes garde son nom). Dans les deux cas, ses jetons sont refusés immédiatement.
router.delete('/livreurs/:id', wrap((req, res) => {
  const id = toId(req.params.id);
  if (!id || !stmt.livreur.get(id)) fail(404, 'Livreur introuvable.');
  if (stmt.pending.get(id).c > 0) fail(409, 'Ce livreur a des livraisons en cours. Réassignez-les avant suppression.');

  if (stmt.history.get(id).c > 0) {
    stmt.deactivate.run(id);
    return res.json({ success: true, deleted: 'soft' });
  }
  stmt.deleteUser.run(id);
  res.json({ success: true, deleted: 'hard' });
}));

// PATCH /api/deliveries/:orderId   { livreur_id, delivery_status, note }
const updateDelivery = db.transaction((orderId, body) => {
  const order = stmt.order.get(orderId);
  if (!order) fail(404, 'Commande introuvable.');
  if (order.status === 'annulee') fail(409, 'Cette commande est annulée.');

  const { delivery_status: deliveryStatus } = body;
  const hasLivreur = body.livreur_id !== undefined;
  if (!hasLivreur && !deliveryStatus) fail(400, 'Aucune donnée à mettre à jour.');
  if (deliveryStatus && !DELIVERY_STATUSES.includes(deliveryStatus)) fail(400, 'Statut de livraison invalide.');

  if (hasLivreur) {
    const livreurId = body.livreur_id ? toId(body.livreur_id) : null;
    const livreur = livreurId && stmt.livreur.get(livreurId);
    if (body.livreur_id && !livreur) fail(400, 'Livreur invalide.');
    if ((livreurId || null) !== (order.livreur_id || null)) {
      stmt.assign.run(livreurId, orderId);
      stmt.track.run(orderId, order.status, livreur ? `Livreur assigné : ${livreur.name}.` : 'Livreur retiré.');
    }
  }
  if (deliveryStatus) applyStatus(orderId, { deliveryStatus, note: str(body.note, 500) || null });
});

router.patch('/:orderId', wrap((req, res) => {
  const id = toId(req.params.orderId);
  if (!id) fail(404, 'Commande introuvable.');
  updateDelivery(id, req.body);
  res.json({ delivery: stmt.detail.get(id) });
}));

module.exports = router;
