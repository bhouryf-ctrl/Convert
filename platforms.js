/**
 * Récupération des cotations achat/vente (bid/ask) sur plusieurs plateformes.
 * API publiques, sans clé. Utilisé par server.js (côté serveur, car Kraken
 * n'autorise pas les appels directs depuis un navigateur) et par l'application
 * Android, qui passe par un relais natif (voir setFetch).
 *
 * Chaque plateforme renvoie une liste normalisée :
 *   { platform, base, quote, bid, ask }
 *
 * Fonctionne dans Node (module.exports) et dans une page (window.Platforms).
 */
(function (root) {
'use strict';

// Devises suivies : monnaies classiques + stablecoins et cryptos qui servent de « ponts ».
const ASSETS = ['EUR', 'USD', 'GBP', 'CHF', 'CAD', 'AUD', 'JPY', 'USDT', 'USDC', 'BTC', 'ETH'];
const ASSET_SET = new Set(ASSETS);
const norm = (s) => (s === 'XBT' ? 'BTC' : s);

/**
 * Frais « taker » du palier d'entrée (moins de 10 000 $ échangés sur 30 jours),
 * relevés en novembre 2026 ; modifiables dans l'interface.
 *  - Kraken Pro : 0,80 % depuis la grille de juillet 2026.
 *  - Coinbase Advanced : 1,20 % sous 1 000 $ de volume (paires de stablecoins quasi gratuites).
 *  - Bitstamp : 0,40 %.
 *  - Binance : 0,10 %, mais plus d'achat/vente pour les résidents français depuis
 *    juillet 2026 (pas d'agrément MiCA) : désactivé par défaut.
 */
const PLATFORMS = {
  kraken:   { name: 'Kraken',   short: 'Kr', fee: 0.80, enabled: true },
  coinbase: { name: 'Coinbase', short: 'Cb', fee: 1.20, enabled: true },
  bitstamp: { name: 'Bitstamp', short: 'Bs', fee: 0.40, enabled: true },
  binance:  { name: 'Binance',  short: 'Bn', fee: 0.10, enabled: false },
};

// Fonction qui effectue la requête HTTP ; remplaçable (application Android).
let doFetch = (url) => fetch(url, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'convert-arbitrage' } });
const setFetch = (fn) => { doFetch = fn; };

async function getJson(url) {
  const res = await doFetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const quote = (platform, base, q, bid, ask) => ({ platform, base: norm(base), quote: norm(q), bid: +bid, ask: +ask });
const tracked = (base, q) => ASSET_SET.has(norm(base)) && ASSET_SET.has(norm(q));

// --- Kraken : liste des paires (mise en cache) puis tous les tickers en un appel.
let krakenPairs = null;
async function kraken() {
  if (!krakenPairs) {
    const { result } = await getJson('https://api.kraken.com/0/public/AssetPairs');
    krakenPairs = {};
    for (const [key, p] of Object.entries(result)) {
      const [b, q] = (p.wsname || '').split('/');
      if (b && q && tracked(b, q) && p.status === 'online') krakenPairs[key] = [b, q];
    }
  }
  const data = await getJson('https://api.kraken.com/0/public/Ticker');
  if (data.error && data.error.length) throw new Error(data.error.join(', '));
  return Object.entries(krakenPairs)
    .filter(([key]) => data.result[key])
    .map(([key, [b, q]]) => quote('kraken', b, q, data.result[key].b[0], data.result[key].a[0]));
}

// --- Coinbase : liste des produits (cache) puis un ticker par produit.
let coinbaseProducts = null;
async function coinbase() {
  if (!coinbaseProducts) {
    const products = await getJson('https://api.exchange.coinbase.com/products');
    coinbaseProducts = products
      .filter((p) => tracked(p.base_currency, p.quote_currency) && p.status === 'online' && !p.trading_disabled)
      .map((p) => [p.id, p.base_currency, p.quote_currency]);
  }
  const out = [];
  // Par paquets de 5 pour rester sous la limite de requêtes publiques.
  for (let i = 0; i < coinbaseProducts.length; i += 5) {
    const batch = coinbaseProducts.slice(i, i + 5);
    const res = await Promise.allSettled(batch.map(([id]) => getJson(`https://api.exchange.coinbase.com/products/${id}/ticker`)));
    res.forEach((r, k) => {
      if (r.status === 'fulfilled') out.push(quote('coinbase', batch[k][1], batch[k][2], r.value.bid, r.value.ask));
    });
  }
  if (!out.length) throw new Error('aucun ticker');
  return out;
}

// --- Bitstamp : tous les tickers en un appel.
async function bitstamp() {
  const list = await getJson('https://www.bitstamp.net/api/v2/ticker/');
  return list
    .map((t) => [t, ...(t.pair || '').split('/')])
    .filter(([t, b, q]) => b && q && tracked(b, q) && t.market_type !== 'PERPETUAL')
    .map(([t, b, q]) => quote('bitstamp', b, q, t.bid, t.ask));
}

// --- Binance : tous les meilleurs prix du carnet en un appel.
// (Binance refuse certaines régions, ex. les États-Unis : erreur HTTP 451.)
const BY_LENGTH = ASSETS.slice().sort((a, b) => b.length - a.length);
async function binance() {
  const list = await getJson('https://api.binance.com/api/v3/ticker/bookTicker');
  const out = [];
  for (const t of list) {
    const q = BY_LENGTH.find((a) => t.symbol.endsWith(a) && ASSET_SET.has(t.symbol.slice(0, -a.length)));
    if (q) out.push(quote('binance', t.symbol.slice(0, -q.length), q, t.bidPrice, t.askPrice));
  }
  return out;
}

const FETCHERS = { kraken, coinbase, bitstamp, binance };

/** Interroge toutes les plateformes en parallèle ; une panne n'arrête pas les autres. */
async function fetchAll() {
  const ids = Object.keys(FETCHERS);
  const results = await Promise.allSettled(ids.map((id) => FETCHERS[id]()));
  const quotes = [];
  const platforms = ids.map((id, i) => {
    const r = results[i];
    const ok = r.status === 'fulfilled';
    const valid = ok ? r.value.filter((q) => q.bid > 0 && q.ask > 0) : [];
    quotes.push(...valid);
    return { id, name: PLATFORMS[id].name, short: PLATFORMS[id].short, fee: PLATFORMS[id].fee, enabledByDefault: PLATFORMS[id].enabled, ok, count: valid.length,
      error: ok ? null : String(r.reason && r.reason.message || r.reason) };
  });
  return { time: new Date().toISOString(), assets: ASSETS, platforms, quotes };
}

const api = { fetchAll, setFetch, ASSETS, PLATFORMS };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.Platforms = api;
})(typeof window !== 'undefined' ? window : globalThis);
