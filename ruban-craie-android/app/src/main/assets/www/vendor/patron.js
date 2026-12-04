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
    const forkF = cubic(fCFs, P(x0, yS + fCtrl * .55), P(x0 - Fe * .45, yC - .2), fCr);
    const front = outline([
      {pts: [fCF0], m: sm},
      {pts: [fCFs], m: sm},                                                       // milieu devant
      {pts: forkF, m: sm},  // fourche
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
    const forkB = cubic(bCBs, ext, P(bCr.x + Be * .35, yC + .6), bCr);
    const back = outline([
      {pts: [bCB0], m: sm},
      {pts: [bCBs], m: 2.5},                                                      // milieu dos (couture large, pour retouches)
      {pts: forkB, m: Array.from({length: 24}, (_, i) => 2.5 - (2.5 - sm) * Math.min(1, (i + 1) / 20))},          // fourche dos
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
    const geo = {yS, yC, yK, yH, R, wb, Hf, Hb, Kf, Kb, Ft, Fs, Fe, Bt, Bs, Be, x0, x1, pk, wl, wh,
      f: {CF0: fCF0, CFs: fCFs, Cr: fCr, Ws: fWs, Hip: fHip, Ko: fKo, Ho: fHo, Hi: fHi, Ki: fKi, fork: forkF, fly, pts: front.pts},
      b: {CB0: bCB0, CBs: bCBs, Cr: bCr, Ws: bWs, Hip: bHip, Ko: bKo, Ho: bHo, Hi: bHi, Ki: bKi, fork: forkB, dart, Wb, pts: back.pts}};
    const out = layout(pieces, checks, {W, S, L, I, T, wb, B, np, rev, sm});
    out.geo = geo;
    return out;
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
  const WIN = {'→': 0xBB, '€': 0x80, '’': 0x92, '«': 0xAB, '»': 0xBB, '·': 0xB7, '×': 0xD7, '—': 0x97, '–': 0x96, 'œ': 0x9C, 'Œ': 0x8C};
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


  // ---------- tracé pas à pas (pour tracer à la main sur papier) ----------
  // Repère de chaque pièce : ligne de pli verticale (x = 0) et ligne de taille horizontale (y = 0),
  // c'est-à-dire le haut du pantalon, sous la ceinture. Chaque point est donné depuis ce repère.
  const cm = v => (Math.round(v * 10) / 10).toLocaleString('fr-FR', {minimumFractionDigits: 1, maximumFractionDigits: 1});
  function bis(C, u, pts) { // distance du coin C à la courbe, le long de la bissectrice u
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const ca = (a.x - C.x) * u.y - (a.y - C.y) * u.x, cb = (b.x - C.x) * u.y - (b.y - C.y) * u.x;
      if (ca * cb <= 0) { const t = ca / (ca - cb || 1); return dist(C, lerp(a, b, t)); }
    }
    return 0;
  }
  function creux(pts, a, b) { // plus grand écart entre une courbe et sa corde
    const l = dist(a, b) || 1; let m = 0;
    for (const p of pts) m = Math.max(m, Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / l);
    return m;
  }
  const between = (pts, a, b) => { // portion du contour entre les points les plus proches de a et de b (sens du contour)
    const n = i => pts.reduce((bi, p, j) => dist(p, i) < dist(pts[bi], i) ? j : bi, 0);
    let i = n(a), j = n(b), out = [];
    for (let k = i; ; k = (k + 1) % pts.length) { out.push(pts[k]); if (k === j || out.length > pts.length) break; }
    return out;
  };

  function etapes(pat) {
    const g = pat.geo, i = pat.input, f = g.f, b = g.b;
    const L = (a, c) => ({t: 'line', a, b: c});
    const D = (a, c, l, side) => ({t: 'dim', a, b: c, l, side});
    const C = (pts) => ({t: 'curve', pts});
    const pt = (at, n) => ({t: 'pt', at, n});
    const xl = -Math.max(g.Ft, g.Bt) / 2 - 3, xr = Math.max(g.Ft, g.Bt) / 2 + 3;

    // ---- DEVANT ----
    const fc = [], FC = (l, v, d) => (fc.push({l, v, d}), l);
    const fa = FC('a', g.yS, 'taille → ligne de bassin'), fb = FC('b', g.yC, 'taille → ligne d\'enfourchure'),
      fcK = FC('c', g.yK, 'taille → ligne de genou'), fd = FC('d', g.yH, 'taille → bas');
    const fe = FC('e', g.Ft / 2, 'pli → pointe de fourche, et pli → côté (enfourchure)');
    const ff = FC('f', -g.x0, 'pli → milieu devant (bassin)');
    const fg = FC('g', -f.CF0.x, 'pli → milieu devant (taille)'), fh = FC('h', f.Ws.x, 'pli → côté (taille)');
    const fi = FC('i', g.Kf / 2, 'pli → genou, de chaque côté'), fj = FC('j', g.Hf / 2, 'pli → bas, de chaque côté');
    const fk = FC('k', bis(P(g.x0, g.yC), P(-Math.SQRT1_2, -Math.SQRT1_2), f.fork), 'coin → courbe de fourche (bissectrice)');
    const fl = FC('l', creux(between(f.pts, f.Cr, f.Ki), f.Cr, f.Ki), 'creux de l\'entrejambe, sous l\'enfourchure');
    let fpk = null; if (g.pk[0]) fpk = FC('m', g.pk[0], 'largeur de la pince, depuis le pli vers le côté');
    const side = between(f.pts, f.Ho, f.Ws);
    const dev = [
      {titre: 'Lignes de construction', texte: `Tracez une grande ligne verticale : c'est le pli du pantalon, sur le droit-fil. En haut, tracez à l'équerre la ligne de taille (le haut du pantalon, sous la ceinture). Sur le pli, depuis la taille, marquez ${fa} = ${cm(g.yS)} cm (bassin), ${fb} = ${cm(g.yC)} cm (enfourchure), ${fcK} = ${cm(g.yK)} cm (genou) et ${fd} = ${cm(g.yH)} cm (bas). Tracez une horizontale à chaque repère.`,
       els: [L(P(0, -1.5), P(0, g.yH + 1.5)), L(P(xl, 0), P(xr, 0)), L(P(xl, g.yS), P(xr, g.yS)), L(P(xl, g.yC), P(xr, g.yC)), L(P(xl, g.yK), P(xr, g.yK)), L(P(xl, g.yH), P(xr, g.yH)),
         D(P(xr + 1, 0), P(xr + 1, g.yS), fa, 'r'), D(P(xr + 6, 0), P(xr + 6, g.yC), fb, 'r'), D(P(xr + 11, 0), P(xr + 11, g.yK), fcK, 'r'), D(P(xr + 16, 0), P(xr + 16, g.yH), fd, 'r')]},
      {titre: 'Largeur à l\'enfourchure', texte: `Sur la ligne d'enfourchure, marquez ${fe} = ${cm(g.Ft / 2)} cm à gauche du pli : c'est la pointe de fourche. Marquez aussi ${fe} = ${cm(g.Ft / 2)} cm à droite du pli : c'est le côté.`,
       els: [D(P(0, g.yC - 1), P(f.Cr.x, g.yC - 1), fe, 'u'), D(P(0, g.yC - 1), P(g.Ft / 2, g.yC - 1), fe, 'u'), pt(f.Cr, 'pointe de fourche'), pt(P(g.Ft / 2, g.yC), 'côté')]},
      {titre: 'Bassin et milieu devant', texte: `Sur la ligne de bassin, marquez ${ff} = ${cm(-g.x0)} cm à gauche du pli : c'est le milieu devant. Descendez de ce point jusqu'à la ligne d'enfourchure (ligne d'aide). Sur le bassin, à droite, reportez ${fe} = ${cm(g.Ft / 2)} cm pour le côté, et joignez-le au côté de l'enfourchure.`,
       els: [D(P(0, g.yS - 1), P(g.x0, g.yS - 1), ff, 'u'), pt(f.CFs, 'milieu devant'), L(f.CFs, P(g.x0, g.yC)), pt(f.Hip), L(f.Hip, P(g.Ft / 2, g.yC))]},
      {titre: 'Taille' + (fpk ? ' et pince' : ''), texte: `Sur la ligne de taille, marquez ${fg} = ${cm(-f.CF0.x)} cm à gauche du pli (milieu devant, 1 cm en dedans) et ${fh} = ${cm(f.Ws.x)} cm à droite du pli (côté). Joignez le milieu devant de la taille au milieu devant du bassin : c'est la couture de milieu devant.` + (fpk ? ` Pince : à partir du pli, vers le côté, ${fpk} = ${cm(g.pk[0])} cm` + (g.pk[1] ? `, puis une deuxième pince de ${cm(g.pk[1])} cm, 2 cm plus loin.` : '.') : ''),
       els: [D(P(0, -1.2), P(f.CF0.x, -1.2), fg, 'u'), D(P(0, -3), P(f.Ws.x, -3), fh, 'u'), pt(f.CF0), pt(f.Ws), C([f.CF0, f.CFs]), ...(fpk ? [L(P(0, 0), P(0, 6)), L(P(g.pk[0], 0), P(g.pk[0], 6)), D(P(0, 7), P(g.pk[0], 7), fpk, 'd')] : [])]},
      {titre: 'Genou et bas', texte: `Sur la ligne de genou, marquez ${fi} = ${cm(g.Kf / 2)} cm de chaque côté du pli. Sur la ligne du bas, marquez ${fj} = ${cm(g.Hf / 2)} cm de chaque côté du pli et tracez le bas.`,
       els: [D(P(0, g.yK - 1), P(-g.Kf / 2, g.yK - 1), fi, 'u'), D(P(0, g.yK - 1), P(g.Kf / 2, g.yK - 1), fi, 'u'), D(P(0, g.yH - 1), P(-g.Hf / 2, g.yH - 1), fj, 'u'), D(P(0, g.yH - 1), P(g.Hf / 2, g.yH - 1), fj, 'u'),
         pt(f.Ki), pt(f.Ko), pt(f.Hi), pt(f.Ho), C([f.Hi, f.Ho])]},
      {titre: 'Courbe de fourche', texte: `Dans l'angle formé par le milieu devant et la ligne d'enfourchure, tracez la bissectrice (ligne à 45°) et marquez ${fk} = ${cm(fc.find(x => x.l === fk).v)} cm depuis le coin. Tracez la courbe du milieu devant (bassin) jusqu'à la pointe de fourche, en passant par ce repère.`,
       els: [L(P(g.x0, g.yC), P(g.x0 - fc.find(x => x.l === fk).v * Math.SQRT1_2, g.yC - fc.find(x => x.l === fk).v * Math.SQRT1_2)), C(f.fork)]},
      {titre: 'Côté', texte: `Tracez le côté : de la taille au bassin en courbe douce (arrondi de hanche), puis du bassin au genou en courbe légèrement creuse (elle passe un peu à l'intérieur du repère de côté de l'enfourchure), puis droit jusqu'au bas.`,
       els: [C(side)]},
      {titre: 'Entrejambe', texte: `De la pointe de fourche au genou, tracez une courbe creuse : ${fl} = ${cm(fc.find(x => x.l === fl).v)} cm au plus creux. Puis droit du genou jusqu'au bas.`,
       els: [C(between(f.pts, f.Cr, f.Hi))]},
      {titre: 'Finitions', texte: `Braguette : ligne à 4 cm du milieu devant, arrondie sous le bassin. Crans : milieu devant au bassin, côté et entrejambe au genou. Ajoutez ${cm(i.sm)} cm de couture partout et ${cm(i.rev ? 2 * i.rev + 4 : 4)} cm au bas${i.rev ? ' (revers compris)' : ''}.`,
       els: [{t: 'dash', pts: f.fly}, {t: 'cut', pts: pat.pieces[0].cut}]}
    ];

    // ---- DOS ----
    const bc = [], BC = (l, v, d) => (bc.push({l, v, d}), l);
    const cbAtC = P(b.CBs.x + (b.CBs.x - b.CB0.x) / (b.CBs.y - b.CB0.y) * (g.yC - g.yS), g.yC); // milieu dos prolongé jusqu'à l'enfourchure
    const du = (() => { const d1 = P(b.CB0.x - b.CBs.x, b.CB0.y - b.CBs.y), l1 = Math.hypot(d1.x, d1.y), v = P(d1.x / l1 - 1, d1.y / l1), l2 = Math.hypot(v.x, v.y); return P(v.x / l2, v.y / l2); })();
    const ba = BC('a', g.yS, 'taille → ligne de bassin'), bb = BC('b', g.yC, 'taille → ligne d\'enfourchure'), bcK = BC('c', g.yK, 'taille → ligne de genou'), bd = BC('d', g.yH, 'taille → bas');
    const be = BC('e', -b.Cr.x, 'pli → pointe de fourche (0,8 cm sous l\'enfourchure)'), bf = BC('f', b.Hip.x, 'pli → côté (bassin et enfourchure)');
    const bg = BC('g', -g.x1, 'pli → milieu dos (bassin)'), bh = BC('h', b.CB0.x - g.x1, 'décalage du haut du milieu dos vers le côté (2,5 cm au-dessus de la taille)');
    const bi = BC('i', b.Wb, 'haut du milieu dos → côté de la taille (pince comprise)');
    const bj = BC('j', g.Kb / 2, 'pli → genou, de chaque côté'), bk = BC('k', g.Hb / 2, 'pli → bas, de chaque côté');
    const bl = BC('l', bis(cbAtC, du, b.fork), 'coin → courbe de fourche (bissectrice)');
    const bm = BC('m', creux(between(b.pts, b.Cr, b.Ki), b.Cr, b.Ki), 'creux de l\'entrejambe, sous l\'enfourchure');
    const bside = between(b.pts, b.Ho, b.Ws);
    const v = l => bc.find(x => x.l === l).v;
    const dos = [
      {titre: 'Lignes de construction', texte: `Comme pour le devant : ligne de pli verticale, ligne de taille à l'équerre, puis ${ba} = ${cm(g.yS)} cm (bassin), ${bb} = ${cm(g.yC)} cm (enfourchure), ${bcK} = ${cm(g.yK)} cm (genou) et ${bd} = ${cm(g.yH)} cm (bas), avec une horizontale à chaque repère.`,
       els: [L(P(0, -4), P(0, g.yH + 1.5)), L(P(xl, 0), P(xr, 0)), L(P(xl, g.yS), P(xr, g.yS)), L(P(xl, g.yC), P(xr, g.yC)), L(P(xl, g.yK), P(xr, g.yK)), L(P(xl, g.yH), P(xr, g.yH)),
         D(P(xr + 1, 0), P(xr + 1, g.yS), ba, 'r'), D(P(xr + 6, 0), P(xr + 6, g.yC), bb, 'r'), D(P(xr + 11, 0), P(xr + 11, g.yK), bcK, 'r'), D(P(xr + 16, 0), P(xr + 16, g.yH), bd, 'r')]},
      {titre: 'Enfourchure', texte: `Le dos est plus large que le devant. À gauche du pli, marquez ${be} = ${cm(v(be))} cm, 0,8 cm sous la ligne d'enfourchure : c'est la pointe de fourche. À droite, marquez ${bf} = ${cm(v(bf))} cm sur la ligne d'enfourchure et sur la ligne de bassin (côté), et joignez ces deux points.`,
       els: [D(P(0, g.yC - 1), P(b.Cr.x, g.yC - 1), be, 'u'), D(P(0, g.yC - 1), P(b.Hip.x, g.yC - 1), bf, 'u'), pt(b.Cr, 'pointe de fourche'), pt(b.Hip), L(b.Hip, P(b.Hip.x, g.yC))]},
      {titre: 'Milieu dos', texte: `Sur la ligne de bassin, marquez ${bg} = ${cm(v(bg))} cm à gauche du pli. Placez le haut du milieu dos 2,5 cm au-dessus de la ligne de taille, décalé de ${bh} = ${cm(v(bh))} cm vers le côté. Joignez ces deux points et prolongez la ligne jusqu'à l'enfourchure (ligne d'aide).`,
       els: [D(P(0, g.yS - 1), P(g.x1, g.yS - 1), bg, 'u'), pt(b.CBs, 'milieu dos'), pt(b.CB0), D(P(g.x1, -3.6), P(b.CB0.x, -3.6), bh, 'u'), L(P(g.x1, -2.5), P(g.x1, g.yS)), C([b.CB0, b.CBs]), L(b.CBs, cbAtC)]},
      {titre: 'Taille et pince', texte: `Du haut du milieu dos, tracez une droite de ${bi} = ${cm(v(bi))} cm qui rejoint la ligne de taille : c'est le côté de la taille. Au milieu de cette ligne, tracez une pince de 2,5 cm de large et 11 cm de long, perpendiculaire à la taille.`,
       els: [C([b.CB0, b.Ws]), pt(b.Ws), D(P(b.CB0.x, b.CB0.y - 1.2), P(b.Ws.x, b.Ws.y - 1.2), bi, 'u'), C(b.dart)]},
      {titre: 'Genou et bas', texte: `Sur la ligne de genou, marquez ${bj} = ${cm(v(bj))} cm de chaque côté du pli. Sur la ligne du bas, marquez ${bk} = ${cm(v(bk))} cm de chaque côté du pli et tracez le bas.`,
       els: [D(P(0, g.yK - 1), P(-g.Kb / 2, g.yK - 1), bj, 'u'), D(P(0, g.yK - 1), P(g.Kb / 2, g.yK - 1), bj, 'u'), D(P(0, g.yH - 1), P(-g.Hb / 2, g.yH - 1), bk, 'u'), D(P(0, g.yH - 1), P(g.Hb / 2, g.yH - 1), bk, 'u'),
         pt(b.Ki), pt(b.Ko), pt(b.Hi), pt(b.Ho), C([b.Hi, b.Ho])]},
      {titre: 'Courbe de fourche', texte: `Dans l'angle formé par le milieu dos prolongé et la ligne d'enfourchure, tracez la bissectrice et marquez ${bl} = ${cm(v(bl))} cm depuis le coin. Tracez la courbe du milieu dos (bassin) jusqu'à la pointe de fourche, en passant par ce repère.`,
       els: [L(cbAtC, P(cbAtC.x + du.x * v(bl), cbAtC.y + du.y * v(bl))), C(b.fork)]},
      {titre: 'Côté', texte: `Tracez le côté : de la taille au bassin en arrondi de hanche, du bassin au genou en courbe légèrement creuse, puis droit jusqu'au bas. Vérifiez qu'il a la même longueur que le côté du devant.`,
       els: [C(bside)]},
      {titre: 'Entrejambe', texte: `De la pointe de fourche au genou, tracez une courbe creuse : ${bm} = ${cm(v(bm))} cm au plus creux. Puis droit jusqu'au bas.`,
       els: [C(between(b.pts, b.Cr, b.Hi))]},
      {titre: 'Finitions', texte: `Crans : milieu dos au bassin, côté et entrejambe au genou. Ajoutez 2,5 cm de couture au milieu dos (pour les retouches), ${cm(i.sm)} cm partout ailleurs et ${cm(i.rev ? 2 * i.rev + 4 : 4)} cm au bas.`,
       els: [{t: 'cut', pts: pat.pieces[1].cut}]}
    ];

    // ---- CEINTURE ----
    const cc = [{l: 'a', v: g.wl, d: 'longueur (tour de taille + 4 cm de croisure + 1 cm d\'aisance)'}, {l: 'b', v: g.wh, d: 'largeur, pliée en deux'}];
    const cei = [{titre: 'Ceinture', texte: `Tracez un rectangle de a = ${cm(g.wl)} cm sur b = ${cm(g.wh)} cm. Pliure au milieu de la largeur. Marquez la croisure à 4 cm d'un bout, le milieu dos au centre et les côtés au quart et aux trois quarts du tour de taille. Ajoutez ${cm(i.sm)} cm de couture tout autour.`,
      els: [C([P(0, 0), P(g.wl, 0), P(g.wl, g.wh), P(0, g.wh), P(0, 0)]), {t: 'dash', pts: [P(0, g.wh / 2), P(g.wl, g.wh / 2)]}, L(P(4, 0), P(4, g.wh)), L(P(g.wl / 2, 0), P(g.wl / 2, g.wh)),
        D(P(0, -1.5), P(g.wl, -1.5), 'a', 'u'), D(P(g.wl + 1.5, 0), P(g.wl + 1.5, g.wh), 'b', 'r')]}];

    return [
      {id: 'devant', nom: 'Devant', steps: dev, cotes: fc},
      {id: 'dos', nom: 'Dos', steps: dos, cotes: bc},
      {id: 'ceinture', nom: 'Ceinture', steps: cei, cotes: cc}
    ];
  }

  // schéma d'une étape : les étapes précédentes en gris, l'étape en cours en rouge (k = steps.length : tout, en noir)
  function etapeSvg(piece, k) {
    const all = k >= piece.steps.length, els = [];
    piece.steps.forEach((s, j) => { if (j <= k) s.els.forEach(e => els.push({...e, cur: !all && j === k})); });
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    const grow = p => { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); };
    piece.steps.forEach(s => s.els.forEach(e => (e.pts || [e.a, e.b, e.at]).forEach(p => p && grow(p))));
    const pad = 3, f = n => n.toFixed(2), W = x1 - x0 + 2 * pad;
    let H = y1 - y0 + 2 * pad;
    if (!all) { // étape limitée au haut du pantalon : on cadre dessus
      let cy = -1e9; piece.steps[k].els.forEach(e => (e.pts || [e.a, e.b, e.at]).forEach(p => p && (cy = Math.max(cy, p.y))));
      const hz = Math.max(cy - y0 + pad + 8, W * 1.15);
      if (hz < H * .7) H = hz;
    }
    const u = Math.max(W, H) / 100; // taille des traits et textes, proportionnelle au schéma
    const col = e => e.cur ? 'var(--sa,#c0283f)' : 'var(--sk,#2a272b)';
    const path = (pts, c) => `M${pts.map(p => f(p.x) + ' ' + f(p.y)).join('L')}${c ? 'Z' : ''}`;
    const out = els.map(e => {
      if (e.t === 'line') return `<path d="${path([e.a, e.b])}" stroke="${e.cur ? col(e) : 'var(--sg,#a59c8f)'}" stroke-width="${f(u * .35)}" fill="none"/>`;
      if (e.t === 'curve') return `<path d="${path(e.pts)}" stroke="${col(e)}" stroke-width="${f(u * (e.cur ? 1 : .8))}" fill="none" stroke-linejoin="round" stroke-linecap="round"/>`;
      if (e.t === 'dash') return `<path d="${path(e.pts)}" stroke="${col(e)}" stroke-width="${f(u * .5)}" stroke-dasharray="${f(u * 1.6)} ${f(u)}" fill="none"/>`;
      if (e.t === 'cut') return `<path d="${path(e.pts, true)}" stroke="${col(e)}" stroke-width="${f(u * .45)}" stroke-dasharray="${f(u * 2)} ${f(u * 1.2)}" fill="none"/>`;
      if (e.t === 'pt') return `<circle cx="${f(e.at.x)}" cy="${f(e.at.y)}" r="${f(u * .9)}" fill="${col(e)}"/>`;
      if (e.t === 'dim') {
        const m = lerp(e.a, e.b, .5), dx = e.b.x - e.a.x, dy = e.b.y - e.a.y, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l, ah = Math.min(u * 1.6, l / 3);
        const arr = p => `M${f(p.x + (p === e.a ? 1 : -1) * (ux * ah - uy * ah * .45))} ${f(p.y + (p === e.a ? 1 : -1) * (uy * ah + ux * ah * .45))}L${f(p.x)} ${f(p.y)}L${f(p.x + (p === e.a ? 1 : -1) * (ux * ah + uy * ah * .45))} ${f(p.y + (p === e.a ? 1 : -1) * (uy * ah - ux * ah * .45))}`;
        return `<g stroke="${col(e)}" stroke-width="${f(u * .3)}" fill="none"><path d="${path([e.a, e.b])}"/><path d="${arr(e.a)}${arr(e.b)}"/></g><circle cx="${f(m.x)}" cy="${f(m.y)}" r="${f(u * 2.1)}" fill="var(--sb,#fffdf8)" stroke="${col(e)}" stroke-width="${f(u * .3)}"/><text x="${f(m.x)}" y="${f(m.y + u * 1.05)}" font-size="${f(u * 3)}" text-anchor="middle" font-style="italic" font-weight="700" fill="${col(e)}" font-family="Georgia,serif">${e.l}</text>`;
      }
      return '';
    }).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(x0 - pad)} ${f(y0 - pad)} ${f(W)} ${f(H)}" role="img" aria-label="Schéma">${out}</svg>`;
  }


  // fiche de cotes imprimable : une page A4 par pièce (schéma complet + tableau des lettres)
  function fiche(E, cfg = {}) {
    const pw = 21, ph = 29.7, N = v => (Math.round(v * 100) / 100).toString(), pages = [];
    const X = x => N(x * PT), Y = y => N((ph - y) * PT);
    for (const pc of E) {
      const s = [], t = (x, y, size, str, bold) => s.push(`BT /${bold ? 'F2' : 'F1'} ${N(size)} Tf ${X(x)} ${Y(y)} Td (${pdfStr(str)}) Tj ET`);
      t(1.5, 2.2, 16, `${cfg.titre || 'Pantalon'} · ${pc.nom}`, true);
      t(1.5, 3, 9.5, (cfg.client ? cfg.client + ' · ' : '') + 'cotes en centimètres, à reporter depuis le pli (vertical) et la taille (horizontal)');
      // schéma
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      pc.steps.forEach(st => st.els.forEach(e => (e.pts || [e.a, e.b, e.at]).forEach(p => { if (p) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); } })));
      const bw = 10.5, bh = 24.5, sc = Math.min(bw / (x1 - x0), bh / (y1 - y0)), ox = 1.5 - x0 * sc, oy = 4 - y0 * sc;
      const M = p => P(ox + p.x * sc, oy + p.y * sc), path = (pts, c) => pts.map((p, i) => `${X(M(p).x)} ${Y(M(p).y)} ${i ? 'l' : 'm'}`).join(' ') + (c ? ' h' : '');
      for (const st of pc.steps) for (const e of st.els) {
        if (e.t === 'line') s.push(`[] 0 d 0.65 0.61 0.56 RG 0.4 w ${path([e.a, e.b])} S`);
        else if (e.t === 'curve') s.push(`[] 0 d 0.1 0.1 0.1 RG 1.2 w 1 j ${path(e.pts)} S`);
        else if (e.t === 'dash' || e.t === 'cut') s.push(`[3 2] 0 d 0.1 0.1 0.1 RG 0.5 w ${path(e.pts, e.t === 'cut')} S`);
        else if (e.t === 'pt') { const q = M(e.at); s.push(`[] 0 d 0 0 0 rg ${X(q.x - .08)} ${Y(q.y + .08)} ${N(.16 * PT)} ${N(.16 * PT)} re f`); }
        else if (e.t === 'dim') {
          const a = M(e.a), b = M(e.b), m = lerp(a, b, .5);
          s.push(`[] 0 d 0.69 0.14 0.23 RG 0.5 w ${X(a.x)} ${Y(a.y)} m ${X(b.x)} ${Y(b.y)} l S`);
          s.push(`1 1 1 rg ${X(m.x - .22)} ${Y(m.y + .22)} ${N(.44 * PT)} ${N(.44 * PT)} re f 0.69 0.14 0.23 rg`);
          s.push(`BT /F2 9 Tf ${X(m.x - .1)} ${Y(m.y + .12)} Td (${pdfStr(e.l)}) Tj ET`);
        }
      }
      // tableau
      let y = 4.6; const tx = 12.6;
      s.push('0 0 0 rg');
      for (const c of pc.cotes) {
        t(tx, y, 12, c.l, true); t(tx + .7, y, 12, (Math.round(c.v * 10) / 10).toString().replace('.', ',') + ' cm', true); y += .5;
        let line = '', lines = [];
        for (const w of c.d.split(' ')) { if ((line + ' ' + w).length > 44) { lines.push(line); line = w; } else line = line ? line + ' ' + w : w; }
        lines.push(line); for (const l of lines) { t(tx + .7, y, 8, l); y += .38; }
        y += .35;
      }
      y += .3; t(tx, y, 9, 'Ordre du tracé', true); y += .5;
      pc.steps.forEach((st, k) => { t(tx, y, 8, `${k + 1}. ${st.titre}`); y += .4; });
      t(1.5, ph - 1, 7.5, 'Patron de base : à valider par une toile avant la coupe du tissu.');
      pages.push(s.join('\n'));
    }
    return build(pages, pw * PT, ph * PT);
  }

  window.Patron = {pantalon, svg, pdf, etapes, etapeSvg, fiche};
})();
