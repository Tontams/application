const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'legema.db');
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');   // sûr en mode WAL, nettement plus rapide en écriture
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');    // évite les "database is locked" si un script tourne en parallèle

// Migrations légères pour les bases existantes créées avant l'ajout
// des fournisseurs / de la gestion des livraisons / de la désactivation des comptes.
// Elles passent AVANT schema.sql, dont certains index portent sur ces colonnes.
function ensureColumn(table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (cols.length && !cols.includes(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}
ensureColumn('products', 'supplier_id', 'INTEGER REFERENCES suppliers(id)');
ensureColumn('orders', 'livreur_id', 'INTEGER REFERENCES users(id)');
ensureColumn('orders', 'delivery_status', "TEXT NOT NULL DEFAULT 'NON_LIVRE'");
ensureColumn('users', 'active', 'INTEGER NOT NULL DEFAULT 1');
ensureColumn('orders', 'delivery_lat', 'REAL');
ensureColumn('orders', 'delivery_lng', 'REAL');
ensureColumn('orders', 'delivery_accuracy', 'REAL');
ensureColumn('orders', 'location_source', 'TEXT');
ensureColumn('products', 'stock_alert', 'INTEGER NOT NULL DEFAULT 15');
ensureColumn('users', 'last_login_at', 'TEXT');
ensureColumn('payments', 'refunded_at', 'TEXT');

db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));

// Catalogue intégré : catégories, fournisseurs et produits ajoutés automatiquement
// (une seule fois par version du catalogue, sans écraser les modifications de l'admin).
const { applyCatalogue } = require('./catalogue');
const catalogue = applyCatalogue(db);
if (catalogue.applied && (catalogue.productsAdded || catalogue.suppliersAdded)) {
  console.log(`🥬 Catalogue v${catalogue.version} : ${catalogue.productsAdded} produit(s) et ${catalogue.suppliersAdded} fournisseur(s) ajoutés.`);
}

// Unicité des emails sans tenir compte de la casse (Client@x.bf = client@x.bf).
// Hors de schema.sql : sur une base existante contenant des doublons de casse,
// l'index ne peut pas être créé et on ne veut pas bloquer le démarrage pour autant.
try {
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_nocase ON users(email COLLATE NOCASE)');
} catch (err) {
  console.warn('⚠ Emails en doublon (casse différente) dans users : index idx_users_email_nocase non créé.');
}

// Fermeture propre : vide le journal WAL et met à jour les statistiques du planificateur.
function close() {
  if (!db.open) return;
  try { db.pragma('optimize'); db.pragma('wal_checkpoint(TRUNCATE)'); } catch (_) { /* ignore */ }
  db.close();
}
db.closeGracefully = close;

module.exports = db;
