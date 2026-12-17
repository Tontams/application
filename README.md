# 🥬 Legema — MVP prêt à l'emploi

Plateforme de commande et livraison de légumes frais pour Ouagadougou (Burkina Faso).
Connecte les ménages actifs et les restaurants au réseau de producteurs des **Groupements NAAM**,
avec paiement mobile money et suivi de livraison en temps réel.

Cette application est un **MVP complet et fonctionnel** : backend API, base de données,
et interface web, prêts à lancer en local avec deux commandes.

---

## 1. Démarrage rapide

Prérequis : [Node.js](https://nodejs.org) version 18 ou plus.

```bash
cd legema-app
npm install        # installe les dépendances
npm run seed        # facultatif : crée les comptes de démonstration (admin, client, livreurs)
npm start            # démarre le serveur
```

Puis ouvrez **http://localhost:3000** (site client) ou **http://localhost:3000/admin/**
(administration) dans votre navigateur.

Le catalogue (5 catégories, 3 fournisseurs, 35 produits) est **intégré à l'application** :
il est créé automatiquement au premier démarrage, et ajouté à une base existante sans
doublon. Les prix, stocks et suppressions faits dans l'administration ne sont jamais
écrasés. Pour enrichir le catalogue de base plus tard, ajoutez les produits dans
`db/catalogue.js` et augmentez `CATALOGUE_VERSION`.

### Comptes de démonstration

| Rôle    | Email                        | Mot de passe |
|---------|------------------------------|--------------|
| Client  | client@legema.bf             | client123    |
| Admin   | admin@legema.bf              | admin123     |
| Livreur | boubacar.livreur@legema.bf   | livreur123   |
| Livreur | awa.livreur@legema.bf        | livreur123   |

Vous pouvez aussi créer un nouveau compte via "S'inscrire". Connectez-vous en tant
qu'**admin** pour voir apparaître le menu **⚙ Administration** dans la barre de
navigation, qui donne accès à quatre espaces de gestion : Produits, Fournisseurs,
Commandes et Livraisons.

Le paiement mobile money est **simulé** dans ce MVP (Orange Money, Moov Money, Telecel
Money, Wave) : la transaction est automatiquement validée pour permettre de tester tout
le parcours de commande sans connexion réelle aux opérateurs. Voir la section
"Aller en production" pour brancher les vraies API.

---

## 2. Architecture système

```
┌─────────────────────┐        HTTPS/JSON        ┌──────────────────────┐
│  Frontend (SPA)      │ ───────────────────────▶ │   Backend (Express)   │
│  HTML/CSS/JS vanilla  │ ◀─────────────────────── │   REST API            │
│  Hash router          │                           │   JWT auth             │
└─────────────────────┘                           └──────────┬───────────┘
                                                                │
                                                    ┌───────────▼───────────┐
                                                    │  SQLite (better-sqlite3)│
                                                    │  users, products,        │
                                                    │  orders, payments,       │
                                                    │  subscriptions            │
                                                    └────────────────────────┘
                                                                │
                                            (production) ┌──────▼──────┐
                                                          │ Mobile Money │
                                                          │ APIs (Orange,│
                                                          │ Moov, Wave…) │
                                                          └─────────────┘
```

**Choix techniques et raisons :**
- **Express + SQLite (better-sqlite3)** : zéro configuration, base de données dans un
  simple fichier, migration facile vers PostgreSQL/MySQL en changeant uniquement la
  couche `db/`. Idéal pour un MVP et une démo, tient en charge jusqu'à plusieurs
  dizaines de milliers de commandes sans souci.
- **JWT (JSON Web Token)** pour l'authentification : stateless, simple à sécuriser
  derrière HTTPS, fonctionne aussi bien pour une future app mobile.
- **Frontend vanilla JS (pas de framework)** : aucune étape de build, fonctionne
  directement dans le navigateur, facile à reprendre par n'importe quel développeur
  JS. Peut être remplacé par React/Vue plus tard sans changer l'API.
- **Un seul serveur Express** sert à la fois l'API (`/api/*`) et les fichiers statiques
  du frontend (`/public`) : déploiement simplifié (un seul processus à héberger).

---

## 3. Structure des fichiers

```
legema-app/
├── server.js                 # Point d'entrée Express (API + statique)
├── package.json
├── .env.example               # Variables d'environnement
├── db/
│   ├── database.js            # Connexion SQLite + init schéma + migrations légères
│   ├── schema.sql              # Définition des tables
│   ├── catalogue.js            # Catalogue intégré (catégories, fournisseurs, 35 produits)
│   └── seed.js                  # Comptes de démonstration
├── lib/
│   ├── http.js                  # Erreurs HTTP + validation des entrées
│   └── orderStatus.js           # Changement de statut (stock, synchro livraison, suivi)
├── middleware/
│   ├── auth.js                  # Vérification JWT + rôles (compte relu à chaque requête)
│   ├── security.js              # En-têtes de sécurité (CSP…) + limitation de débit
│   └── static.js                # Fichiers du frontend pré-compressés (brotli/gzip)
├── tests/
│   ├── admin.mjs                # Tests de l'API d'administration
│   ├── audit.mjs                # Contrôles sécurité / intégrité de l'API
│   └── flows.mjs                # Parcours nominaux (non-régression)
├── routes/
│   ├── auth.js                   # Inscription / connexion / profil
│   ├── categories.js              # Catégories
│   ├── products.js                # Catalogue produits (CRUD admin)
│   ├── suppliers.js                # Fournisseurs (CRUD admin)
│   ├── orders.js                    # Commandes, annulation, suivi
│   ├── payments.js                   # Paiement mobile money (simulé)
│   ├── subscriptions.js                # Panier hebdomadaire (abonnement)
│   ├── deliveries.js                    # Gestion des livraisons + livreurs (admin)
│   └── admin.js                         # API de l'administration (tableau de bord, comptes…)
└── public/                              # Frontend (servi statiquement)
    ├── index.html                         # Site client
    ├── css/style.css
    ├── js/core.js                         # Code commun : HTML sûr, session, API, cartes
    ├── js/app.js                          # SPA client : catalogue, panier, commande, suivi
    └── admin/                             # Application d'administration (/admin/)
        ├── index.html
        ├── admin.css
        └── admin.js
```

---

## 4. Application d'administration (`/admin/`)

L'administration est une application séparée du site client, servie par le même serveur :
**http://localhost:3000/admin/**. Elle a sa propre page de connexion (réservée au rôle
`admin`, ex. `admin@legema.bf`) ; un admin déjà connecté sur le site y accède directement
via le lien **⚙ Administration**. Navigation par barre latérale (barre défilante sur mobile),
avec des pastilles indiquant ce qui est à traiter.

| Section | Contenu |
|---|---|
| **Tableau de bord** | Chiffre d'affaires (7/30/90 jours, comparaison avec la période précédente), commandes payées, panier moyen, chiffre du jour, clients, abonnements actifs et valeur hebdomadaire ; bloc « À traiter » (livraisons sans livreur, commandes non payées, remboursements, stocks faibles) ; graphique du CA par jour (avec tableau de données), meilleures ventes, stocks faibles, dernières commandes |
| **Commandes** | Toutes les commandes, recherche, filtre par statut, changement de statut, **export CSV** (Excel) |
| **Livraisons** | Carte des points de livraison, assignation des livreurs, statut de livraison, gestion des livreurs |
| **Produits & stocks** | Catalogue complet, seuil d'alerte par produit, filtre « stock faible », **± Stock** (réapprovisionnement, perte, inventaire avec motif), historique des mouvements de stock |
| **Catégories** | Créer, renommer, changer l'icône, supprimer (si vide) |
| **Fournisseurs** | Créer, modifier, désactiver/réactiver |
| **Clients & comptes** | Tous les comptes (clients, restaurants, livreurs, admins) avec nombre de commandes et total dépensé ; fiche détaillée ; changement de rôle, désactivation/réactivation, réinitialisation du mot de passe, création de comptes (mot de passe temporaire affiché une fois) |
| **Abonnements** | Tous les paniers hebdomadaires, valeur par semaine, mise en pause/réactivation |
| **Paiements** | Historique, filtre « à rembourser » (commandes annulées après paiement), enregistrement des remboursements |

Garde-fous : un admin ne peut ni se désactiver ni changer son propre rôle, il reste toujours
au moins un admin actif, et un livreur ayant des livraisons en cours ne peut pas être retiré.
Toutes les routes `/api/admin/*` sont protégées côté serveur par `requireRole('admin')`.

---

## 5. Schéma de base de données

| Table                | Rôle                                                            |
|-----------------------|------------------------------------------------------------------|
| `users`                 | Comptes clients, restaurants, admin, livreurs                     |
| `categories`              | Catégories de légumes (feuilles, racines, fruits, condiments…)      |
| `suppliers`                | Fournisseurs (producteurs / groupements) rattachés aux produits       |
| `products`                  | Catalogue produit : prix, stock, saison, fournisseur                  |
| `orders`                      | Commandes clients, statut, livreur assigné, statut de livraison        |
| `order_items`                   | Lignes de commande (produit, quantité, prix)                            |
| `payments`                        | Transactions mobile money liées à une commande                           |
| `delivery_tracking`                 | Historique des changements de statut (traçabilité livraison)              |
| `subscriptions`                       | Abonnements panier hebdomadaire                                             |

Détail complet dans [`db/schema.sql`](db/schema.sql).

### Cycle de vie d'une commande
```
en_attente → confirmee (après paiement) → en_preparation → en_livraison → livree
                                                                          ↘ annulee
```

### Statut de livraison (`orders.delivery_status`)
Indépendant du statut global de la commande, ce champ reflète l'état côté
livreur et est géré depuis l'onglet **Livraisons** du back-office admin :

```
NON_LIVRE  →  EN_COURS  →  LIVRE
```

Les deux statuts sont synchronisés dans les deux sens (`EN_COURS` ↔ `en_livraison`,
`LIVRE` ↔ `livree`). Annuler une commande restitue son stock ; une commande annulée
ne peut plus changer de statut. Seules les commandes payées apparaissent dans
l'onglet Livraisons.

---

## 6. Points d'accès API (endpoints)

Base URL : `http://localhost:3000/api`

### Authentification
| Méthode | Route              | Description                          | Auth |
|---------|--------------------|---------------------------------------|------|
| POST    | `/auth/register`    | Créer un compte (client/restaurant)     | Non  |
| POST    | `/auth/login`         | Connexion, retourne un token JWT          | Non  |
| GET     | `/auth/me`               | Profil de l'utilisateur connecté            | Oui  |

### Catalogue
| Méthode | Route                         | Description                              | Auth  |
|---------|-------------------------------|--------------------------------------------|-------|
| GET     | `/categories`                    | Liste des catégories                          | Non   |
| GET     | `/products?category=&search=`       | Liste des produits (filtrable)                    | Non   |
| GET     | `/products/:id`                        | Détail d'un produit                                  | Non   |
| POST    | `/products`                               | Créer un produit                                        | Admin |
| PUT     | `/products/:id`                              | Modifier un produit                                        | Admin |
| DELETE  | `/products/:id`                                 | Désactiver un produit                                        | Admin |

### Commandes
| Méthode | Route                    | Description                                   | Auth           |
|---------|--------------------------|-------------------------------------------------|----------------|
| POST    | `/orders`                    | Créer une commande à partir du panier (+ `delivery_lat`, `delivery_lng`, `delivery_accuracy`, `location_source` facultatifs) | Client         |
| GET     | `/orders`                       | Mes commandes (toutes si admin, celles qui lui sont assignées si livreur) | Oui |
| GET     | `/orders/:id`                      | Détail + suivi + paiements d'une commande                  | Propriétaire / admin / livreur assigné |
| POST    | `/orders/:id/cancel`                 | Annuler sa commande non payée (stock restitué)              | Propriétaire   |
| PATCH   | `/orders/:id/status`                  | Changer le statut (livreur : `en_livraison` / `livree` sur ses commandes) | Admin/Livreur  |

### Fournisseurs
| Méthode | Route                    | Description                                | Auth  |
|---------|--------------------------|-----------------------------------------------|-------|
| GET     | `/suppliers?all=1`           | Liste des fournisseurs                            | Admin |
| GET     | `/suppliers/:id`                | Détail d'un fournisseur                              | Admin |
| POST    | `/suppliers`                       | Créer un fournisseur                                    | Admin |
| PUT     | `/suppliers/:id`                      | Modifier un fournisseur                                    | Admin |
| DELETE  | `/suppliers/:id`                         | Supprimer (ou désactiver s'il est encore utilisé)             | Admin |

### Livraisons
| Méthode | Route                              | Description                                          | Auth  |
|---------|-------------------------------------|----------------------------------------------------------|-------|
| GET     | `/deliveries?status=&livreur_id=`       | Liste des commandes avec leur statut de livraison           | Admin |
| PATCH   | `/deliveries/:orderId`                     | Assigner un livreur et/ou changer le statut (NON_LIVRE/EN_COURS/LIVRE) | Admin |
| GET     | `/deliveries/livreurs`                        | Liste des livreurs avec leur charge de travail                    | Admin |
| POST    | `/deliveries/livreurs`                           | Créer un compte livreur (mot de passe temporaire aléatoire renvoyé une fois) | Admin |
| DELETE  | `/deliveries/livreurs/:id`                          | Retirer un livreur (supprimé, ou désactivé s'il a un historique)       | Admin |

### Administration (`/api/admin`, rôle admin)
| Méthode | Route | Description |
|---------|-------|-------------|
| GET | `/admin/dashboard?days=7\|30\|90` | Indicateurs du tableau de bord |
| GET | `/admin/users?role=&status=&search=` | Comptes avec commandes et total dépensé |
| GET | `/admin/users/:id` | Fiche : commandes, livraisons, abonnements |
| POST | `/admin/users` | Créer un compte (tout rôle), mot de passe temporaire |
| PATCH | `/admin/users/:id` | Modifier nom, téléphone, adresse, rôle, statut actif |
| POST | `/admin/users/:id/reset-password` | Nouveau mot de passe temporaire |
| GET / PATCH | `/admin/subscriptions[/:id]` | Lister / mettre en pause les abonnements |
| GET | `/admin/payments?status=reussi\|a_rembourser\|rembourse` | Paiements |
| POST | `/admin/payments/:id/refund` | Marquer remboursé (commande annulée uniquement) |
| GET / POST / PUT / DELETE | `/admin/categories[/:id]` | Gestion des catégories |
| POST | `/admin/products/:id/stock` | Mouvement de stock `{ delta, reason }` |
| GET | `/admin/stock-movements?product_id=` | Historique des mouvements |
| GET | `/admin/orders.csv` | Export CSV des commandes |

### Paiement mobile money
| Méthode | Route                        | Description                                            | Auth   |
|---------|------------------------------|-----------------------------------------------------------|--------|
| POST    | `/payments/initiate`             | Déclenche un paiement (Orange/Moov/Telecel/Wave/carte)        | Client |
| GET     | `/payments/order/:orderId`           | Historique des paiements d'une commande                          | Oui    |

### Abonnements
| Méthode | Route                  | Description                          | Auth   |
|---------|-------------------------|-----------------------------------------|--------|
| POST    | `/subscriptions`             | Créer un abonnement panier hebdomadaire   | Client |
| GET     | `/subscriptions`                | Lister mes abonnements                       | Client |
| PATCH   | `/subscriptions/:id`               | Activer / désactiver un abonnement              | Client |

---

## 7. Structure de l'interface utilisateur

Navigation par ancre (`#/route`), sans rechargement de page :

- `#/` — Accueil (mise en avant, catégories, comment ça marche)
- `#/catalogue` — Catalogue filtrable (catégorie, recherche)
- `#/produit/:id` — Fiche produit détaillée
- `#/panier` — Panier (quantités, suppression, sous-total)
- `#/commander` — Adresse de livraison + choix mobile money
- `#/connexion`, `#/inscription` — Authentification
- `#/commandes` — Historique de mes commandes
- `#/commande/:id` — Suivi détaillé d'une commande (statuts, historique)
- `#/abonnement` — Configuration du panier hebdomadaire

Identité visuelle : palette verte/sauge évoquant le maraîchage local, typographie
**Zilla Slab** (enseignes de marché) pour les titres et **Work Sans** pour le texte
courant.

---

## 7 bis. Géolocalisation des lieux de livraison

À la validation de la commande, le client indique le point exact de livraison sur une
carte (OpenStreetMap, via la bibliothèque Leaflet servie localement) :

- **📍 Utiliser ma position** : position GPS du téléphone, avec sa précision en mètres ;
- ou **toucher la carte / déplacer le repère** pour placer ou corriger le point à la main.

Le dernier point utilisé est proposé par défaut à la commande suivante. Le point est
facultatif ; sans point, une confirmation est demandée.

Le point est visible par le client, l'admin et le livreur assigné uniquement :
- **Admin › Livraisons** : carte de toutes les livraisons (couleur selon le statut) et
  lien « Itinéraire » par commande ;
- **Livreur › Mes livraisons** : carte de ses livraisons à faire ; sur chaque commande,
  bouton **🧭 Itinéraire** qui ouvre la navigation Google Maps.

Colonnes ajoutées à `orders` (migration automatique) : `delivery_lat`, `delivery_lng`
(WGS84, 6 décimales), `delivery_accuracy` (m), `location_source` (`gps` ou `carte`).

> Les navigateurs n'autorisent la géolocalisation que sur **HTTPS** (ou `localhost`).
> Sur `http://192.168.x.x:3000` depuis un téléphone, seul le placement sur la carte
> fonctionne : déployez derrière HTTPS en production. Le fond de carte provient des
> serveurs OpenStreetMap, dont la politique d'usage convient à un trafic modéré ; au-delà,
> prévoir un fournisseur de tuiles dédié (MapTiler, Stadia…).

---

## 8. Sécurité et bonnes pratiques en place

- Mots de passe hachés avec `bcrypt` (asynchrone, ne bloque pas le serveur), 8 caractères minimum.
- JWT signé (HS256 imposé), expirant après 7 jours. Le compte est relu à chaque requête :
  un compte supprimé ou désactivé perd l'accès immédiatement.
- En production (`NODE_ENV=production`), le serveur refuse de démarrer sans `JWT_SECRET` fort.
- Contrôle des rôles sur chaque route sensible ; un livreur ne voit et ne modifie que
  les commandes qui lui sont assignées.
- Stock vérifié et décrémenté dans une seule transaction (`UPDATE … WHERE stock >= ?`),
  lignes en double regroupées, stock restitué à l'annulation.
- Une commande ne peut être payée qu'une fois, et jamais si elle est annulée.
- Validation des entrées côté serveur (types, bornes, longueurs, existence des références).
- Frontend : toutes les données affichées sont échappées (aucune injection HTML/script) ;
  en-tête `Content-Security-Policy` en seconde ligne de défense.
- Limitation des tentatives de connexion (8 échecs / 15 min par IP + email) et du débit API.
- En-têtes `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, HSTS (si HTTPS).
- CORS fermé par défaut (le frontend est servi par le même serveur).

Pour vérifier ces points : démarrez le serveur sur une base de démonstration neuve
(`npm run seed`) puis lancez `npm run test:admin`, `npm run flows` et `npm run audit`
dans un second terminal (base neuve conseillée avant chaque script).
Ces scripts créent des données de test ; `audit` bloque aussi pendant 15 min la connexion
admin depuis votre IP (test anti brute-force). Ne les lancez pas sur la base de production.

---

## 9. Aller en production

Ce MVP est fonctionnel de bout en bout mais simplifie volontairement certains points
pour rester simple à lancer. Avant un déploiement réel, prévoir :

1. **Mobile money réel** : remplacer la simulation dans `routes/payments.js` par les
   véritables appels API (push USSD) d'Orange Money, Moov Money, Telecel Money et
   Wave, puis traiter leurs webhooks de confirmation asynchrones.
2. **Base de données** : migrer de SQLite vers PostgreSQL pour la montée en charge
   (le schéma SQL est directement portable).
3. **Notifications SMS/push** : brancher un fournisseur SMS local pour les
   notifications de suivi de commande évoquées dans le cahier des charges.
4. **Hébergement** : déployer le serveur Node derrière HTTPS (ex. Nginx + Let's
   Encrypt, ou un service comme Render/Railway/VPS local).
5. **Variables d'environnement** : `NODE_ENV=production` et un `JWT_SECRET` fort et unique
   (32 caractères minimum, le serveur refuse de démarrer sinon). Derrière Nginx,
   définir `TRUST_PROXY=1`. Voir `.env.example`.
6. **Comptes de démonstration** : supprimer ou changer les mots de passe des comptes
   créés par `npm run seed` avant toute mise en ligne.

---

## 10. Aligné avec le projet Legema

Cette implémentation couvre les fonctionnalités principales décrites dans le
document de projet : catalogue produit, recherche/filtres, panier et commande,
paiement mobile money (Orange Money, Moov Money, Telecel Money, Wave), suivi de
commande, historique des achats, et abonnement/panier hebdomadaire. La structure
est prête à accueillir la commande vocale et le multilingue (FR/EN) évoqués comme
évolutions futures.
