/* Faty Habilleur — aperçu photo du configurateur.
   Chaque scène est une vraie photo (scenes/<id>.jpg) accompagnée d'une carte
   (scenes/<id>.png) : canal R = ombrage du vêtement (127,5 = luminance moyenne),
   canal A = masque du vêtement. L'étoffe choisie est répétée à son échelle réelle,
   multipliée par l'ombrage (plis, lumière), puis posée dans le masque. */
(function () {
  'use strict';
  const W = 720, H = 900;
  // taille d'un raccord de motif, en mètres (même échelle que les échantillons fab/*.jpg)
  const TS = {galles: .11, tennis: .075, bengale: .07, vichy: .06, tweed: .1, mchevron: .1, velours: .25, lin: .14, linblanc: .12, camel: .2, drap: .16, marine: .13, anthra: .13, noir: .13, popeline: .08, oxford: .07};
  const img = src => new Promise((ok, ko) => { const i = new Image(); i.decoding = 'async'; i.onload = () => ok(i); i.onerror = ko; i.src = src; });
  const pixels = (i, w = W, h = H) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', {willReadFrequently: true}); g.drawImage(i, 0, 0, w, h); return g.getImageData(0, 0, w, h); };

  function create(canvas, opts = {}) {
    const base = opts.base || 'scenes/', texUrl = opts.texUrl || (id => 'fab/' + id + '.jpg');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    const scenes = {}, texs = {};
    let meta = null, job = 0;
    const getMeta = () => meta || (meta = fetch(base + 'scenes.json').then(r => r.json()));
    const getScene = id => scenes[id] || (scenes[id] = Promise.all([img(base + id + '.jpg'), img(base + id + '.png')])
      .then(([b, m]) => ({b, base: pixels(b), map: pixels(m)})));
    const getTex = url => texs[url] || (texs[url] = img(url));

    // étoffe répétée à l'échelle : ppm = pixels de la scène par mètre
    function tiled(tex, tilePx, angle) {
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const g = c.getContext('2d');
      const t = document.createElement('canvas'), n = Math.max(24, Math.round(tilePx));
      t.width = t.height = n; t.getContext('2d').drawImage(tex, 0, 0, n, n);
      const p = g.createPattern(t, 'repeat');
      g.translate(W / 2, H / 2); g.rotate(angle || 0); g.translate(-W, -H);
      g.fillStyle = p; g.fillRect(0, 0, W * 2, H * 2);
      return g.getImageData(0, 0, W, H);
    }

    async function show(sceneId, fabId) {
      const my = ++job;
      const [M, S] = await Promise.all([getMeta(), getScene(sceneId)]);
      let tex = null;
      try { tex = await getTex(texUrl(fabId)); } catch (e) { tex = await getTex('fab/' + fabId + '.jpg'); }
      if (my !== job) return false;
      const ppm = (M[sceneId] && M[sceneId].ppm) || 1300;
      const T = tiled(tex, (TS[fabId] || .12) * ppm, (M[sceneId] && M[sceneId].angle) || 0).data;
      const B = S.base.data, A = S.map.data, out = ctx.createImageData(W, H), O = out.data;
      for (let i = 0; i < O.length; i += 4) {
        const a = A[i + 3] / 255;
        if (a <= 0) { O[i] = B[i]; O[i + 1] = B[i + 1]; O[i + 2] = B[i + 2]; O[i + 3] = 255; continue; }
        const s = A[i] / 127.5;
        for (let k = 0; k < 3; k++) {
          const v = Math.min(255, T[i + k] * s);
          O[i + k] = B[i + k] + (v - B[i + k]) * a;
        }
        O[i + 3] = 255;
      }
      ctx.putImageData(out, 0, 0);
      return true;
    }
    return {show, canvas, preload: ids => ids.forEach(getScene)};
  }
  window.AtelierPhoto = {create};
})();
