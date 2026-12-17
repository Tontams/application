// Catalogue de base de Legema : catégories, fournisseurs et produits.
// Appliqué automatiquement au démarrage du serveur (voir applyCatalogue dans db/database.js) :
// aucune commande à lancer pour que le catalogue soit présent.
//
// Pour ajouter des produits plus tard : ajoutez-les ci-dessous ET augmentez CATALOGUE_VERSION.
// Au démarrage suivant, seuls les éléments absents (comparaison par nom) sont ajoutés ;
// les prix, stocks et produits modifiés ou supprimés dans l'administration ne sont jamais touchés.

const CATALOGUE_VERSION = 2;

const categories = [
  { name: 'Légumes feuilles', icon: '🥬' },
  { name: 'Légumes racines', icon: '🥕' },
  { name: 'Légumes fruits', icon: '🍅' },
  { name: 'Condiments & Aromates', icon: '🌿' },
  { name: 'Paniers & Abonnements', icon: '🧺' },
];

const suppliers = [
  { name: 'Groupement NAAM - Antenne Ouaga Nord', contact_name: 'Salifou Ouédraogo', phone: '+22670123456', email: 'contact@naam-nord.bf', address: 'Route de Kaya, Ouagadougou', city: 'Ouagadougou', specialty: 'Légumes racines & feuilles', notes: 'Partenaire logistique historique, 4 000 antennes locales.' },
  { name: 'Groupement NAAM - Antenne Bobo', contact_name: 'Fatimata Traoré', phone: '+22670234567', email: 'contact@naam-bobo.bf', address: 'Secteur 5, Bobo-Dioulasso', city: 'Bobo-Dioulasso', specialty: 'Légumes fruits', notes: 'Approvisionnement pour l\'extension Année 3.' },
  { name: 'Coopérative Maraîchère du Kadiogo', contact_name: 'Issa Kaboré', phone: '+22676345678', email: 'coop.kadiogo@gmail.com', address: 'Komsilga, Ouagadougou', city: 'Ouagadougou', specialty: 'Condiments & Aromates', notes: null },
];

const products = [
  { name: 'Tomates fraîches', category: 'Légumes fruits', supplier: 'Groupement NAAM - Antenne Bobo', price: 800, unit: 'kg', stock: 120, season: 'toute saison', emoji: '🍅', description: 'Tomates rouges bien mûres, cueillies le jour même auprès des Groupements NAAM.' },
  { name: 'Oignons', category: 'Légumes racines', supplier: 'Groupement NAAM - Antenne Ouaga Nord', price: 600, unit: 'kg', stock: 200, season: 'toute saison', emoji: '🧅', description: 'Oignons locaux, fermes et parfumés.' },
  { name: 'Pommes de terre', category: 'Légumes racines', supplier: 'Groupement NAAM - Antenne Ouaga Nord', price: 700, unit: 'kg', stock: 150, season: 'toute saison', emoji: '🥔', description: 'Pommes de terre calibrées, idéales pour tous vos plats.' },
  { name: 'Carottes', category: 'Légumes racines', supplier: 'Groupement NAAM - Antenne Ouaga Nord', price: 650, unit: 'kg', stock: 100, season: 'saison sèche', emoji: '🥕', description: 'Carottes croquantes, riches en vitamines.' },
  { name: 'Choux', category: 'Légumes feuilles', supplier: 'Groupement NAAM - Antenne Ouaga Nord', price: 500, unit: 'pièce', stock: 80, season: 'toute saison', emoji: '🥬', description: 'Choux pommés bien fermes.' },
  { name: 'Laitue', category: 'Légumes feuilles', supplier: 'Groupement NAAM - Antenne Ouaga Nord', price: 400, unit: 'pièce', stock: 90, season: 'toute saison', emoji: '🥬', description: 'Laitue fraîche pour vos salades.' },
  { name: 'Épinards / Feuilles de baobab', category: 'Légumes feuilles', supplier: 'Groupement NAAM - Antenne Ouaga Nord', price: 350, unit: 'botte', stock: 100, season: 'saison des pluies', emoji: '🌿', description: 'Feuilles fraîches locales, riches en fer.' },
  { name: 'Aubergines locales', category: 'Légumes fruits', supplier: 'Groupement NAAM - Antenne Bobo', price: 550, unit: 'kg', stock: 70, season: 'toute saison', emoji: '🍆', description: 'Aubergines africaines, parfaites pour les sauces.' },
  { name: 'Piments frais', category: 'Condiments & Aromates', supplier: 'Coopérative Maraîchère du Kadiogo', price: 1200, unit: 'kg', stock: 50, season: 'toute saison', emoji: '🌶️', description: 'Piments frais bien relevés.' },
  { name: 'Gombo', category: 'Légumes fruits', supplier: 'Groupement NAAM - Antenne Bobo', price: 600, unit: 'kg', stock: 60, season: 'saison des pluies', emoji: '🫛', description: 'Gombo frais, idéal pour la sauce.' },
  { name: 'Concombres', category: 'Légumes fruits', supplier: 'Groupement NAAM - Antenne Bobo', price: 500, unit: 'kg', stock: 85, season: 'saison sèche', emoji: '🥒', description: 'Concombres croquants et rafraîchissants.' },
  { name: 'Gingembre & Ail', category: 'Condiments & Aromates', supplier: 'Coopérative Maraîchère du Kadiogo', price: 1500, unit: 'kg', stock: 40, season: 'toute saison', emoji: '🧄', description: 'Ail et gingembre frais pour relever vos plats.' },
  { name: 'Panier famille (hebdo)', category: 'Paniers & Abonnements', supplier: null, price: 7500, unit: 'panier', stock: 999, season: 'toute saison', emoji: '🧺', description: 'Panier varié de légumes de saison, livré chaque semaine.' },
  { name: 'Panier restaurant (quotidien)', category: 'Paniers & Abonnements', supplier: null, price: 25000, unit: 'panier', stock: 999, season: 'toute saison', emoji: '🧺', description: 'Panier volumineux adapté aux besoins des restaurants, livraison quotidienne.' },  // --- Produits ajoutés au catalogue (v1.2) ---
  // Légumes feuilles
  { name: 'Feuilles d\'oseille (bissap)', category: 'Légumes feuilles', supplier: 'Groupement NAAM - Antenne Ouaga Nord', price: 250, unit: 'botte', stock: 120, season: 'saison des pluies', emoji: '🌿', description: 'Feuilles acidulées d\'oseille de Guinée, pour la sauce oseille et le riz gras.' },
  { name: 'Feuilles d\'amarante', category: 'Légumes feuilles', supplier: 'Coopérative Maraîchère du Kadiogo', price: 250, unit: 'botte', stock: 80, season: 'saison des pluies', emoji: '🌿', description: 'Feuilles tendres d\'amarante, à cuisiner en sauce ou sautées.' },
  { name: 'Feuilles de haricot (bourgou)', category: 'Légumes feuilles', supplier: 'Groupement NAAM - Antenne Ouaga Nord', price: 300, unit: 'botte', stock: 60, season: 'saison des pluies', emoji: '🌿', description: 'Jeunes feuilles de niébé, riches en protéines, pour les sauces traditionnelles.' },
  { name: 'Salade frisée', category: 'Légumes feuilles', supplier: 'Coopérative Maraîchère du Kadiogo', price: 450, unit: 'pièce', stock: 50, season: 'saison sèche', emoji: '🥬', description: 'Salade croquante des maraîchers du Kadiogo.' },
  // Légumes racines et tubercules
  { name: 'Patates douces', category: 'Légumes racines', supplier: 'Groupement NAAM - Antenne Bobo', price: 500, unit: 'kg', stock: 140, season: 'toute saison', emoji: '🍠', description: 'Patates douces à chair orange, à bouillir, frire ou rôtir.' },
  { name: 'Igname', category: 'Légumes racines', supplier: 'Groupement NAAM - Antenne Bobo', price: 600, unit: 'kg', stock: 90, season: 'saison sèche', emoji: '🍠', description: 'Igname ferme, pour le foutou, les frites ou en ragoût.' },
  { name: 'Manioc', category: 'Légumes racines', supplier: 'Groupement NAAM - Antenne Bobo', price: 400, unit: 'kg', stock: 100, season: 'toute saison', emoji: '🥔', description: 'Racines de manioc fraîches, à consommer bouillies ou frites.' },
  { name: 'Betteraves', category: 'Légumes racines', supplier: 'Coopérative Maraîchère du Kadiogo', price: 700, unit: 'kg', stock: 45, season: 'saison sèche', emoji: '🥗', description: 'Betteraves rouges, en salade ou cuites.' },
  // Légumes fruits
  { name: 'Poivrons', category: 'Légumes fruits', supplier: 'Coopérative Maraîchère du Kadiogo', price: 1000, unit: 'kg', stock: 60, season: 'saison sèche', emoji: '🫑', description: 'Poivrons verts et rouges, charnus et parfumés.' },
  { name: 'Haricots verts', category: 'Légumes fruits', supplier: 'Groupement NAAM - Antenne Ouaga Nord', price: 1000, unit: 'kg', stock: 55, season: 'saison sèche', emoji: '🫛', description: 'Haricots verts fins, cueillis à la main.' },
  { name: 'Courgettes', category: 'Légumes fruits', supplier: 'Coopérative Maraîchère du Kadiogo', price: 700, unit: 'kg', stock: 50, season: 'saison sèche', emoji: '🥒', description: 'Courgettes tendres, à poêler ou en gratin.' },
  { name: 'Courge (potiron)', category: 'Légumes fruits', supplier: 'Groupement NAAM - Antenne Bobo', price: 450, unit: 'kg', stock: 70, season: 'saison des pluies', emoji: '🎃', description: 'Courge locale à chair douce, pour soupes et sauces.' },
  { name: 'Maïs frais', category: 'Légumes fruits', supplier: 'Groupement NAAM - Antenne Bobo', price: 150, unit: 'pièce', stock: 200, season: 'saison des pluies', emoji: '🌽', description: 'Épis de maïs frais, à griller ou à bouillir.' },
  { name: 'Aubergines violettes', category: 'Légumes fruits', supplier: 'Coopérative Maraîchère du Kadiogo', price: 650, unit: 'kg', stock: 50, season: 'saison sèche', emoji: '🍆', description: 'Grosses aubergines violettes, pour ragoûts et grillades.' },
  // Condiments & aromates
  { name: 'Persil', category: 'Condiments & Aromates', supplier: 'Coopérative Maraîchère du Kadiogo', price: 200, unit: 'botte', stock: 80, season: 'toute saison', emoji: '🌿', description: 'Persil frais en botte.' },
  { name: 'Menthe fraîche', category: 'Condiments & Aromates', supplier: 'Coopérative Maraîchère du Kadiogo', price: 200, unit: 'botte', stock: 70, season: 'toute saison', emoji: '🌿', description: 'Menthe parfumée, pour le thé et les salades.' },
  { name: 'Ciboule (oignon vert)', category: 'Condiments & Aromates', supplier: 'Coopérative Maraîchère du Kadiogo', price: 200, unit: 'botte', stock: 70, season: 'toute saison', emoji: '🧅', description: 'Ciboule fraîche pour relever sauces et salades.' },
  { name: 'Citrons verts', category: 'Condiments & Aromates', supplier: 'Groupement NAAM - Antenne Bobo', price: 800, unit: 'kg', stock: 60, season: 'toute saison', emoji: '🍋', description: 'Citrons verts juteux, pour assaisonnements et boissons.' },
  { name: 'Soumbala', category: 'Condiments & Aromates', supplier: 'Groupement NAAM - Antenne Ouaga Nord', price: 500, unit: 'sachet', stock: 100, season: 'toute saison', emoji: '🫙', description: 'Graines de néré fermentées, le condiment traditionnel des sauces burkinabè (sachet de 100 g).' },
  // Paniers
  { name: 'Panier découverte', category: 'Paniers & Abonnements', supplier: null, price: 4000, unit: 'panier', stock: 999, season: 'toute saison', emoji: '🧺', description: 'Petit assortiment de saison pour 1 à 2 personnes : idéal pour découvrir Legema.' },
  { name: 'Panier sauce', category: 'Paniers & Abonnements', supplier: null, price: 3500, unit: 'panier', stock: 999, season: 'toute saison', emoji: '🧺', description: 'Tout pour une sauce maison : tomates, oignons, piment, gombo, aubergines locales et soumbala.' },
];

/**
 * Ajoute à la base les catégories, fournisseurs et produits du catalogue qui n'y sont pas encore.
 * N'agit qu'une fois par version de catalogue (mémorisée dans la table app_meta).
 */
function applyCatalogue(db) {
  db.exec('CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT)');
  const current = Number((db.prepare(`SELECT value FROM app_meta WHERE key = 'catalogue_version'`).get() || {}).value || 0);
  if (current >= CATALOGUE_VERSION) return { applied: false };

  const q = {
    category: db.prepare('INSERT OR IGNORE INTO categories (name, icon) VALUES (?, ?)'),
    categoryId: db.prepare('SELECT id FROM categories WHERE name = ?'),
    supplierId: db.prepare('SELECT id FROM suppliers WHERE name = ?'),
    supplier: db.prepare(`INSERT INTO suppliers (name, contact_name, phone, email, address, city, specialty, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),
    productExists: db.prepare('SELECT id FROM products WHERE name = ? COLLATE NOCASE'),
    product: db.prepare(`INSERT INTO products (name, category_id, supplier_id, price, unit, stock, season, image_emoji, description)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    version: db.prepare(`INSERT INTO app_meta (key, value) VALUES ('catalogue_version', ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`),
  };

  return db.transaction(() => {
    categories.forEach((c) => q.category.run(c.name, c.icon));
    let suppliersAdded = 0;
    suppliers.forEach((s) => {
      if (q.supplierId.get(s.name)) return;
      q.supplier.run(s.name, s.contact_name, s.phone, s.email, s.address, s.city, s.specialty, s.notes || null);
      suppliersAdded++;
    });
    let productsAdded = 0;
    products.forEach((p) => {
      if (q.productExists.get(p.name)) return;
      const cat = q.categoryId.get(p.category);
      const sup = p.supplier ? q.supplierId.get(p.supplier) : null;
      q.product.run(p.name, cat ? cat.id : null, sup ? sup.id : null, p.price, p.unit, p.stock, p.season, p.emoji, p.description);
      productsAdded++;
    });
    q.version.run(String(CATALOGUE_VERSION));
    return { applied: true, version: CATALOGUE_VERSION, suppliersAdded, productsAdded };
  })();
}

module.exports = { CATALOGUE_VERSION, categories, suppliers, products, applyCatalogue };
