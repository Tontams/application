// Service des fichiers du frontend avec pré-compression brotli/gzip en mémoire.
// Les fichiers (HTML/CSS/JS, ~65 Ko) sont compressés une seule fois au démarrage :
// app.js passe d'environ 50 Ko à environ 10 Ko, ce qui compte sur les réseaux mobiles.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};
const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.json', '.svg', '.webmanifest']);

function walk(dir, base = dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, base, out);
    else out.push('/' + path.relative(base, full).split(path.sep).join('/'));
  }
  return out;
}

function load(root, compress = true, only = null) {
  const files = new Map();
  for (const urlPath of walk(root)) {
    if (only && !only.test(urlPath)) continue;
    const ext = path.extname(urlPath);
    if (!TYPES[ext]) continue;
    const raw = fs.readFileSync(path.join(root, urlPath));
    const f = {
      type: TYPES[ext],
      raw,
      etag: '"' + crypto.createHash('sha1').update(raw).digest('base64url').slice(0, 16) + '"',
      // Le HTML est toujours revalidé ; CSS/JS restent en cache 1 h (revalidés par ETag ensuite).
      cache: ext === '.html' ? 'no-cache' : 'public, max-age=3600',
    };
    if (compress && COMPRESSIBLE.has(ext) && raw.length > 512) {
      f.br = zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } });
      f.gzip = zlib.gzipSync(raw, { level: 9 });
    }
    files.set(urlPath, f);
  }
  return files;
}

function send(req, res, f) {
  res.setHeader('Content-Type', f.type);
  res.setHeader('Cache-Control', f.cache);
  res.setHeader('ETag', f.etag);
  res.setHeader('Vary', 'Accept-Encoding');
  if (req.headers['if-none-match'] === f.etag) return res.status(304).end();

  const accept = req.headers['accept-encoding'] || '';
  let body = f.raw;
  if (f.br && /\bbr\b/.test(accept)) { body = f.br; res.setHeader('Content-Encoding', 'br'); }
  else if (f.gzip && /\bgzip\b/.test(accept)) { body = f.gzip; res.setHeader('Content-Encoding', 'gzip'); }
  res.setHeader('Content-Length', body.length);
  res.status(200).end(req.method === 'HEAD' ? undefined : body);
}

/**
 * @param {string} root dossier public
 * @param {{ reload?: boolean, only?: RegExp }} opts reload=true relit les fichiers à chaque requête
 *   (développement) ; only limite les fichiers chargés.
 */
function staticFiles(root, { reload = false, only = null } = {}) {
  // En développement (reload), les fichiers sont relus à chaque requête et non compressés.
  let files = load(root, !reload, only);
  const get = (p) => { if (reload) files = load(root, false, only); return files.get(p); };

  return {
    /** Sert un fichier connu du dossier public. */
    middleware(req, res, next) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      const f = get(req.path.endsWith('/') ? req.path + 'index.html' : req.path);
      return f ? send(req, res, f) : next();
    },
    /** Envoie un fichier précis du dossier (ex. la page d'une application). */
    file(req, res, urlPath) { send(req, res, get(urlPath)); },
    /** Renvoie index.html (routes de la SPA). */
    index(req, res) { send(req, res, get('/index.html')); },
  };
}

module.exports = { staticFiles };
