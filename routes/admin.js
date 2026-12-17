// API de l'application d'administration (/admin/). Toutes les routes exigent le rôle admin.
const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('../db/database');
const { requireAuth, requireRole } = require('../middleware/auth');
const { wrap, fail, toId, toNumber, str, normalizeEmail, isEmail, normalizePhone } = require('../lib/http');

const router = express.Router();
router.use(requireAuth, requireRole('admin'));

const ROLES = ['client', 'restaurant', 'livreur', 'admin'];
// Commande "payée" = ni en attente de paiement, ni annulée.
const PAID = `o.status NOT IN ('en_attente', 'annulee')`;
const tempPassword = () => crypto.randomBytes(9).toString('base64url');

/* ======================= Tableau de bord ======================= */

const dash = {
  revenue: db.prepare(`SELECT COALESCE(SUM(o.total), 0) AS total, COUNT(*) AS orders
    FROM orders o WHERE ${PAID} AND o.created_at >= datetime('now', ?)`),
  byStatus: db.prepare('SELECT status, COUNT(*) AS c FROM orders GROUP BY status'),
  daily: db.prepare(`SELECT date(o.created_at) AS day, SUM(o.total) AS revenue, COUNT(*) AS orders
    FROM orders o WHERE ${PAID} AND o.created_at >= date('now', ?) GROUP BY day ORDER BY day`),
  topProducts: db.prepare(`SELECT oi.product_id, oi.product_name AS name, SUM(oi.quantity) AS quantity, SUM(oi.subtotal) AS revenue
    FROM order_items oi JOIN orders o ON o.id = oi.order_id
    WHERE ${PAID} AND o.created_at >= date('now', ?)
    GROUP BY oi.product_id ORDER BY revenue DESC LIMIT 5`),
  lowStock: db.prepare(`SELECT id, name, image_emoji, unit, stock, stock_alert FROM products
    WHERE active = 1 AND stock <= stock_alert ORDER BY stock * 1.0 / MAX(stock_alert, 1), name LIMIT 10`),
  deliveries: db.prepare(`SELECT
      COUNT(CASE WHEN livreur_id IS NULL THEN 1 END) AS unassigned,
      COUNT(CASE WHEN delivery_status = 'NON_LIVRE' THEN 1 END) AS waiting,
      COUNT(CASE WHEN delivery_status = 'EN_COURS' THEN 1 END) AS in_progress
    FROM orders o WHERE ${PAID} AND o.delivery_status != 'LIVRE'`),
  customers: db.prepare(`SELECT COUNT(*) AS total,
      COUNT(CASE WHEN created_at >= datetime('now', ?) THEN 1 END) AS recent
    FROM users WHERE role IN ('client', 'restaurant')`),
  subscriptions: db.prepare('SELECT frequency, basket_json FROM subscriptions WHERE active = 1'),
  refunds: db.prepare(`SELECT COUNT(*) AS c, COALESCE(SUM(p.amount), 0) AS amount FROM payments p
    JOIN orders o ON o.id = p.order_id WHERE p.status = 'reussi' AND o.status = 'annulee'`),
  recent: db.prepare(`SELECT o.id, o.order_ref, o.status, o.delivery_status, o.total, o.created_at, u.name AS customer_name
    FROM orders o JOIN users u ON u.id = o.user_id ORDER BY o.created_at DESC, o.id DESC LIMIT 8`),
  prices: db.prepare('SELECT id, name, price FROM products'),
  today: db.prepare(`SELECT COALESCE(SUM(o.total), 0) AS total, COUNT(*) AS orders
    FROM orders o WHERE ${PAID} AND date(o.created_at) = date('now')`),
  previous: db.prepare(`SELECT COALESCE(SUM(o.total), 0) AS total, COUNT(*) AS orders FROM orders o
    WHERE ${PAID} AND o.created_at >= datetime('now', ?) AND o.created_at < datetime('now', ?)`),
};

/** Valeur hebdomadaire d'un abonnement (prix actuels × quantités × livraisons par semaine). */
function subscriptionValue(sub, prices) {
  let basket = [];
  try { basket = JSON.parse(sub.basket_json); } catch (_) { /* ignoré */ }
  const perDelivery = basket.reduce((s, b) => s + (prices.get(b.product_id)?.price || 0) * b.quantity, 0);
  return { perDelivery, weekly: perDelivery * (sub.frequency === 'bihebdomadaire' ? 2 : 1) };
}

// GET /api/admin/dashboard?days=30
router.get('/dashboard', (req, res) => {
  const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  const span = `-${days} days`;
  const prices = new Map(dash.prices.all().map((p) => [p.id, p]));
  const subs = dash.subscriptions.all();

  // Série journalière complète (les jours sans vente valent 0).
  const rows = new Map(dash.daily.all(`-${days - 1} days`).map((r) => [r.day, r]));
  const series = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    const r = rows.get(d);
    series.push({ day: d, revenue: r ? r.revenue : 0, orders: r ? r.orders : 0 });
  }

  res.json({
    days,
    revenue: {
      today: dash.today.get(),
      period: dash.revenue.get(span),
      previous: dash.previous.get(`-${days * 2} days`, span),
    },
    status_counts: Object.fromEntries(dash.byStatus.all().map((r) => [r.status, r.c])),
    series,
    top_products: dash.topProducts.all(span),
    low_stock: dash.lowStock.all(),
    deliveries: dash.deliveries.get(),
    customers: dash.customers.get(span),
    subscriptions: {
      active: subs.length,
      weekly_value: subs.reduce((s, sub) => s + subscriptionValue(sub, prices).weekly, 0),
    },
    refunds_due: dash.refunds.get(),
    recent_orders: dash.recent.all(),
  });
});

/* ======================= Clients et comptes ======================= */

const users = {
  byId: db.prepare(`SELECT id, name, email, phone, role, address, city, active, created_at, last_login_at FROM users WHERE id = ?`),
  exists: db.prepare('SELECT id FROM users WHERE (email = ? COLLATE NOCASE OR phone = ?) AND id != ?'),
  insert: db.prepare(`INSERT INTO users (name, email, phone, password_hash, role, address, city) VALUES (?, ?, ?, ?, ?, ?, ?)`),
  activeAdmins: db.prepare(`SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND active = 1`),
  pendingDeliveries: db.prepare(`SELECT COUNT(*) AS c FROM orders WHERE livreur_id = ? AND delivery_status != 'LIVRE' AND status != 'annulee'`),
  setPassword: db.prepare('UPDATE users SET password_hash = ? WHERE id = ?'),
  orders: db.prepare(`SELECT id, order_ref, status, delivery_status, total, delivery_address, created_at
    FROM orders WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 50`),
  deliveries: db.prepare(`SELECT id, order_ref, status, delivery_status, total, delivery_address, created_at
    FROM orders WHERE livreur_id = ? ORDER BY created_at DESC, id DESC LIMIT 50`),
  subs: db.prepare('SELECT * FROM subscriptions WHERE user_id = ? ORDER BY created_at DESC'),
};

// GET /api/admin/users?role=&search=&status=active|inactive
router.get('/users', (req, res) => {
  let sql = `SELECT u.id, u.name, u.email, u.phone, u.role, u.city, u.active, u.created_at, u.last_login_at,
      COUNT(CASE WHEN o.status NOT IN ('en_attente', 'annulee') THEN 1 END) AS order_count,
      COALESCE(SUM(CASE WHEN o.status NOT IN ('en_attente', 'annulee') THEN o.total END), 0) AS total_spent,
      MAX(o.created_at) AS last_order_at
    FROM users u LEFT JOIN orders o ON o.user_id = u.id WHERE 1=1`;
  const params = [];
  if (ROLES.includes(req.query.role)) { sql += ' AND u.role = ?'; params.push(req.query.role); }
  if (req.query.status === 'active') sql += ' AND u.active = 1';
  if (req.query.status === 'inactive') sql += ' AND u.active = 0';
  if (req.query.search) {
    const term = `%${String(req.query.search).slice(0, 100).replace(/[\\%_]/g, '\\$&')}%`;
    sql += " AND (u.name LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\' OR u.phone LIKE ? ESCAPE '\\')";
    params.push(term, term, term);
  }
  sql += ' GROUP BY u.id ORDER BY u.created_at DESC, u.id DESC LIMIT 500';
  res.json({ users: db.prepare(sql).all(...params) });
});

// GET /api/admin/users/:id — fiche complète
router.get('/users/:id', wrap((req, res) => {
  const id = toId(req.params.id);
  const user = id && users.byId.get(id);
  if (!user) fail(404, 'Utilisateur introuvable.');
  res.json({
    user,
    orders: users.orders.all(id),
    deliveries: user.role === 'livreur' ? users.deliveries.all(id) : [],
    subscriptions: users.subs.all(id).map((s) => ({ ...s, basket: JSON.parse(s.basket_json || '[]') })),
  });
}));

// POST /api/admin/users — créer un compte (tout rôle), mot de passe temporaire si absent
router.post('/users', wrap(async (req, res) => {
  const name = str(req.body.name, 100);
  const email = normalizeEmail(req.body.email);
  const phone = normalizePhone(req.body.phone);
  const role = ROLES.includes(req.body.role) ? req.body.role : 'client';
  if (!name || !email || !req.body.phone) fail(400, 'Nom, email et téléphone sont requis.');
  if (!isEmail(email)) fail(400, 'Adresse email invalide.');
  if (!phone) fail(400, 'Numéro de téléphone invalide.');
  if (users.exists.get(email, phone, 0)) fail(409, 'Un compte existe déjà avec cet email ou ce téléphone.');

  const given = typeof req.body.password === 'string' && req.body.password.length >= 8 ? req.body.password : null;
  const password = given || tempPassword();
  const info = users.insert.run(name, email, phone, await bcrypt.hash(password, 10), role,
    str(req.body.address, 255) || null, str(req.body.city, 80) || 'Ouagadougou');
  res.status(201).json({ user: users.byId.get(info.lastInsertRowid), temp_password: given ? undefined : password });
}));

// PATCH /api/admin/users/:id  { name, phone, address, city, role, active }
router.patch('/users/:id', wrap((req, res) => {
  const id = toId(req.params.id);
  const user = id && users.byId.get(id);
  if (!user) fail(404, 'Utilisateur introuvable.');
  const isSelf = id === req.user.id;
  const data = {};

  if (req.body.name !== undefined) { data.name = str(req.body.name, 100); if (!data.name) fail(400, 'Nom requis.'); }
  if (req.body.phone !== undefined) {
    data.phone = normalizePhone(req.body.phone);
    if (!data.phone) fail(400, 'Numéro de téléphone invalide.');
    if (users.exists.get('', data.phone, id)) fail(409, 'Ce numéro est déjà utilisé par un autre compte.');
  }
  if (req.body.address !== undefined) data.address = str(req.body.address, 255) || null;
  if (req.body.city !== undefined) data.city = str(req.body.city, 80) || 'Ouagadougou';
  if (req.body.role !== undefined && req.body.role !== user.role) {
    if (!ROLES.includes(req.body.role)) fail(400, 'Rôle invalide.');
    if (isSelf) fail(409, 'Vous ne pouvez pas changer votre propre rôle.');
    data.role = req.body.role;
  }
  if (req.body.active !== undefined && (req.body.active ? 1 : 0) !== user.active) {
    if (isSelf) fail(409, 'Vous ne pouvez pas désactiver votre propre compte.');
    data.active = req.body.active ? 1 : 0;
  }
  // Garde-fous : toujours au moins un admin actif, pas de livreur retiré en pleine livraison.
  const losesAdmin = user.role === 'admin' && user.active && (data.active === 0 || (data.role && data.role !== 'admin'));
  if (losesAdmin && users.activeAdmins.get().c <= 1) fail(409, 'Impossible : il doit rester au moins un administrateur actif.');
  const losesLivreur = user.role === 'livreur' && (data.active === 0 || (data.role && data.role !== 'livreur'));
  if (losesLivreur && users.pendingDeliveries.get(id).c > 0) fail(409, 'Ce livreur a des livraisons en cours : réassignez-les d\'abord.');

  const fields = Object.keys(data);
  if (fields.length === 0) fail(400, 'Aucune donnée à mettre à jour.');
  db.prepare(`UPDATE users SET ${fields.map((f) => `${f} = @${f}`).join(', ')} WHERE id = @id`).run({ ...data, id });
  res.json({ user: users.byId.get(id) });
}));

// POST /api/admin/users/:id/reset-password — génère un nouveau mot de passe temporaire
router.post('/users/:id/reset-password', wrap(async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !users.byId.get(id)) fail(404, 'Utilisateur introuvable.');
  if (id === req.user.id) fail(409, 'Utilisez votre propre profil pour changer votre mot de passe.');
  const password = tempPassword();
  users.setPassword.run(await bcrypt.hash(password, 10), id);
  res.json({ temp_password: password });
}));

/* ======================= Abonnements ======================= */

const subsStmt = {
  all: db.prepare(`SELECT s.*, u.name AS customer_name, u.phone AS customer_phone, u.email AS customer_email
    FROM subscriptions s JOIN users u ON u.id = s.user_id ORDER BY s.active DESC, s.created_at DESC`),
  byId: db.prepare('SELECT * FROM subscriptions WHERE id = ?'),
  setActive: db.prepare('UPDATE subscriptions SET active = ? WHERE id = ?'),
};

// GET /api/admin/subscriptions
router.get('/subscriptions', (req, res) => {
  const prices = new Map(dash.prices.all().map((p) => [p.id, p]));
  res.json({
    subscriptions: subsStmt.all.all().map((s) => {
      const basket = (() => { try { return JSON.parse(s.basket_json); } catch (_) { return []; } })();
      return {
        ...s,
        basket: basket.map((b) => ({ ...b, name: prices.get(b.product_id)?.name || `Produit #${b.product_id}` })),
        ...subscriptionValue(s, prices),
      };
    }),
  });
});

// PATCH /api/admin/subscriptions/:id  { active }
router.patch('/subscriptions/:id', wrap((req, res) => {
  const id = toId(req.params.id);
  if (!id || !subsStmt.byId.get(id)) fail(404, 'Abonnement introuvable.');
  subsStmt.setActive.run(req.body.active ? 1 : 0, id);
  res.json({ subscription: subsStmt.byId.get(id) });
}));

/* ======================= Paiements ======================= */

const payStmt = {
  byId: db.prepare(`SELECT p.*, o.status AS order_status, o.order_ref FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.id = ?`),
  refund: db.prepare(`UPDATE payments SET status = 'rembourse', refunded_at = datetime('now') WHERE id = ? AND status = 'reussi'`),
  track: db.prepare(`INSERT INTO delivery_tracking (order_id, status, note) VALUES (?, 'annulee', ?)`),
};

// GET /api/admin/payments?status=reussi|rembourse|a_rembourser|en_attente|echoue
router.get('/payments', (req, res) => {
  let sql = `SELECT p.*, o.order_ref, o.status AS order_status, u.name AS customer_name, u.phone AS customer_phone,
      (p.status = 'reussi' AND o.status = 'annulee') AS refund_due
    FROM payments p JOIN orders o ON o.id = p.order_id JOIN users u ON u.id = o.user_id WHERE 1=1`;
  const { status } = req.query;
  const params = [];
  if (status === 'a_rembourser') sql += ` AND p.status = 'reussi' AND o.status = 'annulee'`;
  else if (['reussi', 'rembourse', 'en_attente', 'echoue'].includes(status)) { sql += ' AND p.status = ?'; params.push(status); }
  sql += ' ORDER BY p.created_at DESC, p.id DESC LIMIT 1000';
  res.json({ payments: db.prepare(sql).all(...params) });
});

// POST /api/admin/payments/:id/refund — marque un paiement remboursé (commande annulée uniquement).
// En production, c'est ici qu'on appellerait l'API de remboursement de l'opérateur mobile money.
router.post('/payments/:id/refund', wrap((req, res) => {
  const id = toId(req.params.id);
  const p = id && payStmt.byId.get(id);
  if (!p) fail(404, 'Paiement introuvable.');
  if (p.status !== 'reussi') fail(409, 'Seul un paiement réussi peut être remboursé.');
  if (p.order_status !== 'annulee') fail(409, 'Annulez d\'abord la commande avant de la rembourser.');
  db.transaction(() => {
    payStmt.refund.run(id);
    payStmt.track.run(p.order_id, `Remboursement effectué (${p.transaction_ref}).`);
  })();
  res.json({ payment: payStmt.byId.get(id) });
}));

/* ======================= Catégories ======================= */

const catStmt = {
  all: db.prepare(`SELECT c.*, COUNT(p.id) AS product_count, COUNT(CASE WHEN p.active = 1 THEN 1 END) AS active_count
    FROM categories c LEFT JOIN products p ON p.category_id = c.id GROUP BY c.id ORDER BY c.id`),
  byId: db.prepare('SELECT * FROM categories WHERE id = ?'),
  byName: db.prepare('SELECT id FROM categories WHERE name = ? COLLATE NOCASE AND id != ?'),
  insert: db.prepare('INSERT INTO categories (name, icon) VALUES (?, ?)'),
  update: db.prepare('UPDATE categories SET name = ?, icon = ? WHERE id = ?'),
  used: db.prepare('SELECT COUNT(*) AS c FROM products WHERE category_id = ?'),
  delete: db.prepare('DELETE FROM categories WHERE id = ?'),
};

router.get('/categories', (req, res) => res.json({ categories: catStmt.all.all() }));

function validateCategory(body, id = 0) {
  const name = str(body.name, 60);
  if (!name) fail(400, 'Nom de catégorie requis.');
  if (catStmt.byName.get(name, id)) fail(409, 'Une catégorie porte déjà ce nom.');
  return { name, icon: str(body.icon, 8) || '🥬' };
}

router.post('/categories', wrap((req, res) => {
  const { name, icon } = validateCategory(req.body);
  const info = catStmt.insert.run(name, icon);
  res.status(201).json({ category: catStmt.byId.get(info.lastInsertRowid) });
}));

router.put('/categories/:id', wrap((req, res) => {
  const id = toId(req.params.id);
  if (!id || !catStmt.byId.get(id)) fail(404, 'Catégorie introuvable.');
  const { name, icon } = validateCategory(req.body, id);
  catStmt.update.run(name, icon, id);
  res.json({ category: catStmt.byId.get(id) });
}));

router.delete('/categories/:id', wrap((req, res) => {
  const id = toId(req.params.id);
  if (!id || !catStmt.byId.get(id)) fail(404, 'Catégorie introuvable.');
  const used = catStmt.used.get(id).c;
  if (used > 0) fail(409, `Cette catégorie contient ${used} produit(s) : déplacez-les avant de la supprimer.`);
  catStmt.delete.run(id);
  res.json({ success: true });
}));

/* ======================= Stocks ======================= */

const stockStmt = {
  product: db.prepare('SELECT id, name, stock, unit FROM products WHERE id = ?'),
  apply: db.prepare('UPDATE products SET stock = stock + ? WHERE id = ? AND stock + ? >= 0'),
  insert: db.prepare('INSERT INTO stock_movements (product_id, delta, stock_after, reason, user_id) VALUES (?, ?, ?, ?, ?)'),
  history: db.prepare(`SELECT m.*, p.name AS product_name, p.unit, u.name AS user_name FROM stock_movements m
    JOIN products p ON p.id = m.product_id LEFT JOIN users u ON u.id = m.user_id
    WHERE (? IS NULL OR m.product_id = ?) ORDER BY m.created_at DESC, m.id DESC LIMIT 100`),
};

// POST /api/admin/products/:id/stock  { delta, reason }  — réappro (+) ou perte / inventaire (−)
router.post('/products/:id/stock', wrap((req, res) => {
  const id = toId(req.params.id);
  const product = id && stockStmt.product.get(id);
  if (!product) fail(404, 'Produit introuvable.');
  const delta = toNumber(req.body.delta, { min: -1_000_000, max: 1_000_000 });
  if (delta === null || delta === 0) fail(400, 'Indiquez une quantité non nulle.');
  const reason = str(req.body.reason, 200) || (delta > 0 ? 'Réapprovisionnement' : 'Sortie de stock');
  const after = db.transaction(() => {
    if (stockStmt.apply.run(delta, id, delta).changes === 0) fail(409, `Stock insuffisant : il reste ${product.stock} ${product.unit}.`);
    const stockAfter = stockStmt.product.get(id).stock;
    stockStmt.insert.run(id, delta, stockAfter, reason, req.user.id);
    return stockAfter;
  })();
  res.json({ product_id: id, stock: after });
}));

// GET /api/admin/stock-movements?product_id=
router.get('/stock-movements', (req, res) => {
  const pid = toId(req.query.product_id);
  res.json({ movements: stockStmt.history.all(pid, pid) });
});

/* ======================= Export CSV ======================= */

const csvCell = (v) => {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // neutralise les formules (injection CSV dans Excel)
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// GET /api/admin/orders.csv — export des commandes (séparateur ; pour Excel en français)
router.get('/orders.csv', (req, res) => {
  const rows = db.prepare(`SELECT o.order_ref, o.created_at, u.name AS client, u.phone AS telephone, o.status, o.delivery_status,
      o.total, o.delivery_address, o.delivery_city, o.delivery_type, o.delivery_lat, o.delivery_lng, l.name AS livreur,
      (SELECT GROUP_CONCAT(product_name || ' x' || quantity, ', ') FROM order_items WHERE order_id = o.id) AS articles,
      (SELECT method FROM payments WHERE order_id = o.id AND status IN ('reussi', 'rembourse') LIMIT 1) AS paiement
    FROM orders o JOIN users u ON u.id = o.user_id LEFT JOIN users l ON l.id = o.livreur_id
    ORDER BY o.created_at DESC`).all();
  const head = ['Référence', 'Date', 'Client', 'Téléphone', 'Statut', 'Livraison', 'Total FCFA', 'Adresse', 'Ville', 'Type',
    'Latitude', 'Longitude', 'Livreur', 'Articles', 'Paiement'];
  const keys = ['order_ref', 'created_at', 'client', 'telephone', 'status', 'delivery_status', 'total', 'delivery_address',
    'delivery_city', 'delivery_type', 'delivery_lat', 'delivery_lng', 'livreur', 'articles', 'paiement'];
  const csv = '﻿' + [head.join(';'), ...rows.map((r) => keys.map((k) => csvCell(r[k])).join(';'))].join('\r\n');
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="legema-commandes-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(csv);
});

module.exports = router;
