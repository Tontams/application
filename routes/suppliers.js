const express = require('express');
const db = require('../db/database');
const { requireAuth, requireRole } = require('../middleware/auth');
const { wrap, fail, toId, str, normalizeEmail, isEmail, normalizePhone } = require('../lib/http');

const router = express.Router();
router.use(requireAuth, requireRole('admin')); // donnée interne de gestion

const stmt = {
  all: db.prepare('SELECT * FROM suppliers ORDER BY name'),
  active: db.prepare('SELECT * FROM suppliers WHERE active = 1 ORDER BY name'),
  byId: db.prepare('SELECT * FROM suppliers WHERE id = ?'),
  productCount: db.prepare('SELECT COUNT(*) AS c FROM products WHERE supplier_id = ?'),
  insert: db.prepare(`INSERT INTO suppliers (name, contact_name, phone, email, address, city, specialty, notes)
    VALUES (@name, @contact_name, @phone, @email, @address, @city, @specialty, @notes)`),
  deactivate: db.prepare('UPDATE suppliers SET active = 0 WHERE id = ?'),
  delete: db.prepare('DELETE FROM suppliers WHERE id = ?'),
};

const TEXT_FIELDS = { contact_name: 100, address: 255, city: 80, specialty: 100, notes: 1000 };

function validateSupplier(body, partial) {
  const out = {};
  const has = (f) => body[f] !== undefined;
  if (!partial || has('name')) {
    out.name = str(body.name, 120);
    if (!out.name) fail(400, 'Le nom du fournisseur est requis.');
  }
  if (!partial || has('phone')) {
    out.phone = normalizePhone(body.phone);
    if (!out.phone) fail(400, 'Téléphone du fournisseur requis ou invalide.');
  }
  if (!partial || has('email')) {
    out.email = normalizeEmail(body.email) || null;
    if (out.email && !isEmail(out.email)) fail(400, 'Adresse email invalide.');
  }
  for (const [f, max] of Object.entries(TEXT_FIELDS)) {
    if (!partial || has(f)) out[f] = str(body[f], max) || (f === 'city' ? 'Ouagadougou' : null);
  }
  if (has('active')) out.active = body.active ? 1 : 0;
  return out;
}

// GET /api/suppliers?all=1
router.get('/', (req, res) => {
  res.json({ suppliers: (req.query.all ? stmt.all : stmt.active).all() });
});

// GET /api/suppliers/:id
router.get('/:id', wrap((req, res) => {
  const id = toId(req.params.id);
  const supplier = id && stmt.byId.get(id);
  if (!supplier) fail(404, 'Fournisseur introuvable.');
  res.json({ supplier: { ...supplier, product_count: stmt.productCount.get(id).c } });
}));

// POST /api/suppliers
router.post('/', wrap((req, res) => {
  const info = stmt.insert.run(validateSupplier(req.body, false));
  res.status(201).json({ supplier: stmt.byId.get(info.lastInsertRowid) });
}));

// PUT /api/suppliers/:id
router.put('/:id', wrap((req, res) => {
  const id = toId(req.params.id);
  if (!id || !stmt.byId.get(id)) fail(404, 'Fournisseur introuvable.');
  const data = validateSupplier(req.body, true);
  const fields = Object.keys(data);
  if (fields.length === 0) fail(400, 'Aucune donnée à mettre à jour.');
  db.prepare(`UPDATE suppliers SET ${fields.map(f => `${f} = @${f}`).join(', ')} WHERE id = @id`).run({ ...data, id });
  res.json({ supplier: stmt.byId.get(id) });
}));

// DELETE /api/suppliers/:id
// Suppression définitive si aucun produit ne lui est rattaché, sinon désactivation.
router.delete('/:id', wrap((req, res) => {
  const id = toId(req.params.id);
  if (!id || !stmt.byId.get(id)) fail(404, 'Fournisseur introuvable.');
  const linked = stmt.productCount.get(id).c;
  if (linked > 0) {
    stmt.deactivate.run(id);
    return res.json({ success: true, deleted: 'soft', message: `Fournisseur désactivé (${linked} produit(s) encore rattaché(s)).` });
  }
  stmt.delete.run(id);
  res.json({ success: true, deleted: 'hard' });
}));

module.exports = router;
