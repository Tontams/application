const express = require('express');
const db = require('../db/database');

const router = express.Router();
const all = db.prepare('SELECT * FROM categories ORDER BY id');

// GET /api/categories — liste quasi statique : cache navigateur d'une minute.
router.get('/', (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ categories: all.all() });
});

module.exports = router;
