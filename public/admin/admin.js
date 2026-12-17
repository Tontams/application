/* =========================================================
   LEGEMA — Application d'administration (/admin/)
   S'appuie sur /js/core.js (HTML sûr, session, API, cartes).
   ========================================================= */

const SECTIONS = [
  { id: 'tableau-de-bord', label: 'Tableau de bord', ico: '📊' },
  { id: 'commandes', label: 'Commandes', ico: '📦' },
  { id: 'livraisons', label: 'Livraisons', ico: '🛵', badge: 'deliveries' },
  { id: 'produits', label: 'Produits & stocks', ico: '🥬', badge: 'stock' },
  { id: 'categories', label: 'Catégories', ico: '🗂️' },
  { id: 'fournisseurs', label: 'Fournisseurs', ico: '🚚' },
  { id: 'clients', label: 'Clients & comptes', ico: '👥' },
  { id: 'abonnements', label: 'Abonnements', ico: '🧺' },
  { id: 'paiements', label: 'Paiements', ico: '💳', badge: 'refunds' },
];
const ROLE_LABELS = { client: 'Client', restaurant: 'Restaurant', livreur: 'Livreur', admin: 'Admin' };
const PAYMENT_LABELS = { reussi: 'Réussi', rembourse: 'Remboursé', en_attente: 'En attente', echoue: 'Échoué' };
const METHOD_LABELS = { orange_money: 'Orange Money', moov_money: 'Moov Money', telecel_money: 'Telecel Money', wave: 'Wave', carte: 'Carte' };
const DAY_LABELS = { lundi: 'Lundi', mardi: 'Mardi', mercredi: 'Mercredi', jeudi: 'Jeudi', vendredi: 'Vendredi', samedi: 'Samedi' };

const ui = { badges: {}, dashboardDays: 30 };

/* ---------------- Petits composants ---------------- */
const selected = (cond) => (cond ? html`selected` : '');
const activeBadge = (active, on = 'Actif', off = 'Inactif') => (active
  ? html`<span class="status-badge status-livree">${on}</span>`
  : html`<span class="status-badge status-annulee">${off}</span>`);
const roleBadge = (role) => html`<span class="role-badge role-${role}">${ROLE_LABELS[role] || role}</span>`;
const pageHead = (title, sub, actions = '') => html`
  <div class="page-head"><div><h1>${title}</h1>${sub ? html`<p>${sub}</p>` : ''}</div>
  <div class="page-actions">${actions}</div></div>`;
const passwordNotice = (who, pwd) => html`
  <div class="notice" role="status">
    Mot de passe temporaire pour <strong>${who}</strong> : <code>${pwd}</code><br>
    <span class="field-hint">Transmettez-le maintenant : il ne sera plus affiché.</span>
  </div>`;
const compact = (n) => (n >= 1e6 ? `${(n / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M`
  : n >= 1e4 ? `${Math.round(n / 1e3).toLocaleString('fr-FR')} k` : Number(n).toLocaleString('fr-FR'));
const shortDay = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
const paymentBadge = (p) => (p.refund_due
  ? html`<span class="status-badge status-annulee">À rembourser</span>`
  : html`<span class="status-badge ${p.status === 'reussi' ? 'status-livree' : p.status === 'rembourse' ? 'status-en_preparation' : 'status-en_attente'}">${PAYMENT_LABELS[p.status] || p.status}</span>`);

/** Rend une section et branche les actions ; `render` reçoit le conteneur. */
function view(el, content) { setHTML(el, content); return el; }

/* ---------------- Connexion & coquille ---------------- */
function isAdmin() { return session.user && session.user.role === 'admin'; }

function showLogin(message = '') {
  clearMaps();
  $('admin-layout').hidden = true;
  const box = $('admin-login');
  box.hidden = false;
  setHTML(box, html`
    <div class="form-card">
      <h2>🥬 Legema — Administration</h2>
      ${message ? html`<p class="notice">${message}</p>` : ''}
      <div class="field"><label for="al-email">Email</label><input type="email" id="al-email" autocomplete="email"></div>
      <div class="field"><label for="al-password">Mot de passe</label><input type="password" id="al-password" autocomplete="current-password"></div>
      <button class="btn btn-primary btn-block" id="al-btn">Se connecter</button>
      <p class="field-hint" style="margin-top:14px;"><a href="/">← Retour au site</a></p>
    </div>`);
  const btn = $('al-btn');
  const submit = () => busy(btn, 'Connexion…', async () => {
    try {
      const { user, token } = await post('/auth/login', { email: $('al-email').value.trim(), password: $('al-password').value });
      if (user.role !== 'admin') { showLogin('Ce compte n\'a pas accès à l\'administration.'); return; }
      session.user = user; session.token = token; saveSession();
      start();
    } catch (err) { toast(err.message, 'error'); }
  });
  btn.onclick = submit;
  onEnter(['al-email', 'al-password'], () => { if (!btn.disabled) submit(); });
  $('al-email').focus();
}

onUnauthorized = () => showLogin('Votre session a expiré, veuillez vous reconnecter.');

function renderShell(active) {
  $('admin-login').hidden = true;
  $('admin-layout').hidden = false;
  setHTML($('admin-nav'), SECTIONS.map((s) => html`
    <a href="#/${s.id}" class="${active === s.id ? 'active' : ''}" ${active === s.id ? html`aria-current="page"` : ''}>
      <span class="ico" aria-hidden="true">${s.ico}</span>${s.label}
      ${s.badge && ui.badges[s.badge] ? html`<span class="count" title="À traiter">${ui.badges[s.badge]}</span>` : ''}
    </a>`));
  setHTML($('admin-user'), html`<span class="who">${session.user.name}</span>
    <button class="btn btn-ghost-light btn-sm" id="admin-logout">Déconnexion</button>`);
  $('admin-logout').onclick = () => { clearSession(); showLogin('Vous êtes déconnecté.'); };
}

/** Compteurs "à traiter" de la barre latérale. */
async function refreshBadges(dash) {
  try {
    const d = dash || await api('/admin/dashboard?days=7');
    ui.badges = { deliveries: d.deliveries.unassigned, stock: d.low_stock.length, refunds: d.refunds_due.c };
  } catch (_) { /* non bloquant */ }
}

/* ---------------- Routeur ---------------- */
const pages = {};
let seq = 0;
async function router() {
  if (!session.token || !isAdmin()) { showLogin(session.user && !isAdmin() ? 'Ce compte n\'a pas accès à l\'administration.' : ''); return; }
  const my = ++seq;
  const alive = () => my === seq;
  const [path, qs] = (window.location.hash.slice(2) || 'tableau-de-bord').split('?');
  const [section, arg] = path.split('/');
  const page = pages[section] || pages['tableau-de-bord'];
  clearMaps();
  if (section !== 'tableau-de-bord') await refreshBadges();
  if (!alive()) return;
  renderShell(pages[section] ? section : 'tableau-de-bord');
  const main = $('admin-main');
  setHTML(main, html`<div class="empty-state">Chargement…</div>`);
  try {
    await page(main, { arg, params: new URLSearchParams(qs || ''), alive });
  } catch (err) {
    if (alive()) setHTML(main, html`<div class="empty-state"><div class="big">⚠️</div><p>${err.message}</p></div>`);
  }
  if (alive()) window.scrollTo(0, 0);
}
const reload = () => router();
function start() { router(); }
window.addEventListener('hashchange', router);
window.addEventListener('DOMContentLoaded', start);

/* =========================================================
   TABLEAU DE BORD
   ========================================================= */
pages['tableau-de-bord'] = async (main, { alive }) => {
  const days = ui.dashboardDays;
  const d = await api(`/admin/dashboard?days=${days}`);
  if (!alive()) return;
  await refreshBadges(d);
  renderShell('tableau-de-bord');

  const cur = d.revenue.period.total;
  const prev = d.revenue.previous.total;
  const change = prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null;
  const avg = d.revenue.period.orders ? Math.round(cur / d.revenue.period.orders) : 0;
  const todo = [
    { n: d.deliveries.unassigned, label: 'livraison(s) sans livreur', href: '#/livraisons' },
    { n: d.status_counts.en_attente || 0, label: 'commande(s) en attente de paiement', href: '#/commandes?status=en_attente' },
    { n: d.refunds_due.c, label: `remboursement(s) à faire${d.refunds_due.c ? ` (${money(d.refunds_due.amount)})` : ''}`, href: '#/paiements?status=a_rembourser' },
    { n: d.low_stock.length, label: 'produit(s) en stock faible', href: '#/produits?filtre=stock' },
  ];
  const maxTop = Math.max(1, ...d.top_products.map((p) => p.revenue));

  view(main, html`
    ${pageHead('Tableau de bord', `Activité des ${days} derniers jours`, html`
      <div class="chip-row" style="margin:0;" role="group" aria-label="Période">
        ${[7, 30, 90].map((n) => html`<button class="chip period-btn ${n === days ? 'active' : ''}" data-days="${n}">${n} jours</button>`)}
      </div>`)}

    <div class="kpis">
      <div class="kpi"><div class="label">Chiffre d'affaires</div><div class="value">${money(cur)}</div>
        <div class="sub">${change === null ? 'Pas de période précédente comparable'
          : html`<span class="${change >= 0 ? 'trend-up' : 'trend-down'}">${change >= 0 ? '▲' : '▼'} ${Math.abs(change)} %</span> vs ${days} jours précédents`}</div></div>
      <div class="kpi"><div class="label">Commandes payées</div><div class="value">${d.revenue.period.orders}</div>
        <div class="sub">Panier moyen : ${money(avg)}</div></div>
      <div class="kpi"><div class="label">Aujourd'hui</div><div class="value">${money(d.revenue.today.total)}</div>
        <div class="sub">${d.revenue.today.orders} commande(s) payée(s)</div></div>
      <div class="kpi"><div class="label">Clients</div><div class="value">${d.customers.total}</div>
        <div class="sub">+${d.customers.recent} sur la période</div></div>
      <div class="kpi"><div class="label">Abonnements actifs</div><div class="value">${d.subscriptions.active}</div>
        <div class="sub">${money(d.subscriptions.weekly_value)} / semaine</div></div>
    </div>

    <div class="panel">
      <h2>À traiter</h2>
      <div class="todo">
        ${todo.map((t) => html`<a href="${t.href}" class="${t.n ? '' : 'zero'}"><strong>${t.n}</strong><span>${t.label}</span></a>`)}
      </div>
    </div>

    <div class="grid-2">
      <div class="panel">
        <div class="panel-head"><h2>Chiffre d'affaires par jour</h2><span class="muted">FCFA, commandes payées</span></div>
        <div class="chart" id="revenue-chart"></div>
        <details class="data-table"><summary>Voir les données</summary>
          <div class="table-wrap"><table class="admin-table">
            <thead><tr><th>Jour</th><th class="num">Commandes</th><th class="num">Chiffre d'affaires</th></tr></thead>
            <tbody>${d.series.slice().reverse().map((r) => html`<tr><td>${shortDay(r.day)}</td><td class="num">${r.orders}</td><td class="num">${money(r.revenue)}</td></tr>`)}</tbody>
          </table></div>
        </details>
      </div>
      <div class="stack">
        <div class="panel">
          <h2>Meilleures ventes</h2>
          ${d.top_products.length ? html`<div class="hbars">
            ${d.top_products.map((p) => html`
              <div class="hbar"><span>${p.name}<br><span class="muted">${fmtQty(p.quantity)} vendus</span></span>
                <span class="track"><span class="fill" style="width:${Math.max(2, (p.revenue / maxTop) * 100)}%"></span><span class="val">${money(p.revenue)}</span></span></div>`)}
          </div>` : html`<p class="muted">Aucune vente sur la période.</p>`}
        </div>
        <div class="panel">
          <div class="panel-head"><h2>Stock faible</h2><a href="#/produits?filtre=stock" class="muted">Gérer les stocks →</a></div>
          ${d.low_stock.length ? html`<table class="admin-table"><tbody>
            ${d.low_stock.map((p) => html`<tr class="${p.stock <= 0 ? 'row-alert' : ''}">
              <td>${p.image_emoji} ${p.name}</td>
              <td class="num"><strong>${fmtQty(p.stock)}</strong> ${p.unit}<br><span class="muted">seuil ${p.stock_alert}</span></td></tr>`)}
          </tbody></table>` : html`<p class="muted">Tous les stocks sont au-dessus de leur seuil d'alerte.</p>`}
        </div>
      </div>
    </div>

    <div class="panel" style="margin-top:20px;">
      <div class="panel-head"><h2>Dernières commandes</h2><a href="#/commandes" class="muted">Toutes les commandes →</a></div>
      <div class="table-wrap"><table class="admin-table">
        <thead><tr><th>Réf.</th><th>Client</th><th>Date</th><th>Statut</th><th>Livraison</th><th class="num">Total</th></tr></thead>
        <tbody>${d.recent_orders.map((o) => html`<tr>
          <td><a href="/#/commande/${o.id}"><strong>${o.order_ref}</strong></a></td><td>${o.customer_name}</td><td>${fmtDateTime(o.created_at)}</td>
          <td><span class="status-badge status-${o.status}">${ORDER_STATUS_LABELS[o.status]}</span></td>
          <td>${DELIVERY_STATUS_LABELS[o.delivery_status]}</td><td class="num">${money(o.total)}</td></tr>`)}</tbody>
      </table></div>
    </div>
  `);

  main.querySelectorAll('.period-btn').forEach((b) => { b.onclick = () => { ui.dashboardDays = Number(b.dataset.days); reload(); }; });
  revenueChart($('revenue-chart'), d.series);
};

/**
 * Histogramme du chiffre d'affaires journalier (SVG, une seule série).
 * Barres ≤ 24 px, bout arrondi 4 px, base carrée ; infobulle au survol / toucher.
 */
function revenueChart(el, series) {
  const draw = () => {
    if (!el.isConnected) { window.removeEventListener('resize', onResize); return; }
    const W = Math.max(300, el.clientWidth), H = 240;
    const m = { top: 12, right: 8, bottom: 26, left: 52 };
    const iw = W - m.left - m.right, ih = H - m.top - m.bottom;
    const max = Math.max(...series.map((s) => s.revenue), 0);
    const step = niceStep(max / 4 || 1000);
    const top = Math.max(step, Math.ceil(max / step) * step);
    const y = (v) => m.top + ih - (v / top) * ih;
    const band = iw / series.length;
    const bw = Math.min(24, Math.max(2, band - 2)); // 2 px d'air entre barres voisines
    const r = Math.min(4, bw / 2);
    const ticks = [];
    for (let v = 0; v <= top; v += step) ticks.push(v);
    const every = Math.ceil(series.length / Math.floor(iw / 56));

    const bars = series.map((s, i) => {
      const x = m.left + i * band + (band - bw) / 2;
      const y0 = m.top + ih;
      const h = y0 - y(s.revenue);
      const path = h <= 0 ? '' : h < r
        ? `M${x},${y0}h${bw}v${-h}h${-bw}Z`
        : `M${x},${y0}V${y0 - h + r}Q${x},${y0 - h} ${x + r},${y0 - h}H${x + bw - r}Q${x + bw},${y0 - h} ${x + bw},${y0 - h + r}V${y0}Z`;
      return `<g><rect class="hit" data-i="${i}" x="${m.left + i * band}" y="${m.top}" width="${band}" height="${ih}"></rect>`
        + (path ? `<path class="bar" d="${path}"></path>` : '') + '</g>';
    }).join('');

    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Chiffre d'affaires par jour">
      <g class="grid">${ticks.map((t) => `<line x1="${m.left}" x2="${W - m.right}" y1="${y(t)}" y2="${y(t)}"></line>`).join('')}</g>
      <g class="axis">${ticks.map((t) => `<text x="${m.left - 8}" y="${y(t) + 4}" text-anchor="end">${compact(t)}</text>`).join('')}
        ${series.map((s, i) => ((series.length - 1 - i) % every === 0 // étiquettes calées sur le dernier jour
          ? `<text x="${m.left + i * band + band / 2}" y="${H - 6}" text-anchor="middle">${shortDay(s.day)}</text>` : '')).join('')}</g>
      <g>${bars}</g></svg><div class="chart-tip" hidden></div>`;

    const tip = el.querySelector('.chart-tip');
    el.querySelectorAll('.hit').forEach((hit) => {
      const show = () => {
        const s = series[hit.dataset.i];
        el.querySelectorAll('.bar.on').forEach((b) => b.classList.remove('on'));
        hit.nextElementSibling?.classList.add('on');
        tip.textContent = `${shortDay(s.day)} · ${money(s.revenue)} · ${s.orders} cmd`;
        const box = hit.getBoundingClientRect(), host = el.getBoundingClientRect();
        tip.hidden = false;
        // Centrée sur la barre, mais sans déborder du graphique.
        const half = tip.offsetWidth / 2;
        const cx = box.left - host.left + box.width / 2;
        tip.style.left = `${Math.min(Math.max(cx, half), host.width - half)}px`;
        tip.style.top = `${(y(s.revenue) / H) * host.height}px`;
      };
      hit.addEventListener('mouseenter', show);
      hit.addEventListener('click', show);
    });
    el.querySelector('svg').addEventListener('mouseleave', () => {
      tip.hidden = true;
      el.querySelectorAll('.bar.on').forEach((b) => b.classList.remove('on'));
    });
  };
  let t;
  const onResize = () => { clearTimeout(t); t = setTimeout(draw, 150); };
  window.addEventListener('resize', onResize);
  draw();
}
function niceStep(raw) {
  const p = 10 ** Math.floor(Math.log10(raw));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

/* =========================================================
   COMMANDES
   ========================================================= */
pages.commandes = async (main, { params, alive }) => {
  const { orders } = await api('/orders');
  if (!alive()) return;
  let filterStatus = params.get('status') || '';
  let search = '';

  view(main, html`
    ${pageHead('Commandes', `${orders.length} commande(s) au total`, html`<button class="btn btn-secondary btn-sm" id="csv-btn">⬇ Exporter (CSV)</button>`)}
    <div class="toolbar">
      <input type="search" id="order-search" placeholder="Rechercher : réf., client, téléphone, adresse…" aria-label="Rechercher une commande">
    </div>
    <div class="chip-row" id="order-filters"></div>
    <div class="panel" style="padding:0;"><div class="table-wrap" id="orders-table"></div></div>
  `);

  const counts = orders.reduce((acc, o) => { acc[o.status] = (acc[o.status] || 0) + 1; return acc; }, {});
  const renderFilters = () => setHTML($('order-filters'), html`
    <button class="chip ${!filterStatus ? 'active' : ''}" data-status="">Toutes (${orders.length})</button>
    ${Object.keys(ORDER_STATUS_LABELS).map((s) => html`<button class="chip ${filterStatus === s ? 'active' : ''}" data-status="${s}">${ORDER_STATUS_LABELS[s]} (${counts[s] || 0})</button>`)}`);

  const renderTable = () => {
    const q = search.toLowerCase();
    const list = orders.filter((o) => (!filterStatus || o.status === filterStatus)
      && (!q || [o.order_ref, o.customer_name, o.customer_phone, o.delivery_address].join(' ').toLowerCase().includes(q)));
    setHTML($('orders-table'), html`<table class="admin-table">
      <thead><tr><th>Réf.</th><th>Client</th><th>Date</th><th>Adresse</th><th class="num">Total</th><th>Statut commande</th><th>Livraison</th><th></th></tr></thead>
      <tbody>
        ${list.length ? list.map((o) => html`<tr>
          <td><strong>${o.order_ref}</strong></td>
          <td>${o.customer_name}<br><span class="field-hint">${o.customer_phone || ''}</span></td>
          <td>${fmtDateTime(o.created_at)}</td>
          <td style="max-width:200px;">${o.delivery_address}${hasLocation(o) ? ' 📍' : ''}</td>
          <td class="num"><strong>${money(o.total)}</strong></td>
          <td><select class="order-status-select" data-id="${o.id}" aria-label="Statut de ${o.order_ref}" ${o.status === 'annulee' ? html`disabled` : ''}>
            ${Object.entries(ORDER_STATUS_LABELS).map(([v, l]) => html`<option value="${v}" ${selected(o.status === v)}>${l}</option>`)}
          </select></td>
          <td><span class="status-badge ${DELIVERY_BADGE[o.delivery_status] || ''}">${DELIVERY_STATUS_LABELS[o.delivery_status]}</span></td>
          <td><a href="/#/commande/${o.id}" class="btn btn-secondary btn-sm" target="_blank" rel="noopener">Détails</a></td>
        </tr>`) : html`<tr><td colspan="8" class="empty-state">Aucune commande.</td></tr>`}
      </tbody></table>`);
    $('orders-table').querySelectorAll('.order-status-select').forEach((sel) => {
      sel.onchange = async () => {
        const order = orders.find((o) => o.id === Number(sel.dataset.id));
        if (sel.value === 'annulee' && !confirm(`Annuler la commande ${order.order_ref} ? Le stock sera restitué et l'annulation est définitive.`)) { sel.value = order.status; return; }
        sel.disabled = true;
        try {
          await post(`/orders/${order.id}/status`, { status: sel.value }, 'PATCH');
          toast('Statut mis à jour.', 'success');
          reload();
        } catch (err) { toast(err.message, 'error'); sel.value = order.status; sel.disabled = false; }
      };
    });
  };
  renderFilters(); renderTable();
  $('order-filters').onclick = (e) => {
    const b = e.target.closest('[data-status]'); if (!b) return;
    filterStatus = b.dataset.status; renderFilters(); renderTable();
  };
  $('order-search').oninput = (e) => { search = e.target.value.trim(); renderTable(); };

  // L'export a besoin du jeton : téléchargement via fetch puis lien temporaire.
  $('csv-btn').onclick = (e) => busy(e.currentTarget, 'Export…', async () => {
    try {
      const res = await fetch('/api/admin/orders.csv', { headers: { Authorization: `Bearer ${session.token}` } });
      if (!res.ok) throw new Error('Export impossible.');
      const url = URL.createObjectURL(await res.blob());
      const a = Object.assign(document.createElement('a'), { href: url, download: `legema-commandes-${new Date().toISOString().slice(0, 10)}.csv` });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) { toast(err.message, 'error'); }
  });
};

/* =========================================================
   LIVRAISONS
   ========================================================= */
pages.livraisons = async (main, { alive }, notice = null) => {
  const [{ deliveries }, { livreurs }] = await Promise.all([api('/deliveries'), api('/deliveries/livreurs')]);
  if (!alive()) return;
  const located = deliveries.filter(hasLocation).length;
  const open = deliveries.filter((d) => d.delivery_status !== 'LIVRE');

  view(main, html`
    ${pageHead('Livraisons', `${open.length} livraison(s) à effectuer · ${located} sur ${deliveries.length} géolocalisée(s)`)}
    ${notice || ''}
    <div class="grid-2" style="grid-template-columns:2fr 1fr;">
      <div class="stack">
        ${located ? html`<div class="panel"><div id="deliveries-map" class="map map-large"></div>${mapLegend()}</div>` : ''}
        <div class="panel" style="padding:0;"><div class="table-wrap"><table class="admin-table">
          <thead><tr><th>Réf.</th><th>Client</th><th>Adresse</th><th>Livreur</th><th>Statut</th></tr></thead>
          <tbody>
            ${deliveries.length ? deliveries.map((d) => html`<tr>
              <td><strong>${d.order_ref}</strong><br><span class="field-hint">${money(d.total)}</span></td>
              <td>${d.customer_name}<br><span class="field-hint">${d.customer_phone || ''}</span></td>
              <td style="max-width:200px;">${d.delivery_address}<br>
                ${hasLocation(d) ? html`<a class="field-hint" href="${directionsUrl(d.delivery_lat, d.delivery_lng)}" target="_blank" rel="noopener">📍 Itinéraire</a>`
                  : html`<span class="field-hint">Sans point GPS</span>`}</td>
              <td><select class="delivery-livreur-select" data-id="${d.id}" aria-label="Livreur pour ${d.order_ref}">
                <option value="">— Non assigné —</option>
                ${livreurs.map((l) => html`<option value="${l.id}" ${selected(d.livreur_id === l.id)}>${l.name}</option>`)}
                ${d.livreur_id && !livreurs.some((l) => l.id === d.livreur_id) ? html`<option value="${d.livreur_id}" selected>${d.livreur_name} (inactif)</option>` : ''}
              </select></td>
              <td><select class="delivery-status-select" data-id="${d.id}" aria-label="Statut de livraison ${d.order_ref}">
                ${Object.entries(DELIVERY_STATUS_LABELS).map(([v, l]) => html`<option value="${v}" ${selected(d.delivery_status === v)}>${l}</option>`)}
              </select></td>
            </tr>`) : html`<tr><td colspan="5" class="empty-state">Aucune commande payée à livrer.</td></tr>`}
          </tbody></table></div></div>
      </div>
      <div class="panel">
        <div class="panel-head"><h2>Livreurs</h2><button class="btn btn-primary btn-sm" id="new-livreur">+ Ajouter</button></div>
        <div id="livreur-form"></div>
        ${livreurs.length ? livreurs.map((l) => html`
          <div class="info-block" style="margin-bottom:10px;padding:12px;">
            <strong>${l.name}</strong><br><span class="field-hint">${l.phone} · ${l.email}</span><br>
            <span class="field-hint">${l.active_deliveries} en cours · ${l.delivered_count} livrée(s)</span>
            <div style="margin-top:8px;display:flex;gap:8px;">
              <a class="btn btn-secondary btn-sm" href="#/clients/${l.id}">Fiche</a>
              <button class="btn btn-clay btn-sm delete-livreur" data-id="${l.id}">Retirer</button>
            </div>
          </div>`) : html`<p class="muted">Aucun livreur enregistré.</p>`}
      </div>
    </div>`);

  if ($('deliveries-map')) showDeliveriesMap($('deliveries-map'), deliveries);
  const again = (n) => pages.livraisons(main, { alive }, n);
  const patch = (sel, body, msg) => async () => {
    sel.disabled = true;
    try { await post(`/deliveries/${sel.dataset.id}`, body(), 'PATCH'); toast(msg(), 'success'); }
    catch (err) { toast(err.message, 'error'); }
    await refreshBadges(); renderShell('livraisons'); again();
  };
  main.querySelectorAll('.delivery-livreur-select').forEach((sel) => {
    sel.onchange = patch(sel, () => ({ livreur_id: sel.value || null }), () => (sel.value ? 'Livreur assigné.' : 'Livreur retiré.'));
  });
  main.querySelectorAll('.delivery-status-select').forEach((sel) => {
    sel.onchange = patch(sel, () => ({ delivery_status: sel.value }), () => 'Statut de livraison mis à jour.');
  });
  $('new-livreur').onclick = () => {
    setHTML($('livreur-form'), html`<div class="inline-form">
      <div class="field"><label for="lf-name">Nom complet</label><input id="lf-name" maxlength="100"></div>
      <div class="field"><label for="lf-email">Email</label><input type="email" id="lf-email"></div>
      <div class="field"><label for="lf-phone">Téléphone</label><input type="tel" id="lf-phone" placeholder="+226 70 00 00 00"></div>
      <div class="form-actions"><button class="btn btn-primary btn-sm" id="lf-save">Créer</button><button class="btn btn-secondary btn-sm" id="lf-cancel">Annuler</button></div>
    </div>`);
    $('lf-cancel').onclick = () => setHTML($('livreur-form'), '');
    $('lf-save').onclick = (e) => busy(e.currentTarget, 'Création…', async () => {
      try {
        const { livreur, temp_password: pwd } = await post('/deliveries/livreurs', { name: $('lf-name').value.trim(), email: $('lf-email').value.trim(), phone: $('lf-phone').value.trim() });
        toast('Livreur créé.', 'success');
        again(pwd ? passwordNotice(`${livreur.name} (${livreur.email})`, pwd) : null);
      } catch (err) { toast(err.message, 'error'); }
    });
  };
  main.querySelectorAll('.delete-livreur').forEach((b) => {
    b.onclick = () => {
      if (!confirm('Retirer ce livreur ? Il ne pourra plus se connecter.')) return;
      busy(b, '…', async () => {
        try { await api(`/deliveries/livreurs/${b.dataset.id}`, { method: 'DELETE' }); toast('Livreur retiré.', 'success'); again(); }
        catch (err) { toast(err.message, 'error'); }
      });
    };
  });
};

/* =========================================================
   PRODUITS & STOCKS
   ========================================================= */
pages.produits = async (main, { params, alive }) => {
  const [{ categories }, { suppliers }, { products }, { movements }] = await Promise.all([
    api('/admin/categories'), api('/suppliers?all=1'), api('/products?all=1'), api('/admin/stock-movements'),
  ]);
  if (!alive()) return;
  let onlyLow = params.get('filtre') === 'stock';
  let search = '';
  const isLow = (p) => p.active && p.stock <= p.stock_alert;

  view(main, html`
    ${pageHead('Produits & stocks', `${products.filter((p) => p.active).length} produit(s) actif(s) · ${products.filter(isLow).length} en stock faible`,
      html`<button class="btn btn-primary btn-sm" id="new-product">+ Ajouter un produit</button>`)}
    <div id="product-form"></div>
    <div class="toolbar">
      <input type="search" id="product-search" placeholder="Rechercher un produit…" aria-label="Rechercher un produit">
      <label class="muted"><input type="checkbox" id="only-low" ${onlyLow ? html`checked` : ''}> Stock faible uniquement</label>
    </div>
    <div class="panel" style="padding:0;"><div class="table-wrap" id="products-table"></div></div>
    <div class="panel">
      <h2>Derniers mouvements de stock</h2>
      ${movements.length ? html`<div class="table-wrap"><table class="admin-table">
        <thead><tr><th>Date</th><th>Produit</th><th class="num">Mouvement</th><th class="num">Stock après</th><th>Motif</th><th>Par</th></tr></thead>
        <tbody>${movements.slice(0, 30).map((m) => html`<tr>
          <td>${fmtDateTime(m.created_at)}</td><td>${m.product_name}</td>
          <td class="num ${m.delta > 0 ? 'trend-up' : 'trend-down'}">${m.delta > 0 ? '+' : ''}${fmtQty(m.delta)} ${m.unit}</td>
          <td class="num">${fmtQty(m.stock_after)}</td><td>${m.reason || ''}</td><td>${m.user_name || '—'}</td></tr>`)}</tbody>
      </table></div>` : html`<p class="muted">Aucun mouvement manuel enregistré. Utilisez « ± Stock » pour un réapprovisionnement ou une perte.</p>`}
    </div>`);

  const renderTable = () => {
    const q = search.toLowerCase();
    const list = products.filter((p) => (!onlyLow || isLow(p)) && (!q || p.name.toLowerCase().includes(q)));
    setHTML($('products-table'), html`<table class="admin-table">
      <thead><tr><th></th><th>Nom</th><th>Catégorie</th><th>Fournisseur</th><th class="num">Prix</th><th class="num">Stock</th><th>Statut</th><th></th></tr></thead>
      <tbody>${list.length ? list.map((p) => html`
        <tr class="${!p.active ? 'row-inactive' : isLow(p) ? 'row-alert' : ''}">
          <td style="font-size:1.4rem;">${p.image_emoji}</td>
          <td><strong>${p.name}</strong></td>
          <td>${p.category_name || '—'}</td>
          <td>${p.supplier_name || '—'}</td>
          <td class="num">${money(p.price)} / ${p.unit}</td>
          <td class="num"><strong>${fmtQty(p.stock)}</strong> ${p.unit}<br><span class="field-hint">${isLow(p) ? '⚠ ' : ''}seuil ${p.stock_alert}</span></td>
          <td>${activeBadge(p.active)}</td>
          <td class="admin-actions">
            <button class="btn btn-primary btn-sm stock-btn" data-id="${p.id}">± Stock</button>
            <button class="btn btn-secondary btn-sm edit-btn" data-id="${p.id}">Modifier</button>
            ${p.active ? html`<button class="btn btn-clay btn-sm off-btn" data-id="${p.id}">Désactiver</button>`
              : html`<button class="btn btn-secondary btn-sm on-btn" data-id="${p.id}">Réactiver</button>`}
          </td>
        </tr>
        <tr class="stock-row" id="stock-row-${p.id}" hidden><td></td><td colspan="7"></td></tr>`)
      : html`<tr><td colspan="8" class="empty-state">${onlyLow ? 'Aucun produit sous son seuil d\'alerte. 👍' : 'Aucun produit.'}</td></tr>`}</tbody></table>`);
  };
  renderTable();
  $('product-search').oninput = (e) => { search = e.target.value.trim(); renderTable(); };
  $('only-low').onchange = (e) => { onlyLow = e.target.checked; renderTable(); };

  const byId = (id) => products.find((p) => p.id === Number(id));
  const openForm = (product) => {
    const v = (f, def = '') => (product && product[f] != null ? product[f] : def);
    setHTML($('product-form'), html`<div class="inline-form">
      <h3>${product ? `Modifier « ${product.name} »` : 'Nouveau produit'}</h3>
      <div class="form-row">
        <div class="field"><label for="pf-name">Nom</label><input id="pf-name" maxlength="100" value="${v('name')}"></div>
        <div class="field"><label for="pf-emoji">Emoji / visuel</label><input id="pf-emoji" maxlength="8" value="${v('image_emoji', '🥬')}"></div>
        <div class="field"><label for="pf-category">Catégorie</label><select id="pf-category"><option value="">— Aucune —</option>
          ${categories.map((c) => html`<option value="${c.id}" ${selected(product && product.category_id === c.id)}>${c.icon} ${c.name}</option>`)}</select></div>
        <div class="field"><label for="pf-supplier">Fournisseur</label><select id="pf-supplier"><option value="">— Aucun —</option>
          ${suppliers.map((s) => html`<option value="${s.id}" ${selected(product && product.supplier_id === s.id)}>${s.name}${s.active ? '' : ' (inactif)'}</option>`)}</select></div>
      </div>
      <div class="form-row">
        <div class="field"><label for="pf-price">Prix (FCFA)</label><input type="number" id="pf-price" min="1" step="1" value="${v('price')}"></div>
        <div class="field"><label for="pf-unit">Unité</label><input id="pf-unit" maxlength="20" value="${v('unit', 'kg')}"></div>
        <div class="field"><label for="pf-stock">Stock${product ? ' (correction tracée)' : ' initial'}</label><input type="number" id="pf-stock" min="0" value="${v('stock', 0)}"></div>
        <div class="field"><label for="pf-alert">Seuil d'alerte</label><input type="number" id="pf-alert" min="0" step="1" value="${v('stock_alert', 15)}"></div>
      </div>
      <div class="form-row">
        <div class="field"><label for="pf-season">Saison</label><input id="pf-season" maxlength="40" value="${v('season', 'toute saison')}"></div>
        <div class="field"><label for="pf-producer">Producteur</label><input id="pf-producer" maxlength="100" value="${v('producer', 'Groupement NAAM')}"></div>
      </div>
      <div class="field"><label for="pf-description">Description</label><textarea id="pf-description" rows="2" maxlength="1000">${v('description')}</textarea></div>
      <div class="form-actions"><button class="btn btn-primary" id="pf-save">${product ? 'Enregistrer' : 'Créer le produit'}</button><button class="btn btn-secondary" id="pf-cancel">Annuler</button></div>
    </div>`);
    $('pf-cancel').onclick = () => setHTML($('product-form'), '');
    $('pf-save').onclick = (e) => {
      const body = {
        name: $('pf-name').value.trim(), image_emoji: $('pf-emoji').value.trim() || '🥬',
        category_id: $('pf-category').value || null, supplier_id: $('pf-supplier').value || null,
        price: Number($('pf-price').value), unit: $('pf-unit').value.trim() || 'kg',
        stock: Number($('pf-stock').value) || 0, stock_alert: Number($('pf-alert').value) || 0,
        season: $('pf-season').value.trim() || 'toute saison', producer: $('pf-producer').value.trim(),
        description: $('pf-description').value.trim(),
      };
      if (!body.name || !(body.price > 0)) return toast('Nom et prix (supérieur à 0) sont requis.', 'error');
      busy(e.currentTarget, 'Enregistrement…', async () => {
        try {
          if (product) await post(`/products/${product.id}`, body, 'PUT'); else await post('/products', body);
          toast(product ? 'Produit mis à jour.' : 'Produit créé.', 'success'); reload();
        } catch (err) { toast(err.message, 'error'); }
      });
    };
    $('product-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  $('new-product').onclick = () => openForm(null);

  $('products-table').onclick = (e) => {
    const b = e.target.closest('button[data-id]'); if (!b) return;
    const p = byId(b.dataset.id);
    if (b.classList.contains('edit-btn')) return openForm(p);
    if (b.classList.contains('stock-btn')) {
      const row = $(`stock-row-${p.id}`);
      row.hidden = !row.hidden;
      if (row.hidden) return;
      setHTML(row.lastElementChild, html`<div class="stock-form">
        <strong>${p.name}</strong> — stock actuel ${fmtQty(p.stock)} ${p.unit}.
        <label class="muted" for="sd-${p.id}">Quantité (+ entrée, − sortie)</label>
        <input type="number" id="sd-${p.id}" step="any" placeholder="+50">
        <input type="text" id="sr-${p.id}" maxlength="200" placeholder="Motif (arrivage, perte, inventaire…)">
        <button class="btn btn-primary btn-sm" id="ss-${p.id}">Valider</button>
      </div>`);
      $(`sd-${p.id}`).focus();
      $(`ss-${p.id}`).onclick = (ev) => {
        const delta = Number($(`sd-${p.id}`).value);
        if (!delta) return toast('Indiquez une quantité, par ex. 50 ou -3.', 'error');
        busy(ev.currentTarget, '…', async () => {
          try {
            const r = await post(`/admin/products/${p.id}/stock`, { delta, reason: $(`sr-${p.id}`).value.trim() });
            toast(`Stock de ${p.name} : ${fmtQty(r.stock)} ${p.unit}.`, 'success'); reload();
          } catch (err) { toast(err.message, 'error'); }
        });
      };
      return undefined;
    }
    if (b.classList.contains('off-btn')) {
      if (!confirm(`Désactiver « ${p.name} » ? Il ne sera plus visible dans le catalogue.`)) return undefined;
      return busy(b, '…', async () => { try { await api(`/products/${p.id}`, { method: 'DELETE' }); toast('Produit désactivé.', 'success'); reload(); } catch (err) { toast(err.message, 'error'); } });
    }
    if (b.classList.contains('on-btn')) {
      return busy(b, '…', async () => { try { await post(`/products/${p.id}`, { active: 1 }, 'PUT'); toast('Produit réactivé.', 'success'); reload(); } catch (err) { toast(err.message, 'error'); } });
    }
    return undefined;
  };
};

/* =========================================================
   CATÉGORIES
   ========================================================= */
pages.categories = async (main, { alive }) => {
  const { categories } = await api('/admin/categories');
  if (!alive()) return;
  view(main, html`
    ${pageHead('Catégories', 'Rubriques du catalogue affichées aux clients', html`<button class="btn btn-primary btn-sm" id="new-cat">+ Nouvelle catégorie</button>`)}
    <div id="cat-form"></div>
    <div class="panel" style="padding:0;"><div class="table-wrap"><table class="admin-table">
      <thead><tr><th></th><th>Nom</th><th class="num">Produits actifs</th><th class="num">Total produits</th><th></th></tr></thead>
      <tbody>${categories.map((c) => html`<tr>
        <td style="font-size:1.4rem;">${c.icon}</td><td><strong>${c.name}</strong></td>
        <td class="num">${c.active_count}</td><td class="num">${c.product_count}</td>
        <td class="admin-actions">
          <a class="btn btn-secondary btn-sm" href="/#/catalogue?category=${encodeURIComponent(c.name)}" target="_blank" rel="noopener">Voir</a>
          <button class="btn btn-secondary btn-sm cat-edit" data-id="${c.id}">Modifier</button>
          <button class="btn btn-clay btn-sm cat-del" data-id="${c.id}" ${c.product_count ? html`disabled title="Contient des produits"` : ''}>Supprimer</button>
        </td></tr>`)}</tbody></table></div></div>`);

  const open = (c) => {
    setHTML($('cat-form'), html`<div class="inline-form"><h3>${c ? 'Modifier la catégorie' : 'Nouvelle catégorie'}</h3>
      <div class="form-row">
        <div class="field"><label for="cf-icon">Icône (emoji)</label><input id="cf-icon" maxlength="8" value="${c ? c.icon : '🥬'}"></div>
        <div class="field"><label for="cf-name">Nom</label><input id="cf-name" maxlength="60" value="${c ? c.name : ''}"></div>
      </div>
      <div class="form-actions"><button class="btn btn-primary" id="cf-save">Enregistrer</button><button class="btn btn-secondary" id="cf-cancel">Annuler</button></div></div>`);
    $('cf-name').focus();
    $('cf-cancel').onclick = () => setHTML($('cat-form'), '');
    $('cf-save').onclick = (e) => busy(e.currentTarget, '…', async () => {
      try {
        const body = { name: $('cf-name').value.trim(), icon: $('cf-icon').value.trim() };
        if (c) await post(`/admin/categories/${c.id}`, body, 'PUT'); else await post('/admin/categories', body);
        toast('Catégorie enregistrée.', 'success'); reload();
      } catch (err) { toast(err.message, 'error'); }
    });
  };
  $('new-cat').onclick = () => open(null);
  main.querySelectorAll('.cat-edit').forEach((b) => { b.onclick = () => open(categories.find((c) => c.id === Number(b.dataset.id))); });
  main.querySelectorAll('.cat-del').forEach((b) => {
    b.onclick = () => {
      if (!confirm('Supprimer cette catégorie ?')) return;
      busy(b, '…', async () => { try { await api(`/admin/categories/${b.dataset.id}`, { method: 'DELETE' }); toast('Catégorie supprimée.', 'success'); reload(); } catch (err) { toast(err.message, 'error'); } });
    };
  });
};

/* =========================================================
   FOURNISSEURS
   ========================================================= */
pages.fournisseurs = async (main, { alive }) => {
  const { suppliers } = await api('/suppliers?all=1');
  if (!alive()) return;
  view(main, html`
    ${pageHead('Fournisseurs', 'Producteurs et groupements rattachés aux produits', html`<button class="btn btn-primary btn-sm" id="new-sup">+ Ajouter un fournisseur</button>`)}
    <div id="sup-form"></div>
    <div class="panel" style="padding:0;"><div class="table-wrap"><table class="admin-table">
      <thead><tr><th>Nom</th><th>Contact</th><th>Téléphone</th><th>Spécialité</th><th>Ville</th><th>Statut</th><th></th></tr></thead>
      <tbody>${suppliers.length ? suppliers.map((s) => html`<tr class="${s.active ? '' : 'row-inactive'}">
        <td><strong>${s.name}</strong></td><td>${s.contact_name || '—'}</td><td>${s.phone || '—'}</td>
        <td>${s.specialty || '—'}</td><td>${s.city || '—'}</td><td>${activeBadge(s.active)}</td>
        <td class="admin-actions">
          <button class="btn btn-secondary btn-sm sup-edit" data-id="${s.id}">Modifier</button>
          ${s.active ? html`<button class="btn btn-clay btn-sm sup-del" data-id="${s.id}">Supprimer</button>`
            : html`<button class="btn btn-secondary btn-sm sup-on" data-id="${s.id}">Réactiver</button>`}
        </td></tr>`) : html`<tr><td colspan="7" class="empty-state">Aucun fournisseur.</td></tr>`}</tbody></table></div></div>`);

  const open = (s) => {
    const v = (f, def = '') => (s && s[f] != null ? s[f] : def);
    setHTML($('sup-form'), html`<div class="inline-form"><h3>${s ? 'Modifier le fournisseur' : 'Nouveau fournisseur'}</h3>
      <div class="form-row">
        <div class="field"><label for="sf-name">Nom</label><input id="sf-name" maxlength="120" value="${v('name')}"></div>
        <div class="field"><label for="sf-contact">Contact</label><input id="sf-contact" maxlength="100" value="${v('contact_name')}"></div>
        <div class="field"><label for="sf-phone">Téléphone</label><input type="tel" id="sf-phone" value="${v('phone')}"></div>
        <div class="field"><label for="sf-email">Email</label><input type="email" id="sf-email" value="${v('email')}"></div>
      </div>
      <div class="form-row">
        <div class="field"><label for="sf-city">Ville</label><input id="sf-city" maxlength="80" value="${v('city', 'Ouagadougou')}"></div>
        <div class="field"><label for="sf-address">Adresse</label><input id="sf-address" maxlength="255" value="${v('address')}"></div>
        <div class="field"><label for="sf-specialty">Spécialité</label><input id="sf-specialty" maxlength="100" value="${v('specialty')}"></div>
      </div>
      <div class="field"><label for="sf-notes">Notes</label><textarea id="sf-notes" rows="2" maxlength="1000">${v('notes')}</textarea></div>
      <div class="form-actions"><button class="btn btn-primary" id="sf-save">Enregistrer</button><button class="btn btn-secondary" id="sf-cancel">Annuler</button></div></div>`);
    $('sf-cancel').onclick = () => setHTML($('sup-form'), '');
    $('sf-save').onclick = (e) => {
      const body = {
        name: $('sf-name').value.trim(), contact_name: $('sf-contact').value.trim(), phone: $('sf-phone').value.trim(),
        email: $('sf-email').value.trim(), city: $('sf-city').value.trim() || 'Ouagadougou', address: $('sf-address').value.trim(),
        specialty: $('sf-specialty').value.trim(), notes: $('sf-notes').value.trim(),
      };
      if (!body.name || !body.phone) return toast('Nom et téléphone sont requis.', 'error');
      busy(e.currentTarget, '…', async () => {
        try { if (s) await post(`/suppliers/${s.id}`, body, 'PUT'); else await post('/suppliers', body); toast('Fournisseur enregistré.', 'success'); reload(); }
        catch (err) { toast(err.message, 'error'); }
      });
    };
  };
  $('new-sup').onclick = () => open(null);
  main.querySelectorAll('.sup-edit').forEach((b) => { b.onclick = () => open(suppliers.find((s) => s.id === Number(b.dataset.id))); });
  main.querySelectorAll('.sup-del').forEach((b) => {
    b.onclick = () => {
      if (!confirm('Supprimer ce fournisseur ? S\'il est encore lié à des produits, il sera simplement désactivé.')) return;
      busy(b, '…', async () => { try { const r = await api(`/suppliers/${b.dataset.id}`, { method: 'DELETE' }); toast(r.message || 'Fournisseur supprimé.', 'success'); reload(); } catch (err) { toast(err.message, 'error'); } });
    };
  });
  main.querySelectorAll('.sup-on').forEach((b) => {
    b.onclick = () => busy(b, '…', async () => { try { await post(`/suppliers/${b.dataset.id}`, { active: 1 }, 'PUT'); toast('Fournisseur réactivé.', 'success'); reload(); } catch (err) { toast(err.message, 'error'); } });
  });
};

/* =========================================================
   CLIENTS & COMPTES
   ========================================================= */
pages.clients = async (main, ctx, notice = null) => {
  if (ctx.arg) return clientProfile(main, ctx, notice);
  const role = ctx.params.get('role') || '';
  const status = ctx.params.get('statut') || '';
  const query = new URLSearchParams();
  if (role) query.set('role', role);
  if (status) query.set('status', status);
  const { users } = await api('/admin/users?' + query.toString());
  if (!ctx.alive()) return undefined;
  let search = '';

  view(main, html`
    ${pageHead('Clients & comptes', 'Clients, restaurants, livreurs et administrateurs', html`<button class="btn btn-primary btn-sm" id="new-user">+ Créer un compte</button>`)}
    ${notice || ''}
    <div id="user-form"></div>
    <div class="toolbar">
      <input type="search" id="user-search" placeholder="Nom, email ou téléphone…" aria-label="Rechercher un compte">
      <select id="role-filter" aria-label="Rôle"><option value="">Tous les rôles</option>
        ${Object.entries(ROLE_LABELS).map(([v, l]) => html`<option value="${v}" ${selected(role === v)}>${l}</option>`)}</select>
      <select id="status-filter" aria-label="Statut"><option value="">Actifs et désactivés</option>
        <option value="active" ${selected(status === 'active')}>Actifs</option><option value="inactive" ${selected(status === 'inactive')}>Désactivés</option></select>
    </div>
    <div class="panel" style="padding:0;"><div class="table-wrap" id="users-table"></div></div>`);

  const renderTable = () => {
    const q = search.toLowerCase();
    const list = users.filter((u) => !q || [u.name, u.email, u.phone].join(' ').toLowerCase().includes(q));
    setHTML($('users-table'), html`<table class="admin-table">
      <thead><tr><th>Nom</th><th>Rôle</th><th>Contact</th><th class="num">Commandes</th><th class="num">Total dépensé</th><th>Dernière commande</th><th>Statut</th><th></th></tr></thead>
      <tbody>${list.length ? list.map((u) => html`<tr class="${u.active ? '' : 'row-inactive'}">
        <td><strong>${u.name}</strong><br><span class="field-hint">Inscrit le ${fmtDate(u.created_at)}</span></td>
        <td>${roleBadge(u.role)}</td>
        <td>${u.phone}<br><span class="field-hint">${u.email}</span></td>
        <td class="num">${u.order_count}</td><td class="num">${money(u.total_spent)}</td>
        <td>${u.last_order_at ? fmtDate(u.last_order_at) : '—'}</td>
        <td>${activeBadge(u.active, 'Actif', 'Désactivé')}</td>
        <td><a class="btn btn-secondary btn-sm" href="#/clients/${u.id}">Fiche</a></td></tr>`)
      : html`<tr><td colspan="8" class="empty-state">Aucun compte.</td></tr>`}</tbody></table>`);
  };
  renderTable();
  $('user-search').oninput = (e) => { search = e.target.value.trim(); renderTable(); };
  const applyFilters = () => {
    const q = new URLSearchParams();
    if ($('role-filter').value) q.set('role', $('role-filter').value);
    if ($('status-filter').value) q.set('statut', $('status-filter').value);
    window.location.hash = '#/clients' + (q.toString() ? `?${q}` : '');
  };
  $('role-filter').onchange = applyFilters;
  $('status-filter').onchange = applyFilters;

  $('new-user').onclick = () => {
    setHTML($('user-form'), html`<div class="inline-form"><h3>Nouveau compte</h3>
      <div class="form-row">
        <div class="field"><label for="uf-name">Nom complet</label><input id="uf-name" maxlength="100"></div>
        <div class="field"><label for="uf-email">Email</label><input type="email" id="uf-email"></div>
        <div class="field"><label for="uf-phone">Téléphone</label><input type="tel" id="uf-phone" placeholder="+226 70 00 00 00"></div>
        <div class="field"><label for="uf-role">Rôle</label><select id="uf-role">
          ${Object.entries(ROLE_LABELS).map(([v, l]) => html`<option value="${v}">${l}</option>`)}</select></div>
      </div>
      <p class="field-hint">Un mot de passe temporaire sera généré et affiché une seule fois.</p>
      <div class="form-actions"><button class="btn btn-primary" id="uf-save">Créer</button><button class="btn btn-secondary" id="uf-cancel">Annuler</button></div></div>`);
    $('uf-cancel').onclick = () => setHTML($('user-form'), '');
    $('uf-save').onclick = (e) => {
      const body = { name: $('uf-name').value.trim(), email: $('uf-email').value.trim(), phone: $('uf-phone').value.trim(), role: $('uf-role').value };
      if (body.role === 'admin' && !confirm('Créer un compte ADMINISTRATEUR ? Il aura accès à toutes les données.')) return;
      busy(e.currentTarget, 'Création…', async () => {
        try {
          const { user, temp_password: pwd } = await post('/admin/users', body);
          toast('Compte créé.', 'success');
          pages.clients(main, { ...ctx, arg: String(user.id) }, passwordNotice(`${user.name} (${user.email})`, pwd));
        } catch (err) { toast(err.message, 'error'); }
      });
    };
  };
  return undefined;
};

async function clientProfile(main, ctx, notice) {
  const { user, orders, deliveries, subscriptions } = await api(`/admin/users/${encodeURIComponent(ctx.arg)}`);
  if (!ctx.alive()) return;
  const self = user.id === session.user.id;
  const paid = orders.filter((o) => !['en_attente', 'annulee'].includes(o.status));
  const list = user.role === 'livreur' ? deliveries : orders;

  view(main, html`
    <p><a href="#/clients">← Clients & comptes</a></p>
    ${pageHead(user.name, html`${roleBadge(user.role)} ${activeBadge(user.active, 'Actif', 'Désactivé')}`)}
    ${notice || ''}
    <div class="grid-2">
      <div class="panel">
        <h2>Informations</h2>
        <dl class="profile">
          <div><dt>Email</dt><dd>${user.email}</dd></div>
          <div><dt>Téléphone</dt><dd>${user.phone}</dd></div>
          <div><dt>Adresse</dt><dd>${user.address || '—'}, ${user.city || ''}</dd></div>
          <div><dt>Inscription</dt><dd>${fmtDate(user.created_at)}</dd></div>
          <div><dt>Dernière connexion</dt><dd>${user.last_login_at ? fmtDateTime(user.last_login_at) : '—'}</dd></div>
          <div><dt>Commandes payées</dt><dd>${paid.length} · ${money(paid.reduce((s, o) => s + o.total, 0))}</dd></div>
        </dl>
      </div>
      <div class="panel">
        <h2>Gestion du compte</h2>
        ${self ? html`<p class="muted">C'est votre compte : rôle et statut ne peuvent pas être modifiés ici.</p>` : html`
          <div class="field"><label for="up-role">Rôle</label>
            <select id="up-role">${Object.entries(ROLE_LABELS).map(([v, l]) => html`<option value="${v}" ${selected(user.role === v)}>${l}</option>`)}</select></div>
          <div class="form-actions" style="flex-wrap:wrap;">
            <button class="btn ${user.active ? 'btn-clay' : 'btn-primary'} btn-sm" id="up-active">${user.active ? 'Désactiver le compte' : 'Réactiver le compte'}</button>
            <button class="btn btn-secondary btn-sm" id="up-reset">Réinitialiser le mot de passe</button>
          </div>
          <p class="field-hint" style="margin-top:10px;">Un compte désactivé ne peut plus se connecter ; ses sessions en cours sont coupées immédiatement.</p>`}
      </div>
    </div>

    <div class="panel" style="margin-top:20px;">
      <h2>${user.role === 'livreur' ? 'Livraisons assignées' : 'Commandes'} (${list.length})</h2>
      ${list.length ? html`<div class="table-wrap"><table class="admin-table">
        <thead><tr><th>Réf.</th><th>Date</th><th>Adresse</th><th>Statut</th><th>Livraison</th><th class="num">Total</th></tr></thead>
        <tbody>${list.map((o) => html`<tr>
          <td><a href="/#/commande/${o.id}" target="_blank" rel="noopener"><strong>${o.order_ref}</strong></a></td>
          <td>${fmtDateTime(o.created_at)}</td><td>${o.delivery_address}</td>
          <td><span class="status-badge status-${o.status}">${ORDER_STATUS_LABELS[o.status]}</span></td>
          <td>${DELIVERY_STATUS_LABELS[o.delivery_status]}</td><td class="num">${money(o.total)}</td></tr>`)}</tbody>
      </table></div>` : html`<p class="muted">Aucune.</p>`}
    </div>
    ${subscriptions.length ? html`<div class="panel"><h2>Abonnements</h2>
      ${subscriptions.map((s) => html`<p>${activeBadge(s.active, 'Actif', 'En pause')} ${s.frequency === 'bihebdomadaire' ? 'Deux fois par semaine' : 'Chaque semaine'},
        le ${DAY_LABELS[s.day_of_week] || s.day_of_week} · ${s.delivery_address} · <a href="#/abonnements">gérer</a></p>`)}</div>` : ''}
  `);

  if (self) return;
  const again = (n) => clientProfile(main, ctx, n);
  $('up-role').onchange = async (e) => {
    const role = e.target.value;
    if (role === 'admin' && !confirm(`Donner les droits ADMINISTRATEUR à ${user.name} ?`)) { e.target.value = user.role; return; }
    try { await post(`/admin/users/${user.id}`, { role }, 'PATCH'); toast('Rôle modifié.', 'success'); again(); }
    catch (err) { toast(err.message, 'error'); e.target.value = user.role; }
  };
  $('up-active').onclick = (e) => {
    if (user.active && !confirm(`Désactiver le compte de ${user.name} ?`)) return;
    busy(e.currentTarget, '…', async () => {
      try { await post(`/admin/users/${user.id}`, { active: !user.active }, 'PATCH'); toast(user.active ? 'Compte désactivé.' : 'Compte réactivé.', 'success'); again(); }
      catch (err) { toast(err.message, 'error'); }
    });
  };
  $('up-reset').onclick = (e) => {
    if (!confirm(`Générer un nouveau mot de passe pour ${user.name} ? L'ancien ne fonctionnera plus.`)) return;
    busy(e.currentTarget, '…', async () => {
      try { const { temp_password: pwd } = await post(`/admin/users/${user.id}/reset-password`); again(passwordNotice(user.name, pwd)); }
      catch (err) { toast(err.message, 'error'); }
    });
  };
}

/* =========================================================
   ABONNEMENTS
   ========================================================= */
pages.abonnements = async (main, { alive }) => {
  const { subscriptions } = await api('/admin/subscriptions');
  if (!alive()) return;
  const active = subscriptions.filter((s) => s.active);
  view(main, html`
    ${pageHead('Abonnements', `${active.length} actif(s) · ${money(active.reduce((s, x) => s + x.weekly, 0))} par semaine aux prix actuels`)}
    <div class="panel" style="padding:0;"><div class="table-wrap"><table class="admin-table">
      <thead><tr><th>Client</th><th>Panier</th><th>Rythme</th><th>Adresse</th><th class="num">Valeur / semaine</th><th>Statut</th><th></th></tr></thead>
      <tbody>${subscriptions.length ? subscriptions.map((s) => html`<tr class="${s.active ? '' : 'row-inactive'}">
        <td><a href="#/clients/${s.user_id}"><strong>${s.customer_name}</strong></a><br><span class="field-hint">${s.customer_phone}</span></td>
        <td>${s.basket.map((b) => `${b.name} × ${b.quantity}`).join(', ')}</td>
        <td>${s.frequency === 'bihebdomadaire' ? '2× / semaine' : 'Hebdomadaire'}<br><span class="field-hint">${DAY_LABELS[s.day_of_week] || s.day_of_week}</span></td>
        <td style="max-width:200px;">${s.delivery_address}</td>
        <td class="num">${money(s.weekly)}</td>
        <td>${activeBadge(s.active, 'Actif', 'En pause')}</td>
        <td><button class="btn btn-secondary btn-sm sub-toggle" data-id="${s.id}" data-active="${s.active ? 0 : 1}">${s.active ? 'Mettre en pause' : 'Réactiver'}</button></td>
      </tr>`) : html`<tr><td colspan="7" class="empty-state">Aucun abonnement.</td></tr>`}</tbody>
    </table></div></div>
    <p class="muted">Les livraisons d'abonnement ne sont pas encore générées automatiquement : cette liste sert à préparer les tournées.</p>`);
  main.querySelectorAll('.sub-toggle').forEach((b) => {
    b.onclick = () => busy(b, '…', async () => {
      try { await post(`/admin/subscriptions/${b.dataset.id}`, { active: b.dataset.active === '1' }, 'PATCH'); toast('Abonnement mis à jour.', 'success'); reload(); }
      catch (err) { toast(err.message, 'error'); }
    });
  });
};

/* =========================================================
   PAIEMENTS
   ========================================================= */
pages.paiements = async (main, { params, alive }) => {
  const status = params.get('status') || '';
  const { payments } = await api('/admin/payments' + (status ? `?status=${encodeURIComponent(status)}` : ''));
  if (!alive()) return;
  const filters = [['', 'Tous'], ['reussi', 'Réussis'], ['a_rembourser', 'À rembourser'], ['rembourse', 'Remboursés']];
  const total = payments.filter((p) => p.status === 'reussi' && !p.refund_due).reduce((s, p) => s + p.amount, 0);

  view(main, html`
    ${pageHead('Paiements', `${payments.length} paiement(s) · ${money(total)} encaissés (hors remboursements à faire)`)}
    <div class="chip-row">${filters.map(([v, l]) => html`<a href="#/paiements${v ? `?status=${v}` : ''}" class="chip ${status === v ? 'active' : ''}">${l}</a>`)}</div>
    <div class="panel" style="padding:0;"><div class="table-wrap"><table class="admin-table">
      <thead><tr><th>Date</th><th>Transaction</th><th>Commande</th><th>Client</th><th>Moyen</th><th class="num">Montant</th><th>Statut</th><th></th></tr></thead>
      <tbody>${payments.length ? payments.map((p) => html`<tr class="${p.refund_due ? 'row-alert' : ''}">
        <td>${fmtDateTime(p.created_at)}</td><td><code>${p.transaction_ref}</code></td>
        <td><a href="/#/commande/${p.order_id}" target="_blank" rel="noopener">${p.order_ref}</a><br><span class="field-hint">${ORDER_STATUS_LABELS[p.order_status]}</span></td>
        <td>${p.customer_name}<br><span class="field-hint">${p.phone_number || p.customer_phone}</span></td>
        <td>${METHOD_LABELS[p.method] || p.method}</td><td class="num">${money(p.amount)}</td>
        <td>${paymentBadge(p)}${p.refunded_at ? html`<br><span class="field-hint">${fmtDate(p.refunded_at)}</span>` : ''}</td>
        <td>${p.refund_due ? html`<button class="btn btn-primary btn-sm refund-btn" data-id="${p.id}" data-label="${p.order_ref} — ${money(p.amount)} vers ${p.phone_number || p.customer_phone}">Marquer remboursé</button>` : ''}</td>
      </tr>`) : html`<tr><td colspan="8" class="empty-state">Aucun paiement.</td></tr>`}</tbody>
    </table></div></div>
    <p class="muted">Paiements simulés dans ce MVP : « Marquer remboursé » enregistre le remboursement effectué auprès de l'opérateur mobile money.</p>`);
  main.querySelectorAll('.refund-btn').forEach((b) => {
    b.onclick = () => {
      if (!confirm(`Confirmer le remboursement : ${b.dataset.label} ?`)) return;
      busy(b, '…', async () => {
        try { await post(`/admin/payments/${b.dataset.id}/refund`); toast('Remboursement enregistré.', 'success'); reload(); }
        catch (err) { toast(err.message, 'error'); }
      });
    };
  });
};
