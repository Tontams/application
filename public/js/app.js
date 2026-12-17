/* =========================================================
   LEGEMA — Frontend SPA (vanilla JS, hash router)
   ========================================================= */

/** Ligne de panier compacte : on ne stocke que ce qui sert à l'affichage. */
const toCartLine = (p, quantity) => ({ id: p.id, name: p.name, price: p.price, unit: p.unit, emoji: p.image_emoji || p.emoji, stock: p.stock, quantity });

const state = {
  // Jeton et utilisateur vivent dans la session commune (core.js).
  get token() { return session.token; }, set token(v) { session.token = v; },
  get user() { return session.user; }, set user(v) { session.user = v; },
  // Migration de l'ancien format [{product, quantity}] vers le format compact.
  cart: [].concat(load('legema_cart', []) || []).map((l) => (l.product ? toCartLine(l.product, l.quantity) : l)).filter((l) => l && l.id),
  pendingOrder: load('legema_pending_order', null), // commande créée mais pas encore payée
  categories: null,
};

function saveCart() { store('legema_cart', state.cart); renderCartCount(); }
const saveAuth = saveSession;
function logout() {
  clearSession();
  state.pendingOrder = null; store('legema_pending_order', null);
  renderAuthArea();
}
onUnauthorized = () => {
  state.pendingOrder = null; store('legema_pending_order', null);
  renderAuthArea();
  toast('Votre session a expiré, veuillez vous reconnecter.', 'error');
  navigate('#/connexion');
};

async function getCategories() {
  if (!state.categories) state.categories = (await api('/categories')).categories;
  return state.categories;
}

function renderCartCount() {
  $('cart-count').textContent = state.cart.reduce((s, l) => s + Number(l.quantity), 0).toLocaleString('fr-FR');
}

function renderAuthArea() {
  const role = state.user && state.user.role;
  $('nav-admin').style.display = role === 'admin' ? '' : 'none';
  $('nav-orders').textContent = role === 'livreur' ? 'Mes livraisons' : 'Mes commandes';

  const el = $('auth-area');
  if (state.user) {
    setHTML(el, html`
      <span class="greeting" style="color:#eef2e6;font-size:0.88rem;margin-right:6px;">Bonjour, ${state.user.name.split(' ')[0]}</span>
      <button class="btn btn-ghost-light btn-sm" id="logout-btn">Déconnexion</button>`);
    $('logout-btn').onclick = () => { logout(); toast('Déconnecté.', 'success'); navigate('#/'); };
  } else {
    setHTML(el, html`<a href="#/connexion" class="btn btn-ghost-light btn-sm">Connexion</a>`);
  }
}

/* ---------------- Router ---------------- */
const routes = {};
function route(path, handler) { routes[path] = handler; }
function navigate(hash) { if (window.location.hash === hash) router(); else window.location.hash = hash; }

let renderSeq = 0;
async function router() {
  const seq = ++renderSeq;
  const alive = () => seq === renderSeq; // faux si l'utilisateur a changé de page entre-temps
  const hash = window.location.hash || '#/';
  const [path, queryString] = hash.slice(1).split('?');
  const params = new URLSearchParams(queryString || '');
  const app = $('app');
  clearMaps();
  setHTML(app, html`<div class="empty-state">Chargement…</div>`);

  // Routes paramétrées : #/produit/12  #/commande/5
  const segments = path.split('/').filter(Boolean);
  let handler = routes[path];
  let arg = null;
  if (!handler && segments.length === 2) {
    handler = routes['/' + segments[0] + '/:id'];
    arg = segments[1];
  }

  renderAuthArea();
  renderCartCount();
  if (!handler) { setHTML(app, notFoundView()); return; }
  try {
    await handler(app, params, arg, alive);
  } catch (err) {
    if (alive()) setHTML(app, html`<div class="empty-state"><div class="big">⚠️</div><p>${err.message}</p></div>`);
  }
  if (alive()) window.scrollTo(0, 0);
}

window.addEventListener('hashchange', router);
window.addEventListener('DOMContentLoaded', router);

function notFoundView() {
  return html`<div class="empty-state"><div class="big">🥕</div><h2>Page introuvable</h2>
  <a href="#/" class="btn btn-primary">Retour à l'accueil</a></div>`;
}

function requireAuthOrRedirect() {
  if (state.user) return true;
  toast('Veuillez vous connecter.', 'error');
  navigate('#/connexion');
  return false;
}
// L'administration est une application séparée : /admin/
route('/admin', async () => { window.location.href = '/admin/'; });

/**
 * Sélecteur du point de livraison (commande) : GPS du téléphone, clic sur la carte
 * ou déplacement du repère. Retourne { get() } → { lat, lng, accuracy, source } ou null.
 */
async function locationPicker(mapEl, statusEl, gpsBtn, initial) {
  let loc = initial || null;
  let L = null, map = null, marker = null, circle = null;

  const setStatus = (text, warn = false) => { statusEl.textContent = text; statusEl.classList.toggle('loc-warn', warn); };
  const describe = () => {
    if (!loc) return setStatus('Aucun point indiqué : touchez la carte ou utilisez votre position.', true);
    const base = loc.source === 'gps'
      ? `✅ Position GPS enregistrée${loc.accuracy != null ? ` (précision ± ${Math.round(loc.accuracy)} m)` : ''}.`
      : '✅ Point placé sur la carte.';
    if (!inBurkina(loc.lat, loc.lng)) return setStatus(base + ' Attention : ce point est hors du Burkina Faso.', true);
    if (loc.source === 'gps' && loc.accuracy > 200) return setStatus(base + ' Précision faible : ajustez le repère si besoin.', true);
    return setStatus(base);
  };
  const draw = (zoom) => {
    if (!map) return;
    const pos = [loc.lat, loc.lng];
    if (!marker) {
      marker = L.marker(pos, { draggable: true, autoPan: true }).addTo(map);
      marker.on('dragend', () => { const p = marker.getLatLng(); place(p.lat, p.lng); });
    } else marker.setLatLng(pos);
    if (circle) { circle.remove(); circle = null; }
    if (loc.source === 'gps' && loc.accuracy) circle = L.circle(pos, { radius: loc.accuracy, weight: 1, fillOpacity: 0.08 }).addTo(map);
    map.setView(pos, zoom || Math.max(map.getZoom(), 16));
  };
  const place = (lat, lng) => { loc = { lat, lng, accuracy: null, source: 'carte' }; draw(); describe(); };

  gpsBtn.onclick = () => {
    if (!('geolocation' in navigator)) return setStatus('Votre navigateur ne permet pas la géolocalisation : touchez la carte.', true);
    if (!window.isSecureContext) return setStatus('La géolocalisation nécessite une connexion sécurisée (HTTPS) : touchez la carte.', true);
    gpsBtn.disabled = true;
    setStatus('Recherche de votre position…');
    navigator.geolocation.getCurrentPosition((p) => {
      gpsBtn.disabled = false;
      loc = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, source: 'gps' };
      draw(17); describe();
    }, (err) => {
      gpsBtn.disabled = false;
      const msg = { 1: 'Autorisation de localisation refusée', 2: 'Position introuvable', 3: 'Délai dépassé' }[err.code] || 'Position indisponible';
      setStatus(`${msg} : touchez la carte pour placer le point de livraison.`, true);
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  };

  describe();
  try {
    L = await loadLeaflet();
    if (!mapEl.isConnected) return { get: () => loc };
    map = createMap(L, mapEl, loc ? [loc.lat, loc.lng] : OUAGA, loc ? 16 : 12);
    map.on('click', (e) => place(e.latlng.lat, e.latlng.lng));
    if (loc) draw(16);
  } catch (err) {
    mapEl.hidden = true; // la position GPS reste utilisable sans carte
  }
  return { get: () => loc };
}

/* ---------------- HOME ---------------- */
route('/', async (app, params, arg, alive) => {
  const categories = await getCategories();
  if (!alive()) return;
  setHTML(app, html`
    <section class="hero">
      <div>
        <div class="hero-eyebrow">MARCHÉ DIGITAL — OUAGADOUGOU</div>
        <h1>Les légumes du marché, sans le détour par le marché.</h1>
        <p class="lead">Legema connecte plus de 600 000 producteurs des Groupements NAAM
        aux ménages actifs et aux restaurants. Commandez, payez en mobile money,
        suivez la livraison en temps réel.</p>
        <div class="hero-actions">
          <a href="#/catalogue" class="btn btn-primary">Voir le catalogue</a>
          <a href="#/abonnement" class="btn btn-secondary">Panier hebdomadaire</a>
        </div>
        <div class="hero-stats">
          <div><strong>600 000+</strong><span>producteurs affiliés</span></div>
          <div><strong>4 000</strong><span>antennes NAAM</span></div>
          <div><strong>4</strong><span>opérateurs mobile money</span></div>
        </div>
      </div>
      <div class="hero-art" aria-hidden="true">🥬🍅🥕<br>🧺🌶️🧅</div>
    </section>

    <div class="section-head">
      <div><h2>Catégories</h2><p>Choisissez ce qu'il vous faut pour la semaine.</p></div>
    </div>
    <div class="chip-row">
      ${categories.map((c) => html`<a href="#/catalogue?category=${encodeURIComponent(c.name)}" class="chip">${c.icon} ${c.name}</a>`)}
    </div>

    <div class="section-head">
      <div><h2>Comment ça marche</h2></div>
    </div>
    <div class="two-col" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr));">
      <div class="info-block"><h3>1. Composez votre panier</h3><p>Parcourez le catalogue, filtrez par catégorie ou saison, ajoutez vos légumes frais.</p></div>
      <div class="info-block"><h3>2. Payez en mobile money</h3><p>Orange Money, Moov Money, Telecel Money ou Wave — sans espèces, sans attente.</p></div>
      <div class="info-block"><h3>3. Suivez la livraison</h3><p>Suivez chaque étape jusqu'à la livraison à domicile ou au bureau.</p></div>
    </div>
  `);
});

/* ---------------- CATALOGUE ---------------- */
route('/catalogue', async (app, params, arg, alive) => {
  const category = params.get('category') || null;
  const search = params.get('search') || '';
  const query = new URLSearchParams();
  if (category) query.set('category', category);
  if (search) query.set('search', search);
  const [categories, { products }] = await Promise.all([getCategories(), api('/products?' + query.toString())]);
  if (!alive()) return;

  setHTML(app, html`
    <div class="section-head"><div><h2>Catalogue</h2><p>${products.length} produit${products.length > 1 ? 's' : ''} disponible${products.length > 1 ? 's' : ''}</p></div></div>
    <div class="search-bar">
      <input type="search" id="search-input" placeholder="Rechercher un légume…" value="${search}" aria-label="Rechercher un légume">
      <button class="btn btn-primary" id="search-btn">Rechercher</button>
    </div>
    <div class="chip-row">
      <a href="#/catalogue" class="chip ${!category ? 'active' : ''}">Tout</a>
      ${categories.map((c) => html`<a href="#/catalogue?category=${encodeURIComponent(c.name)}" class="chip ${category === c.name ? 'active' : ''}">${c.icon} ${c.name}</a>`)}
    </div>
    <div class="product-grid" id="product-grid">
      ${products.length ? products.map(productCard) : emptyProducts()}
    </div>
  `);

  const doSearch = () => {
    const v = $('search-input').value.trim();
    navigate('#/catalogue' + (v ? `?search=${encodeURIComponent(v)}` : ''));
  };
  $('search-btn').onclick = doSearch;
  onEnter(['search-input'], doSearch);
  bindAddToCartButtons(app, products);
});

function emptyProducts() {
  return html`<div class="empty-state" style="grid-column:1/-1;"><div class="big">🔍</div><p>Aucun produit ne correspond à votre recherche.</p></div>`;
}

function productCard(p) {
  const out = p.stock <= 0;
  const low = !out && p.stock < 15;
  return html`
    <div class="product-card">
      ${out ? html`<span class="stock-tag low">Rupture</span>` : low ? html`<span class="stock-tag low">Stock faible</span>` : ''}
      <div class="product-emoji" aria-hidden="true">${p.image_emoji}</div>
      <h3><a href="#/produit/${p.id}">${p.name}</a></h3>
      <div class="product-meta">${p.category_name || ''} · ${p.season}</div>
      <div class="product-price">${money(p.price)} / ${p.unit}</div>
      <button class="btn btn-primary btn-sm add-cart-btn" data-id="${p.id}" ${out ? html`disabled` : ''}>
        Ajouter au panier
      </button>
    </div>
  `;
}

function bindAddToCartButtons(app, products) {
  app.querySelectorAll('.add-cart-btn').forEach((btn) => {
    btn.onclick = () => addToCart(products.find((p) => p.id === Number(btn.dataset.id)), 1);
  });
}

function addToCart(product, quantity) {
  if (!product) return;
  const line = state.cart.find((l) => l.id === product.id);
  const current = line ? line.quantity : 0;
  const wanted = Math.min(product.stock, current + quantity);
  if (wanted <= current) { toast(`Stock maximum atteint pour ${product.name}.`, 'error'); return; }
  if (line) Object.assign(line, toCartLine(product, wanted));
  else state.cart.push(toCartLine(product, wanted));
  saveCart();
  toast(`${product.name} ajouté au panier.`, 'success');
}

/**
 * Met à jour prix, stock et disponibilité des articles du panier à partir du catalogue actuel.
 * Le panier vit dans le navigateur : sans cela, un prix modifié par l'admin s'afficherait faux.
 */
async function syncCart() {
  if (state.cart.length === 0) return;
  const { products } = await api('/products');
  const byId = new Map(products.map((p) => [p.id, p]));
  const removed = [];
  state.cart = state.cart.filter((l) => {
    const p = byId.get(l.id);
    if (!p || p.stock <= 0) { removed.push(l.name); return false; }
    Object.assign(l, toCartLine(p, Math.min(l.quantity, p.stock)));
    return true;
  });
  if (removed.length) toast(`Retiré du panier (indisponible) : ${removed.join(', ')}.`, 'error');
  saveCart();
}
const cartTotal = () => state.cart.reduce((s, l) => s + Math.round(l.price * l.quantity), 0);

/* ---------------- PRODUCT DETAIL ---------------- */
route('/produit/:id', async (app, params, id, alive) => {
  const { product } = await api(`/products/${encodeURIComponent(id)}`);
  if (!alive()) return;
  const out = product.stock <= 0 || !product.active;
  setHTML(app, html`
    <div class="two-col" style="margin-top:30px;">
      <div class="hero-art" style="font-size:7rem;" aria-hidden="true">${product.image_emoji}</div>
      <div>
        <div class="hero-eyebrow">${product.category_name || ''}</div>
        <h1 style="font-size:2rem;">${product.name}</h1>
        <p style="color:var(--forest-soft);">${product.description || ''}</p>
        <div class="product-price" style="font-size:1.6rem;margin:14px 0;">${money(product.price)} / ${product.unit}</div>
        <p class="field-hint">Producteur : ${product.producer} · Saison : ${product.season} · Stock : ${fmtQty(product.stock)} ${product.unit}</p>
        <div class="qty-control" style="margin:18px 0;">
          <button id="qty-minus" aria-label="Diminuer">−</button>
          <span id="qty-val" aria-live="polite">1</span>
          <button id="qty-plus" aria-label="Augmenter">+</button>
        </div>
        <button class="btn btn-primary" id="add-btn" ${out ? html`disabled` : ''}>
          ${out ? 'Indisponible' : 'Ajouter au panier'}
        </button>
      </div>
    </div>
  `);
  let qty = 1;
  const show = () => { $('qty-val').textContent = qty; };
  $('qty-minus').onclick = () => { qty = Math.max(1, qty - 1); show(); };
  $('qty-plus').onclick = () => { qty = Math.max(1, Math.min(product.stock, qty + 1)); show(); };
  $('add-btn').onclick = () => addToCart(product, qty);
});

/* ---------------- CART ---------------- */
function renderCart(app) {
  if (state.cart.length === 0) {
    setHTML(app, html`<div class="empty-state"><div class="big">🧺</div><h2>Votre panier est vide</h2>
      <a href="#/catalogue" class="btn btn-primary">Découvrir le catalogue</a></div>`);
    return;
  }
  const total = cartTotal();
  setHTML(app, html`
    <div class="section-head"><div><h2>Votre panier</h2></div></div>
    <div class="cart-layout">
      <div>
        ${state.cart.map((l, i) => html`
          <div class="cart-line">
            <div style="font-size:1.8rem;" aria-hidden="true">${l.emoji}</div>
            <div>
              <strong>${l.name}</strong><br>
              <span class="field-hint">${money(l.price)} / ${l.unit}</span>
            </div>
            <div class="qty-control">
              <button class="cart-minus" data-i="${i}" aria-label="Diminuer">−</button>
              <span>${fmtQty(l.quantity)}</span>
              <button class="cart-plus" data-i="${i}" aria-label="Augmenter" ${l.quantity >= l.stock ? html`disabled` : ''}>+</button>
            </div>
            <strong>${money(Math.round(l.price * l.quantity))}</strong>
            <button class="btn btn-secondary btn-sm cart-remove" data-i="${i}">Retirer</button>
          </div>
        `)}
      </div>
      <div class="cart-summary">
        <div class="summary-row"><span>Sous-total</span><span>${money(total)}</span></div>
        <div class="summary-row"><span>Livraison</span><span>Calculée à la validation</span></div>
        <div class="summary-row total"><span>Total</span><span>${money(total)}</span></div>
        <button class="btn btn-primary btn-block" id="checkout-btn" style="margin-top:16px;">Passer la commande</button>
      </div>
    </div>
  `);
  // Mise à jour locale : pas de nouvel appel réseau à chaque clic sur + / −.
  const update = (fn) => (e) => { fn(state.cart[e.currentTarget.dataset.i], Number(e.currentTarget.dataset.i)); saveCart(); renderCart(app); };
  app.querySelectorAll('.cart-plus').forEach((b) => { b.onclick = update((l) => { if (l.quantity < l.stock) l.quantity = Math.min(l.stock, l.quantity + 1); }); });
  app.querySelectorAll('.cart-minus').forEach((b) => { b.onclick = update((l) => { l.quantity = Math.max(1, l.quantity - 1); }); });
  app.querySelectorAll('.cart-remove').forEach((b) => { b.onclick = update((l, i) => { state.cart.splice(i, 1); }); });
  $('checkout-btn').onclick = () => { if (requireAuthOrRedirect()) navigate('#/commander'); };
}

route('/panier', async (app, params, arg, alive) => {
  await syncCart();
  if (alive()) renderCart(app);
});

/* ---------------- CHECKOUT ---------------- */
// Signature du panier + lieu : si l'un change, une commande en attente ne peut pas être réutilisée.
const cartSignature = (extra) => JSON.stringify([state.cart.map((l) => [l.id, l.quantity]), extra]);
const PHONE_RE = /^[+\d\s().-]+$/;
const validPhone = (p) => PHONE_RE.test(p) && p.replace(/\D/g, '').length >= 8 && p.replace(/\D/g, '').length <= 15;

route('/commander', async (app, params, arg, alive) => {
  if (!requireAuthOrRedirect()) return;
  const [, { orders: previous }] = await Promise.all([syncCart(), api('/orders')]);
  if (!alive()) return;
  if (state.cart.length === 0) { navigate('#/panier'); return; }
  // Dernier lieu de livraison géolocalisé du client, proposé par défaut.
  const last = previous.find(hasLocation);
  const total = cartTotal();
  const payLabel = `Confirmer et payer ${money(total)}`;

  setHTML(app, html`
    <div class="section-head"><div><h2>Livraison & paiement</h2></div></div>
    <div class="two-col">
      <div class="form-card" style="max-width:100%;">
        <h3>Adresse de livraison</h3>
        <div class="field">
          <label for="delivery-type">Type de livraison</label>
          <select id="delivery-type">
            <option value="domicile">Domicile</option>
            <option value="bureau">Bureau</option>
            <option value="restaurant">Restaurant / Établissement</option>
          </select>
        </div>
        <div class="field">
          <label for="delivery-address">Adresse complète</label>
          <input type="text" id="delivery-address" maxlength="255" placeholder="Ex : Secteur 15, Rue 12.34, Ouagadougou" value="${state.user.address || ''}">
        </div>
        <div class="field">
          <label for="delivery-city">Ville</label>
          <input type="text" id="delivery-city" maxlength="80" value="${state.user.city || 'Ouagadougou'}">
        </div>
        <div class="field">
          <label>Point de livraison sur la carte</label>
          <div class="loc-actions">
            <button type="button" class="btn btn-secondary btn-sm" id="loc-gps">📍 Utiliser ma position</button>
            <span id="loc-status" class="field-hint" aria-live="polite"></span>
          </div>
          <div id="loc-map" class="map map-picker"></div>
          <p class="field-hint">Touchez la carte ou déplacez le repère pour indiquer l'endroit exact (portail, boutique…).
          ${last ? 'Votre dernier point de livraison est proposé.' : ''}</p>
        </div>
        <div class="field">
          <label for="delivery-notes">Notes (optionnel)</label>
          <textarea id="delivery-notes" rows="2" maxlength="500" placeholder="Portail vert, appeler à l'arrivée…"></textarea>
        </div>

        <h3 style="margin-top:24px;">Paiement mobile money</h3>
        <div class="pay-methods" id="pay-methods" role="radiogroup" aria-label="Mode de paiement">
          <div class="pay-method" role="radio" tabindex="0" aria-checked="false" data-method="orange_money">🟠 Orange Money</div>
          <div class="pay-method" role="radio" tabindex="0" aria-checked="false" data-method="moov_money">🔵 Moov Money</div>
          <div class="pay-method" role="radio" tabindex="0" aria-checked="false" data-method="telecel_money">🔴 Telecel Money</div>
          <div class="pay-method" role="radio" tabindex="0" aria-checked="false" data-method="wave">🌊 Wave</div>
        </div>
        <div class="field">
          <label for="pay-phone">Numéro mobile money</label>
          <input type="tel" id="pay-phone" inputmode="tel" autocomplete="tel" placeholder="+226 70 00 00 00" value="${state.user.phone || ''}">
        </div>
        <button class="btn btn-primary btn-block" id="place-order-btn">${payLabel}</button>
      </div>
      <div class="cart-summary">
        <h3>Récapitulatif</h3>
        ${state.cart.map((l) => html`<div class="summary-row"><span>${l.name} × ${fmtQty(l.quantity)}</span><span>${money(Math.round(l.price * l.quantity))}</span></div>`)}
        <div class="summary-row total"><span>Total</span><span>${money(total)}</span></div>
      </div>
    </div>
  `);

  const picker = await locationPicker($('loc-map'), $('loc-status'), $('loc-gps'), last ? {
    lat: last.delivery_lat, lng: last.delivery_lng, accuracy: last.delivery_accuracy, source: last.location_source || 'carte',
  } : null);
  if (!alive()) return;

  let selectedMethod = null;
  const select = (el) => {
    app.querySelectorAll('.pay-method').forEach((x) => { x.classList.remove('selected'); x.setAttribute('aria-checked', 'false'); });
    el.classList.add('selected'); el.setAttribute('aria-checked', 'true');
    selectedMethod = el.dataset.method;
  };
  app.querySelectorAll('.pay-method').forEach((el) => {
    el.onclick = () => select(el);
    el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(el); } };
  });

  const btn = $('place-order-btn');
  btn.onclick = async () => {
    const address = $('delivery-address').value.trim();
    const phone = $('pay-phone').value.trim();
    if (!address) return toast('Veuillez indiquer une adresse de livraison.', 'error');
    if (!selectedMethod) return toast('Veuillez choisir un mode de paiement.', 'error');
    if (!validPhone(phone)) return toast('Veuillez indiquer un numéro mobile money valide.', 'error');
    const loc = picker.get();
    if (!loc && !confirm('Aucun point de livraison sur la carte. Le livreur se basera uniquement sur l\'adresse écrite. Continuer ?')) return;

    await busy(btn, 'Traitement en cours…', async () => {
      try {
        // Si une commande a déjà été créée pour ce même panier mais que le paiement a échoué,
        // on la réutilise au lieu d'en créer une seconde (qui bloquerait du stock pour rien).
        const sig = cartSignature([address, loc]);
        let orderId = state.pendingOrder && state.pendingOrder.signature === sig ? state.pendingOrder.id : null;
        if (!orderId) {
          if (state.pendingOrder) api(`/orders/${state.pendingOrder.id}/cancel`, { method: 'POST' }).catch(() => {});
          const items = state.cart.map((l) => ({ product_id: l.id, quantity: l.quantity }));
          const { order } = await post('/orders', {
            items, delivery_address: address, delivery_city: $('delivery-city').value.trim(),
            delivery_type: $('delivery-type').value, notes: $('delivery-notes').value.trim(),
            ...(loc ? { delivery_lat: loc.lat, delivery_lng: loc.lng, delivery_accuracy: loc.accuracy, location_source: loc.source } : {}),
          });
          orderId = order.id;
          state.pendingOrder = { id: orderId, signature: sig };
          store('legema_pending_order', state.pendingOrder);
        }
        await post('/payments/initiate', { order_id: orderId, method: selectedMethod, phone_number: phone });
        state.cart = []; state.pendingOrder = null;
        saveCart(); store('legema_pending_order', null);
        toast('Commande confirmée et payée !', 'success');
        navigate(`#/commande/${orderId}`);
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  };
});

/* ---------------- AUTH ---------------- */
route('/connexion', async (app) => {
  setHTML(app, html`
    <div class="form-card" style="margin:40px auto;">
      <h2>Connexion</h2>
      <div class="field"><label for="login-email">Email</label><input type="email" id="login-email" autocomplete="email" placeholder="vous@exemple.com"></div>
      <div class="field"><label for="login-password">Mot de passe</label><input type="password" id="login-password" autocomplete="current-password"></div>
      <button class="btn btn-primary btn-block" id="login-btn">Se connecter</button>
      <p class="field-hint" style="margin-top:14px;">Pas encore de compte ? <a href="#/inscription" style="color:var(--leaf-deep);font-weight:600;">S'inscrire</a></p>
      <p class="field-hint">Démo : client@legema.bf / client123</p>
    </div>
  `);
  const btn = $('login-btn');
  const submit = () => busy(btn, 'Connexion…', async () => {
    try {
      const { user, token } = await post('/auth/login', { email: $('login-email').value.trim(), password: $('login-password').value });
      state.user = user; state.token = token; saveAuth();
      toast(`Bienvenue, ${user.name} !`, 'success');
      if (user.role === 'admin') { window.location.href = '/admin/'; return; }
      navigate(user.role === 'livreur' ? '#/commandes' : '#/');
    } catch (err) { toast(err.message, 'error'); }
  });
  btn.onclick = submit;
  onEnter(['login-email', 'login-password'], () => { if (!btn.disabled) submit(); });
});

route('/inscription', async (app) => {
  setHTML(app, html`
    <div class="form-card" style="margin:40px auto;">
      <h2>Créer un compte</h2>
      <div class="field"><label for="reg-name">Nom complet</label><input type="text" id="reg-name" maxlength="100" autocomplete="name"></div>
      <div class="field"><label for="reg-email">Email</label><input type="email" id="reg-email" autocomplete="email"></div>
      <div class="field"><label for="reg-phone">Téléphone</label><input type="tel" id="reg-phone" inputmode="tel" autocomplete="tel" placeholder="+226 70 00 00 00"></div>
      <div class="field"><label for="reg-role">Type de compte</label>
        <select id="reg-role"><option value="client">Particulier</option><option value="restaurant">Restaurant / Traiteur</option></select>
      </div>
      <div class="field"><label for="reg-password">Mot de passe</label><input type="password" id="reg-password" autocomplete="new-password" minlength="8">
        <p class="field-hint">8 caractères minimum.</p></div>
      <button class="btn btn-primary btn-block" id="reg-btn">S'inscrire</button>
      <p class="field-hint" style="margin-top:14px;">Déjà un compte ? <a href="#/connexion" style="color:var(--leaf-deep);font-weight:600;">Se connecter</a></p>
    </div>
  `);
  const btn = $('reg-btn');
  btn.onclick = () => {
    const body = {
      name: $('reg-name').value.trim(),
      email: $('reg-email').value.trim(),
      phone: $('reg-phone').value.trim(),
      role: $('reg-role').value,
      password: $('reg-password').value,
    };
    if (body.password.length < 8) return toast('Le mot de passe doit contenir au moins 8 caractères.', 'error');
    return busy(btn, 'Création…', async () => {
      try {
        const { user, token } = await post('/auth/register', body);
        state.user = user; state.token = token; saveAuth();
        toast(`Compte créé. Bienvenue, ${user.name} !`, 'success');
        navigate('#/');
      } catch (err) { toast(err.message, 'error'); }
    });
  };
});

/* ---------------- ORDERS LIST ---------------- */
route('/commandes', async (app, params, arg, alive) => {
  if (!requireAuthOrRedirect()) return;
  const { orders } = await api('/orders');
  if (!alive()) return;
  const isLivreur = state.user.role === 'livreur';
  if (orders.length === 0) {
    setHTML(app, isLivreur
      ? html`<div class="empty-state"><div class="big">🛵</div><h2>Aucune livraison ne vous est assignée</h2></div>`
      : html`<div class="empty-state"><div class="big">📦</div><h2>Aucune commande pour le moment</h2>
        <a href="#/catalogue" class="btn btn-primary">Commander maintenant</a></div>`);
    return;
  }
  const toDeliver = isLivreur ? orders.filter((o) => o.delivery_status !== 'LIVRE' && o.status !== 'annulee') : [];
  setHTML(app, html`
    <div class="section-head"><div><h2>${isLivreur ? 'Mes livraisons' : 'Mes commandes'}</h2></div></div>
    ${isLivreur && toDeliver.some(hasLocation) ? html`
      <div id="livreur-map" class="map map-large"></div>${mapLegend()}` : ''}
    ${orders.map((o) => html`
      <a href="#/commande/${o.id}" class="order-card" style="display:block;">
        <div class="order-card-head">
          <div><strong>${o.order_ref}</strong> <span class="field-hint">· ${fmtDate(o.created_at)}</span></div>
          <span class="status-badge status-${o.status}">${ORDER_STATUS_LABELS[o.status] || o.status}</span>
        </div>
        <p class="field-hint" style="margin-top:8px;">${isLivreur ? `${o.customer_name} · ${o.customer_phone} — ` : ''}${o.delivery_address}${hasLocation(o) ? ' · 📍' : ''}</p>
        <strong>${money(o.total)}</strong>
      </a>
    `)}
  `);
  if ($('livreur-map')) showDeliveriesMap($('livreur-map'), toDeliver.map((o) => ({ ...o, livreur_name: null })));
});

/* ---------------- ORDER DETAIL / TRACKING ---------------- */
route('/commande/:id', async (app, params, id, alive) => {
  if (!requireAuthOrRedirect()) return;
  const { order } = await api(`/orders/${encodeURIComponent(id)}`);
  if (!alive()) return;
  const steps = ['confirmee', 'en_preparation', 'en_livraison', 'livree'];
  const currentIndex = steps.indexOf(order.status);
  const me = state.user;
  const livreurCanStart = me.role === 'livreur' && ['confirmee', 'en_preparation'].includes(order.status);
  const livreurCanFinish = me.role === 'livreur' && order.status === 'en_livraison';
  const clientCanCancel = order.user_id === me.id && order.status === 'en_attente';

  setHTML(app, html`
    <div class="section-head"><div><h2>Commande ${order.order_ref}</h2>
    <p>Passée le ${fmtDateTime(order.created_at)}</p></div>
    <span class="status-badge status-${order.status}">${ORDER_STATUS_LABELS[order.status] || order.status}</span></div>

    ${order.status !== 'annulee' ? html`
    <div class="tracking-steps">
      ${steps.map((s, i) => html`
        <div class="tracking-step ${i <= currentIndex ? 'done' : ''}">
          <div class="dot"></div>${ORDER_STATUS_LABELS[s]}
        </div>
      `)}
    </div>` : ''}

    ${livreurCanStart || livreurCanFinish || clientCanCancel ? html`
      <div class="livreur-actions">
        ${livreurCanStart ? html`<button class="btn btn-primary" data-status="en_livraison">🛵 Démarrer la livraison</button>` : ''}
        ${livreurCanFinish ? html`<button class="btn btn-primary" data-status="livree">✅ Marquer comme livrée</button>` : ''}
        ${clientCanCancel ? html`<button class="btn btn-clay" id="cancel-order-btn">Annuler la commande</button>` : ''}
        ${me.role === 'livreur' && hasLocation(order) ? html`<a class="btn btn-secondary" href="${directionsUrl(order.delivery_lat, order.delivery_lng)}" target="_blank" rel="noopener">🧭 Itinéraire</a>` : ''}
      </div>` : ''}

    <div class="two-col" style="margin-top:34px;">
      <div>
        <h3>Articles</h3>
        ${order.items.map((it) => html`
          <div class="cart-line" style="grid-template-columns:1fr auto;">
            <span>${it.product_name} × ${fmtQty(it.quantity)}</span>
            <strong>${money(it.subtotal)}</strong>
          </div>
        `)}
        <div class="summary-row total"><span>Total</span><span>${money(order.total)}</span></div>
        <p class="field-hint" style="margin-top:10px;">Livraison : ${order.delivery_address}, ${order.delivery_city} (${order.delivery_type})</p>
        ${order.notes ? html`<p class="field-hint">Notes : ${order.notes}</p>` : ''}
        <h3 style="margin-top:24px;">Lieu de livraison</h3>
        <p class="field-hint">${locationLabel(order)}</p>
        ${hasLocation(order) ? html`
          <div id="order-map" class="map"></div>
          <div class="loc-actions" style="margin-top:10px;">${locationLinks(order)}</div>` : ''}
      </div>
      <div>
        <h3>Historique</h3>
        ${order.tracking.slice().reverse().map((t) => html`
          <div class="cart-line" style="grid-template-columns:1fr;padding:10px 0;">
            <div><strong>${ORDER_STATUS_LABELS[t.status] || t.status}</strong><br>
            <span class="field-hint">${t.note ? `${t.note} — ` : ''}${fmtDateTime(t.created_at)}</span></div>
          </div>
        `)}
      </div>
    </div>
  `);

  if (hasLocation(order)) showOrderMap($('order-map'), order);

  app.querySelectorAll('.livreur-actions [data-status]').forEach((b) => {
    b.onclick = () => busy(b, 'Mise à jour…', async () => {
      try {
        await post(`/orders/${order.id}/status`, { status: b.dataset.status }, 'PATCH');
        toast('Statut mis à jour.', 'success');
        router();
      } catch (err) { toast(err.message, 'error'); }
    });
  });
  const cancelBtn = $('cancel-order-btn');
  if (cancelBtn) {
    cancelBtn.onclick = () => {
      if (!confirm('Annuler cette commande ?')) return;
      busy(cancelBtn, 'Annulation…', async () => {
        try {
          await post(`/orders/${order.id}/cancel`);
          if (state.pendingOrder && state.pendingOrder.id === order.id) { state.pendingOrder = null; store('legema_pending_order', null); }
          toast('Commande annulée.', 'success');
          router();
        } catch (err) { toast(err.message, 'error'); }
      });
    };
  }
});

/* ---------------- SUBSCRIPTION (panier hebdo) ---------------- */
const DAY_LABELS = { lundi: 'Lundi', mardi: 'Mardi', mercredi: 'Mercredi', jeudi: 'Jeudi', vendredi: 'Vendredi', samedi: 'Samedi' };

route('/abonnement', async (app, params, arg, alive) => {
  const [{ products }, { subscriptions }] = await Promise.all([
    api('/products?category=' + encodeURIComponent('Paniers & Abonnements')),
    state.user ? api('/subscriptions') : Promise.resolve({ subscriptions: [] }),
  ]);
  if (!alive()) return;
  const familyBasket = products.find((p) => /famille/i.test(p.name));
  const names = new Map(products.map((p) => [p.id, p.name]));

  setHTML(app, html`
    <div class="section-head"><div><h2>Panier hebdomadaire</h2>
    <p>Recevez automatiquement vos légumes chaque semaine, sans y penser.</p></div></div>
    <div class="product-grid">
      ${products.map(productCard)}
    </div>

    ${subscriptions.length ? html`
      <div class="section-head"><div><h2>Mes abonnements</h2></div></div>
      ${subscriptions.map((s) => html`
        <div class="info-block" style="margin-bottom:10px;padding:14px;">
          <strong>${s.basket.map((b) => `${names.get(b.product_id) || 'Produit #' + b.product_id} × ${b.quantity}`).join(', ')}</strong><br>
          <span class="field-hint">${s.frequency === 'bihebdomadaire' ? 'Deux fois par semaine' : 'Chaque semaine'}, le ${DAY_LABELS[s.day_of_week] || s.day_of_week} · ${s.delivery_address}</span>
          <div style="margin-top:8px;display:flex;gap:10px;align-items:center;">
            <span class="status-badge ${s.active ? 'status-livree' : 'status-annulee'}">${s.active ? 'Actif' : 'En pause'}</span>
            <button class="btn btn-secondary btn-sm sub-toggle" data-id="${s.id}" data-active="${s.active ? 0 : 1}">${s.active ? 'Mettre en pause' : 'Reprendre'}</button>
          </div>
        </div>`)}` : ''}

    ${familyBasket ? html`
    <div class="form-card" style="margin-top:30px;max-width:520px;">
      <h3>Configurer mon abonnement</h3>
      <div class="field"><label for="sub-frequency">Fréquence</label>
        <select id="sub-frequency"><option value="hebdomadaire">Hebdomadaire</option><option value="bihebdomadaire">Deux fois par semaine</option></select>
      </div>
      <div class="field"><label for="sub-day">Jour de livraison</label>
        <select id="sub-day">
          ${Object.entries(DAY_LABELS).map(([v, l]) => html`<option value="${v}">${l}</option>`)}
        </select>
      </div>
      <div class="field"><label for="sub-address">Adresse de livraison</label><input type="text" id="sub-address" maxlength="255" value="${state.user?.address || ''}"></div>
      <button class="btn btn-primary btn-block" id="sub-btn">Activer l'abonnement au panier famille</button>
      <p class="field-hint" style="margin-top:10px;">${familyBasket.name} — ${money(familyBasket.price)} par livraison, débité automatiquement en mobile money.</p>
    </div>` : ''}
  `);
  bindAddToCartButtons(app, products);

  app.querySelectorAll('.sub-toggle').forEach((b) => {
    b.onclick = () => busy(b, '…', async () => {
      try {
        await post(`/subscriptions/${b.dataset.id}`, { active: b.dataset.active === '1' }, 'PATCH');
        router();
      } catch (err) { toast(err.message, 'error'); }
    });
  });

  const subBtn = $('sub-btn');
  if (subBtn) {
    subBtn.onclick = () => {
      if (!requireAuthOrRedirect()) return;
      const address = $('sub-address').value.trim();
      if (!address) return toast('Adresse requise.', 'error');
      busy(subBtn, 'Activation…', async () => {
        try {
          await post('/subscriptions', {
            frequency: $('sub-frequency').value,
            day_of_week: $('sub-day').value,
            basket: [{ product_id: familyBasket.id, quantity: 1 }],
            delivery_address: address,
          });
          toast('Abonnement activé !', 'success');
          router();
        } catch (err) { toast(err.message, 'error'); }
      });
    };
  }
});

/* ---------------- Language toggle (stub, ready for i18n) ---------------- */
$('lang-toggle')?.addEventListener('click', () => {
  toast('English version coming soon — Legema est disponible en français pour le MVP.', 'info');
});
