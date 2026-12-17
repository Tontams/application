const express = require('express');
const db = require('../db/database');
const { requireAuth } = require('../middleware/auth');
const { wrap, fail, toId, toNumber, str } = require('../lib/http');

const router = express.Router();

const FREQUENCIES = ['hebdomadaire', 'bihebdomadaire'];
const DAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

const stmt = {
  product: db.prepare('SELECT id FROM products WHERE id = ? AND active = 1'),
  insert: db.prepare(`INSERT INTO subscriptions (user_id, frequency, day_of_week, basket_json, delivery_address, active)
    VALUES (?, ?, ?, ?, ?, 1)`),
  byId: db.prepare('SELECT * FROM subscriptions WHERE id = ?'),
  mine: db.prepare('SELECT * FROM subscriptions WHERE user_id = ? ORDER BY created_at DESC, id DESC'),
  setActive: db.prepare('UPDATE subscriptions SET active = ? WHERE id = ?'),
};

const withBasket = (s) => {
  let basket = [];
  try { basket = JSON.parse(s.basket_json); } catch (_) { /* donnée corrompue : panier vide */ }
  return { ...s, basket };
};

// POST /api/subscriptions  { frequency, day_of_week, basket: [{product_id, quantity}], delivery_address }
router.post('/', requireAuth, wrap((req, res) => {
  const { basket } = req.body;
  const address = str(req.body.delivery_address, 255);
  if (!Array.isArray(basket) || basket.length === 0 || !address) fail(400, 'Panier et adresse de livraison requis.');
  if (basket.length > 20) fail(400, 'Panier d\'abonnement trop volumineux.');

  const clean = basket.map((line) => {
    const id = toId(line && line.product_id);
    const quantity = toNumber(line && line.quantity, { min: 1, max: 100, integer: true });
    if (!id || !stmt.product.get(id)) fail(400, 'Produit inconnu ou indisponible dans le panier.');
    if (quantity === null) fail(400, 'Quantité invalide dans le panier.');
    return { product_id: id, quantity };
  });

  const frequency = FREQUENCIES.includes(req.body.frequency) ? req.body.frequency : 'hebdomadaire';
  const day = DAYS.includes(req.body.day_of_week) ? req.body.day_of_week : 'lundi';
  const info = stmt.insert.run(req.user.id, frequency, day, JSON.stringify(clean), address);
  res.status(201).json({ subscription: withBasket(stmt.byId.get(info.lastInsertRowid)) });
}));

// GET /api/subscriptions
router.get('/', requireAuth, (req, res) => {
  res.json({ subscriptions: stmt.mine.all(req.user.id).map(withBasket) });
});

// PATCH /api/subscriptions/:id  { active }
router.patch('/:id', requireAuth, wrap((req, res) => {
  const id = toId(req.params.id);
  const sub = id && stmt.byId.get(id);
  if (!sub) fail(404, 'Abonnement introuvable.');
  if (sub.user_id !== req.user.id) fail(403, 'Accès refusé.');
  stmt.setActive.run(req.body.active ? 1 : 0, sub.id);
  res.json({ subscription: withBasket(stmt.byId.get(sub.id)) });
}));

module.exports = router;
