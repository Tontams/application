// Comptes de démonstration (admin, client, livreurs).
// Le catalogue (catégories, fournisseurs, produits) n'a plus besoin de ce script :
// il est intégré à l'application et ajouté automatiquement au démarrage (db/catalogue.js).
// Ne lancez pas ce script en production : les mots de passe de démo sont publics.
const db = require('./database');
const bcrypt = require('bcryptjs');

const seed = db.transaction(() => {
  // Admin demo account
  const existingAdmin = db.prepare('SELECT id FROM users WHERE email = ?').get('admin@legema.bf');
  if (!existingAdmin) {
    const hash = bcrypt.hashSync('admin123', 10);
    db.prepare(`INSERT INTO users (name, email, phone, password_hash, role, city)
      VALUES (?, ?, ?, ?, 'admin', 'Ouagadougou')`)
      .run('Administrateur Legema', 'admin@legema.bf', '+22670000000', hash);
    console.log('✔ Compte admin créé (admin@legema.bf / admin123)');
  }

  // Demo client account
  const existingClient = db.prepare('SELECT id FROM users WHERE email = ?').get('client@legema.bf');
  if (!existingClient) {
    const hash = bcrypt.hashSync('client123', 10);
    db.prepare(`INSERT INTO users (name, email, phone, password_hash, role, address, city)
      VALUES (?, ?, ?, ?, 'client', ?, 'Ouagadougou')`)
      .run('Aïcha Client', 'client@legema.bf', '+22670111111', hash, 'Secteur 15, Ouagadougou');
    console.log('✔ Compte client démo créé (client@legema.bf / client123)');
  }

  // Demo livreur accounts (delivery agents)
  const livreurs = [
    { name: 'Boubacar Sawadogo', email: 'boubacar.livreur@legema.bf', phone: '+22670222222' },
    { name: 'Awa Zongo', email: 'awa.livreur@legema.bf', phone: '+22670333333' },
  ];
  livreurs.forEach(l => {
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(l.email);
    if (!existing) {
      const hash = bcrypt.hashSync('livreur123', 10);
      db.prepare(`INSERT INTO users (name, email, phone, password_hash, role, city)
        VALUES (?, ?, ?, ?, 'livreur', 'Ouagadougou')`)
        .run(l.name, l.email, l.phone, hash);
    }
  });
  console.log('✔ Comptes livreurs démo créés (mot de passe : livreur123)');
});

seed();
console.log('✅ Seed terminé.');
