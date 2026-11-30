/**
 * Serveur local : sert l'application, expose les cotations bid/ask de plusieurs
 * plateformes et fait tourner la surveillance en continu (même page fermée).
 * Aucune dépendance, Node 18 ou plus.
 *
 *   node server.js        puis ouvrir http://localhost:3000
 *
 *   GET  /api/quotes      cotations de l'instant
 *   GET  /api/monitor     état de la surveillance, statistiques, historique
 *   POST /api/config      modifie les réglages de surveillance (JSON)
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { fetchAll } = require('./platforms.js');
const { Monitor } = require('./monitor.js');

const PORT = process.env.PORT || 3000;
// Par défaut, seul cet ordinateur peut accéder au serveur (et modifier les réglages).
const HOST = process.env.HOST || '127.0.0.1';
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

const monitor = new Monitor({ dataDir: path.join(__dirname, 'data'), fetchQuotes: quotes });

const sendJson = (res, code, obj) => {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 10000) { reject(new Error('trop gros')); req.destroy(); }
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

http.createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/api/monitor') return sendJson(res, 200, monitor.status());
  if (url === '/api/config' && req.method === 'POST') {
    try {
      return sendJson(res, 200, monitor.setConfig(JSON.parse(await readBody(req))));
    } catch (e) {
      return sendJson(res, 400, { error: e.message });
    }
  }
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
}).listen(PORT, HOST, () => {
  console.log(`Convert : http://localhost:${PORT}`);
  console.log(`Surveillance : un relevé toutes les ${monitor.config.intervalSec} s, données dans data/`);
  monitor.start();
});
