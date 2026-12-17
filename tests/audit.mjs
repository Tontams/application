// Audit fonctionnel / sécurité de l'API Legema.
// Usage : serveur démarré sur une base de démo neuve (npm run seed), puis : npm run audit
// Attention : crée des données de test et bloque 15 min la connexion admin depuis cette IP.
const BASE = process.argv[2] || `http://localhost:${process.env.PORT || 3000}`;
const results = [];

async function call(method, path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + '/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let data = {};
  try { data = await res.json(); } catch {}
  return { status: res.status, data, headers: res.headers };
}
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? '  — ' + detail : ''}`);
}
const login = async (email, password) => (await call('POST', '/auth/login', { email, password })).data.token;

const admin = await login('admin@legema.bf', 'admin123');
const client = await login('client@legema.bf', 'client123');
const stockOf = async (id) => (await call('GET', `/products/${id}`)).data.product.stock;

// 1. Lignes dupliquées contournant le contrôle de stock (Gingembre & Ail, id 12, stock 40)
{
  const before = await stockOf(12);
  const r = await call('POST', '/orders', { items: [{ product_id: 12, quantity: before - 5 }, { product_id: 12, quantity: before - 5 }], delivery_address: 'X' }, client);
  const after = await stockOf(12);
  check('Stock : lignes dupliquées refusées', r.status === 400 && after >= 0, `HTTP ${r.status}, stock ${before} -> ${after}`);
}
// 2. Quantité non numérique
{
  const r = await call('POST', '/orders', { items: [{ product_id: 1, quantity: 'abc' }], delivery_address: 'X' }, client);
  check('Commande : quantité invalide -> 400', r.status === 400, `HTTP ${r.status}`);
}
// 3. Double paiement
let orderId;
{
  const o = await call('POST', '/orders', { items: [{ product_id: 1, quantity: 1 }], delivery_address: 'Secteur 15' }, client);
  orderId = o.data.order.id;
  const p1 = await call('POST', '/payments/initiate', { order_id: orderId, method: 'wave', phone_number: '+22670000001' }, client);
  const p2 = await call('POST', '/payments/initiate', { order_id: orderId, method: 'wave', phone_number: '+22670000001' }, client);
  check('Paiement : 2e paiement de la même commande refusé', p1.status === 201 && p2.status === 409, `HTTP ${p1.status} puis ${p2.status}`);
}
// 4. Annulation -> stock restitué ; paiement d'une commande annulée refusé
{
  const before = await stockOf(2);
  const o = await call('POST', '/orders', { items: [{ product_id: 2, quantity: 10 }], delivery_address: 'Secteur 15' }, client);
  await call('PATCH', `/orders/${o.data.order.id}/status`, { status: 'annulee' }, admin);
  const after = await stockOf(2);
  check('Annulation : stock restitué', after === before, `stock ${before} -> ${after}`);
  const p = await call('POST', '/payments/initiate', { order_id: o.data.order.id, method: 'wave', phone_number: '+22670000001' }, client);
  check('Paiement : commande annulée refusée', p.status === 409 || p.status === 400, `HTTP ${p.status}`);
}
// 5. Synchronisation statut commande -> statut livraison
{
  await call('PATCH', `/orders/${orderId}/status`, { status: 'livree' }, admin);
  const r = await call('GET', `/orders/${orderId}`, null, admin);
  check('Statut "livrée" synchronise delivery_status', r.data.order.delivery_status === 'LIVRE', `delivery_status=${r.data.order.delivery_status}`);
}
// 6. Mot de passe livreur par défaut
let livreurId, livreurPwd;
{
  const r = await call('POST', '/deliveries/livreurs', { name: 'Test Livreur', email: `t${Date.now()}@l.bf`, phone: `+2267${Date.now() % 10000000}` }, admin);
  livreurId = r.data.livreur?.id; livreurPwd = r.data.temp_password;
  check('Livreur : mot de passe temporaire aléatoire', livreurPwd && livreurPwd !== 'livreur123', `temp_password=${livreurPwd}`);
}
// 7. Livreur ne voit que ses commandes (premier livreur de démo encore actif)
{
  const livreurs = (await call('GET', '/deliveries/livreurs', null, admin)).data.livreurs;
  const demo = livreurs.find(l => l.email.endsWith('.livreur@legema.bf'));
  const tok = await login(demo.email, 'livreur123');
  const all = (await call('GET', '/orders', null, admin)).data.orders;
  const r = await call('GET', '/orders', null, tok);
  const notMine = (r.data.orders || []).filter(o => o.livreur_id !== demo.id);
  check('Livreur : uniquement les commandes assignées', notMine.length === 0, `${notMine.length} commande(s) d'autrui visibles sur ${r.data.orders?.length}`);
  // Livreur ne peut pas modifier une commande qui ne lui est pas assignée
  const target = all.find(o => o.livreur_id !== demo.id);
  if (target) {
    const p = await call('PATCH', `/orders/${target.id}/status`, { status: 'en_preparation' }, tok);
    check('Livreur : ne modifie pas une commande d\'autrui', p.status === 403, `HTTP ${p.status}`);
  }
}
// 8. Jeton d'un livreur supprimé
{
  const r0 = await call('GET', '/deliveries/livreurs', null, admin);
  const l = r0.data.livreurs.find(x => x.id === livreurId);
  const tok = await login(l.email, livreurPwd || 'livreur123');
  await call('DELETE', `/deliveries/livreurs/${livreurId}`, null, admin);
  const r = await call('GET', '/orders', null, tok);
  check('Compte supprimé : jeton révoqué', r.status === 401, `HTTP ${r.status}`);
}
// 9. Validation produit
{
  const r = await call('PUT', '/products/1', { price: -500 }, admin);
  check('Produit : prix négatif refusé', r.status === 400, `HTTP ${r.status}`);
  if (r.status !== 400) await call('PUT', '/products/1', { price: 800 }, admin);
}
// 10. Abonnement avec produit inexistant
{
  const r = await call('POST', '/subscriptions', { basket: [{ product_id: 9999, quantity: 1 }], delivery_address: 'X' }, client);
  check('Abonnement : produit inexistant refusé', r.status === 400, `HTTP ${r.status}`);
}
// 11. Email insensible à la casse
{
  const email = `Mixed${Date.now()}@Test.BF`;
  await call('POST', '/auth/register', { name: 'Casse', email, phone: `+2266${Date.now() % 10000000}`, password: 'secret12' });
  const t = await login(email.toLowerCase(), 'secret12');
  check('Login : email insensible à la casse', !!t);
}
// 12. En-têtes de sécurité
{
  const res = await fetch(BASE + '/');
  const csp = res.headers.get('content-security-policy');
  check('En-têtes : CSP + nosniff', !!csp && res.headers.get('x-content-type-options') === 'nosniff', csp ? 'CSP présent' : 'absents');
}
// 13. Anti brute-force
{
  let last;
  for (let i = 0; i < 12; i++) last = await call('POST', '/auth/login', { email: 'admin@legema.bf', password: 'mauvais' + i });
  check('Login : limitation des tentatives', last.status === 429, `HTTP ${last.status} après 12 essais`);
}

const failed = results.filter(r => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} contrôles réussis`);
