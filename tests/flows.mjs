// Parcours nominaux (non-régression).
// Usage : serveur démarré sur une base de démo neuve (npm run seed), puis : npm run flows
const BASE = process.argv[2] || `http://localhost:${process.env.PORT || 3000}`;
let n = 0, bad = 0;
async function call(method, path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + '/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
function check(name, ok, d = '') { n++; if (!ok) bad++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${d ? '  — ' + d : ''}`); }
const login = async (e, p) => (await call('POST', '/auth/login', { email: e, password: p })).data.token;

const admin = await login('admin@legema.bf', 'admin123');
const client = await login('client@legema.bf', 'client123');
check('Connexions démo', !!admin && !!client);

const cats = await call('GET', '/categories');
check('Catégories', cats.data.categories?.length === 5);
const prods = await call('GET', '/products?search=tomates fra');
check('Recherche produit', prods.data.products?.length === 1, prods.data.products?.map(p => p.name).join());
const pct = await call('GET', '/products?search=%25');
check('Recherche "%" littérale', pct.data.products?.length === 0);
const allPub = await call('GET', '/products?all=1');
const allAdm = await call('GET', '/products?all=1', null, admin);
await call('PUT', '/products/11', { active: 0 }, admin);
const allPub2 = await call('GET', '/products?all=1');
const allAdm2 = await call('GET', '/products?all=1', null, admin);
check('all=1 réservé admin', allPub2.data.products.length === allAdm2.data.products.length - 1, `${allPub2.data.products.length} vs ${allAdm2.data.products.length}`);
await call('PUT', '/products/11', { active: 1 }, admin);

// Commande fractionnée en kg + paiement
const o = await call('POST', '/orders', { items: [{ product_id: 1, quantity: 1.5 }, { product_id: 5, quantity: 2 }], delivery_address: 'Secteur 15', delivery_type: 'bureau' }, client);
check('Création commande', o.status === 201 && o.data.order.total === 1200 + 1000, `total=${o.data.order?.total}`);
const bad1 = await call('POST', '/orders', { items: [{ product_id: 5, quantity: 1.5 }], delivery_address: 'X' }, client);
check('Quantité décimale refusée pour une unité "pièce"', bad1.status === 400);
const id = o.data.order.id;
const pay = await call('POST', '/payments/initiate', { order_id: id, method: 'orange_money', phone_number: '+226 70 11 22 33' }, client);
check('Paiement', pay.status === 201 && pay.data.payment.status === 'reussi');
const del = await call('GET', '/deliveries', null, admin);
check('Commande payée visible en livraisons', del.data.deliveries.some(d => d.id === id));

// Assignation + livreur
const livs = (await call('GET', '/deliveries/livreurs', null, admin)).data.livreurs;
const bouba = livs.find(l => l.email.startsWith('boubacar'));
const a = await call('PATCH', `/deliveries/${id}`, { livreur_id: bouba.id }, admin);
check('Assignation livreur', a.data.delivery?.livreur_id === bouba.id);
const lt = await login('boubacar.livreur@legema.bf', 'livreur123');
const lo = await call('GET', '/orders', null, lt);
check('Livreur voit sa commande', lo.data.orders.length === 1 && lo.data.orders[0].id === id);
const ld = await call('GET', `/orders/${id}`, null, lt);
check('Livreur voit le détail', ld.status === 200);
const s1 = await call('PATCH', `/orders/${id}/status`, { status: 'en_livraison' }, lt);
check('Livreur : en livraison', s1.data.order?.delivery_status === 'EN_COURS');
const s2 = await call('PATCH', `/orders/${id}/status`, { status: 'annulee' }, lt);
check('Livreur ne peut pas annuler', s2.status === 403);
const s3 = await call('PATCH', `/deliveries/${id}`, { delivery_status: 'LIVRE' }, admin);
check('Admin : livré', s3.data.delivery?.status === 'livree');
const lv2 = (await call('GET', '/deliveries/livreurs', null, admin)).data.livreurs.find(l => l.id === bouba.id);
check('Compteurs livreur (requête agrégée)', lv2.delivered_count === 1 && lv2.active_deliveries === 0, JSON.stringify(lv2));
const rm = await call('DELETE', `/deliveries/livreurs/${bouba.id}`, null, admin);
check('Livreur avec historique : désactivé (pas d\'erreur FK)', rm.status === 200 && rm.data.deleted === 'soft', `HTTP ${rm.status}`);
const lt2 = await login('boubacar.livreur@legema.bf', 'livreur123');
check('Livreur désactivé : connexion refusée', !lt2);
const hist = await call('GET', `/orders/${id}`, null, client);
check('Historique de suivi', hist.data.order.tracking.length >= 4, hist.data.order.tracking.map(t => t.status).join(' > '));

// Annulation client d'une commande non payée
const o2 = await call('POST', '/orders', { items: [{ product_id: 3, quantity: 1 }], delivery_address: 'X' }, client);
const c2 = await call('POST', `/orders/${o2.data.order.id}/cancel`, null, client);
check('Client annule sa commande non payée', c2.data.order?.status === 'annulee');
const c3 = await call('POST', `/orders/${id}/cancel`, null, client);
check('Client ne peut pas annuler une commande payée', c3.status === 409);

// Admin produits / fournisseurs
const np = await call('POST', '/products', { name: 'Patates douces', price: 750, stock: 30, category_id: 2 }, admin);
check('Création produit', np.status === 201 && np.data.product.category_name === 'Légumes racines');
const up = await call('PUT', `/products/${np.data.product.id}`, { price: 800, description: 'Test' }, admin);
check('Modification produit', up.data.product?.price === 800);
const ns = await call('POST', '/suppliers', { name: 'Coop Test', phone: '+22670999999' }, admin);
check('Création fournisseur', ns.status === 201);
const us = await call('PUT', `/suppliers/${ns.data.supplier.id}`, { specialty: 'Oignons' }, admin);
check('Modification fournisseur', us.data.supplier?.specialty === 'Oignons');
const ds = await call('DELETE', `/suppliers/${ns.data.supplier.id}`, null, admin);
check('Suppression fournisseur', ds.data.deleted === 'hard');

// Abonnement
const sub = await call('POST', '/subscriptions', { basket: [{ product_id: 13, quantity: 1 }], delivery_address: 'Secteur 15', day_of_week: 'mardi' }, client);
check('Abonnement', sub.status === 201 && sub.data.subscription.day_of_week === 'mardi');

// Géolocalisation du lieu de livraison
{
  const g = await call('POST', '/orders', { items: [{ product_id: 4, quantity: 1 }], delivery_address: 'Secteur 15, porte bleue',
    delivery_lat: 12.36789123, delivery_lng: -1.53321987, delivery_accuracy: 18.4, location_source: 'gps' }, client);
  check('Commande géolocalisée', g.status === 201 && g.data.order.delivery_lat === 12.367891 && g.data.order.delivery_accuracy === 18 && g.data.order.location_source === 'gps',
    `${g.data.order?.delivery_lat}, ${g.data.order?.delivery_lng} ±${g.data.order?.delivery_accuracy}`);
  const half = await call('POST', '/orders', { items: [{ product_id: 4, quantity: 1 }], delivery_address: 'X', delivery_lat: 12.3 }, client);
  const out = await call('POST', '/orders', { items: [{ product_id: 4, quantity: 1 }], delivery_address: 'X', delivery_lat: 120, delivery_lng: 5 }, client);
  check('Coordonnées incomplètes ou invalides refusées', half.status === 400 && out.status === 400, `HTTP ${half.status} / ${out.status}`);
  const carte = await call('POST', '/orders', { items: [{ product_id: 4, quantity: 1 }], delivery_address: 'X', delivery_lat: 12.4, delivery_lng: -1.5, delivery_accuracy: 5, location_source: 'n importe quoi' }, client);
  check('Point placé à la main : source "carte", sans précision', carte.data.order?.location_source === 'carte' && carte.data.order?.delivery_accuracy === null);
  await call('POST', '/payments/initiate', { order_id: g.data.order.id, method: 'wave', phone_number: '+22670000001' }, client);
  const dl = (await call('GET', '/deliveries', null, admin)).data.deliveries.find(d => d.id === g.data.order.id);
  check('Coordonnées visibles par l\'admin (livraisons)', dl && dl.delivery_lat === 12.367891);
  const awa = (await call('GET', '/deliveries/livreurs', null, admin)).data.livreurs.find(l => l.email.startsWith('awa'));
  await call('PATCH', `/deliveries/${g.data.order.id}`, { livreur_id: awa.id }, admin);
  const at = await login('awa.livreur@legema.bf', 'livreur123');
  const ad = await call('GET', `/orders/${g.data.order.id}`, null, at);
  check('Coordonnées visibles par le livreur assigné', ad.data.order?.delivery_lng === -1.53322);
  const other = await call('POST', '/auth/register', { name: 'Autre', email: 'autre@test.bf', phone: '+22671000009', password: 'motdepasse' });
  const spy = await call('GET', `/orders/${g.data.order.id}`, null, other.data.token);
  check('Coordonnées invisibles pour un autre client', spy.status === 403);
}
const leaf = await fetch(BASE + '/vendor/leaflet/leaflet.js', { headers: { 'Accept-Encoding': 'br' } });
check('Leaflet servi localement et compressé', leaf.status === 200 && leaf.headers.get('content-encoding') === 'br');
const pp = (await fetch(BASE + '/')).headers;
check('Géolocalisation autorisée + tuiles OSM dans la CSP', pp.get('permissions-policy').includes('geolocation=(self)') && pp.get('content-security-policy').includes('tile.openstreetmap.org'));

// Divers
const badJson = await fetch(BASE + '/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${client}` }, body: '{oops' });
check('JSON invalide -> 400', badJson.status === 400);
const reg = await call('POST', '/auth/register', { name: 'Nouveau', email: 'NOUVEAU@test.bf', phone: '+22671000001', password: 'motdepasse' });
const dup = await call('POST', '/auth/register', { name: 'Nouveau', email: 'nouveau@TEST.bf', phone: '+22671000002', password: 'motdepasse' });
check('Inscription + doublon de casse refusé', reg.status === 201 && dup.status === 409);
const me = await call('GET', '/auth/me', null, reg.data.token);
check('/auth/me', me.data.user?.email === 'nouveau@test.bf');

const page = await fetch(BASE + '/catalogue', { headers: { 'Accept-Encoding': 'br, gzip' } });
check('SPA : repli index.html compressé', page.status === 200 && page.headers.get('content-encoding') === 'br');
const js = await fetch(BASE + '/js/app.js', { headers: { 'Accept-Encoding': 'gzip' } });
const etag = js.headers.get('etag');
const js304 = await fetch(BASE + '/js/app.js', { headers: { 'If-None-Match': etag } });
check('app.js gzip + ETag/304', js.headers.get('content-encoding') === 'gzip' && js304.status === 304);
const api404 = await call('GET', '/nope');
check('API inconnue -> 404 JSON', api404.status === 404);

console.log(`\n${n - bad}/${n} parcours OK`);
