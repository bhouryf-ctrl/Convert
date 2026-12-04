/* Faty Habilleur — tracé de patrons sur mesure (pantalon de costume homme).
   Construction classique de tailleur à partir des mesures : devant, dos, ceinture.
   Unités : centimètres, x vers la droite, y vers le bas (0 = haut du pantalon, sous la ceinture).
   Patron.pantalon(mesures, options) -> {pieces, checks, size}
   Patron.svg(patron) -> chaîne SVG (aperçu)
   Patron.pdf(patron, {page:'A4'|'A3', titre, client}) -> Uint8Array (PDF vectoriel à l'échelle 1:1, découpé en pages) */
(function () {
  'use strict';

  // ---------- géométrie ----------
  const P = (x, y) => ({x, y});
  const lerp = (a, b, t) => P(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
  const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  function cubic(a, c1, c2, b, n = 24) { // points de la courbe, sans le point de départ
    const out = [];
    for (let i = 1; i <= n; i++) {
      const t = i / n, u = 1 - t;
      out.push(P(u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x,
                 u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y));
    }
    return out;
  }
  const plen = pts => pts.reduce((s, p, i) => i ? s + dist(pts[i - 1], p) : 0, 0);

  // Contour = suite de segments {pts:[...], m: valeur de couture} ; chaque segment commence où finit le précédent.
  function outline(segs) {
    const pts = [], mar = [];
    segs.forEach(s => s.pts.forEach((p, i) => { pts.push(p); mar.push(Array.isArray(s.m) ? s.m[i] : s.m); }));
    return {pts, mar}; // mar[i] = couture du segment qui arrive au point i
  }
  // Contour décalé vers l'extérieur (valeurs de couture), point par point, avec onglets limités.
  function offset(o) {
    const {pts} = o, n = pts.length, area = pts.reduce((s, p, i) => { const q = pts[(i + 1) % n]; return s + p.x * q.y - q.x * p.y; }, 0);
    const sg = area > 0 ? 1 : -1; // extérieur
    const out = [];
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n];
      const ma = o.mar[i], mb = o.mar[(i + 1) % n];
      const na = norm(p0, p1, sg), nb = norm(p1, p2, sg);
      if (!na || !nb) { const nn = na || nb || P(0, 0); out.push(P(p1.x + nn.x * Math.max(ma, mb), p1.y + nn.y * Math.max(ma, mb))); continue; }
      // intersection des deux droites décalées
      const a1 = P(p0.x + na.x * ma, p0.y + na.y * ma), a2 = P(p1.x + na.x * ma, p1.y + na.y * ma);
      const b1 = P(p1.x + nb.x * mb, p1.y + nb.y * mb), b2 = P(p2.x + nb.x * mb, p2.y + nb.y * mb);
      const X = inter(a1, a2, b1, b2);
      const lim = 3 * Math.max(ma, mb);
      const dot = na.x * nb.x + na.y * nb.y;
      if (X && dot > -.2 && dist(X, p1) < lim) out.push(X);
      else out.push(P(p1.x + (na.x + nb.x) / 2 * Math.max(ma, mb), p1.y + (na.y + nb.y) / 2 * Math.max(ma, mb)));
    }
    return out;
  }
  function norm(a, b, sg) { const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy); return l < 1e-9 ? null : P(sg * dy / l, -sg * dx / l); }
  function inter(a1, a2, b1, b2) {
    const d = (a2.x - a1.x) * (b2.y - b1.y) - (a2.y - a1.y) * (b2.x - b1.x);
    if (Math.abs(d) < 1e-9) return null;
    const t = ((b1.x - a1.x) * (b2.y - b1.y) - (b1.y - a1.y) * (b2.x - b1.x)) / d;
    return P(a1.x + t * (a2.x - a1.x), a1.y + t * (a2.y - a1.y));
  }
  const xAt = (pts, y) => { const xs = []; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; if ((a.y - y) * (b.y - y) <= 0 && a.y !== b.y) xs.push(a.x + (y - a.y) / (b.y - a.y) * (b.x - a.x)); } return xs; };
  const widthAt = (pts, y) => { const xs = xAt(pts, y); return xs.length ? Math.max(...xs) - Math.min(...xs) : 0; };

  // ---------- pantalon ----------
  function pantalon(m, opt = {}) {
    const W = +m.taille, S = +m.bassin, L = +m.pantalon, I = +m.entrejambe;
    const T = +m.cuisse || 0;
    const wb = opt.ceinture ?? 4;                 // hauteur de ceinture finie
    const B = opt.bas ?? 42;                      // tour du bas fini
    const np = opt.pinces ?? 0;                   // 0, 1 ou 2 pinces devant
    const rev = opt.revers ?? 0;                  // hauteur du revers (0 ou 4)
    const sm = opt.couture ?? 1;                  // valeur de couture
    const hemA = rev ? 2 * rev + 4 : 4;           // rempli du bas
    const R = L - I;                              // montant (taille -> entrejambe)
    const yC = R - wb + .5;                       // ligne d'enfourchure
    const yS = yC - R / 4;                        // ligne de bassin
    const yH = L - wb;                            // bas fini
    const yK = yC + I / 2 - 5;                    // ligne de genou
    const Hf = B / 2 - 1, Hb = B / 2 + 1;         // largeur du bas devant / dos
    const Kf = Hf + 2, Kb = Hb + 2;               // largeur au genou
    const pleatsMax = [0, 3.5, 6][np] || 0;

    // DEVANT (couture milieu devant à gauche, côté à droite, pli au x = 0)
    const xt = opt._xt || 0;                       // élargissement de fourche si la cuisse le demande
    const Fs = S / 4 + .5 + pleatsMax * .5, Fe = S / 16 + .5 + xt * .35, Ft = Fs + Fe;
    const x0 = -Ft / 2 + Fe;                      // milieu devant au bassin
    const fCF0 = P(x0 + 1, 0), fCFs = P(x0, yS), fCr = P(-Ft / 2, yC);
    const pleats = Math.max(0, Math.min(pleatsMax, x0 + Fs + .3 - (fCF0.x + W / 4 + .5))); // profondeur des pinces, limitée par la hanche
    const fWs = P(fCF0.x + W / 4 + .5 + pleats, 0);// côté à la taille
    const fHip = P(x0 + Fs, yS);
    const fKo = P(Kf / 2, yK), fHo = P(Hf / 2, yH), fHi = P(-Hf / 2, yH), fKi = P(-Kf / 2, yK);
    const fCtrl = (yC - yS);
    const front = outline([
      {pts: [fCF0], m: sm},
      {pts: [fCFs], m: sm},                                                       // milieu devant
      {pts: cubic(fCFs, P(x0, yS + fCtrl * .55), P(x0 - Fe * .45, yC - .2), fCr), m: sm},  // fourche
      {pts: cubic(fCr, P(fCr.x + 1.3, yC + 5), P(fKi.x - .6, yK - (yK - yC) * .5), fKi), m: sm}, // entrejambe haut
      {pts: [fHi], m: sm},                                                        // entrejambe bas
      {pts: [fHo], m: hemA},                                                      // bas
      {pts: [fKo], m: sm},                                                        // côté bas
      {pts: cubic(fKo, P(fKo.x + .3, yK - (yK - yS) * .45), P(fHip.x, yS + (yC - yS) * .7), fHip), m: sm},
      {pts: cubic(fHip, P(fHip.x, yS * .45), P(fWs.x + (fHip.x - fWs.x) * .25, yS * .15), fWs), m: sm}, // côté hanche
      {pts: [fCF0], m: sm}                                                        // taille
    ]);
    front.pts.pop(); front.mar[0] = sm; // ferme sur le point de départ

    // DOS
    const Bs = S / 4 + 2.5, Be = S / 10 + 1 + xt * .65, Bt = Bs + Be;
    const x1 = -Bt / 2 + Be + 1;                  // milieu dos au bassin (le pli est décalé de 1 cm vers le côté)
    const slope = (yS + 2.5) / 6;                 // inclinaison du milieu dos
    const bCB0 = P(x1 + slope / 1.6, -2.5), bCBs = P(x1, yS), bCr = P(-Bt / 2 + 1, yC + .8);
    const Wb = W / 4 + .5 + 2.5;                  // taille dos + pince
    const bWs = P(bCB0.x + Math.sqrt(Math.max(1, Wb * Wb - 2.5 * 2.5)), 0);
    const bHip = P(x1 + Bs, yS);
    const bKo = P(Kb / 2, yK), bHo = P(Hb / 2, yH), bHi = P(-Hb / 2, yH), bKi = P(-Kb / 2, yK);
    const dir = P((bCBs.x - bCB0.x), (bCBs.y - bCB0.y)), dl = Math.hypot(dir.x, dir.y);
    const ext = P(bCBs.x + dir.x / dl * (yC - yS) * .55, bCBs.y + dir.y / dl * (yC - yS) * .55);
    const back = outline([
      {pts: [bCB0], m: sm},
      {pts: [bCBs], m: 2.5},                                                      // milieu dos (couture large, pour retouches)
      {pts: cubic(bCBs, ext, P(bCr.x + Be * .35, yC + .6), bCr), m: Array.from({length: 24}, (_, i) => 2.5 - (2.5 - sm) * Math.min(1, (i + 1) / 20))},          // fourche dos
      {pts: cubic(bCr, P(bCr.x + 1.8, yC + 5.5), P(bKi.x - .4, yK - (yK - yC) * .5), bKi), m: sm},
      {pts: [bHi], m: sm},
      {pts: [bHo], m: hemA},
      {pts: [bKo], m: sm},
      {pts: cubic(bKo, P(bKo.x + .3, yK - (yK - yS) * .45), P(bHip.x, yS + (yC - yS) * .7), bHip), m: sm},
      {pts: cubic(bHip, P(bHip.x, yS * .45), P(bWs.x + (bHip.x - bWs.x) * .2, yS * .15), bWs), m: sm},
      {pts: [bCB0], m: sm}
    ]);
    back.pts.pop(); back.mar[0] = sm;
    // pince dos : au milieu de la taille, 2,5 cm, 11 cm de long
    const dm = lerp(bCB0, bWs, .5), dd = P(-(bWs.y - bCB0.y) / Wb, (bWs.x - bCB0.x) / Wb);
    const tang = P((bWs.x - bCB0.x) / Wb, (bWs.y - bCB0.y) / Wb);
    const dart = [P(dm.x - tang.x * 1.25, dm.y - tang.y * 1.25), P(dm.x + dd.x * 11, dm.y + dd.y * 11), P(dm.x + tang.x * 1.25, dm.y + tang.y * 1.25)];

    // pinces devant : sur le pli, puis 4 cm vers le côté
    const pleatM = [];
    const pk = np >= 2 ? [pleats * .58, pleats * .42] : np ? [pleats] : [];
    if (pk[0]) pleatM.push([P(0, 0), P(pk[0], 0)]);
    if (pk[1]) pleatM.push([P(pk[0] + 2, 0), P(pk[0] + 2 + pk[1], 0)]);

    // ligne de braguette
    const fly = [P(fCF0.x + 4, 0), P(x0 + 3.9, yS - 1), ...cubic(P(x0 + 3.9, yS - 1), P(x0 + 3.9, yS + 2.5), P(x0 + 2, yS + 3.6), P(x0 - .2, yS + 3.6), 8)];

    const lines = (pts, xs) => ({
      crotch: [P(Math.min(...xs) - 1, yC), P(Math.max(...xs) + 1, yC)],
      seat: [P(Math.min(...xs) - 1, yS), P(Math.max(...xs) + 1, yS)],
      knee: [P(Math.min(...xs) - 1, yK), P(Math.max(...xs) + 1, yK)]
    });
    const pieces = [
      {id: 'devant', nom: 'DEVANT', note: 'Couper 2 fois (1 paire)', o: front, cut: offset(front),
       ref: lines(front.pts, front.pts.map(p => p.x)), grain: [P(0, yS + 4), P(0, yH - 6)], lab: P(0, (yC + yK) / 2),
       marks: [...pleatM.map(([a, b]) => ({type: 'pleat', a, b})), {type: 'dash', pts: fly, label: 'braguette'}],
       notches: [fCFs, lerp(fKo, fHip, .02), P(fKi.x, fKi.y)]},
      {id: 'dos', nom: 'DOS', note: 'Couper 2 fois (1 paire)', o: back, cut: offset(back),
       ref: lines(back.pts, back.pts.map(p => p.x)), grain: [P(0, yS + 4), P(0, yH - 6)], lab: P(0, (yC + yK) / 2),
       marks: [{type: 'dart', pts: dart}],
       notches: [bCBs, lerp(bKo, bHip, .02), P(bKi.x, bKi.y)]}
    ];
    // CEINTURE : longueur = taille + croisure 4 cm, largeur pliée en deux
    const wl = W + 4 + 1, wh = 2 * wb;
    const wbO = outline([{pts: [P(0, 0)], m: sm}, {pts: [P(0, wl)], m: sm}, {pts: [P(wh, wl)], m: sm}, {pts: [P(wh, 0)], m: sm}]);
    pieces.push({id: 'ceinture', nom: 'CEINTURE', note: 'Couper 1 fois (+ 1 entoilage)', o: wbO, cut: offset(wbO), ref: {}, lab: P(wh / 2, wl * .28), grain: [P(wh / 2, 6), P(wh / 2, wl - 6)],
      marks: [{type: 'line', pts: [P(0, wl / 2), P(wh, wl / 2)], label: 'milieu dos'}, {type: 'dash', pts: [P(wb, 0), P(wb, wl)], label: 'pliure'},
              {type: 'line', pts: [P(0, 4), P(wh, 4)], label: 'croisure'}],
      notches: [P(0, 4 + W / 4), P(0, 4 + W * 3 / 4)]});

    // contrôles
    const sideF = plen(front.pts.slice(front.pts.indexOf(fHo))), sideB = plen(back.pts.slice(back.pts.indexOf(bHo)));
    const near = (o, a) => o.pts.reduce((bi, p, i) => dist(p, a) < dist(o.pts[bi], a) ? i : bi, 0);
    const ins = (o, a, b) => plen(o.pts.slice(near(o, a), near(o, b) + 1));
    const yT = yC + 2.5, thigh = widthAt(front.pts, yT) + widthAt(back.pts, yT);
    if (T && !opt._xt && thigh < T + 6) return pantalon(m, {...opt, _xt: (T + 6 - thigh) * 1.6});
    const checks = {
      elargi: xt,
      montant: R, cuisse: thigh, cuisseMesure: T, aisanceCuisse: T ? thigh - T : null,
      bassin: 2 * (Fs + Bs), aisanceBassin: 2 * (Fs + Bs) - S,
      cote: [sideF, sideB], entrejambe: [ins(front, fCr, fHi), ins(back, bCr, bHi)]
    };
    return layout(pieces, checks, {W, S, L, I, T, wb, B, np, rev, sm});
  }

  // place les pièces côte à côte (marges de 3 cm)
  function layout(pieces, checks, input) {
    let x = 0, H = 0;
    for (const p of pieces) {
      const all = [...p.cut, ...p.o.pts];
      const minx = Math.min(...all.map(q => q.x)), miny = Math.min(...all.map(q => q.y)), maxx = Math.max(...all.map(q => q.x)), maxy = Math.max(...all.map(q => q.y));
      p.dx = x - minx + 3; p.dy = -miny + 3; p.w = maxx - minx; p.h = maxy - miny;
      x += p.w + 3; H = Math.max(H, p.h + 6);
    }
    return {pieces, checks, input, size: {w: x + 3, h: H}};
  }

  // ---------- dessin commun (SVG et PDF partagent la même liste d'instructions) ----------
  function ops(pat) {
    const o = [];
    const T = (p, q) => P(q.x + p.dx, q.y + p.dy);
    for (const p of pat.pieces) {
      const t = q => T(p, q);
      o.push({k: 'poly', pts: p.cut.map(t), close: true, w: .5, fill: true});          // ligne de coupe
      o.push({k: 'poly', pts: p.o.pts.map(t), close: true, w: .3, dash: [.6, .3]});   // ligne de couture
      for (const [n, seg] of Object.entries(p.ref)) { o.push({k: 'poly', pts: seg.map(t), w: .15, dash: [.25, .25], grey: true}); o.push({k: 'text', at: t(P(seg[1].x - 1, seg[1].y - .4)), s: .9, t: {crotch: 'enfourchure', seat: 'bassin', knee: 'genou'}[n], right: true, grey: true}); }
      for (const mk of p.marks) {
        if (mk.type === 'dart') o.push({k: 'poly', pts: mk.pts.map(t), w: .3});
        else if (mk.type === 'pleat') { const a = t(mk.a), b = t(mk.b); o.push({k: 'poly', pts: [a, P(a.x, a.y + 6)], w: .3}); o.push({k: 'poly', pts: [b, P(b.x, b.y + 6)], w: .3, dash: [.4, .3]}); o.push({k: 'text', at: P((a.x + b.x) / 2, a.y + 7.4), s: .8, t: 'pince', mid: true}); }
        else { o.push({k: 'poly', pts: mk.pts.map(t), w: .25, dash: mk.type === 'dash' ? [.5, .3] : null}); if (mk.label) { const q = t(mk.pts[mk.pts.length > 2 ? 1 : 0]); o.push({k: 'text', at: P(q.x + .5, q.y + 1.6), s: .8, t: mk.label}); } }
      }
      for (const n of p.notches) { const q = t(n); o.push({k: 'notch', at: q}); }
      // droit-fil
      const g0 = t(p.grain[0]), g1 = t(p.grain[1]);
      o.push({k: 'poly', pts: [g0, g1], w: .3});
      o.push({k: 'poly', pts: [P(g0.x - .6, g0.y + 1.4), g0, P(g0.x + .6, g0.y + 1.4)], w: .3});
      o.push({k: 'poly', pts: [P(g1.x - .6, g1.y - 1.4), g1, P(g1.x + .6, g1.y - 1.4)], w: .3});
      const vertical = Math.abs(g1.y - g0.y) > Math.abs(g1.x - g0.x) && p.w < 15;
      const c = p.lab ? t(p.lab) : P((g0.x + g1.x) / 2, (g0.y + g1.y) / 2);
      if (vertical) { // pièce étroite : textes tournés le long du droit-fil
        o.push({k: 'text', at: P(c.x - 1.4, c.y), s: 1.8, t: p.nom, bold: true, mid: true, rot: true});
        o.push({k: 'text', at: P(c.x + 2.2, c.y), s: .8, t: p.note + ' · droit-fil', mid: true, rot: true});
      } else {
        o.push({k: 'text', at: P(c.x, c.y - 2.4), s: 2, t: p.nom, bold: true, mid: true});
        o.push({k: 'text', at: P(c.x, c.y - 1), s: .85, t: p.note, mid: true});
        o.push({k: 'text', at: P(c.x, c.y + 2.2), s: .7, t: 'droit-fil · coutures comprises', mid: true});
      }
    }
    return o;
  }

  // ---------- SVG ----------
  function svg(pat, opts = {}) {
    const {w, h} = pat.size, f = n => n.toFixed(2);
    const s = ops(pat).map(o => {
      if (o.k === 'poly') return `<path d="M${o.pts.map(p => f(p.x) + ' ' + f(p.y)).join('L')}${o.close ? 'Z' : ''}" fill="${o.fill ? 'var(--pf,#fffdf8)' : 'none'}" stroke="${o.grey ? 'var(--pg,#9a8f80)' : 'var(--pk,#1d1b1e)'}" stroke-width="${o.w}"${o.dash ? ` stroke-dasharray="${o.dash.join(' ')}"` : ''} stroke-linejoin="round"/>`;
      if (o.k === 'notch') return `<path d="M${f(o.at.x - .5)} ${f(o.at.y)}h1M${f(o.at.x)} ${f(o.at.y - .5)}v1" stroke="var(--pr,#b0233b)" stroke-width=".3"/>`;
      return `<text x="${f(o.at.x)}" y="${f(o.at.y)}"${o.rot ? ` transform="rotate(-90 ${f(o.at.x)} ${f(o.at.y)})"` : ''} font-size="${o.s}" ${o.bold ? 'font-weight="700" ' : ''}${o.right ? 'text-anchor="end" ' : o.mid ? 'text-anchor="middle" ' : ''}fill="${o.grey ? 'var(--pg,#9a8f80)' : 'var(--pk,#1d1b1e)'}" font-family="Jost,Helvetica,sans-serif">${esc(o.t)}</text>`;
    }).join('');
    const grid = opts.grid ? `<g stroke="var(--pl,#e8e1d6)" stroke-width=".08">${Array.from({length: Math.floor(w / 10) + 1}, (_, i) => `<path d="M${i * 10} 0V${f(h)}"/>`).join('')}${Array.from({length: Math.floor(h / 10) + 1}, (_, i) => `<path d="M0 ${i * 10}H${f(w)}"/>`).join('')}</g>` : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(w)} ${f(h)}" role="img" aria-label="Patron">${grid}${s}</svg>`;
  }
  const esc = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));

  // ---------- PDF (vectoriel, 1:1) ----------
  const PT = 72 / 2.54; // points par cm
  const PAGES = {A4: [21, 29.7], A3: [29.7, 42]};
  function pdf(pat, cfg = {}) {
    const [pw, ph] = PAGES[cfg.page] || PAGES.A4, mg = 1.2;           // marge non imprimable prudente
    const cw = pw - 2 * mg, ch = ph - 2 * mg - 1.2;                   // zone utile (bandeau de 1,2 cm en bas)
    const cols = Math.ceil(pat.size.w / cw), rows = Math.ceil(pat.size.h / ch);
    const O = ops(pat), pages = [];
    const N = v => (Math.round(v * 100) / 100).toString();
    const X = x => N(x * PT), Y = y => N((ph - y) * PT);           // y vers le bas -> repère PDF

    // pièces présentes dans chaque case (pour ne pas imprimer de pages vides)
    const boxes = pat.pieces.map(p => { const xs = p.cut.map(q => q.x + p.dx), ys = p.cut.map(q => q.y + p.dy); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; });
    const used = (r, c) => boxes.some(([a, b, cc, d]) => a < (c + 1) * cw && cc > c * cw && b < (r + 1) * ch && d > r * ch);
    const label = (r, c) => String.fromCharCode(65 + r) + (c + 1);

    // page de garde
    {
      const s = [], t = (x, y, size, str, bold) => s.push(`BT /${bold ? 'F2' : 'F1'} ${N(size)} Tf ${X(x)} ${Y(y)} Td (${pdfStr(str)}) Tj ET`);
      t(1.5, 2.6, 20, cfg.titre || 'Patron de pantalon', true);
      t(1.5, 3.6, 11, cfg.client ? 'Client : ' + cfg.client : 'Patron sur mesure');
      let y = 5.2; const i = pat.input, c = pat.checks, f1 = v => (Math.round(v * 10) / 10).toString().replace('.', ',');
      const rowsTxt = [['Tour de taille', i.W + ' cm'], ['Tour de bassin', i.S + ' cm'], ['Longueur (taille au sol)', i.L + ' cm'], ['Entrejambe', i.I + ' cm'], ['Tour de cuisse', i.T ? i.T + ' cm' : '—'],
        ['Montant calculé', f1(c.montant) + ' cm'], ['Tour du bas', i.B + ' cm'], ['Ceinture', i.wb + ' cm'], ['Pinces', ['sans', 'une', 'deux'][i.np]], ['Revers', i.rev ? i.rev + ' cm' : 'sans'],
        ['Valeurs de couture', i.sm + ' cm (milieu dos 2,5 cm, bas ' + (i.rev ? 2 * i.rev + 4 : 4) + ' cm)'],
        ['Bassin du patron', f1(c.bassin) + ' cm (aisance ' + f1(c.aisanceBassin) + ' cm)'], ['Cuisse du patron', f1(c.cuisse) + ' cm' + (c.cuisseMesure ? ' (aisance ' + f1(c.aisanceCuisse) + ' cm)' : '')]];
      for (const [a, b] of rowsTxt) { t(1.5, y, 9.5, a); t(8, y, 9.5, b, true); y += .62; }
      y += .5;
      t(1.5, y, 11, 'Assemblage', true); y += .7;
      for (const line of ['Imprimez en taille réelle (échelle 100 %, sans « ajuster à la page »).', 'Vérifiez le carré de contrôle : il doit mesurer exactement 10 cm.',
        'Coupez chaque page sur le cadre fin, puis assemblez-les bord à bord', 'selon le plan ci-dessous (lettre = rangée, chiffre = colonne).',
        'Trait plein : ligne de coupe. Pointillé : ligne de couture. Croix rouges : crans.', 'Patron de base : à valider par une toile avant la coupe du tissu.']) { t(1.5, y, 9, line); y += .5; }
      // carré de contrôle 10 cm
      const qx = 1.5, qy = y + .6;
      s.push(`0.3 w ${X(qx)} ${Y(qy + 10)} ${N(10 * PT)} ${N(10 * PT)} re S`);
      t(qx + 2.2, qy + 5.2, 10, '10 cm × 10 cm', true);
      // plan d'assemblage, à droite du carré
      t(13, qy - .2, 9, "Plan d'assemblage", true);
      y = qy + .3; const sc = Math.min((pw - 14.5) / (cols * cw), (ph - y - 1.5) / (rows * ch)), ox = 13;
      s.push('0.6 0.56 0.5 RG 0.4 w');
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const x = ox + c * cw * sc, yy = y + r * ch * sc;
        if (used(r, c)) { s.push(`${X(x)} ${Y(yy + ch * sc)} ${N(cw * sc * PT)} ${N(ch * sc * PT)} re S`); s.push('0 0 0 rg'); t(x + .25, yy + .6, 8, label(r, c), true); }
      }
      s.push('0.11 0.1 0.12 RG 0.5 w');
      for (const op of O) if (op.k === 'poly' && op.fill) s.push(pathOp(op.pts.map(p => P(ox + p.x * sc, y + p.y * sc)), true, X, Y) + ' S');
      pages.push(s.join('\n'));
    }

    // pages du patron
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (!used(r, c)) continue;
      const ox = mg - c * cw, oy = mg - r * ch;                     // décalage du dessin sur cette page
      const s = [];
      s.push('q');
      s.push(`${X(mg)} ${Y(mg + ch)} ${N(cw * PT)} ${N(ch * PT)} re W n`); // découpe à la case
      // quadrillage léger de 5 cm, utile pour vérifier l'alignement
      s.push('0.85 0.82 0.77 RG 0.25 w');
      for (let gx = Math.ceil(c * cw / 5) * 5; gx <= (c + 1) * cw; gx += 5) s.push(`${X(gx + ox)} ${Y(mg)} m ${X(gx + ox)} ${Y(mg + ch)} l S`);
      for (let gy = Math.ceil(r * ch / 5) * 5; gy <= (r + 1) * ch; gy += 5) s.push(`${X(mg)} ${Y(gy + oy)} m ${X(mg + cw)} ${Y(gy + oy)} l S`);
      for (const op of O) {
        const sh = q => P(q.x + ox, q.y + oy);
        if (op.k === 'poly') {
          s.push(op.grey ? '0.6 0.56 0.5 RG' : '0.11 0.1 0.12 RG');
          s.push(`${N(op.w * PT / 10 * 2.2)} w ${op.dash ? `[${op.dash.map(d => N(d * PT)).join(' ')}] 0 d` : '[] 0 d'}`);
          s.push(pathOp(op.pts.map(sh), op.close, X, Y) + ' S');
        } else if (op.k === 'notch') {
          const q = sh(op.at); s.push('[] 0 d 0.69 0.14 0.23 RG 0.8 w');
          s.push(`${X(q.x - .5)} ${Y(q.y)} m ${X(q.x + .5)} ${Y(q.y)} l S ${X(q.x)} ${Y(q.y - .5)} m ${X(q.x)} ${Y(q.y + .5)} l S`);
        } else {
          const q = sh(op.at), size = op.s * PT * .6, wd = textW(op.t) * size * (op.bold ? 1.05 : 1);
          const sh2 = op.right ? wd / PT : op.mid ? wd / PT / 2 : 0;
          s.push((op.grey ? '0.6 0.56 0.5' : '0.11 0.1 0.12') + ' rg');
          if (op.rot) s.push(`BT /${op.bold ? 'F2' : 'F1'} ${N(size)} Tf 0 1 -1 0 ${X(q.x)} ${Y(q.y + sh2)} Tm (${pdfStr(op.t)}) Tj ET`);
          else s.push(`BT /${op.bold ? 'F2' : 'F1'} ${N(size)} Tf ${X(q.x - sh2)} ${Y(q.y)} Td (${pdfStr(op.t)}) Tj ET`);
        }
      }
      s.push('Q');
      // cadre de coupe et repères
      s.push('[] 0 d 0.4 0.4 0.4 RG 0.4 w');
      s.push(`${X(mg)} ${Y(mg + ch)} ${N(cw * PT)} ${N(ch * PT)} re S`);
      const L = label(r, c), nb = [[r - 1, c, 'haut'], [r + 1, c, 'bas'], [r, c - 1, 'gauche'], [r, c + 1, 'droite']].filter(([a, b]) => a >= 0 && b >= 0 && a < rows && b < cols && used(a, b));
      const foot = `${cfg.client ? cfg.client + ' · ' : ''}${cfg.titre || 'Patron de pantalon'} · page ${L} · ${nb.map(([a, b, w]) => w + ' : ' + label(a, b)).join(', ')}`;
      s.push('0 0 0 rg');
      s.push(`BT /F2 14 Tf ${X(mg + .3)} ${Y(mg + .8)} Td (${pdfStr(L)}) Tj ET`);
      s.push(`BT /F1 7.5 Tf ${X(mg)} ${Y(ph - mg - .45)} Td (${pdfStr(foot)}) Tj ET`);
      // petit carré de 2 cm pour vérifier l'échelle sur chaque page
      s.push(`0.5 w ${X(pw - mg - 2)} ${Y(ph - mg + .1)} ${N(2 * PT)} ${N(.8 * PT)} re S`);
      s.push(`BT /F1 6 Tf ${X(pw - mg - 1.75)} ${Y(ph - mg - .2)} Td (${pdfStr('2 cm')}) Tj ET`);
      pages.push(s.join('\n'));
    }
    return build(pages, pw * PT, ph * PT);
  }
  function pathOp(pts, close, X, Y) { return pts.map((p, i) => `${X(p.x)} ${Y(p.y)} ${i ? 'l' : 'm'}`).join(' ') + (close ? ' h' : ''); }
  // largeur approximative du texte Helvetica (en fraction de la taille du corps)
  function textW(s) { let w = 0; for (const ch of String(s)) w += /[il.,'·:;]/.test(ch) ? .26 : /[mwMW]/.test(ch) ? .82 : /[A-Z]/.test(ch) ? .66 : ch === ' ' ? .28 : .53; return w; }
  // texte en WinAnsi (Latin-1 + quelques signes)
  const WIN = {'€': 0x80, '’': 0x92, '«': 0xAB, '»': 0xBB, '·': 0xB7, '×': 0xD7, '—': 0x97, '–': 0x96, 'œ': 0x9C, 'Œ': 0x8C};
  function pdfStr(s) {
    let o = '';
    for (const ch of String(s)) {
      let c = WIN[ch] ?? ch.charCodeAt(0);
      if (ch === ' ' || ch === ' ') c = 32;
      if (c > 255) c = 63;
      if (c === 40 || c === 41 || c === 92) o += '\\' + ch;
      else if (c < 32 || c > 126) o += '\\' + c.toString(8).padStart(3, '0');
      else o += ch;
    }
    return o;
  }
  function build(pages, W, H) {
    const objs = [];
    const add = s => { objs.push(s); return objs.length; };
    const cat = add(null), pagesId = add(null);
    const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const kids = [];
    for (const c of pages) {
      const bytes = latin(c);
      const cs = add({stream: bytes});
      kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${W.toFixed(2)} ${H.toFixed(2)}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${cs} 0 R >>`));
    }
    objs[cat - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R /ViewerPreferences << /PrintScaling /None >> >>`;
    objs[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map(k => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`;
    const parts = [], offs = []; let len = 0;
    const push = b => { parts.push(b); len += b.length; };
    push(latin('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'));
    objs.forEach((o, i) => {
      offs.push(len);
      if (typeof o === 'string') push(latin(`${i + 1} 0 obj\n${o}\nendobj\n`));
      else { push(latin(`${i + 1} 0 obj\n<< /Length ${o.stream.length} >>\nstream\n`)); push(o.stream); push(latin('\nendstream\nendobj\n')); }
    });
    const xref = len;
    push(latin(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root ${cat} 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
    const out = new Uint8Array(len); let p = 0; for (const b of parts) { out.set(b, p); p += b.length; }
    return out;
  }
  function latin(s) { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; }

  window.Patron = {pantalon, svg, pdf};
})();
