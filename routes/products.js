const express = require('express');
const db = require('../db/database');
const { requireAuth, optionalAuth, requireRole } = require('../middleware/auth');
const { wrap, fail, toId, toNumber, str } = require('../lib/http');

const router = express.Router();

const SELECT = `SELECT p.*, c.name AS category_name, s.name AS supplier_name FROM products p
  LEFT JOIN categories c ON p.category_id = c.id
  LEFT JOIN suppliers s ON p.supplier_id = s.id`;

const stmt = {
  byId: db.prepare(`${SELECT} WHERE p.id = ?`),
  raw: db.prepare('SELECT * FROM products WHERE id = ?'),
  category: db.prepare('SELECT id FROM categories WHERE id = ?'),
  supplier: db.prepare('SELECT id FROM suppliers WHERE id = ?'),
  insert: db.prepare(`INSERT INTO products (name, category_id, supplier_id, price, unit, stock, stock_alert, season, image_emoji, description, producer)
    VALUES (@name, @category_id, @supplier_id, @price, @unit, @stock, @stock_alert, @season, @image_emoji, @description, @producer)`),
  used: db.prepare('SELECT COUNT(*) AS c FROM order_items WHERE product_id = ?'),
  hardDelete: db.prepare('DELETE FROM products WHERE id = ?'),
  movement: db.prepare('INSERT INTO stock_movements (product_id, delta, stock_after, reason, user_id) VALUES (?, ?, ?, ?, ?)'),
  softDelete: db.prepare('UPDATE products SET active = 0 WHERE id = ?'),
};

// Les requêtes de liste sont mises en cache par combinaison de filtres (au plus 16 formes).
const listCache = new Map();
function listStatement(key, sql) {
  if (!listCache.has(key)) listCache.set(key, db.prepare(sql));
  return listCache.get(key);
}

/**
 * Valide les champs d'un produit. En mode partiel (PUT), seuls les champs présents sont contrôlés.
 * Retourne un objet ne contenant que des valeurs sûres.
 */
function validateProduct(body, partial) {
  const out = {};
  const has = (f) => body[f] !== undefined;

  if (!partial || has('name')) {
    out.name = str(body.name, 100);
    if (!out.name) fail(400, 'Le nom du produit est requis.');
  }
  if (!partial || has('price')) {
    out.price = toNumber(body.price, { min: 1, max: 10_000_000, integer: true });
    if (out.price === null) fail(400, 'Le prix doit être un nombre entier de FCFA supérieur à 0.');
  }
  if (!partial || has('stock')) {
    out.stock = has('stock') ? toNumber(body.stock, { min: 0, max: 1_000_000 }) : 0;
    if (out.stock === null) fail(400, 'Le stock doit être un nombre positif ou nul.');
  }
  if (!partial || has('stock_alert')) {
    out.stock_alert = has('stock_alert') ? toNumber(body.stock_alert, { min: 0, max: 1_000_000, integer: true }) : 15;
    if (out.stock_alert === null) fail(400, 'Le seuil d\'alerte doit être un entier positif ou nul.');
  }
  for (const [field, table] of [['category_id', 'category'], ['supplier_id', 'supplier']]) {
    if (!partial || has(field)) {
      if (body[field] === null || body[field] === '' || body[field] === undefined) { out[field] = null; continue; }
      const id = toId(body[field]);
      if (!id || !stmt[table].get(id)) fail(400, field === 'category_id' ? 'Catégorie inconnue.' : 'Fournisseur inconnu.');
      out[field] = id;
    }
  }
  const texts = { unit: [20, 'kg'], season: [40, 'toute saison'], image_emoji: [8, '🥬'], description: [1000, ''], producer: [100, 'Groupement NAAM'] };
  for (const [field, [max, def]] of Object.entries(texts)) {
    if (!partial || has(field)) out[field] = str(body[field], max) || (field === 'description' ? '' : def);
  }
  if (has('active')) out.active = body.active ? 1 : 0;
  return out;
}

// GET /api/products?category=&search=&maxPrice=&season=&all=1   (all=1 réservé à l'admin)
router.get('/', optionalAuth, (req, res) => {
  const { category, search, maxPrice, season } = req.query;
  const showAll = req.query.all && req.user && req.user.role === 'admin';
  let sql = `${SELECT} WHERE 1=1`;
  let key = '';
  const params = [];
  if (!showAll) { sql += ' AND p.active = 1'; key += 'a'; }
  if (category) { sql += ' AND c.name = ?'; params.push(String(category)); key += 'c'; }
  if (search) {
    sql += " AND (p.name LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\')";
    const term = `%${String(search).slice(0, 100).replace(/[\\%_]/g, '\\$&')}%`;
    params.push(term, term); key += 's';
  }
  const max = toNumber(maxPrice);
  if (max !== null) { sql += ' AND p.price <= ?'; params.push(max); key += 'm'; }
  if (season) { sql += ' AND p.season = ?'; params.push(String(season)); key += 'z'; }
  sql += ' ORDER BY p.name';

  res.json({ products: listStatement(key, sql).all(...params) });
});

// GET /api/products/:id
router.get('/:id', wrap((req, res) => {
  const id = toId(req.params.id);
  const product = id && stmt.byId.get(id);
  if (!product) fail(404, 'Produit introuvable.');
  res.json({ product });
}));

// POST /api/products (admin)
router.post('/', requireAuth, requireRole('admin'), wrap((req, res) => {
  const data = validateProduct(req.body, false);
  const info = stmt.insert.run(data);
  res.status(201).json({ product: stmt.byId.get(info.lastInsertRowid) });
}));

// PUT /api/products/:id (admin)
router.put('/:id', requireAuth, requireRole('admin'), wrap((req, res) => {
  const id = toId(req.params.id);
  const before = id && stmt.raw.get(id);
  if (!before) fail(404, 'Produit introuvable.');
  const data = validateProduct(req.body, true);
  const fields = Object.keys(data); // uniquement des noms de colonnes connus (validateProduct)
  if (fields.length === 0) fail(400, 'Aucune donnée à mettre à jour.');
  db.transaction(() => {
    db.prepare(`UPDATE products SET ${fields.map(f => `${f} = @${f}`).join(', ')} WHERE id = @id`).run({ ...data, id });
    // Toute correction de stock depuis la fiche produit est tracée.
    if (data.stock !== undefined && data.stock !== before.stock) {
      stmt.movement.run(id, data.stock - before.stock, data.stock, 'Correction depuis la fiche produit', req.user.id);
    }
  })();
  res.json({ product: stmt.byId.get(id) });
}));

// DELETE /api/products/:id (admin)
// Par défaut : désactivation (conserve l'historique des commandes).
// ?hard=1 : suppression définitive, uniquement si le produit n'a jamais été commandé.
router.delete('/:id', requireAuth, requireRole('admin'), wrap((req, res) => {
  const id = toId(req.params.id);
  if (!id || !stmt.raw.get(id)) fail(404, 'Produit introuvable.');
  if (req.query.hard === '1') {
    if (stmt.used.get(id).c > 0) {
      fail(409, 'Ce produit a déjà été commandé et ne peut pas être supprimé définitivement. Utilisez la désactivation.');
    }
    stmt.hardDelete.run(id);
    return res.json({ success: true, deleted: 'hard' });
  }
  stmt.softDelete.run(id);
  res.json({ success: true, deleted: 'soft' });
}));

module.exports = router;
