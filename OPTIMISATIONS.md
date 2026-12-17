# Legema : analyse et optimisation (v1.1.0)

## Résumé

L'application (Express + SQLite + SPA en JavaScript natif) est bien structurée et
fonctionnelle, mais l'analyse a révélé des failles importantes, toutes reproduites
avant correction :

| Contrôle | Avant | Après |
|---|---|---|
| Audit sécurité / intégrité (`tests/audit.mjs`) | 0 / 15 | 15 / 15 |
| Parcours nominaux (`tests/flows.mjs`) | non applicable | 33 / 33 |
| Scripts injectés exécutés dans la session admin (test navigateur) | 5 | 0 |
| Navigation visible sur téléphone | non | oui |
| Poids transféré du frontend (HTML + CSS + JS) | ≈ 64 Ko | ≈ 17 Ko (brotli) |

Aucune dépendance n'a été ajoutée pour les corrections (`uuid`, devenue inutile, a été
retirée) ; la géolocalisation ajoute `leaflet` (carte).
La base existante est migrée automatiquement au démarrage, sans perte de données.

---

## 1. Problèmes critiques corrigés

### 1.1 Injection de script (XSS stockée) : prise de contrôle du compte admin
Le frontend insérait toutes les données (nom du client, adresse, notes, noms de
produits…) dans la page avec `innerHTML`, sans échappement. Un client pouvait
s'inscrire avec un nom contenant du code, et ce code s'exécutait dès que l'admin
ouvrait l'onglet Commandes ou Livraisons. Le jeton admin, stocké dans
`localStorage`, pouvait alors être volé.

**Correction** : un gabarit `html\`…\`` échappe automatiquement chaque valeur
insérée dans `public/js/app.js`, et une politique `Content-Security-Policy`
interdit tout script qui ne vient pas du serveur.

### 1.2 Stock négatif
Envoyer deux fois le même produit dans une commande contournait le contrôle de stock :
on obtenait un stock de 40 → −30. Le contrôle était aussi fait hors de la transaction.

**Correction** : les lignes sont regroupées par produit, puis la décrémentation se fait
dans la transaction avec `UPDATE … WHERE stock >= ?`. Si le stock manque, la commande
entière est annulée.

### 1.3 Double paiement / paiement d'une commande annulée
On pouvait payer plusieurs fois la même commande, y compris une commande annulée ou
déjà livrée. Dans ce dernier cas, le paiement la faisait même revenir à « confirmée ».

**Correction** : le paiement est accepté seulement si la commande est `en_attente`
et qu'aucun paiement n'a déjà réussi (dans une transaction).

### 1.4 Livreurs : accès à toutes les commandes
Un livreur voyait toutes les commandes, avec le nom et le téléphone de tous les clients,
et pouvait changer le statut de n'importe laquelle, y compris l'annuler.

**Correction** : un livreur ne voit que les commandes qui lui sont assignées. Il ne peut
que les passer « en livraison » ou « livrée ».

### 1.5 Comptes supprimés toujours actifs
Le jeton JWT restait valable 7 jours après la suppression d'un compte, et un
changement de rôle ne prenait effet qu'à la reconnexion.

**Correction** : le compte est relu à chaque requête (index SQL, coût négligeable) ;
une colonne `users.active` permet de désactiver un compte.

### 1.6 Mots de passe et secrets
- Les nouveaux livreurs recevaient tous le mot de passe `livreur123`. Ils reçoivent
  maintenant un mot de passe aléatoire, montré une seule fois à l'admin.
- Le secret JWT de démonstration était codé en dur. En production, le serveur refuse
  désormais de démarrer sans un `JWT_SECRET` d'au moins 32 caractères.
- Aucune limite sur les tentatives de connexion. Maintenant : 8 échecs par IP et par
  email sur 15 minutes. La clé combinée évite de bloquer tous les clients qui partagent
  la même IP d'opérateur mobile.
- Mot de passe minimum porté de 6 à 8 caractères ; email insensible à la casse.

---

## 2. Bugs fonctionnels corrigés

| Problème | Correction |
|---|---|
| Annuler une commande ne rendait pas le stock | Stock restitué, note « remboursement à effectuer » si elle était payée |
| Passer une commande à « livrée » laissait le statut de livraison à « Non livré » | Synchronisation dans les deux sens (`lib/orderStatus.js`) |
| Retirer un livreur ayant déjà livré provoquait une erreur 500 (clé étrangère) | Livreur désactivé : l'historique garde son nom |
| Quantité non numérique → erreur 500 | Validation, réponse 400 avec message clair |
| Quantités décimales acceptées pour les produits à la pièce | Décimales autorisées seulement pour les produits au kg |
| Prix négatif, catégorie ou fournisseur inexistants acceptés | Validation de tous les champs produit et fournisseur |
| Abonnement accepté avec des produits inexistants | Validation du panier, de la fréquence et du jour |
| JSON mal formé → erreur 500 | Réponse 400 |
| Paiement échoué après création de commande : chaque nouvel essai créait une commande de plus et bloquait du stock | La commande en attente est réutilisée ; un client peut annuler sa commande non payée |
| Panier stocké avec des prix figés dans le navigateur | Prix, stock et disponibilité rafraîchis à l'ouverture du panier |
| `?all=1` montrait les produits désactivés à tout le monde | Réservé à l'admin |
| Recherche avec `%` ou `_` : résultats faux | Caractères spéciaux échappés |
| Message « Livreur retiré » affiché lors d'une assignation | Corrigé |

---

## 3. Performance

- **Frontend pré-compressé** (`middleware/static.js`) : brotli et gzip calculés une seule
  fois au démarrage, ETag + réponses 304, cache d'une heure pour CSS et JS. `app.js`
  passe de 61 Ko à 13 Ko transférés. C'est le gain le plus visible sur les réseaux
  mobiles.
- **Requête N+1 supprimée** : la liste des livreurs faisait 2 requêtes par livreur ;
  il n'y en a plus qu'une, agrégée.
- **Requêtes SQL préparées une seule fois** au chargement des routes, au lieu d'être
  recompilées à chaque appel.
- **bcrypt asynchrone** : le hachage (~80 ms) ne bloque plus les autres requêtes pendant
  une connexion ou une inscription.
- **SQLite** : `synchronous = NORMAL` (sûr en mode WAL, écritures plus rapides),
  `busy_timeout`. Sept index ajoutés, dont `delivery_tracking(order_id)`, utilisé à
  chaque ouverture de commande, qui manquait. Fermeture propre (checkpoint WAL)
  à l'arrêt du serveur.
- **Frontend** : catégories mises en cache, filtres admin sans rechargement,
  boutons +/− du panier sans appel réseau, rendus obsolètes ignorés si
  l'utilisateur change de page pendant un chargement.

---

## 4. Interface

- **Navigation mobile** : sous 860 px, le menu était masqué sans alternative. Sur
  téléphone, il était donc impossible d'atteindre le catalogue, les commandes ou
  l'administration. Le menu passe maintenant sur une ligne défilante.
- Tableaux d'administration défilants horizontalement sur petit écran.
- **Espace livreur** : menu « Mes livraisons » et boutons « Démarrer la livraison » /
  « Marquer comme livrée » sur la commande.
- Client : bouton « Annuler la commande » tant qu'elle n'est pas payée ; liste de ses
  abonnements avec mise en pause / reprise.
- Session expirée : déconnexion automatique et retour à la connexion, au lieu d'erreurs
  incompréhensibles.
- Boutons désactivés pendant les actions (pas de double clic), confirmation avant
  d'annuler une commande, numéro de téléphone prérempli au paiement.
- Accessibilité : libellés liés aux champs, choix du paiement au clavier, annonces des
  notifications aux lecteurs d'écran, focus visible.

---

## 5. Changements de comportement à connaître

- Mot de passe : 8 caractères minimum pour les nouveaux comptes (les comptes existants ne
  sont pas concernés).
- L'onglet Livraisons n'affiche plus les commandes en attente de paiement ni les
  commandes annulées.
- Une commande annulée ne peut plus changer de statut.
- `NODE_ENV=production` exige un `JWT_SECRET` fort (voir `.env.example`).
- Les jetons déjà émis restent valides ; aucune reconnexion forcée.
- `npm run dev` relit les fichiers du frontend à chaque requête (sans compression) ;
  `npm start` les sert pré-compressés.

## 6. Mise à jour d'une installation existante

1. Sauvegarder `db/legema.db` (et `legema.db-wal` s'il existe).
2. Remplacer les fichiers du projet par ceux de cette version (garder `db/legema.db`
   et `.env`).
3. `npm install`, puis `npm start`. Les nouvelles colonnes et les nouveaux index sont
   ajoutés automatiquement.

## 6 bis. Nouvelle fonctionnalité : géolocalisation des lieux de livraison

- Choix du point de livraison à la commande : GPS du téléphone (avec précision) ou point
  placé / ajusté à la main sur une carte OpenStreetMap ; dernier point proposé par défaut.
- Carte des livraisons pour l'admin (couleur par statut), carte et bouton « Itinéraire »
  (Google Maps) pour le livreur assigné.
- Coordonnées validées côté serveur, arrondies à 6 décimales, visibles uniquement par le
  client, l'admin et le livreur assigné.
- Leaflet est servi par l'application (pas de CDN externe), chargé seulement sur les pages
  avec carte, et pré-compressé.
- L'en-tête `Permissions-Policy` autorise désormais la géolocalisation pour le site.
- Nouvelle dépendance : `leaflet` → relancer `npm install` après la mise à jour.
- Nécessite HTTPS pour le GPS (sauf sur `localhost`).

## 6 ter. Application d'administration séparée (`/admin/`)

L'administration quitte le site client et devient une application dédiée, avec sa propre
connexion, une barre latérale et des pastilles « à traiter ». Elle reprend Commandes,
Livraisons (avec carte), Produits et Fournisseurs, et ajoute :

- **Tableau de bord** : chiffre d'affaires sur 7/30/90 jours avec comparaison, panier moyen,
  chiffre du jour, clients, abonnements ; liste « À traiter » ; graphique du CA journalier
  (avec infobulles et tableau de données), meilleures ventes, stocks faibles.
- **Clients & comptes** : liste de tous les comptes avec total dépensé, fiche détaillée,
  changement de rôle, désactivation, réinitialisation du mot de passe, création de comptes
  (y compris admins), avec garde-fous (dernier admin, auto-désactivation, livreur en tournée).
- **Abonnements** : liste et mise en pause, valeur hebdomadaire totale.
- **Paiements** : historique, commandes annulées à rembourser, enregistrement du remboursement
  (visible dans le suivi du client).
- **Catégories** : création, modification, suppression si vide.
- **Stocks** : seuil d'alerte par produit, mouvements de stock tracés (réappro, pertes,
  corrections), historique.
- **Export CSV** des commandes (compatible Excel, protégé contre l'injection de formules).

Le code commun (HTML sûr, session, API, cartes) est partagé dans `public/js/core.js`.
Nouvelles colonnes migrées automatiquement : `products.stock_alert`, `users.last_login_at`,
`payments.refunded_at`, et table `stock_movements`.
Tests : `tests/admin.mjs` (37 contrôles) ; vérifié dans un navigateur sur ordinateur et mobile.

## 6 quater. Catalogue enrichi

21 produits ajoutés (35 au total) : feuilles d'oseille, d'amarante et de haricot, salade frisée ;
patates douces, igname, manioc, betteraves ; poivrons, haricots verts, courgettes, courge,
maïs frais, aubergines violettes ; persil, menthe, ciboule, citrons verts, soumbala ;
« Panier découverte » et « Panier sauce ». Les prix sont des valeurs de démonstration, à
ajuster dans l'administration. `npm run seed` ajoute désormais les produits manquants à une
base existante (comparaison par nom), sans doublon et sans toucher aux commandes.

**Intégration directe** : le catalogue vit dans `db/catalogue.js` et s'applique tout seul au
démarrage du serveur, une seule fois par version (`CATALOGUE_VERSION`, mémorisée dans la
table `app_meta`). Plus besoin de `npm run seed` pour avoir les produits ; ce script ne crée
plus que les comptes de démonstration. Un produit supprimé ou modifié dans l'administration
n'est pas recréé ni écrasé au démarrage suivant.

## 7. Recommandations restantes (non traitées ici)

1. **Paiement réel** : intégrer les API Orange Money / Moov / Telecel / Wave avec
   confirmation par webhook signé. Le paiement est toujours simulé.
2. **Jeton dans un cookie `HttpOnly`** plutôt que `localStorage`, pour qu'il reste
   inaccessible même en cas de nouvelle faille XSS.
3. **Génération automatique des commandes d'abonnement** (aujourd'hui, la liste sert à
   préparer les tournées ; aucune commande n'est créée automatiquement chaque semaine).
4. **Sauvegardes automatiques** de la base SQLite (`sqlite3 legema.db ".backup …"`
   chaque nuit).
5. **Pagination** des listes admin (commandes, livraisons) quand le volume dépassera
   quelques milliers de commandes.
6. **Limitation de débit partagée** (Redis) si plusieurs instances du serveur tournent.
7. **Tests automatiques en intégration continue** : les scripts `tests/` peuvent servir
   de base.
