-- ============================================
-- LEGEMA - Schema base de donnees (SQLite)
-- ============================================

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  phone TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'client',   -- client | restaurant | admin | livreur
  address TEXT,
  city TEXT DEFAULT 'Ouagadougou',
  language TEXT DEFAULT 'fr',
  active INTEGER NOT NULL DEFAULT 1,     -- 0 = compte désactivé (jetons refusés)
  last_login_at TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  icon TEXT
);

CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  contact_name TEXT,
  phone TEXT,
  email TEXT,
  address TEXT,
  city TEXT DEFAULT 'Ouagadougou',
  specialty TEXT,               -- ex : Légumes racines, Maraîchage bio...
  notes TEXT,
  active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  category_id INTEGER REFERENCES categories(id),
  supplier_id INTEGER REFERENCES suppliers(id),
  price INTEGER NOT NULL,          -- FCFA
  unit TEXT DEFAULT 'kg',
  stock INTEGER DEFAULT 0,
  season TEXT,
  image_emoji TEXT DEFAULT '🥬',
  description TEXT,
  producer TEXT DEFAULT 'Groupement NAAM',
  stock_alert INTEGER NOT NULL DEFAULT 15,   -- seuil d'alerte de stock faible
  active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_ref TEXT UNIQUE NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'en_attente',
    -- en_attente | confirmee | en_preparation | en_livraison | livree | annulee
  livreur_id INTEGER REFERENCES users(id),          -- livreur assigné (role = 'livreur')
  delivery_status TEXT NOT NULL DEFAULT 'NON_LIVRE',  -- NON_LIVRE | EN_COURS | LIVRE
  total INTEGER NOT NULL,
  delivery_address TEXT NOT NULL,
  delivery_city TEXT DEFAULT 'Ouagadougou',
  delivery_type TEXT DEFAULT 'domicile',   -- domicile | bureau | restaurant
  delivery_lat REAL,                         -- géolocalisation du lieu de livraison (WGS84)
  delivery_lng REAL,
  delivery_accuracy REAL,                    -- précision GPS en mètres (NULL si placé sur la carte)
  location_source TEXT,                      -- gps | carte
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  product_name TEXT NOT NULL,
  quantity REAL NOT NULL,
  unit_price INTEGER NOT NULL,
  subtotal INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  method TEXT NOT NULL,     -- orange_money | moov_money | telecel_money | wave | carte
  amount INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'en_attente',  -- en_attente | reussi | echoue | rembourse
  refunded_at TEXT,
  transaction_ref TEXT,
  phone_number TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS delivery_tracking (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  note TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  frequency TEXT DEFAULT 'hebdomadaire',
  day_of_week TEXT DEFAULT 'lundi',
  basket_json TEXT NOT NULL,   -- JSON array of {product_id, quantity}
  delivery_address TEXT NOT NULL,
  active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);

-- Mouvements de stock manuels (réapprovisionnement, inventaire, perte), saisis par l'admin.
CREATE TABLE IF NOT EXISTS stock_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  delta REAL NOT NULL,
  stock_after REAL NOT NULL,
  reason TEXT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_stock_movements_product ON stock_movements(product_id, created_at);

CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_livreur ON orders(livreur_id);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_supplier ON products(supplier_id);
CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id);
CREATE INDEX IF NOT EXISTS idx_tracking_order ON delivery_tracking(order_id, created_at);
CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
CREATE INDEX IF NOT EXISTS idx_orders_delivery_status ON orders(delivery_status);
CREATE INDEX IF NOT EXISTS idx_products_active_name ON products(active, name);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(status);
