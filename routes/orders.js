const express = require('express');
const crypto = require('crypto');
const db = require('../db/database');
const { requireAuth, requireRole } = require('../middleware/auth');
const { wrap, fail, toId, toNumber, str, parseLocation } = require('../lib/http');
const { applyStatus } = require('../lib/orderStatus');

const router = express.Router();

const MAX_LINES = 50;
const MAX_QTY = 1000;
const DELIVERY_TYPES = ['domicile', 'bureau', 'restaurant'];
// Un livreur ne peut faire passer sa commande qu'à ces statuts.
const LIVREUR_STATUSES = ['en_livraison', 'livree'];

const genOrderRef = () => 'LGM-' + crypto.randomBytes(5).toString('hex').toUpperCase();

const stmt = {
  product: db.prepare('SELECT id, name, price, unit, stock FROM products WHERE id = ? AND active = 1'),
  insertOrder: db.prepare(`INSERT INTO orders (order_ref, user_id, status, total, delivery_address, delivery_city, delivery_type, notes,
      delivery_lat, delivery_lng, delivery_accuracy, location_source)
    VALUES (?, ?, 'en_attente', ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
  insertItem: db.prepare(`INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, subtotal)
    VALUES (?, ?, ?, ?, ?, ?)`),
  // Décrément conditionnel : ne réussit que si le stock suffit au moment même de l'écriture.
  takeStock: db.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND active = 1 AND stock >= ?'),
  track: db.prepare('INSERT INTO delivery_tracking (order_id, status, note) VALUES (?, ?, ?)'),
  byId: db.prepare('SELECT * FROM orders WHERE id = ?'),
  items: db.prepare('SELECT * FROM order_items WHERE order_id = ?'),
  tracking: db.prepare('SELECT * FROM delivery_tracking WHERE order_id = ? ORDER BY created_at ASC, id ASC'),
  payments: db.prepare('SELECT id, method, amount, status, transaction_ref, created_at FROM payments WHERE order_id = ?'),
  listAll: db.prepare(`SELECT o.*, u.name AS customer_name, u.phone AS customer_phone
    FROM orders o JOIN users u ON o.user_id = u.id ORDER BY o.created_at DESC, o.id DESC`),
  listLivreur: db.prepare(`SELECT o.*, u.name AS customer_name, u.phone AS customer_phone
    FROM orders o JOIN users u ON o.user_id = u.id WHERE o.livreur_id = ? ORDER BY o.created_at DESC, o.id DESC`),
  listMine: db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC, id DESC'),
};

/** Vérifie et regroupe les lignes du panier (un même produit ne compte qu'une fois). */
function parseItems(items) {
  if (!Array.isArray(items) || items.length === 0) fail(400, 'Le panier est vide.');
  if (items.length > MAX_LINES) fail(400, `Un panier ne peut pas dépasser ${MAX_LINES} lignes.`);
  const merged = new Map();
  for (const item of items) {
    const id = toId(item && item.product_id);
    const qty = toNumber(item && item.quantity, { min: 0.001, max: MAX_QTY });
    if (!id) fail(400, 'Produit invalide dans le panier.');
    if (qty === null) fail(400, 'Quantité invalide.');
    merged.set(id, (merged.get(id) || 0) + qty);
  }
  return merged;
}

const createOrder = db.transaction((userId, lines, delivery) => {
  let total = 0;
  const resolved = [];
  for (const [productId, quantity] of lines) {
    const product = stmt.product.get(productId);
    if (!product) fail(400, `Produit ${productId} introuvable ou indisponible.`);
    if (product.unit !== 'kg' && !Number.isInteger(quantity)) fail(400, `${product.name} se commande à l'unité (${product.unit}).`);
    if (stmt.takeStock.run(quantity, productId, quantity).changes === 0) fail(400, `Stock insuffisant pour ${product.name}.`);
    const subtotal = Math.round(product.price * quantity);
    total += subtotal;
    resolved.push({ product, quantity, subtotal });
  }

  const { lastInsertRowid: orderId } = stmt.insertOrder.run(
    genOrderRef(), userId, total, delivery.address, delivery.city, delivery.type, delivery.notes,
    delivery.location ? delivery.location.lat : null, delivery.location ? delivery.location.lng : null,
    delivery.location ? delivery.location.accuracy : null, delivery.location ? delivery.location.source : null);
  for (const r of resolved) {
    stmt.insertItem.run(orderId, r.product.id, r.product.name, r.quantity, r.product.price, r.subtotal);
  }
  stmt.track.run(orderId, 'en_attente', 'Commande créée, en attente de paiement.');
  return orderId;
});

/** Charge une commande et vérifie que l'utilisateur a le droit de la voir. */
function loadVisibleOrder(req) {
  const id = toId(req.params.id);
  const order = id && stmt.byId.get(id);
  if (!order) fail(404, 'Commande introuvable.');
  const { role, id: userId } = req.user;
  const allowed = role === 'admin' || order.user_id === userId || (role === 'livreur' && order.livreur_id === userId);
  if (!allowed) fail(403, 'Accès refusé.');
  return order;
}

// POST /api/orders  { items: [{product_id, quantity}], delivery_address, delivery_type, delivery_city, notes }
router.post('/', requireAuth, wrap((req, res) => {
  const lines = parseItems(req.body.items);
  const address = str(req.body.delivery_address, 255);
  if (!address) fail(400, 'Adresse de livraison requise.');
  const location = parseLocation(req.body);

  const orderId = createOrder(req.user.id, lines, {
    address,
    city: str(req.body.delivery_city, 80) || 'Ouagadougou',
    type: DELIVERY_TYPES.includes(req.body.delivery_type) ? req.body.delivery_type : 'domicile',
    notes: str(req.body.notes, 500) || null,
    location,
  });
  res.status(201).json({ order: { ...stmt.byId.get(orderId), items: stmt.items.all(orderId) } });
}));

// GET /api/orders — les siennes ; toutes pour l'admin ; celles qui lui sont assignées pour un livreur
router.get('/', requireAuth, (req, res) => {
  const { role, id } = req.user;
  const orders = role === 'admin' ? stmt.listAll.all()
    : role === 'livreur' ? stmt.listLivreur.all(id)
    : stmt.listMine.all(id);
  res.json({ orders });
});

// GET /api/orders/:id
router.get('/:id', requireAuth, wrap((req, res) => {
  const order = loadVisibleOrder(req);
  res.json({
    order: {
      ...order,
      items: stmt.items.all(order.id),
      tracking: stmt.tracking.all(order.id),
      payments: stmt.payments.all(order.id),
    },
  });
}));

// POST /api/orders/:id/cancel — le client annule sa commande tant qu'elle n'est pas payée
router.post('/:id/cancel', requireAuth, wrap((req, res) => {
  const order = loadVisibleOrder(req);
  if (order.user_id !== req.user.id && req.user.role !== 'admin') fail(403, 'Accès refusé.');
  if (order.status !== 'en_attente') fail(409, 'Seule une commande en attente de paiement peut être annulée par le client.');
  res.json({ order: applyStatus(order.id, { status: 'annulee', note: 'Annulée par le client.' }) });
}));

// PATCH /api/orders/:id/status  (admin, ou livreur sur ses propres commandes)
router.patch('/:id/status', requireAuth, requireRole('admin', 'livreur'), wrap((req, res) => {
  const order = loadVisibleOrder(req);
  const { status } = req.body;
  if (req.user.role === 'livreur') {
    if (order.livreur_id !== req.user.id) fail(403, 'Cette commande ne vous est pas assignée.');
    if (!LIVREUR_STATUSES.includes(status)) fail(403, 'Un livreur peut seulement indiquer "en livraison" ou "livrée".');
  }
  res.json({ order: applyStatus(order.id, { status, note: str(req.body.note, 500) || null }) });
}));

module.exports = router;
