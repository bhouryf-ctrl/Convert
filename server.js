/**
 * Serveur local : sert l'application et expose /api/quotes (cotations bid/ask
 * de plusieurs plateformes). Aucune dépendance, Node 18 ou plus.
 *
 *   node server.js        puis ouvrir http://localhost:3000
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { fetchAll } = require('./platforms.js');

const PORT = process.env.PORT || 3000;
const STATIC = {
  '/': ['index.html', 'text/html'],
  '/index.html': ['index.html', 'text/html'],
  '/style.css': ['style.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'],
  '/arbitrage.js': ['arbitrage.js', 'text/javascript'],
};

// Petit cache pour ne pas solliciter les plateformes plus d'une fois par 2 s.
let cache = null, cacheAt = 0, pending = null;
async function quotes() {
  if (cache && Date.now() - cacheAt < 2000) return cache;
  if (!pending) {
    pending = fetchAll().then((r) => { cache = r; cacheAt = Date.now(); return r; })
      .finally(() => { pending = null; });
  }
  return pending;
}

http.createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/api/quotes') {
    try {
      const body = JSON.stringify(await quotes());
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(body);
    } catch (e) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }
  const file = STATIC[url];
  if (!file) { res.writeHead(404); res.end('Not found'); return; }
  fs.readFile(path.join(__dirname, file[0]), (err, data) => {
    if (err) { res.writeHead(500); res.end(); return; }
    res.writeHead(200, { 'Content-Type': `${file[1]}; charset=utf-8` });
    res.end(data);
  });
}).listen(PORT, () => console.log(`Convert : http://localhost:${PORT}`));
