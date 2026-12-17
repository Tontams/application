const express = require('express');
const crypto = require('crypto');
const db = require('../db/database');
const { requireAuth } = require('../middleware/auth');
const { wrap, fail, toId, normalizePhone } = require('../lib/http');

const router = express.Router();

const VALID_METHODS = ['orange_money', 'moov_money', 'telecel_money', 'wave', 'carte'];
const METHOD_LABELS = { orange_money: 'Orange Money', moov_money: 'Moov Money', telecel_money: 'Telecel Money', wave: 'Wave', carte: 'carte bancaire' };

const stmt = {
  order: db.prepare('SELECT * FROM orders WHERE id = ?'),
  paid: db.prepare(`SELECT COUNT(*) AS c FROM payments WHERE order_id = ? AND status = 'reussi'`),
  insert: db.prepare(`INSERT INTO payments (order_id, method, amount, status, transaction_ref, phone_number)
    VALUES (?, ?, ?, ?, ?, ?)`),
  // Condition sur le statut : même deux requêtes simultanées ne peuvent confirmer deux fois.
  confirm: db.prepare(`UPDATE orders SET status = 'confirmee', updated_at = datetime('now') WHERE id = ? AND status = 'en_attente'`),
  track: db.prepare(`INSERT INTO delivery_tracking (order_id, status, note) VALUES (?, 'confirmee', ?)`),
  byId: db.prepare('SELECT * FROM payments WHERE id = ?'),
  list: db.prepare('SELECT * FROM payments WHERE order_id = ? ORDER BY id'),
};

// Dans un environnement de production, ceci appellerait l'API du fournisseur
// (Orange Money, Moov Money, Telecel Money, Wave) pour déclencher un "push USSD",
// le paiement resterait 'en_attente' et serait confirmé par le webhook de l'opérateur.
// Ici la transaction est simulée et confirmée instantanément pour la démo du MVP.
const payOrder = db.transaction((order, method, phone) => {
  if (order.status !== 'en_attente') fail(409, order.status === 'annulee' ? 'Cette commande est annulée.' : 'Cette commande est déjà payée.');
  if (stmt.paid.get(order.id).c > 0) fail(409, 'Cette commande est déjà payée.');

  const ref = 'PAY-' + crypto.randomBytes(5).toString('hex').toUpperCase();
  const { lastInsertRowid } = stmt.insert.run(order.id, method, order.total, 'reussi', ref, phone);
  if (stmt.confirm.run(order.id).changes === 0) fail(409, 'Cette commande est déjà payée.');
  stmt.track.run(order.id, `Paiement reçu via ${METHOD_LABELS[method]}.`);
  return stmt.byId.get(lastInsertRowid);
});

// POST /api/payments/initiate  { order_id, method, phone_number }
router.post('/initiate', requireAuth, wrap((req, res) => {
  const { method } = req.body;
  if (!VALID_METHODS.includes(method)) fail(400, 'Méthode de paiement invalide.');

  const id = toId(req.body.order_id);
  const order = id && stmt.order.get(id);
  if (!order) fail(404, 'Commande introuvable.');
  if (order.user_id !== req.user.id) fail(403, 'Accès refusé.');

  let phone = null;
  if (method !== 'carte') {
    if (!req.body.phone_number) fail(400, 'Numéro de téléphone mobile money requis.');
    phone = normalizePhone(req.body.phone_number);
    if (!phone) fail(400, 'Numéro mobile money invalide.');
  }

  const payment = payOrder(order, method, phone);
  res.status(201).json({ payment, message: 'Paiement confirmé avec succès.' });
}));

// GET /api/payments/order/:orderId
router.get('/order/:orderId', requireAuth, wrap((req, res) => {
  const id = toId(req.params.orderId);
  const order = id && stmt.order.get(id);
  if (!order) fail(404, 'Commande introuvable.');
  if (order.user_id !== req.user.id && req.user.role !== 'admin') fail(403, 'Accès refusé.');
  res.json({ payments: stmt.list.all(order.id) });
}));

module.exports = router;
