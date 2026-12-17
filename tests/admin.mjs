// Tests de l'API d'administration.
// Usage : serveur démarré sur une base de démo neuve (npm run seed), puis : npm run test:admin
const BASE = process.argv[2] || `http://localhost:${process.env.PORT || 3000}`;
let n = 0, bad = 0;
async function call(method, path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + '/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = {}; try { data = JSON.parse(text); } catch { data = { text }; }
  return { status: res.status, data, headers: res.headers };
}
function check(name, ok, d = '') { n++; if (!ok) bad++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${d ? '  — ' + d : ''}`); }
const login = async (e, p) => (await call('POST', '/auth/login', { email: e, password: p })).data.token;

const admin = await login('admin@legema.bf', 'admin123');
const client = await login('client@legema.bf', 'client123');
const me = (await call('GET', '/auth/me', null, admin)).data.user;

// Données : 2 commandes payées, 1 annulée après paiement, 1 abonnement
const mk = async (items) => (await call('POST', '/orders', { items, delivery_address: 'Secteur 15' }, client)).data.order;
const pay = (o) => call('POST', '/payments/initiate', { order_id: o.id, method: 'orange_money', phone_number: '+22670111111' }, client);
const o1 = await mk([{ product_id: 1, quantity: 2 }]); await pay(o1);
const o2 = await mk([{ product_id: 2, quantity: 1 }, { product_id: 3, quantity: 1 }]); await pay(o2);
const o3 = await mk([{ product_id: 4, quantity: 1 }]); await pay(o3);
await call('PATCH', `/orders/${o3.id}/status`, { status: 'annulee' }, admin);
await call('POST', '/subscriptions', { basket: [{ product_id: 13, quantity: 1 }], delivery_address: 'Secteur 15', frequency: 'bihebdomadaire' }, client);

// Accès
const denied = await call('GET', '/admin/dashboard', null, client);
check('API admin refusée à un client', denied.status === 403);

// Tableau de bord
const d = (await call('GET', '/admin/dashboard?days=7', null, admin)).data;
check('Tableau de bord : CA de la période', d.revenue.period.total === 1600 + 600 + 700 && d.revenue.period.orders === 2, JSON.stringify(d.revenue.period));
check('Tableau de bord : CA du jour', d.revenue.today.total === 2900);
check('Tableau de bord : série de 7 jours', d.series.length === 7 && d.series[6].revenue === 2900);
check('Tableau de bord : top produits', d.top_products[0].name === 'Tomates fraîches');
check('Tableau de bord : abonnements (valeur hebdo ×2)', d.subscriptions.active === 1 && d.subscriptions.weekly_value === 15000, JSON.stringify(d.subscriptions));
check('Tableau de bord : remboursement à faire', d.refunds_due.c === 1 && d.refunds_due.amount === 650);
check('Tableau de bord : livraisons non assignées', d.deliveries.unassigned === 2);

// Stocks
const before = (await call('GET', '/products/12')).data.product.stock;
const r1 = await call('POST', '/admin/products/12/stock', { delta: 25, reason: 'Arrivage coopérative' }, admin);
check('Réapprovisionnement', r1.data.stock === before + 25);
const r2 = await call('POST', '/admin/products/12/stock', { delta: -10000 }, admin);
check('Sortie supérieure au stock refusée', r2.status === 409);
await call('PUT', '/products/12', { stock: 5 }, admin);
const mv = (await call('GET', '/admin/stock-movements?product_id=12', null, admin)).data.movements;
check('Historique des mouvements (réappro + correction fiche)', mv.length === 2 && mv[0].delta === 5 - (before + 25) && mv[1].reason === 'Arrivage coopérative', mv.map((m) => `${m.delta}:${m.reason}`).join(' | '));
const low = (await call('GET', '/admin/dashboard', null, admin)).data.low_stock;
check('Alerte stock faible', low.some((p) => p.id === 12));
await call('PUT', '/products/12', { stock_alert: 2 }, admin);
const low2 = (await call('GET', '/admin/dashboard', null, admin)).data.low_stock;
check('Seuil d\'alerte par produit', !low2.some((p) => p.id === 12));

// Catégories
const c = await call('POST', '/admin/categories', { name: 'Fruits', icon: '🥭' }, admin);
check('Création catégorie', c.status === 201);
const dup = await call('POST', '/admin/categories', { name: 'fruits' }, admin);
check('Catégorie en double refusée', dup.status === 409);
const used = await call('DELETE', '/admin/categories/1', null, admin);
check('Suppression catégorie utilisée refusée', used.status === 409);
const upd = await call('PUT', `/admin/categories/${c.data.category.id}`, { name: 'Fruits locaux', icon: '🥭' }, admin);
check('Modification catégorie', upd.data.category?.name === 'Fruits locaux');
const del = await call('DELETE', `/admin/categories/${c.data.category.id}`, null, admin);
check('Suppression catégorie vide', del.status === 200);
const cats = (await call('GET', '/admin/categories', null, admin)).data.categories;
check('Catégories avec nombre de produits', cats[0].product_count > 0);

// Paiements
const toRefund = (await call('GET', '/admin/payments?status=a_rembourser', null, admin)).data.payments;
check('Paiements à rembourser', toRefund.length === 1 && toRefund[0].order_ref === o3.order_ref);
const notCancelled = (await call('GET', '/admin/payments?status=reussi', null, admin)).data.payments.find((p) => p.order_id === o1.id);
const badRefund = await call('POST', `/admin/payments/${notCancelled.id}/refund`, null, admin);
check('Remboursement refusé si la commande n\'est pas annulée', badRefund.status === 409);
const refund = await call('POST', `/admin/payments/${toRefund[0].id}/refund`, null, admin);
check('Remboursement', refund.data.payment?.status === 'rembourse' && !!refund.data.payment.refunded_at);
const again = await call('POST', `/admin/payments/${toRefund[0].id}/refund`, null, admin);
check('Double remboursement refusé', again.status === 409);
const trk = (await call('GET', `/orders/${o3.id}`, null, client)).data.order.tracking.at(-1);
check('Remboursement visible dans le suivi client', trk.note.startsWith('Remboursement effectué'));

// Abonnements
const subs = (await call('GET', '/admin/subscriptions', null, admin)).data.subscriptions;
check('Liste des abonnements (client, panier, valeur)', subs[0].customer_name === 'Aïcha Client' && subs[0].basket[0].name.startsWith('Panier') && subs[0].weekly === 15000);
const pause = await call('PATCH', `/admin/subscriptions/${subs[0].id}`, { active: false }, admin);
check('Mise en pause d\'un abonnement', pause.data.subscription?.active === 0);

// Comptes
const list = (await call('GET', '/admin/users?role=client', null, admin)).data.users;
const aicha = list.find((u) => u.email === 'client@legema.bf');
check('Liste clients avec total dépensé', aicha && aicha.order_count === 2 && aicha.total_spent === 2900, JSON.stringify({ n: aicha?.order_count, t: aicha?.total_spent }));
const search = (await call('GET', '/admin/users?search=zongo', null, admin)).data.users;
check('Recherche de comptes', search.length === 1 && search[0].role === 'livreur');
const fiche = (await call('GET', `/admin/users/${aicha.id}`, null, admin)).data;
check('Fiche client (commandes + abonnements)', fiche.orders.length === 3 && fiche.subscriptions.length === 1);
const newAdmin = await call('POST', '/admin/users', { name: 'Second Admin', email: 'admin2@legema.bf', phone: '+22670444444', role: 'admin' }, admin);
check('Création d\'un admin (mot de passe temporaire)', newAdmin.status === 201 && newAdmin.data.temp_password?.length >= 10);
const selfOff = await call('PATCH', `/admin/users/${me.id}`, { active: false }, admin);
check('Impossible de se désactiver soi-même', selfOff.status === 409);
const off = await call('PATCH', `/admin/users/${aicha.id}`, { active: false }, admin);
const blocked = await call('GET', '/orders', null, client);
check('Compte désactivé : jeton refusé', off.data.user?.active === 0 && blocked.status === 401);
await call('PATCH', `/admin/users/${aicha.id}`, { active: true }, admin);
const reset = await call('POST', `/admin/users/${aicha.id}/reset-password`, null, admin);
const relog = await login('client@legema.bf', reset.data.temp_password);
check('Réinitialisation du mot de passe', !!relog);
const a2 = await login('admin2@legema.bf', newAdmin.data.temp_password);
await call('PATCH', `/admin/users/${newAdmin.data.user.id}`, { role: 'client' }, admin);
const demoted = await call('GET', '/admin/dashboard', null, a2);
check('Rôle retiré : accès admin coupé immédiatement', demoted.status === 403);
const awa = search[0];
await call('PATCH', `/deliveries/${o1.id}`, { livreur_id: awa.id }, admin);
const awaOff = await call('PATCH', `/admin/users/${awa.id}`, { role: 'client' }, admin);
check('Livreur avec livraison en cours : changement de rôle refusé', awaOff.status === 409);

// Export CSV
const csvRes = await fetch(BASE + '/api/admin/orders.csv', { headers: { Authorization: `Bearer ${admin}` } });
const csv = await csvRes.text();
check('Export CSV des commandes', csvRes.headers.get('content-type').startsWith('text/csv') && csv.split('\r\n').length === 4 && csv.includes(o1.order_ref));

// Application admin servie
const page = await fetch(BASE + '/admin/');
const redirect = await fetch(BASE + '/admin', { redirect: 'manual' });
check('Application /admin/ servie', page.status === 200 && (await page.text()).includes('admin.js') && redirect.status === 301);

console.log(`\n${n - bad}/${n} tests admin OK`);
