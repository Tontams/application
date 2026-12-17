/* =========================================================
   LEGEMA — Code commun au site client et à l'application d'administration
   (HTML sûr, session, appels API, notifications, formats, cartes)
   ========================================================= */

const API = '/api';

/* ---------------- HTML sûr ----------------
   Toute valeur insérée via html`...` est échappée, sauf si elle provient elle-même
   d'un html`...` (ou d'un tableau de ceux-ci). Plus aucune donnée saisie par un
   utilisateur (nom, adresse, notes, produit…) ne peut injecter de HTML ou de script. */
class SafeHTML { constructor(s) { this.s = s; } toString() { return this.s; } }
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ESC[c]);
function renderValue(v) {
  if (v === null || v === undefined || v === false) return '';
  if (v instanceof SafeHTML) return v.s;
  if (Array.isArray(v)) return v.map(renderValue).join('');
  return esc(v);
}
function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += renderValue(values[i]) + strings[i + 1];
  return new SafeHTML(out);
}
function setHTML(el, content) { el.innerHTML = renderValue(content); }
const $ = (id) => document.getElementById(id);

/* ---------------- Stockage local (tolérant aux erreurs) ---------------- */
function load(key, fallback) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (_) { return fallback; }
}
function store(key, value) {
  try { value == null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(value)); } catch (_) { /* stockage plein ou bloqué */ }
}
function loadToken() { try { return localStorage.getItem('legema_token'); } catch (_) { return null; } }

/* ---------------- Session (partagée entre le site et l'admin : même origine) ---------------- */
const session = { token: loadToken(), user: load('legema_user', null) };
if (!session.token) session.user = null;

function saveSession() {
  store('legema_user', session.user);
  try { session.token ? localStorage.setItem('legema_token', session.token) : localStorage.removeItem('legema_token'); } catch (_) { /* ignore */ }
}
function clearSession() { session.token = null; session.user = null; saveSession(); }

/** Appelé quand le serveur refuse le jeton (session expirée, compte désactivé). */
let onUnauthorized = null;

async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body) headers['Content-Type'] = 'application/json';
  if (session.token) headers.Authorization = `Bearer ${session.token}`;
  let res;
  try {
    res = await fetch(API + path, { ...options, headers });
  } catch (_) {
    throw new Error('Connexion au serveur impossible. Vérifiez votre réseau puis réessayez.');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && session.token) {
    clearSession();
    if (onUnauthorized) onUnauthorized();
  }
  if (!res.ok) throw new Error(data.error || 'Une erreur est survenue.');
  return data;
}
const post = (path, body, method = 'POST') => api(path, { method, body: JSON.stringify(body || {}) });

function toast(message, type = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  $('toast-container').appendChild(el);
  setTimeout(() => el.remove(), type === 'error' ? 5000 : 3200);
}

/** Désactive un bouton pendant une action asynchrone (évite les doubles clics). */
async function busy(btn, label, fn) {
  const original = btn.textContent;
  btn.disabled = true; btn.textContent = label;
  try { return await fn(); } finally { if (btn.isConnected) { btn.disabled = false; btn.textContent = original; } }
}
function onEnter(ids, fn) {
  ids.forEach((id) => $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') fn(); }));
}

const money = (n) => Number(n).toLocaleString('fr-FR') + ' FCFA';
const fmtDate = (s) => new Date(String(s).replace(' ', 'T') + 'Z').toLocaleDateString('fr-FR');
const fmtDateTime = (s) => new Date(String(s).replace(' ', 'T') + 'Z').toLocaleString('fr-FR');
const fmtQty = (q) => Number(q).toLocaleString('fr-FR');

const ORDER_STATUS_LABELS = {
  en_attente: 'En attente de paiement', confirmee: 'Confirmée', en_preparation: 'En préparation',
  en_livraison: 'En livraison', livree: 'Livrée', annulee: 'Annulée',
};
const DELIVERY_STATUS_LABELS = { NON_LIVRE: 'Non livré', EN_COURS: 'En cours', LIVRE: 'Livré' };
const DELIVERY_BADGE = { LIVRE: 'status-livree', EN_COURS: 'status-en_livraison', NON_LIVRE: 'status-en_attente' };

/* ---------------- Carte & géolocalisation ----------------
   Leaflet est chargé à la demande (uniquement sur les pages avec carte) depuis /vendor/leaflet,
   servi par notre propre serveur. Fond de carte : OpenStreetMap. */
const OUAGA = [12.3714, -1.5197];
let leafletPromise = null;
let activeMaps = [];

function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (!leafletPromise) {
    leafletPromise = new Promise((resolve, reject) => {
      const css = document.createElement('link');
      css.rel = 'stylesheet'; css.href = '/vendor/leaflet/leaflet.css';
      document.head.appendChild(css);
      const script = document.createElement('script');
      script.src = '/vendor/leaflet/leaflet.js';
      script.onload = () => { window.L.Icon.Default.prototype.options.imagePath = '/vendor/leaflet/images/'; resolve(window.L); };
      script.onerror = () => { leafletPromise = null; reject(new Error('Carte indisponible.')); };
      document.head.appendChild(script);
    });
  }
  return leafletPromise;
}

function createMap(L, el, center = OUAGA, zoom = 13) {
  const map = L.map(el, { scrollWheelZoom: false }).setView(center, zoom);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '&copy; contributeurs <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
  activeMaps.push(map);
  return map;
}
/** Libère les cartes de la page précédente (écouteurs de redimensionnement, tuiles). */
function clearMaps() { activeMaps.forEach((m) => m.remove()); activeMaps = []; }

const hasLocation = (o) => o && o.delivery_lat != null && o.delivery_lng != null;
const directionsUrl = (lat, lng) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
const osmUrl = (lat, lng) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=18/${lat}/${lng}`;
const inBurkina = (lat, lng) => lat > 9.3 && lat < 15.2 && lng > -5.6 && lng < 2.5;
const DELIVERY_COLORS = { NON_LIVRE: '#c97b4a', EN_COURS: '#2f6fb3', LIVRE: '#3c9a40' };

function locationLinks(o) {
  return html`
    <a class="btn btn-primary btn-sm" href="${directionsUrl(o.delivery_lat, o.delivery_lng)}" target="_blank" rel="noopener">🧭 Itinéraire</a>
    <a class="btn btn-secondary btn-sm" href="${osmUrl(o.delivery_lat, o.delivery_lng)}" target="_blank" rel="noopener">Voir sur OpenStreetMap</a>`;
}
function locationLabel(o) {
  if (!hasLocation(o)) return 'Aucun point de livraison indiqué.';
  return o.location_source === 'gps'
    ? `Position GPS du client${o.delivery_accuracy != null ? ` (précision ± ${o.delivery_accuracy} m)` : ''}.`
    : 'Point placé sur la carte par le client.';
}

/** Carte d'un seul point de livraison (détail de commande). */
async function showOrderMap(el, o) {
  try {
    const L = await loadLeaflet();
    if (!el.isConnected) return;
    const pos = [o.delivery_lat, o.delivery_lng];
    const map = createMap(L, el, pos, 17);
    L.marker(pos).addTo(map).bindPopup(renderValue(html`<strong>${o.order_ref}</strong><br>${o.delivery_address}`));
    if (o.delivery_accuracy) L.circle(pos, { radius: o.delivery_accuracy, weight: 1, fillOpacity: 0.08 }).addTo(map);
  } catch (err) { el.replaceWith(Object.assign(document.createElement('p'), { className: 'field-hint', textContent: err.message })); }
}

/** Carte de plusieurs livraisons (admin, livreur), couleur selon le statut de livraison. */
async function showDeliveriesMap(el, list) {
  const points = list.filter(hasLocation);
  try {
    const L = await loadLeaflet();
    if (!el.isConnected) return;
    const map = createMap(L, el);
    points.forEach((d) => {
      L.circleMarker([d.delivery_lat, d.delivery_lng], {
        radius: 9, weight: 2, color: '#1f3d2b', fillColor: DELIVERY_COLORS[d.delivery_status] || '#888', fillOpacity: 0.9,
      }).addTo(map).bindPopup(renderValue(html`
        <strong>${d.order_ref}</strong> · ${DELIVERY_STATUS_LABELS[d.delivery_status] || ''}<br>
        ${d.customer_name} · ${d.customer_phone || ''}<br>
        ${d.delivery_address}<br>
        ${d.livreur_name ? html`Livreur : ${d.livreur_name}<br>` : ''}
        <a href="${directionsUrl(d.delivery_lat, d.delivery_lng)}" target="_blank" rel="noopener">🧭 Itinéraire</a> ·
        <a href="#/commande/${d.id}">Détails</a>`));
    });
    if (points.length) map.fitBounds(points.map((d) => [d.delivery_lat, d.delivery_lng]), { padding: [30, 30], maxZoom: 16 });
  } catch (err) { el.replaceWith(Object.assign(document.createElement('p'), { className: 'field-hint', textContent: err.message })); }
}

const mapLegend = () => html`
  <p class="map-legend field-hint">
    ${Object.entries(DELIVERY_STATUS_LABELS).map(([k, label]) => html`<span><i style="background:${DELIVERY_COLORS[k]}"></i>${label}</span>`)}
  </p>`;

