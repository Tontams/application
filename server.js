require('dotenv').config();
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const path = require('path');

const db = require('./db/database'); // initialise le schéma au démarrage
const { securityHeaders, createLimiter } = require('./middleware/security');
const { staticFiles } = require('./middleware/static');

const IS_PROD = process.env.NODE_ENV === 'production';
const PORT = process.env.PORT || 3000;
const app = express();

app.disable('x-powered-by');
// Derrière Nginx / un hébergeur : nécessaire pour que req.ip soit l'IP réelle du client
// (limitation de débit) et que req.secure reflète HTTPS. Ex. TRUST_PROXY=1
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);

app.use(securityHeaders);
app.use(morgan(IS_PROD ? 'combined' : 'dev'));

// CORS : le frontend est servi par ce même serveur, aucune origine extérieure n'est nécessaire.
// Pour une application mobile ou un autre domaine : CORS_ORIGIN=https://app.exemple.bf,https://...
if (process.env.CORS_ORIGIN) {
  app.use('/api', cors({ origin: process.env.CORS_ORIGIN.split(',').map(s => s.trim()) }));
}

app.use('/api', express.json({ limit: '50kb' }));
app.use('/api', createLimiter({ windowMs: 60 * 1000, max: 300, message: 'Trop de requêtes, ralentissez.' }).middleware);
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

// API routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/categories', require('./routes/categories'));
app.use('/api/products', require('./routes/products'));
app.use('/api/orders', require('./routes/orders'));
app.use('/api/payments', require('./routes/payments'));
app.use('/api/subscriptions', require('./routes/subscriptions'));
app.use('/api/suppliers', require('./routes/suppliers'));
app.use('/api/deliveries', require('./routes/deliveries'));
app.use('/api/admin', require('./routes/admin'));

app.get('/api/health', (req, res) => {
  db.prepare('SELECT 1').get();
  res.json({ status: 'ok', service: 'Legema API' });
});
app.use('/api', (req, res) => res.status(404).json({ error: 'Route API introuvable.' }));

// Frontend statique (pré-compressé) + repli SPA
// `npm run dev` (option --dev) relit les fichiers à chaque requête pour développer sans redémarrer.
const front = staticFiles(path.join(__dirname, 'public'), { reload: process.argv.includes('--dev') });
// /admin → /admin/ (Express confond les deux par défaut : on teste l'URL brute).
app.use((req, res, next) => (req.method === 'GET' && req.originalUrl.split('?')[0] === '/admin' ? res.redirect(301, '/admin/') : next()));
app.use(front.middleware);
// Bibliothèque de carte Leaflet, servie depuis node_modules (pas de CDN externe, compatible CSP).
const leaflet = staticFiles(path.join(path.dirname(require.resolve('leaflet/package.json')), 'dist'),
  { only: /^\/(leaflet\.js|leaflet\.css|images\/.+\.png)$/ });
app.use('/vendor/leaflet', leaflet.middleware);
app.use('/vendor', (req, res) => res.status(404).end());
// Application d'administration (SPA séparée) puis site client.
app.get('/admin/*', (req, res) => front.file(req, res, '/admin/index.html'));
app.get('*', front.index);

// Gestion des erreurs
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Requête JSON invalide.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Requête trop volumineuse.' });
  if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'Erreur interne du serveur.' });
});

const server = app.listen(PORT, () => {
  console.log(`🥬 Legema API démarrée sur http://localhost:${PORT}`);
});

// Arrêt propre : on termine les requêtes en cours puis on ferme la base (checkpoint WAL).
function shutdown(signal) {
  console.log(`${signal} reçu, arrêt en cours…`);
  server.close(() => { db.closeGracefully(); process.exit(0); });
  setTimeout(() => { db.closeGracefully(); process.exit(0); }, 5000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

module.exports = app;
