/**
 * Adaptation de l'application à Android (APK) : remplace le serveur Node.
 *
 * Chargé uniquement dans l'APK, entre monitor.js et app.js. Il :
 *  - fait passer les appels aux plateformes par le relais natif `/proxy?u=…`
 *    (une page ne peut pas interroger Kraken directement) ;
 *  - fait tourner la surveillance dans l'application, avec le stockage de la page ;
 *  - répond aux requêtes `api/quotes`, `api/monitor` et `api/config` d'app.js
 *    comme le ferait server.js ;
 *  - envoie les alertes en notifications Android.
 *
 * Pont natif `ConvertAndroid` (MainActivity.java) : notify(titre, texte),
 * notificationsAllowed(), requestNotifications().
 */
(function () {
  'use strict';
  const native = window.ConvertAndroid || null;
  const { Monitor } = window.ConvertMonitor;
  const P = window.Platforms;

  // --- Requêtes vers les plateformes, via le relais natif ----------------------
  P.setFetch((url) => fetch('/proxy?u=' + encodeURIComponent(url),
    { cache: 'no-store', signal: AbortSignal.timeout(10000) }));

  let cache = null, cacheAt = 0, pending = null;
  function quotes() {
    if (cache && Date.now() - cacheAt < 2000) return Promise.resolve(cache);
    if (!pending) {
      pending = P.fetchAll().then((r) => { cache = r; cacheAt = Date.now(); return r; })
        .finally(() => { pending = null; });
    }
    return pending;
  }

  // --- Stockage de la page (remplace le dossier data/) ------------------------
  const KEY = (name) => `convert:${name}`;
  const KEEP = { minutes: 7 * 24 * 60, opportunities: 2000 }; // 7 jours de minutes
  const storage = {
    readConfig: () => JSON.parse(localStorage.getItem(KEY('config'))),
    writeConfig: (c) => localStorage.setItem(KEY('config'), JSON.stringify(c)),
    readLines(name) {
      try { return JSON.parse(localStorage.getItem(KEY(name))) || []; } catch (e) { return []; }
    },
    appendLine(name, obj) {
      const list = storage.readLines(name);
      list.push(obj);
      try {
        localStorage.setItem(KEY(name), JSON.stringify(list.slice(-KEEP[name])));
      } catch (e) { /* stockage plein : on garde la version précédente */ }
    },
  };

  // --- Alertes -----------------------------------------------------------------
  const fmtGain = (x) => (x >= 0 ? '+' : '−') + Math.abs(x).toLocaleString('fr-FR',
    { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + ' %';
  const fmtMoney = (x, cur) => x.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + cur;

  // Le même tour ouvre souvent les deux types (une plateforme et mélangées) au même relevé :
  // une seule notification dans ce cas.
  let lastNotified = { route: '', t: 0 };
  function onOpportunity(o, c) {
    if (!native || localStorage.getItem('convert-alerts') !== '1') return;
    const route = o.route.join('>') + o.platforms.join();
    if (route === lastNotified.route && o.firstSeen - lastNotified.t < 2000) return;
    lastNotified = { route, t: o.firstSeen };
    const names = o.platforms.map((id) => (P.PLATFORMS[id] || { name: id }).name).join(', ');
    native.notify(
      `Opportunité ${fmtGain(o.maxGainPct)} (${o.type === 'single' ? 'une plateforme' : 'plateformes mélangées'})`,
      `${o.route.join(' → ')} · ${names}\n${fmtMoney(c.amount, c.start)} → ${fmtMoney(c.amount * (1 + o.maxGainPct / 100), c.start)}`);
  }

  // app.js utilise l'API Notification du navigateur, absente d'une WebView :
  // les notifications partent d'ici (onOpportunity), même application en arrière-plan.
  let permissionWaiters = [];
  window.__convertPermission = (granted) => {
    permissionWaiters.forEach((f) => f(granted ? 'granted' : 'denied'));
    permissionWaiters = [];
  };
  window.Notification = class {
    static get permission() { return native && native.notificationsAllowed() ? 'granted' : 'default'; }
    static requestPermission() {
      if (!native) return Promise.resolve('denied');
      return new Promise((resolve) => { permissionWaiters.push(resolve); native.requestNotifications(); });
    }
    constructor() { /* rien : déjà envoyé par onOpportunity */ }
  };

  // --- Surveillance --------------------------------------------------------------
  const monitor = new Monitor({ storage, fetchQuotes: quotes, onOpportunity });
  // Relevé dès que l'intervalle est écoulé. L'application appelle aussi
  // __convertWake() régulièrement, car Android ralentit les minuteries en arrière-plan.
  window.__convertWake = () => { monitor.tickIfDue(); };
  setInterval(window.__convertWake, 1000);
  window.__convertWake();

  // --- Faux serveur pour app.js ----------------------------------------------------
  const json = (obj, status = 200) => new Response(JSON.stringify(obj),
    { status, headers: { 'Content-Type': 'application/json' } });
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    const route = url.replace(/^.*?\/?(api\/\w+).*$/, '$1');
    if (route === 'api/quotes') {
      try { return json(await quotes()); } catch (e) { return json({ error: e.message }, 502); }
    }
    if (route === 'api/monitor') return json(monitor.status());
    if (route === 'api/config' && (init.method || 'GET').toUpperCase() === 'POST') {
      try { return json(monitor.setConfig(JSON.parse(init.body))); } catch (e) { return json({ error: e.message }, 400); }
    }
    return realFetch(input, init);
  };

  // Textes propres au téléphone.
  const help = document.getElementById('monHelp');
  if (help) {
    help.innerHTML = 'Le téléphone relève les prix en continu, même application en arrière-plan, avec <b>vos</b> ' +
      'réglages du panneau du haut (frais, plateformes, devise de départ, conversions max). Une opportunité est un ' +
      'tour dont le gain, frais déduits, dépasse le seuil. Touchez « Arrêter » dans la notification pour couper la surveillance.';
  }
})();
