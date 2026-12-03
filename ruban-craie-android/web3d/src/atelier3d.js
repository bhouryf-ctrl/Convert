// Faty Habilleur — aperçu 3D du configurateur.
// Vêtements paramétriques en mètres réels, portés sur un buste de tailleur, éclairage studio.
import * as THREE from 'three';
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js';
import {EffectComposer} from 'three/examples/jsm/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/examples/jsm/postprocessing/RenderPass.js';
import {GTAOPass} from 'three/examples/jsm/postprocessing/GTAOPass.js';
import {OutputPass} from 'three/examples/jsm/postprocessing/OutputPass.js';

const V3 = THREE.Vector3, PI = Math.PI;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sst = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t, gs = x => x * x;
const L2 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];

// ---------------------------------------------------------------- interpolation monotone (Fritsch-Carlson)
function mono(xs, ys) {
  const n = xs.length, d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], h = a * a + b * b;
    if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return x => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0; while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

// ---------------------------------------------------------------- coque : sections superelliptiques empilées
// ligne : [y, demi-largeur, profondeur avant, profondeur arrière, décalage z du centre, exposant]
// u = longueur d'arc horizontale depuis le milieu devant (positif vers +x, côté gauche du porteur)
const NT = 180;
class Shell {
  constructor(rows, {k = 1, kd = k, add = 0} = {}) {
    rows = [...rows].sort((a, b) => a[0] - b[0]);
    this.ys = rows.map(r => r[0]);
    const col = c => rows.map(r => c === 1 ? r[1] * k + add : c === 2 || c === 3 ? r[c] * kd + add : r[c]);
    this.f = [1, 2, 3, 4, 5].map(c => mono(this.ys, col(c)));
    this.c = new Map();
  }
  tab(y) {
    const key = Math.round(y * 4000); let t = this.c.get(key); if (t) return t;
    y = key / 4000;
    const [a, fr, bk, zc, n] = this.f.map(g => g(y)), e = 2 / n;
    const X = new Float64Array(NT + 1), Z = new Float64Array(NT + 1), S = new Float64Array(NT + 1);
    for (let i = 0; i <= NT; i++) {
      const th = PI * i / NT, s = Math.max(0, Math.sin(th)), c = Math.cos(th);
      X[i] = a * Math.pow(s, e); Z[i] = zc + (c >= 0 ? fr : bk) * Math.sign(c) * Math.pow(Math.abs(c), e);
      if (i) S[i] = S[i - 1] + Math.hypot(X[i] - X[i - 1], Z[i] - Z[i - 1]);
    }
    t = {X, Z, S, H: S[NT], zc}; this.c.set(key, t); return t;
  }
  H(y) { return this.tab(y).H; }
  xz(u, y) {
    const t = this.tab(y), H = t.H;
    u = ((u + H) % (2 * H) + 2 * H) % (2 * H) - H;
    const sg = u < 0 ? -1 : 1, v = Math.abs(u);
    let lo = 0, hi = NT;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t.S[m] < v) lo = m; else hi = m; }
    const f = (v - t.S[lo]) / ((t.S[hi] - t.S[lo]) || 1);
    return [sg * (t.X[lo] + (t.X[hi] - t.X[lo]) * f), t.Z[lo] + (t.Z[hi] - t.Z[lo]) * f];
  }
  N(u, y) {
    const e = .003, a = this.xz(u + e, y), b = this.xz(u - e, y), c = this.xz(u, y + e), d = this.xz(u, y - e);
    const tu = [a[0] - b[0], 0, a[1] - b[1]], ty = [c[0] - d[0], 2 * e, c[1] - d[1]];
    const n = [tu[1] * ty[2] - tu[2] * ty[1], tu[2] * ty[0] - tu[0] * ty[2], tu[0] * ty[1] - tu[1] * ty[0]];
    const l = Math.hypot(...n) || 1; return [n[0] / l, n[1] / l, n[2] / l];
  }
  P(u, y, off = 0) {
    const [x, z] = this.xz(u, y); if (!off) return [x, y, z];
    const n = this.N(u, y); return [x + n[0] * off, y + n[1] * off, z + n[2] * off];
  }
  // abscisse de texture : longueur d'arc à la hauteur de la poitrine pour le même angle (le droit-fil reste vertical)
  uRef(u, y, yr = 1.27) {
    const t = this.tab(y), H = t.H, w = ((u + H) % (2 * H) + 2 * H) % (2 * H) - H, v = Math.abs(w), turns = Math.round((u - w) / (2 * H));
    let lo = 0, hi = NT; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t.S[m] < v) lo = m; else hi = m; }
    const f = (v - t.S[lo]) / ((t.S[hi] - t.S[lo]) || 1), r = this.tab(yr), sv = r.S[lo] + (r.S[hi] - r.S[lo]) * f;
    return (w < 0 ? -sv : sv) + turns * 2 * r.H;
  }
  // u du point de la section le plus proche de la direction (x, z)
  uAt(x, y, z) {
    const t = this.tab(y), ang = Math.atan2(Math.abs(x), z - t.zc);
    let best = 0, bd = 9;
    for (let i = 0; i <= NT; i++) { const d = Math.abs(Math.atan2(t.X[i], t.Z[i] - t.zc) - ang); if (d < bd) { bd = d; best = i; } }
    return (x < 0 ? -1 : 1) * t.S[best];
  }
}

// ---------------------------------------------------------------- géométries
function geoFrom(pos, uv, groups) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const all = [];
  groups.forEach((ix, k) => { if (!ix.length) return; g.addGroup(all.length, ix.length, k); for (const v of ix) all.push(v); });
  g.setIndex(all); g.computeVertexNormals(); return g;
}
// grille : fn(s, t) -> [x, y, z, u, v]
function gridGeo(cols, rows, fn, {hole, group} = {}) {
  const pos = [], uv = [], gr = [[], [], []];
  for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
    const r = fn(j / cols, i / rows); pos.push(r[0], r[1], r[2]); uv.push(r[3], r[4]);
  }
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const s = (j + .5) / cols, t = (i + .5) / rows;
    if (hole && hole(s, t)) continue;
    const a = i * (cols + 1) + j, b = a + cols + 1;
    gr[group ? group(s, t) : 0].push(a, a + 1, b, b, a + 1, b + 1);
  }
  return geoFrom(pos, uv, gr);
}
// remet les faces dans le bon sens : out(x, y, z) donne une direction extérieure attendue
function orient(g, out) {
  const p = g.attributes.position, ix = g.index.array, A = new V3(), B = new V3(), C = new V3();
  let score = 0;
  for (let k = 0; k < ix.length; k += 3 * Math.max(1, Math.floor(ix.length / 300))) {
    A.fromBufferAttribute(p, ix[k]); B.fromBufferAttribute(p, ix[k + 1]); C.fromBufferAttribute(p, ix[k + 2]);
    const n = B.clone().sub(A).cross(C.clone().sub(A)); if (n.lengthSq() < 1e-14) continue;
    const o = out(A.x, A.y, A.z); score += Math.sign(n.x * o[0] + n.y * o[1] + n.z * o[2]);
  }
  if (score < 0) { for (let k = 0; k < ix.length; k += 3) { const t = ix[k + 1]; ix[k + 1] = ix[k + 2]; ix[k + 2] = t; } g.index.needsUpdate = true; g.computeVertexNormals(); }
  return g;
}
// bande entre deux polylignes (épaisseur des bords)
function strip(A, B, ts = .1) {
  const pos = [], uv = [], ix = [];
  let L = 0;
  A.forEach((a, i) => { if (i) L += Math.hypot(a[0] - A[i - 1][0], a[1] - A[i - 1][1], a[2] - A[i - 1][2]); pos.push(...a, ...B[i]); uv.push(L / ts, 0, L / ts, .004 / ts); });
  for (let i = 0; i < A.length - 1; i++) { const a = i * 2; ix.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  return geoFrom(pos, uv, [ix]);
}
// coque complète ou ouverte devant : e(y) = u du bord avant gauche ; la coque fait le tour jusqu'à 2H - e(y)
function shellGeo(S, {rows, cols, y0, y1, e = () => 0, yb, off, ts, hole, group, back}) {
  return gridGeo(cols, rows, (s, t) => {
    const yB = yb ? yb(s) : y0, y = yB + (y1 - yB) * t, H = S.H(y);
    let u;
    if (back) u = -H + 2 * H * s; else { const u0 = e(y); u = u0 + (2 * H - 2 * u0) * s; }
    const p = S.P(u, y, off ? off(u, y, s) : 0);
    return [p[0], p[1], p[2], S.uRef(u, y) / ts, y / ts];
  }, {hole, group});
}
// morceau posé sur une coque : fn(s, t) -> [u, y, décalage]
function patchGeo(S, cols, rows, fn, ts, side = 1) {
  const g = gridGeo(cols, rows, (s, t) => { const r = fn(s, t), p = S.P(r[0], r[1], r[2]); return [p[0], p[1], p[2], (r[3] ?? r[0]) / ts, (r[4] ?? r[1]) / ts]; });
  return orient(g, (x, y, z) => S.N(S.uAt(x, y, z), y));
}
// tube le long d'un chemin, section elliptique ; rad(t) -> [rx, rz] ; disp(t, a) -> déplacement radial
function tube(pts, rad, {segs = 40, steps = 60, ts = .1, disp, side = 1} = {}) {
  const cv = new THREE.CatmullRomCurve3(pts.map(p => new V3(...p)), false, 'centripetal');
  const fr = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, P = cv.getPointAt(t), T = cv.getTangentAt(t);
    const F = new V3(0, 0, 1).addScaledVector(T, -T.z).normalize(), Sd = new V3().crossVectors(F, T).multiplyScalar(-side).negate();
    fr.push({P, T, F, Sd});
  }
  const frame = (t, a, extra = 0) => {
    const f = fr[Math.round(clamp(t, 0, 1) * steps)], [rx, rz] = rad(t), c = Math.cos(a), s = Math.sin(a);
    const r = 1 / Math.sqrt((c / rz) ** 2 + (s / rx) ** 2) + (disp ? disp(t, a) : 0) + extra;
    const dir = f.F.clone().multiplyScalar(c).addScaledVector(f.Sd, s);
    return {p: f.P.clone().addScaledVector(dir, r), n: dir, T: f.T};
  };
  let L = 0; const Ls = [0];
  for (let i = 1; i <= steps; i++) Ls.push(L += fr[i].P.distanceTo(fr[i - 1].P));
  const g = gridGeo(segs, steps, (s, t) => {
    const a = s * 2 * PI, q = frame(t, a), r = rad(t);
    return [q.p.x, q.p.y, q.p.z, s * 2 * PI * (r[0] + r[1]) / 2 / ts, -Ls[Math.round(t * steps)] / ts];
  });
  orient(g, (x, y, z) => { let best = fr[0], bd = 9; for (const f of fr) { const d = f.P.distanceToSquared(new V3(x, y, z)); if (d < bd) { bd = d; best = f; } } return [x - best.P.x, y - best.P.y, z - best.P.z]; });
  return {geo: g, frame, curve: cv};
}
// solide « loft » : sections superelliptiques fermées le long d'un axe (noeud, chaussure…)
function loft(n, sec, {cols = 40, ts = .1} = {}) {
  const g = gridGeo(cols, n, (s, t) => { const [c, ax, ay, ex, u, v, w] = sec(t), a = s * 2 * PI, cs = Math.cos(a), sn = Math.sin(a);
    const x = ax * Math.sign(cs) * Math.abs(cs) ** (2 / ex), y = ay * Math.sign(sn) * Math.abs(sn) ** (2 / ex);
    const p = c.clone().addScaledVector(u, x).addScaledVector(v, y);
    return [p.x, p.y, p.z, s * (ax + ay) * 4 / ts, t * (w || .1) / ts]; });
  return g;
}

// ---------------------------------------------------------------- matériaux
const TS = {galles: .11, tennis: .075, bengale: .07, vichy: .06, tweed: .1, mchevron: .1, velours: .25, lin: .14, linblanc: .12, camel: .2, drap: .16, marine: .13, anthra: .13, noir: .13, popeline: .08, oxford: .07};
const LINING = {'Bordeaux': '#6b1e33', 'Bleu nuit': '#1c2541', 'Gris perle': '#b9b9c0', 'Moutarde': '#c0922a'};
const TIE = {marine: '#6a1d2d', anthra: '#1d2a47', galles: '#22345a', tennis: '#6a1f2c', tweed: '#41502f', lin: '#2b3f5f', velours: '#1d2a47', noir: '#121216', drap: '#5c1f2c', camel: '#2a3550', mchevron: '#5c1f2c'};

function normalFromImage(img, strength) {
  const w = Math.min(512, img.width), h = Math.min(512, img.height), c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', {willReadFrequently: true}); x.drawImage(img, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h), L = new Float32Array(w * h);
  let sr = 0, sg = 0, sb = 0;
  for (let i = 0; i < w * h; i++) { const r = d.data[i * 4], g = d.data[i * 4 + 1], b = d.data[i * 4 + 2]; L[i] = (r * .3 + g * .59 + b * .11) / 255; sr += r; sg += g; sb += b; }
  const o = x.createImageData(w, h), at = (i, j) => L[((j + h) % h) * w + ((i + w) % w)];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const dx = (at(i + 1, j) - at(i - 1, j)) * strength, dy = (at(i, j + 1) - at(i, j - 1)) * strength, l = Math.hypot(dx, dy, 1), k = (j * w + i) * 4;
    o.data[k] = (-dx / l * .5 + .5) * 255; o.data[k + 1] = (dy / l * .5 + .5) * 255; o.data[k + 2] = (1 / l * .5 + .5) * 255; o.data[k + 3] = 255;
  }
  x.putImageData(o, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return {tex: t, avg: [sr / (w * h) / 255, sg / (w * h) / 255, sb / (w * h) / 255]};
}
function silkTexture(hex) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  x.fillStyle = hex; x.fillRect(0, 0, 128, 128);
  x.globalAlpha = .1; x.strokeStyle = '#fff'; x.lineWidth = 2;
  for (let i = -128; i < 256; i += 8) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 128, 128); x.stroke(); }
  x.globalAlpha = .08; x.strokeStyle = '#000';
  for (let i = -124; i < 256; i += 8) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 128, 128); x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ---------------------------------------------------------------- le visualiseur
class Viewer {
  constructor(canvas, opts = {}) {
    this.c = canvas; this.opts = opts; this.rot = opts.rot ?? .5; this.view = 0; this.viewT = 0;
    this.texUrl = opts.texUrl || (id => 'fab/' + id + '.jpg');
    const r = this.r = new THREE.WebGLRenderer({canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance'});
    r.setPixelRatio(opts.pixelRatio || Math.min(window.devicePixelRatio || 1, 2));
    r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    const sc = this.sc = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(r); sc.environment = pm.fromScene(new RoomEnvironment(), .04).texture; sc.environmentIntensity = .32;
    this.cam = new THREE.PerspectiveCamera(18, 1, .1, 40);
    // fond studio : sol et mur raccordés par une gorge
    this.paper = new THREE.MeshStandardMaterial({color: 0xe9e3da, roughness: .95});
    const sweep = gridGeo(2, 60, (s, t) => {
      const x = (s - .5) * 14, R = 1.6, L1 = 4, L2 = PI / 2 * R;
      const d = t * (L1 + L2 + 6); let y, z;
      if (d < L1) { y = 0; z = 3 - d; } else if (d < L1 + L2) { const a = (d - L1) / R; y = R - R * Math.cos(a); z = -1 - R * Math.sin(a); } else { y = R + (d - L1 - L2); z = -1 - R; }
      return [x, y, z, 0, 0];
    });
    const sw = new THREE.Mesh(sweep, this.paper); this.paper.side = THREE.DoubleSide; sw.receiveShadow = true; sc.add(sw);
    const key = new THREE.DirectionalLight(0xfffaf4, 3.3); key.position.set(-2.4, 4.2, 3.2); key.target.position.set(0, .8, 0);
    key.castShadow = true; key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, {left: -1.2, right: 1.2, top: 1.4, bottom: -1.2, near: 1, far: 12});
    key.shadow.bias = -.0003; key.shadow.normalBias = .012; key.shadow.radius = 5;
    sc.add(key, key.target);
    const rim = new THREE.DirectionalLight(0xe2eaff, 1.7); rim.position.set(2.6, 2.6, -3.2); sc.add(rim);
    const fill = new THREE.DirectionalLight(0xfff6ec, .35); fill.position.set(3, 1.2, 3); sc.add(fill);
    this.grp = new THREE.Group(); sc.add(this.grp);
    this.mats = {}; this.tex = {}; this.setDark(!!opts.dark);
    this.useAO = opts.ao !== false;
    this._bind();
  }
  setDark(d) { this.dark = d; this.paper.color.set(d ? 0x29282b : 0xe6e6e4); this.sc.background = new THREE.Color(d ? 0x2a292c : 0xefefed); this.render(); }
  _bind() {
    const c = this.c; let x0 = null;
    c.style.touchAction = 'pan-y';
    c.addEventListener('pointerdown', e => { x0 = e.clientX; try { c.setPointerCapture(e.pointerId); } catch (_) {} });
    c.addEventListener('pointermove', e => { if (x0 === null) return; this.rot += (e.clientX - x0) * .011; x0 = e.clientX; this.render(); });
    const up = () => { x0 = null; }; c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('dblclick', () => this.detail(!this.view));
    if (window.ResizeObserver) { this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(c); }
  }
  resize() {
    const w = this.c.clientWidth, h = this.c.clientHeight; if (!w || !h) return;
    this.r.setSize(w, h, false); this.cam.aspect = w / h;
    if (this.comp) { this.comp.setSize(w, h); }
    this._frame(); this.render(true);
  }
  // cadrage : 0 = silhouette entière, 1 = buste (détails) ; ou un plan nommé (shot)
  _cam() {
    const v = this.viewT, fr = this.framing || [[.8, 1.86], [1.3, .62]];
    return {cy: lerp(fr[0][0], fr[1][0], v), hh: lerp(fr[0][1], fr[1][1], v), w: this.wNeed ?? lerp(.95, .5, v), dy: this.camDy ?? lerp(.22, .06, v), cx: this.camX || 0};
  }
  _frame() {
    const cam = this.cam, k = this.cur || this._cam(), t = Math.tan(cam.fov * PI / 360);
    const d = Math.max(k.hh / 2 / t, k.w / 2 / (t * cam.aspect)) + .4;
    cam.position.set(k.cx, k.cy + k.dy, d); cam.lookAt(k.cx, k.cy, 0); cam.updateProjectionMatrix();
  }
  // plans prédéfinis, adaptés à la pièce
  shots() {
    const cat = CAT_OF[this.spec?.mod] || 'costumes', low = cat === 'pantalons', top = cat === 'chemises' || cat === 'gilets';
    const full = low ? {cy: .62, hh: 1.3, w: .6} : top ? {cy: 1.12, hh: .95, w: .6} : cat === 'manteaux' ? {cy: .9, hh: 1.8, w: .8} : {cy: .86, hh: 1.82, w: .8};
    return {
      silhouette: {rot: .42, ...full, cy: full.cy + .03, w: full.w * .8, hh: full.hh * 1.04, dy: .16, cx: 0},
      buste: low ? {rot: .5, cy: .9, hh: .5, w: .42, dy: .05, cx: 0} : {rot: .3, cy: 1.28, hh: .58, w: .48, dy: .06, cx: 0},
      detail: low ? {rot: .75, cy: .12, hh: .28, w: .3, dy: .1, cx: .02} : {rot: .55, cy: 1.43, hh: .24, w: .22, dy: .02, cx: .04},
      dos: {rot: PI - .25, ...full, w: full.w * .8, hh: full.hh * .94, dy: .16, cx: 0},
    };
  }
  shot(name) {
    const P = this.shots()[name]; if (!P) return;
    this.shotName = name; this.view = name === 'silhouette' ? 0 : 1;
    this.c.dispatchEvent(new CustomEvent('shot', {detail: name}));
    const a = {...(this.cur || this._cam()), rot: this.rot}, t0 = performance.now();
    let dr = P.rot - a.rot; dr = ((dr + PI) % (2 * PI) + 2 * PI) % (2 * PI) - PI; const r1 = a.rot + dr;
    cancelAnimationFrame(this._raf);
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / 750), e = k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      this.cur = {}; for (const q of ['cy', 'hh', 'w', 'dy', 'cx']) this.cur[q] = lerp(a[q], P[q], e);
      this.rot = lerp(a.rot, r1, e); this._frame(); this.render(k >= 1); if (k < 1) this._raf = requestAnimationFrame(step);
    };
    step(); return name;
  }
  detail(on) {
    if (this.cur) return this.shot(on ? 'buste' : 'silhouette') === 'buste' ? 1 : 0;
    this.view = on ? 1 : 0; const t0 = performance.now(), a = this.viewT, b = this.view;
    const step = () => { const k = Math.min(1, (performance.now() - t0) / 450); this.viewT = lerp(a, b, k * k * (3 - 2 * k)); this._frame(); this.render(k >= 1); if (k < 1) requestAnimationFrame(step); };
    step(); return this.view;
  }
  _ready() { if (!this.pending && this._rw) { const w = this._rw; this._rw = []; setTimeout(() => { this.render(true); w.forEach(f => f()); }, 30); } }
  whenReady() { return new Promise(r => { (this._rw = this._rw || []).push(r); this._ready(); }); }
  turn(d) { this.rot += d; this.render(); }
  render(hq) {
    if (!this.cam) return;
    this.grp.rotation.y = this.rot;
    clearTimeout(this._hq);
    if (hq && this.useAO) { this._ensureComp(); this.comp.render(); }
    else { this.r.render(this.sc, this.cam); if (this.useAO) this._hq = setTimeout(() => this.render(true), 220); }
  }
  _ensureComp() {
    if (this.comp) return;
    const w = this.c.clientWidth || 600, h = this.c.clientHeight || 800, pr = this.r.getPixelRatio();
    const rt = new THREE.WebGLRenderTarget(w * pr, h * pr, {type: THREE.HalfFloatType, samples: 4});
    const comp = this.comp = new EffectComposer(this.r, rt);
    comp.addPass(new RenderPass(this.sc, this.cam));
    const ao = new GTAOPass(this.sc, this.cam, w, h);
    ao.updateGtaoMaterial({radius: .12, distanceExponent: 1.5, thickness: 2, scale: 1.25, samples: 16});
    ao.updatePdMaterial({lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16});
    ao.blendIntensity = 1; comp.addPass(ao); comp.addPass(new OutputPass());
    comp.setSize(w, h);
  }
  // ------------------------------------------------ matériaux
  _tex(id, cb) {
    if (this.tex[id]) { if (this.tex[id].ready) cb(this.tex[id]); else this.tex[id].wait.push(cb); return this.tex[id]; }
    const T = this.tex[id] = {wait: [cb]}, img = new Image(); this.pending = (this.pending || 0) + 1;
    img.onload = () => {
      const map = new THREE.Texture(img); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = this.r.capabilities.getMaxAnisotropy(); map.needsUpdate = true;
      const nm = normalFromImage(img, id === 'velours' ? 1.2 : 3.2);
      Object.assign(T, {map, nrm: nm.tex, avg: nm.avg, ready: true}); T.wait.forEach(f => f(T)); T.wait = []; this.pending--; this.render(true); this._ready();
    };
    img.onerror = () => { T.ready = true; T.wait.forEach(f => f(T)); this.pending--; this._ready(); };
    img.src = this.texUrl(id); return T;
  }
  fabric(id, {side = THREE.FrontSide, tint = 1} = {}) {
    const k = id + '|' + side + '|' + tint; if (this.mats[k]) return this.mats[k];
    const shirt = ['popeline', 'oxford', 'bengale', 'vichy', 'linblanc'].includes(id), vel = id === 'velours', lin = id === 'lin' || id === 'linblanc';
    const wt = tint * (id === 'popeline' || id === 'linblanc' ? .9 : 1), m = new THREE.MeshPhysicalMaterial({color: new THREE.Color(wt, wt, wt), roughness: vel ? .95 : lin ? .92 : shirt ? .75 : .86, metalness: 0, side,
      sheen: vel ? 1 : shirt ? .35 : .8, sheenRoughness: vel ? .32 : .55, sheenColor: new THREE.Color(.5, .5, .5)});
    this._tex(id, T => {
      if (!T.map) return;
      const rep = 1;
      m.map = T.map; m.normalMap = T.nrm; m.normalScale.set(.55, .55); m.map.repeat.set(rep, rep);
      const a = T.avg, b = vel ? 1.9 : 1.35; m.sheenColor.setRGB(Math.min(1, a[0] * b + .05), Math.min(1, a[1] * b + .05), Math.min(1, a[2] * b + .05), THREE.SRGBColorSpace);
      m.needsUpdate = true;
    });
    return this.mats[k] = m;
  }
  plain(hex, o = {}) {
    const k = 'p' + hex + JSON.stringify(o); if (this.mats[k]) return this.mats[k];
    return this.mats[k] = new THREE.MeshPhysicalMaterial({color: new THREE.Color(hex), roughness: .5, metalness: 0, ...o});
  }
  // ------------------------------------------------ construction
  add(geo, mat, {lining, shadow = true, recv = true} = {}) {
    const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; m.receiveShadow = recv; this.grp.add(m);
    if (lining) { const l = new THREE.Mesh(geo, lining); l.receiveShadow = true; this.grp.add(l); }
    return m;
  }
  clear() {
    for (const c of [...this.grp.children]) { this.grp.remove(c); c.traverse(o => { if (o.geometry && !o.geometry.shared) o.geometry.dispose(); }); }
  }
  set(spec) {
    this.spec = spec; this.clear();
    try { buildOutfit(this, spec); } catch (e) { console.error(e); }
    if (this.cur && this.shotName) { const P = this.shots()[this.shotName]; if (P) { const {rot, ...c} = P; this.cur = c; } }
    this._frame(); this.render(true);
  }
  dispose() { this.ro && this.ro.disconnect(); this.clear(); this.r.dispose(); this.comp && this.comp.dispose(); }
}

// ---------------------------------------------------------------- profils (mètres ; sol à y = 0)
// buste de la veste, aisance comprise
const JK = [
  [.30, .215, .16, .16, 0, 2.3], [.55, .205, .15, .155, 0, 2.3], [.72, .196, .142, .148, 0, 2.35], [.86, .19, .138, .144, 0, 2.4],
  [.98, .176, .132, .134, .003, 2.5], [1.06, .172, .132, .128, .006, 2.55], [1.17, .176, .14, .124, .01, 2.6], [1.27, .18, .146, .122, .013, 2.65],
  [1.35, .176, .14, .118, .01, 2.7], [1.40, .19, .124, .108, .005, 2.6], [1.43, .206, .114, .098, -.001, 2.4], [1.452, .214, .1, .088, -.005, 2.2],
  [1.468, .209, .09, .084, -.008, 2.1], [1.481, .19, .084, .085, -.009, 2.05], [1.494, .165, .079, .085, -.011, 2], [1.507, .138, .075, .084, -.012, 2], [1.521, .106, .069, .081, -.013, 2], [1.535, .08, .067, .078, -.014, 2]];
// chemise (près du corps)
const SH = [
  [.82, .172, .118, .128, 0, 2.4], [.92, .17, .118, .126, 0, 2.4], [1.02, .158, .114, .116, .003, 2.5], [1.14, .16, .12, .114, .008, 2.5],
  [1.25, .166, .13, .112, .012, 2.6], [1.34, .166, .126, .11, .01, 2.6], [1.40, .172, .11, .096, .004, 2.6], [1.44, .186, .092, .086, -.002, 2.5],
  [1.466, .186, .074, .078, -.006, 2.3], [1.484, .166, .067, .074, -.008, 2.15], [1.50, .138, .065, .07, -.01, 2.05], [1.514, .11, .062, .067, -.011, 2], [1.528, .087, .06, .065, -.012, 2], [1.54, .07, .058, .064, -.012, 2]];
// gilet
const GL = [
  [.84, .198, .14, .146, 0, 2.4], [.94, .19, .136, .14, 0, 2.4], [1.03, .168, .128, .124, .004, 2.5], [1.15, .17, .134, .122, .009, 2.55],
  [1.26, .174, .142, .12, .012, 2.6], [1.35, .172, .136, .118, .01, 2.6], [1.41, .17, .12, .112, .004, 2.7], [1.45, .17, .1, .102, -.002, 2.7],
  [1.48, .14, .082, .09, -.008, 2.4], [1.505, .108, .071, .082, -.012, 2.15], [1.53, .078, .064, .074, -.012, 2]];
// bassin du pantalon
const PV = [[.7, .1, .05, .06, 0, 2], [.76, .16, .1, .12, 0, 2.2], [.82, .178, .118, .134, -.004, 2.35], [.9, .181, .12, .136, -.006, 2.45], [.98, .172, .116, .128, -.002, 2.5], [1.06, .162, .112, .118, .002, 2.5], [1.14, .158, .112, .114, .004, 2.5]];

// ---------------------------------------------------------------- pièces
function buttonGeo(r, kind) {
  const p = kind === 'shirt'
    ? [[0, .0009], [r * .7, .001], [r * .9, .0014], [r, .001], [r, 0], [0, 0]]
    : [[0, .0014], [r * .55, .0016], [r * .72, .0026], [r * .9, .0031], [r * 1.0, .0022], [r * 1.02, .0008], [r * .96, 0], [0, 0]];
  const g = new THREE.LatheGeometry(p.reverse().map(([x, y]) => new THREE.Vector2(x, y)), 28); g.shared = false; return g;
}
function addButton(V, pos, n, r, mat, kind) {
  const g = new THREE.Group(), b = new THREE.Mesh(buttonGeo(r, kind), mat); b.castShadow = true; g.add(b);
  const hole = V.plain(0x0a0705, {roughness: .9});
  for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { const h = new THREE.Mesh(new THREE.CylinderGeometry(r * .13, r * .13, .0005, 10), hole); h.position.set(x * r * .22, kind === 'shirt' ? .001 : .00155, z * r * .22); g.add(h); }
  g.position.set(...pos); g.quaternion.setFromUnitVectors(new V3(0, 1, 0), new V3(...n).normalize()); V.grp.add(g); return g;
}
const hornFor = id => ({camel: 0x5a3b22, lin: 0x6b4b2c, tweed: 0x3a2618, velours: 0x161214}[id] || 0x241712);
const hornMat = (V, id) => V.plain(hornFor(id), {roughness: .32, clearcoat: .8, clearcoatRoughness: .25});

// ---- veste / manteau
function jacket(V, id, o, cfg = {}) {
  const ts = TS[id] || .12, m = V.fabric(id), mDbl = V.fabric(id, {side: THREE.DoubleSide}), lin = V.plain(LINING[o.doub] || '#6b1e33', {side: THREE.BackSide, roughness: .35, sheen: .6, sheenRoughness: .3, sheenColor: new THREE.Color(.6, .6, .6)});
  const k = cfg.k || 1, S = new Shell(JK, {k, kd: cfg.kd || k, add: cfg.add || 0}), hem = cfg.hem ?? .775, top = 1.535 + (cfg.add || 0) * .2;
  const db = /Croisé/.test(cfg.bout || o.bout), ov = db ? .088 : .018;
  const bt = cfg.bout || o.bout;
  const btns = db ? [1.065, .955] : bt === 'Droit 1 bouton' ? [1.025] : bt === 'Droit 3 boutons' ? (cfg.coat ? [1.11, .97, .83] : [1.11, 1.0, .89]) : [1.06, .955];
  const yb = (db ? btns[0] : btns[0]) + .012, yLow = btns[btns.length - 1], yN = 1.466, eN = .072, cut = cfg.coat || db ? .0 : .07;
  const e = y => {
    if (y >= yb) { if (y <= yN) return -ov + (eN + ov) * (y - yb) / (yN - yb); const t = (y - yN) / (top - yN); return eN + .055 * t * t + .008 * t; }
    if (y >= yLow) return -ov;
    const t = clamp((yLow - y) / (yLow - hem), 0, 1); return -ov + (ov + cut) * Math.pow(t, 1.7);
  };
  const front = (u, y, s) => s < .5 ? .0035 * (1 - sst(0, .06, u - e(y))) : 0;
  // drapé : légers plis verticaux sous l'emmanchure et en haut du dos, ondulations douces
  const drape = (u, y) => { const au = Math.abs(u), H = S.H(y);
    let d = .0022 * Math.sin(au * 95 + 1.1) * sst(.17, .22, au) * (1 - sst(.26, .31, au)) * sst(1.12, 1.25, y) * (1 - sst(1.36, 1.42, y));
    d += .0016 * Math.sin((H - au) * 70) * sst(H - .2, H - .05, au) * sst(1.2, 1.33, y) * (1 - sst(1.42, 1.47, y));
    d += .0007 * Math.sin(u * 37 + y * 23) * Math.sin(y * 31 - u * 11);
    return d; };
  // fentes dos
  const H0 = S.H(hem + .1), vents = o.fente === 'Une fente' ? [H0] : o.fente === 'Sans fente' ? [] : [H0 - .12, H0 + .12];
  const vh = cfg.coat ? .3 : .22;
  const hole = (s, t) => false;
  const body = shellGeo(S, {rows: 140, cols: 180, y0: hem, y1: top, e, off: (u, y, s) => front(u, y, s) + drape(u, y), ts});
  V.add(body, m, {lining: lin});
  // épaisseur du bord avant gauche (sous la cassure) et de l'ourlet
  for (const sg of [1, -1]) {
    const A = [], B = [];
    for (let i = 0; i <= 50; i++) { const y = lerp(hem, yb, i / 50), u = sg * e(y), o1 = sg > 0 ? .0035 : 0; A.push(S.P(u, y, o1)); B.push(S.P(u, y, o1 - .004)); }
    V.add(strip(A, B, ts), mDbl, {shadow: false});
  }
  {
    const A = [], B = [], H = S.H(hem), u0 = e(hem);
    for (let i = 0; i <= 160; i++) { const u = lerp(u0, 2 * H - u0, i / 160); A.push(S.P(u, hem, i < 30 ? .0035 * (1 - sst(0, .06, u - u0)) : 0)); const q = A[i]; B.push([q[0] * .985, q[1] + .004, q[2] * .985]); }
    V.add(strip(A, B, ts), lin, {shadow: false}); V.add(strip(A, B, ts), mDbl, {shadow: false});
  }
  // coutures : milieu dos, côtés, pinces devant, fentes
  const seamM = V.fabric(id, {tint: .42});
  const seam = (pts, w = .0012) => { const A = [], B = []; pts.forEach(([u, y, o2 = .0007]) => { const n = S.N(u, y), p = S.P(u, y, o2); const tx = [-n[2], 0, n[0]]; A.push([p[0] + tx[0] * w / 2, p[1], p[2] + tx[2] * w / 2]); B.push([p[0] - tx[0] * w / 2, p[1], p[2] - tx[2] * w / 2]); }); V.add(strip(A, B, ts), V.fabric(id, {side: THREE.DoubleSide, tint: .6}), {shadow: false}); };
  const ys = (a, b, n = 40) => Array.from({length: n + 1}, (_, i) => lerp(a, b, i / n));
  seam(ys(hem + (vents.includes(H0) ? vh : 0), top - .01).map(y => [S.H(y), y]));
  for (const sg of [1, -1]) {
    seam(ys(hem, 1.33).map(y => [sg * (S.H(y) - .15), y]));
    seam(ys(.93, 1.2).map(y => [sg * .09 + sg * .006 * Math.sin((y - .93) / .27 * PI), y]));
  }
  for (const v of vents) {
    if (Math.abs(v - H0) < .01) seam(ys(hem, hem + vh, 20).map(y => [S.H(y) + .004, y, .0025]));
    else for (const sg of [1, -1]) seam(ys(hem, hem + vh, 20).map(y => [sg * (S.H(y) - .12), y, .0025]));
  }
  // revers
  const rv = cfg.revers || o.revers || 'Cranté', W = (cfg.W || (db ? .092 : .082)) * (rv === 'Châle' ? .85 : 1);
  const lapM = cfg.satin ? V.plain(0x0c0c0f, {roughness: .3, sheen: 1, sheenRoughness: .22, sheenColor: new THREE.Color(.42, .42, .45), clearcoat: .3, clearcoatRoughness: .3}) : m;
  const peak = rv === 'En pointe', shawl = rv === 'Châle';
  const G = [eN, yN], C = shawl ? [eN + .03, yN + .035] : peak ? [eN + W + .014, yN + .036] : [eN + W, yN - .028];
  const K = shawl ? null : peak ? [eN + .046, yN - .02] : L2(G, C, .46), sK = peak ? .42 : .46;
  const Bk = [-ov, yb], roll = t => .004 + .016 * sst(0, 1, t);
  const lapUV = (sg, s, t) => {
    const inn = L2(Bk, G, t), out0 = L2(Bk, C, t), dir = [C[0] - Bk[0], C[1] - Bk[1]], dl = Math.hypot(...dir);
    const bel = (shawl ? .03 : .008) * Math.sin(PI * t);
    let out = [out0[0] + dir[1] / dl * bel, out0[1] - dir[0] / dl * bel];
    let p = L2(inn, out, s);
    if (K) { const lin1 = L2(G, C, s), tp = s < sK ? L2(G, K, s / sK) : L2(K, C, (s - sK) / (1 - sK)), w8 = Math.pow(t, 5); p = [p[0] + (tp[0] - lin1[0]) * w8, p[1] + (tp[1] - lin1[1]) * w8]; }
    const panel = sg > 0 ? .0035 * (1 - sst(0, .06, p[0] - e(p[1]))) : 0;
    const dx = G[0] - Bk[0], dy = G[1] - Bk[1], dl2 = dx * dx + dy * dy, k2 = ((p[0] - Bk[0]) * dx + (p[1] - Bk[1]) * dy) / dl2, rx = 2 * (Bk[0] + dx * k2) - p[0], ry = 2 * (Bk[1] + dy * k2) - p[1];
    return [sg * p[0], p[1], panel + roll(t) * Math.pow(1 - s, 2.2) + .0028, sg * rx, ry];
  };
  for (const sg of [1, -1]) {
    V.add(patchGeo(S, 22, 40, (s, t) => lapUV(sg, s, t), ts), lapM);
    // pli du revers (arrondi le long de la ligne de cassure)
    const F = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40, [u, y, oL] = lapUV(sg, 0, t), oP = sg > 0 ? .0035 : 0, h = oL - oP, n = new V3(...S.N(u, y)), P0 = new V3(...S.P(u, y, oP));
      const dc = new V3(...S.P(u - sg * .004, y, oP)).sub(P0).normalize(), ring = [];
      for (let j = 0; j <= 8; j++) { const a = PI * j / 8; ring.push(P0.clone().addScaledVector(n, h / 2 * (1 - Math.cos(a))).addScaledVector(dc, h / 2 * Math.sin(a) * 1.1)); }
      F.push(ring);
    }
    const pos = [], uv = [], ix = [];
    F.forEach((ring, i) => ring.forEach((p, j) => { pos.push(p.x, p.y, p.z); uv.push(j * .002 / ts, i * .01 / ts); }));
    for (let i = 0; i < 40; i++) for (let j = 0; j < 8; j++) { const a = i * 9 + j; ix.push(a, a + 9, a + 1, a + 1, a + 9, a + 10); }
    V.add(geoFrom(pos, uv, [ix]), cfg.satin ? V.plain(0x0c0c0f, {roughness: .3, side: THREE.DoubleSide}) : mDbl);
    // tranche du revers (bord extérieur + haut)
    const A = [], B = [];
    for (let i = 0; i <= 40; i++) { const [u, y, oo] = lapUV(sg, 1, i / 40); A.push(S.P(u, y, oo)); B.push(S.P(u, y, oo - .0035)); }
    for (let i = 40; i >= 0; i--) { const [u, y, oo] = lapUV(sg, i / 40, 1); A.push(S.P(u, y, oo)); B.push(S.P(u, y, oo - .0035)); }
    V.add(strip(A, B, ts), cfg.satin ? V.plain(0x0c0c0f, {roughness: .3, side: THREE.DoubleSide}) : mDbl, {shadow: false});
    // point de sellier le long du bord
    if (!cfg.satin) {
      const pts = [];
      for (let i = 2; i <= 38; i++) { const [u, y, oo] = lapUV(sg, .93, i / 40); pts.push(S.P(u, y, oo + .0004)); }
      const sm = V.fabric(id, {tint: 1.25}), ig = new THREE.SphereGeometry(.0007, 6, 4), im = new THREE.InstancedMesh(ig, sm, pts.length), M = new THREE.Matrix4();
      pts.forEach((p, i) => { M.makeTranslation(...p); im.setMatrixAt(i, M); }); V.grp.add(im);
    }
  }
  // boutonnière milanaise au revers gauche
  if (!shawl) { const [u, y, oo] = lapUV(1, .55, .9); const n = S.N(u, y), p = S.P(u, y, oo + .0005), g = new THREE.CapsuleGeometry(.0013, .018, 3, 6), b = new THREE.Mesh(g, V.fabric(id, {tint: .35}));
    b.position.set(...p); b.quaternion.setFromUnitVectors(new V3(0, 1, 0), new V3(1, -.35, 0).normalize()); V.grp.add(b); }
  // col
  {
    const lt = sg => { const [u, y, oo] = lapUV(sg, 0, 1); return S.P(u, y, oo); };
    const tip = sg => { if (shawl) { const [u, y, oo] = lapUV(sg, 1, 1); return S.P(u, y, oo); } const [u, y, oo] = lapUV(sg, sK, 1); const p = S.P(u, y, oo + .002); return [p[0] + sg * .004, p[1] + .015, p[2] + .001]; };
    const proj = (x, y, z, off) => S.P(S.uAt(x, y, z), y, off);
    const Np = [lt(1), [.079, 1.515, .016], [.075, 1.537, -.03], [0, 1.543, -.085], [-.075, 1.537, -.03], [-.079, 1.515, .016], lt(-1)];
    const Ep = [tip(1), proj(.1, 1.497, .03, .0065), proj(.1, 1.514, -.03, .0065), proj(0, 1.512, -.1, .0065), proj(-.1, 1.514, -.03, .0065), proj(-.1, 1.497, .03, .0065), tip(-1)];
    const cN = new THREE.CatmullRomCurve3(Np.map(p => new V3(...p)), false, 'centripetal'), cE = new THREE.CatmullRomCurve3(Ep.map(p => new V3(...p)), false, 'centripetal');
    const g = gridGeo(80, 10, (s, t) => {
      const a = cN.getPointAt(s), b = cE.getPointAt(s), p = a.clone().lerp(b, t), out = new V3(p.x, 0, p.z + .01).normalize();
      p.addScaledVector(out, .0045 * Math.sin(PI * Math.pow(t, .6)) + .0015); p.y += .002 * Math.sin(PI * t);
      return [p.x, p.y, p.z, s * .5 / ts, t * .05 / ts];
    });
    orient(g, (x, y, z) => [x, .4, z + .01]);
    const cm = cfg.satin && shawl ? lapM : m;
    V.add(g, cm, {lining: V.fabric(id, {side: THREE.BackSide, tint: .6})});
    const A = [], B = []; for (let i = 0; i <= 80; i++) { const p = cE.getPointAt(i / 80), q = new V3(p.x, 0, p.z + .01).normalize(); A.push([p.x + q.x * .003, p.y, p.z + q.z * .003]); B.push([p.x - q.x * .001, p.y + .003, p.z - q.z * .001]); }
    V.add(strip(A, B, ts), cfg.satin && shawl ? V.plain(0x0c0c0f, {roughness: .3, side: THREE.DoubleSide}) : mDbl, {shadow: false});
  }
  // manches
  const sl = [];
  for (const sg of [1, -1]) {
    const kk = cfg.coat ? 1.06 : 1, P = [[sg * .162 * kk, 1.445, -.008], [sg * .17 * kk, 1.35, -.006], [sg * .182 * kk, 1.16, .006], [sg * .198 * kk, .97, .03], [sg * .2 * kk, (cfg.cuff ?? .805), .05]];
    const rad = t => { const r = t < .12 ? lerp(.04, .058, sst(0, .12, t)) : t < .35 ? lerp(.058, .056, (t - .12) / .23) : lerp(.056, .047, (t - .35) / .65); return [r * kk * .96, r * kk * 1.07]; };
    const disp = (t, a) => {
      const c = Math.cos(a); let d = 0;
      d += .0035 * Math.max(0, c) * Math.sin((t - .5) * 40) * Math.exp(-gs((t - .52) / .07));
      d += .0025 * Math.sin(a * 3 + t * 9) * sst(.75, .95, t);
      return d;
    };
    const tb = tube(P, rad, {ts, disp, side: sg});
    V.add(tb.geo, m, {lining: lin});
    sl.push(tb);
    // boutons de manche (4, qui se chevauchent)
    for (let i = 0; i < 4; i++) { const q = tb.frame(.955 - i * .021, 2.05, .0015); addButton(V, q.p.toArray(), q.n.toArray(), .0072, hornMat(V, id)); }
  }
  // boutons devant
  const hm = hornMat(V, id);
  for (const y of btns) {
    const cols = db ? [.074, -.074] : [0];
    for (const u of cols) { const n = S.N(u, y); addButton(V, S.P(u, y, .0045), n, cfg.coat ? .0115 : .0095, hm); }
  }
  if (db && !cfg.coat) for (const sg of [1, -1]) { const u = sg * .096, y = 1.17, n = S.N(u, y); addButton(V, S.P(u, y, sg > 0 ? .016 : .006), n, .0095, hm); }
  if (db && cfg.coat) for (const sg of [1, -1]) { const u = sg * .1, y = 1.2, n = S.N(u, y); addButton(V, S.P(u, y, sg > 0 ? .016 : .006), n, .0115, hm); }
  // poches à rabat + poche poitrine + pochette
  const flap = (sg, uc, yc, w, h, tilt = 0, o0 = .0028, mm = m, rr = .012) => {
    const fn = (s, t) => { const yy = yc - h + h * t, r = rr, dy = Math.max(0, r - (yy - (yc - h))), sh = r - Math.sqrt(Math.max(0, r * r - dy * dy)), hw = w / 2 - sh;
      const u = uc + lerp(-hw, hw, s); return [sg * u, yy + tilt * (u - uc), o0 + .0015 * (1 - t)]; };
    V.add(patchGeo(S, 16, 10, fn, ts), mm);
    const A = [], B = []; for (let i = 0; i <= 24; i++) { const [u, y, oo] = fn(i / 24, 0); A.push(S.P(u, y, oo)); B.push(S.P(u, y, 0)); }
    V.add(strip(A, B, ts), mDbl, {shadow: false});
    const top2 = []; for (let i = 0; i <= 12; i++) top2.push([sg * (uc + lerp(-w / 2, w / 2, i / 12)), yc + tilt * (lerp(-w / 2, w / 2, i / 12)) + .0012]);
    seam(top2.map(([u, y]) => [u, y, o0 + .0012]), .0022);
  };
  const py = cfg.pocketY ?? (hem + .15);
  for (const sg of [1, -1]) flap(sg, .145 * (cfg.coat ? 1.05 : 1), py, cfg.coat ? .19 : .165, cfg.coat ? .065 : .055);
  if (!cfg.coat) {
    // poche poitrine (passepoil incliné) + pochette en lin blanc
    const fn = (s, t) => { const u = lerp(.075, .17, s); return [u, 1.28 + .012 * (u - .075) / .095 + .022 * t, .0024]; };
    V.add(patchGeo(S, 14, 4, fn, ts), m);
    const A = [], B = []; for (let i = 0; i <= 14; i++) { const [u, y, oo] = fn(i / 14, 0); A.push(S.P(u, y, oo)); B.push(S.P(u, y, 0)); } V.add(strip(A, B, ts), mDbl, {shadow: false});
    if (!cfg.noSquare) { const ps = (s, t) => { const u = lerp(.09, .15, s); return [u, 1.3 + .012 * (u - .075) / .095 + .011 * t, .0019]; };
      V.add(patchGeo(S, 12, 4, ps, .1), V.plain(0xf3f0e8, {roughness: .8, sheen: .5, side: THREE.DoubleSide})); }
  }
  return {S, sleeves: sl};
}

// ---- gilet
function gilet(V, id, o, {under = false, back = 'Doublure satinée'} = {}) {
  const ts = TS[id] || .12, m = V.fabric(id), S = new Shell(GL), top = 1.53, n = o.gbout === '6 boutons' ? 6 : 5;
  const yb = 1.29, yLow = .985, yN = 1.485, eN = .048;
  const e = y => y >= yb ? (y <= yN ? -.014 + (eN + .014) * (y - yb) / (yN - yb) : eN + .06 * ((y - yN) / (top - yN))) : y >= yLow ? -.014 : -.014 + .05 * ((yLow - y) / (yLow - .89));
  const hw = y => .1 * Math.sqrt(Math.max(0, 1 - gs((y - 1.39) / .125)));
  const hemY = (u, H) => { const d = Math.abs(u > H ? u - 2 * H : u); return .885 + .085 * sst(.02, .16, d); };
  const sat = back === 'Même tissu' ? m : V.plain(0x46434c, {roughness: .28, sheen: 1, sheenRoughness: .22, sheenColor: new THREE.Color(.6, .6, .66), clearcoat: .25, clearcoatRoughness: .3});
  const lin = V.plain(0x2b2a30, {side: THREE.BackSide, roughness: .4});
  const piece = (uf, mat, offF) => {
    const g = gridGeo(60, 110, (s, t) => {
      let y = 1.0; for (let k = 0; k < 3; k++) { const H = S.H(y), y0 = hemY(uf(s, y, H), H); y = y0 + (top - y0) * t; }
      const H = S.H(y), u = uf(s, y, H), p = S.P(u, y, offF ? offF(u, y, s) : 0); return [p[0], p[1], p[2], S.uRef(u, y) / ts, y / ts];
    });
    orient(g, (x, y, z) => S.N(S.uAt(x, y, z), y)); V.add(g, mat, {lining: lin});
  };
  piece((s, y, H) => lerp(e(y), H / 2 - hw(y), s), m, (u, y, s) => .003 * (1 - sst(0, .05, u - e(y))));
  piece((s, y, H) => lerp(2 * H - (H / 2 - hw(y)), 2 * H - e(y), s), m);
  piece((s, y, H) => lerp(H / 2 + hw(y), 2 * H - H / 2 - hw(y), s), sat);
  // bord avant
  for (const sg of [1, -1]) { const A = [], B = []; for (let i = 0; i <= 60; i++) { const y = lerp(.885, yN, i / 60), u = sg * e(y), o1 = sg > 0 ? .003 : 0; A.push(S.P(u, y, o1)); B.push(S.P(u, y, o1 - .0035)); } V.add(strip(A, B, ts), V.fabric(id, {side: THREE.DoubleSide}), {shadow: false}); }
  const hm = hornMat(V, id);
  for (let i = 0; i < n; i++) { const y = lerp(yb - .012, yLow + .01, i / (n - 1)); addButton(V, S.P(0, y, .0042), S.N(0, y), .0074, hm); }
  for (const sg of [1, -1]) { const fn = (s, t) => [sg * lerp(.06, .135, s), 1.0 + .006 * s + .012 * t, .0022]; V.add(patchGeo(S, 8, 3, fn, ts), m); }
  return S;
}

// ---- pantalon
function trousers(V, id, o, cfg = {}) {
  const ts = TS[id] || .12, m = V.fabric(id), high = cfg.high, yw = high ? 1.1 : 1.025, S = new Shell(PV, {k: high ? 1.0 : 1});
  const lin = V.fabric(id, {side: THREE.BackSide, tint: .45});
  const pleat = o.pinces === 'Deux pinces' ? [.05, .085] : o.pinces === 'Une pince' ? [.055] : [];
  const disp = (u, y) => { let d = 0; for (const p of pleat) { const au = Math.abs(u); d += .0035 * Math.exp(-gs((au - p) / .006)) * sst(yw - .2, yw - .04, y); } return d; };
  V.add(shellGeo(S, {rows: 60, cols: 160, y0: .72, y1: yw, back: true, off: (u, y) => disp(u, y), ts}), m, {lining: lin});
  // ceinture du pantalon
  const wb = shellGeo(S, {rows: 4, cols: 160, y0: yw - .038, y1: yw, back: true, off: () => .0028, ts});
  V.add(wb, m);
  { const A = [], B = [], H = S.H(yw); for (let i = 0; i <= 160; i++) { const u = lerp(-H, H, i / 160); A.push(S.P(u, yw, .0028)); B.push(S.P(u, yw, -.002)); } V.add(strip(A, B, ts), V.fabric(id, {side: THREE.DoubleSide}), {shadow: false}); }
  const seamM = V.fabric(id, {side: THREE.DoubleSide, tint: .4});
  const line = (pts, w = .0016) => { const A = [], B = []; pts.forEach(([u, y, oo]) => { const n = S.N(u, y), p = S.P(u, y, oo); A.push([p[0] - n[2] * w / 2, p[1], p[2] + n[0] * w / 2]); B.push([p[0] + n[2] * w / 2, p[1], p[2] - n[0] * w / 2]); }); V.add(strip(A, B, ts), seamM, {shadow: false}); };
  line(Array.from({length: 13}, (_, i) => [0, lerp(yw, yw - .038, i / 12), .0032]));
  // braguette
  line(Array.from({length: 25}, (_, i) => { const t = i / 24, y = lerp(yw - .04, .83, t); return [.032 * (1 - sst(.75, 1, t)) + .004, y, .0012]; }));
  // passants ou pattes de serrage
  if (o.ceint === 'Pattes de serrage' || cfg.noLoops) {
    if (!cfg.noLoops) for (const sg of [1, -1]) { const H = S.H(yw - .02), uc = sg * H * .47; const fn = (s, t) => [uc + lerp(-.03, .03, s) * sg, yw - .03 + .02 * t, .006]; V.add(patchGeo(S, 6, 2, fn, ts), m); const p = S.P(uc - sg * .02, yw - .02, .0075); const bk = new THREE.Mesh(new THREE.BoxGeometry(.014, .016, .002), V.plain(0xb9b4aa, {metalness: 1, roughness: .3})); bk.position.set(...p); bk.lookAt(new V3(...p).add(new V3(...S.N(uc, yw)))); V.grp.add(bk); }
  } else {
    const H = S.H(yw - .02);
    for (const u of [.07, -.07, .15, -.15, H - .08, -(H - .08), H]) { const fn = (s, t) => [u + lerp(-.0065, .0065, s), yw - .045 + .05 * t, .0058]; V.add(patchGeo(S, 2, 4, fn, ts), m); }
    if (cfg.belt) {
      const bm = V.plain(0x2a1810, {roughness: .45, clearcoat: .5, clearcoatRoughness: .4});
      V.add(shellGeo(S, {rows: 3, cols: 160, y0: yw - .036, y1: yw - .004, back: true, off: () => .0048, ts: .1}), bm);
      const p = S.P(0, yw - .02, .0075), bk = new THREE.Mesh(new THREE.TorusGeometry(.016, .0025, 8, 4), V.plain(0xb8b2a6, {metalness: 1, roughness: .28}));
      bk.scale.set(1, .75, 1); bk.rotation.z = PI / 4; bk.position.set(...p); V.grp.add(bk);
    }
  }
  // jambes avec pli marqué et cassure sur la chaussure
  for (const sg of [1, -1]) {
    const P = [[sg * .09, .86, -.004], [sg * .095, .55, 0], [sg * .101, .2, .004], [sg * .103, .045, .008]];
    const rad = t => { const r = t < .45 ? lerp(.104, .079, t / .45) : lerp(.079, .066, (t - .45) / .55); return [r * .98, r * 1.05]; };
    const disp = (t, a) => {
      const ca = ((a + PI) % (2 * PI)) - PI, front = Math.exp(-gs(ca / .1)), backc = Math.exp(-gs((Math.abs(ca) - PI) / .12));
      let d = .0042 * front + .003 * backc;
      d += .006 * Math.max(0, Math.cos(a)) * Math.sin((t - .86) * 70) * sst(.86, .95, t);
      d += -.004 * sst(.93, 1, t) * Math.max(0, Math.cos(a));
      return d;
    };
    const tb = tube(P, rad, {ts, disp, side: sg, steps: 80, segs: 36});
    // ourlet plus haut devant (repose sur la chaussure)
    const pa = tb.geo.attributes.position, uvA = tb.geo.attributes.uv;
    for (let i = 0; i < pa.count; i++) { const y = pa.getY(i), z = pa.getZ(i); if (y < .16) { const k = sst(.16, .045, y); pa.setY(i, y + k * Math.max(0, (z - .008) / .07) * .028); } }
    pa.needsUpdate = true; tb.geo.computeVertexNormals();
    V.add(tb.geo, m, {lining: lin});
    if (o.bas === 'Revers 4 cm') { const tr = tube([[sg * .103, .09, .008], [sg * .1032, .05, .008]], () => [.0675, .072], {ts, side: sg, steps: 4}); V.add(tr.geo, m); }
    if (cfg.galon) { const fn = (s, t) => { const y = lerp(.07, .99, t); return [0, y, 0]; }; const pts = []; for (let i = 0; i <= 50; i++) { const t = i / 50, q = tb.frame(t, sg * PI / 2, .0012); pts.push(q); }
      const A = [], B = []; pts.forEach(q => { A.push(q.p.clone().addScaledVector(new V3(0, 0, 1), .007).toArray()); B.push(q.p.clone().addScaledVector(new V3(0, 0, 1), -.007).toArray()); });
      V.add(strip(A, B, .1), V.plain(0x0c0c0f, {roughness: .28, sheen: 1, sheenRoughness: .2, sheenColor: new THREE.Color(.4, .4, .45), side: THREE.DoubleSide}), {shadow: false}); }
  }
  return S;
}

// ---- chemise
function shirt(V, id, o, cfg = {}) {
  const ts = TS[id] || .08, m = V.fabric(id), straight = o.coupe === 'Droite', S = new Shell(SH, {k: straight ? 1.02 : 1, add: straight ? .004 : 0});
  const y0 = cfg.out ? .8 : (cfg.y0 || .99), top = 1.54, lin = V.fabric(id, {side: THREE.BackSide, tint: .7});
  const yb = cfg.out ? (s => { const d = Math.min(Math.abs(s - .25), Math.abs(s - .75)); return lerp(.86, .79, sst(0, .22, d)); }) : null;
  const open = cfg.open ? (y => y > 1.42 ? .006 + .03 * sst(1.42, 1.54, y) : 0) : null;
  const yw = cfg.yw || 1.025, tuck = (u, y) => cfg.out ? .024 * sst(1.1, .92, y) : -(yw > 1.05 ? .02 : .007) * sst(yw + .075, yw - .025, y);
  const fold = (u, y) => tuck(u, y) + (cfg.sleeves ? (.0028 * Math.sin(u * 70 + 1.3) + .0018 * Math.sin(u * 131 + y * 9)) * (cfg.out ? sst(1.25, .85, y) : sst(yw + .175, yw - .005, y) * (1 - sst(yw - .005, yw - .035, y))) + .0012 * Math.sin(u * 90 + y * 40) * sst(1.3, 1.45, y) * (Math.abs(u) > .2 ? 1 : 0) : 0);
  V.add(shellGeo(S, {rows: cfg.sleeves ? 110 : 60, cols: cfg.sleeves ? 180 : 140, y0: cfg.sleeves ? y0 : Math.max(y0, 1.12), y1: top, yb, e: open || (() => 0), off: (u, y) => fold(u, y), ts}), m, {lining: lin});
  label(V, S);
  // patte de boutonnage
  const pk = patchGeo(S, 4, 60, (s, t) => { const y = lerp(cfg.out ? .8 : yw - .03, 1.505, t); return [lerp(-.017, .017, s) + (open ? Math.max(0, open(y) - .006) : 0), y, .0016 + Math.min(0, tuck(0, y))]; }, ts);
  if (!cfg.open) V.add(pk, m);
  const bm = V.plain(0xf6f3ec, {roughness: .18, clearcoat: 1, iridescence: .4, iridescenceIOR: 1.6});
  for (let y = 1.462; y > (cfg.out ? .84 : yw + .02); y -= .092) if (!cfg.open || y < 1.38) addButton(V, S.P(0, y, .0024), S.N(0, y), .0052, bm, 'shirt');
  if (o.poche === 'Avec poche') { const fn = (s, t) => [lerp(.042, .14, s), lerp(1.245, 1.36, t) - (s > .3 && s < .7 ? 0 : 0) - .012 * (1 - sst(0, .15, t)) * (1 - Math.abs(s - .5) * 2), .0018]; V.add(patchGeo(S, 10, 12, fn, ts), m); }
  // col
  shirtCollar(V, S, id, o.col || 'Italien', ts, cfg.open);
  if (cfg.sleeves) for (const sg of [1, -1]) {
    const P = [[sg * .15, 1.445, -.006], [sg * .17, 1.34, -.006], [sg * .192, 1.12, .006], [sg * .2, .96, .03], [sg * .202, .83, .045]];
    const rad = t => { const r = t < .16 ? lerp(.038, .06, sst(0, .16, t)) : t < .4 ? lerp(.06, .053, (t - .16) / .24) : lerp(.053, .045, (t - .4) / .6); return [r, r * 1.05]; };
    const disp = (t, a) => .003 * Math.sin(a * 4 + t * 20) * sst(.7, .97, t) + .003 * Math.max(0, Math.cos(a)) * Math.sin((t - .5) * 50) * Math.exp(-gs((t - .5) / .08));
    const tb = tube(P, rad, {ts, disp, side: sg}); V.add(tb.geo, m, {lining: lin});
    cuff(V, id, o, P[4], sg, ts);
  }
}
function cuff(V, id, o, end, sg, ts, short = false) {
  const m = V.fabric(id), fr = o.poign === 'Mousquetaires', h = short ? .022 : fr ? .07 : .065;
  const t = tube([[end[0], end[1] + (short ? .03 : .005), end[2] - .002], [end[0] + sg * .002, end[1] - h, end[2] + .004]], () => short ? [.039, .041] : [.044, .047], {ts, side: sg, steps: 6, segs: 40});
  V.add(t.geo, m, {lining: V.fabric(id, {side: THREE.BackSide, tint: .8})});
  if (short) return;
  if (fr) { const q = t.frame(.45, 1.9, .003); const g = new THREE.Mesh(new THREE.CylinderGeometry(.007, .007, .004, 20), V.plain(0xc8a24a, {metalness: 1, roughness: .25})); g.position.copy(q.p); g.quaternion.setFromUnitVectors(new V3(0, 1, 0), q.n); g.castShadow = true; V.grp.add(g); }
  else { const q = t.frame(.5, 1.9, .001); addButton(V, q.p.toArray(), q.n.toArray(), .0048, V.plain(0xf6f3ec, {roughness: .2, clearcoat: 1}), 'shirt'); }
}
function shirtCollar(V, S, id, col, ts, open) {
  const m = V.fabric(id), mD = V.fabric(id, {side: THREE.DoubleSide});
  const ring = (y, r, f, a) => [r * Math.sin(a), y, -.008 + r * .95 * Math.cos(a) + f];
  // pied de col
  const a0 = open ? .5 : .1, mao = col === 'Mao';
  const band = gridGeo(80, 4, (s, t) => { const a = lerp(a0, 2 * PI - a0, s), fr = Math.cos(a) > 0 ? Math.cos(a) : 0, y = lerp(1.508, mao ? 1.553 : 1.548, t) - .01 * fr * (1 - t * .3) + .008 * (1 - fr);
    const p = ring(y, .069 + .002 * t, 0, a); return [p[0], p[1], p[2], s * .45 / ts, t * .04 / ts]; });
  orient(band, (x, y, z) => [x, 0, z + .008]); V.add(band, m, {lining: V.fabric(id, {side: THREE.BackSide, tint: .8})});
  if (mao) return;
  const tips = {'Italien': [.08, 1.47, .012], 'Français': [.066, 1.455, .016], 'Boutonné': [.056, 1.445, .019]}[col] || [.075, 1.46, .015];
  const tipP = sg => { const u = S.uAt(sg * tips[0], tips[1], .1), p = S.P(u, tips[1], .0035); return p; };
  const Np = [ring(1.538, .071, .002, a0 + .02), ring(1.552, .072, 0, PI / 2), ring(1.556, .072, 0, PI), ring(1.552, .072, 0, 1.5 * PI), ring(1.538, .071, .002, 2 * PI - a0 - .02)];
  const pr = (x, y, z) => S.P(S.uAt(x, y, z), y, .004), uj = V._uj, cx = uj ? .08 : .1, cyy = uj ? 1.534 : 1.505, Ep = [tipP(1), pr(cx, cyy, -.01), pr(0, 1.513, -.1), pr(-cx, cyy, -.01), tipP(-1)];
  if (open) { Ep[0] = [.095, 1.47, .06]; Ep[4] = [-.095, 1.47, .06]; }
  const cN = new THREE.CatmullRomCurve3(Np.map(p => new V3(...p)), false, 'centripetal'), cE = new THREE.CatmullRomCurve3(Ep.map(p => new V3(...p)), false, 'centripetal');
  const g = gridGeo(80, 8, (s, t) => { const a = cN.getPointAt(s), b = cE.getPointAt(s), p = a.clone().lerp(b, t), out = new V3(p.x, 0, p.z + .008).normalize(); p.addScaledVector(out, .003 * Math.sin(PI * Math.pow(t, .6)) * (1 - .6 * Math.exp(-gs((s - .5) / .3)) * 0) + .0015); return [p.x, p.y, p.z, s * .45 / ts, t * .05 / ts]; });
  orient(g, (x, y, z) => [x, .3, z + .008]);
  V.add(g, m, {lining: V.fabric(id, {side: THREE.BackSide, tint: .8})});
  const A = [], B = []; for (let i = 0; i <= 80; i++) { const p = cE.getPointAt(i / 80), q = new V3(p.x, 0, p.z).normalize(); A.push([p.x + q.x * .002, p.y, p.z + q.z * .002]); B.push([p.x - q.x * .0008, p.y + .002, p.z - q.z * .0008]); }
  V.add(strip(A, B, ts), mD, {shadow: false});
  if (col === 'Boutonné') for (const sg of [1, -1]) { const p = cE.getPointAt(sg > 0 ? .02 : .98); addButton(V, [p.x - sg * .004, p.y + .006, p.z + .002], [sg * .25, .1, 1], .0042, V.plain(0xf6f3ec, {roughness: .2, clearcoat: 1}), 'shirt'); }
}

// ---- cravate / noeud papillon
function tie(V, S, hex) {
  const tex = silkTexture(hex), m = new THREE.MeshPhysicalMaterial({map: tex, roughness: .38, sheen: .9, sheenRoughness: .3, sheenColor: new THREE.Color(hex).lerp(new THREE.Color(1, 1, 1), .5), side: THREE.DoubleSide});
  const fn = (s, t) => { const y = lerp(1.0, 1.49, t), w = y > 1.06 ? lerp(.084, .04, (y - 1.06) / .43) : .084; let hw = w / 2;
    if (y < 1.06) hw = .042 * (y - 1.0) / .06; return [lerp(-hw, hw, s), y, .006 + .004 * (1 - t) - .0025 * Math.exp(-gs((s - .5) / .12)) * sst(1.38, 1.46, y) * (1 - sst(1.47, 1.485, y))]; };
  V.add(patchGeo(S, 8, 40, fn, .05), m);
  const zf = S.P(0, 1.51, 0)[2];
  const k = loft(12, t => { const y = lerp(1.478, 1.53, t), w = lerp(.008, .021, Math.pow(t, .8)) * (1 - .12 * Math.pow(t, 8)), d = lerp(.0055, .0085, Math.sin(PI * t * .7)); return [new V3(0, y, zf + .007 + d - .004 * t), w, d, 3.4, new V3(1, 0, 0), new V3(0, 0, 1)]; }, {cols: 36, ts: .05});
  orient(k, (x, y, z) => [x, 0, z - zf]); V.add(k, m);
}
function bowtie(V, S) {
  const m = V.plain(0x0d0d10, {roughness: .3, sheen: 1, sheenRoughness: .22, sheenColor: new THREE.Color(.4, .4, .44)}), zf = S.P(0, 1.505, 0)[2] + .014;
  for (const sg of [1, -1]) {
    const g = loft(14, t => { const x = sg * lerp(.006, .056, t), h = lerp(.012, .024, Math.sin(PI * t * .8) * .6 + t * .4) + .006 * Math.sin(PI * t); return [new V3(x, 1.512, zf - .006 * t), h, .006, 4, new V3(0, 1, 0), new V3(0, 0, 1)]; }, {cols: 24});
    orient(g, (x, y, z) => [0, y - 1.512, z - zf + .02]); V.add(g, m);
  }
  const kn = loft(6, t => [new V3(lerp(-.008, .008, t), 1.512, zf + .002), .012, .007, 4, new V3(0, 1, 0), new V3(0, 0, 1)], {cols: 20}); orient(kn, (x, y, z) => [0, y - 1.512, z - zf]); V.add(kn, m);
}

// ---- chaussures, buste de tailleur
function shoes(V, black) {
  const m = V.plain(black ? 0x0c0b0c : 0x2a1a12, {roughness: .32, clearcoat: 1, clearcoatRoughness: .12}), so = V.plain(0x1a1210, {roughness: .7});
  const prof = [[-.085, .002, .002], [-.08, .028, .05], [-.06, .036, .072], [-.02, .042, .082], [.03, .047, .078], [.08, .05, .062], [.13, .048, .046], [.17, .041, .036], [.195, .031, .028], [.208, .018, .02], [.214, .002, .006]];
  const fz = mono(prof.map(p => p[0]), prof.map(p => p[1])), fh = mono(prof.map(p => p[0]), prof.map(p => p[2]));
  for (const sg of [1, -1]) {
    const cx = sg * .108, rot = sg * .1;
    const g = gridGeo(36, 50, (s, t) => { const z = lerp(-.085, .214, t), w = fz(z), h = fh(z), a = s * PI, c = Math.cos(a), sn = Math.sin(a);
      let x = w * Math.sign(c) * Math.abs(c) ** (2 / 2.6), y = .012 + (h - .012) * Math.pow(sn, 2 / 2.6);
      if (s < .04 || s > .96) y = .012 * sn / Math.sin(.04 * PI);
      const X = cx + x * Math.cos(rot) + z * Math.sin(rot), Z = .012 - x * Math.sin(rot) + z * Math.cos(rot);
      return [X, y, Z, s * .3, t * .3]; }, {group: (s, t) => (s < .06 || s > .94) ? 1 : 0});
    orient(g, (x, y, z) => [x - cx, y - .02, z]);
    V.add(g, [m, so]);
  }
}
// étiquette tissée cousue au dos de l'encolure
function label(V, S) {
  if (!V._lab) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 96; const g = c.getContext('2d');
    g.fillStyle = '#1d1a22'; g.fillRect(0, 0, 256, 96); g.strokeStyle = '#b89a5e'; g.lineWidth = 3; g.strokeRect(8, 8, 240, 80);
    const t = new THREE.CanvasTexture(c);
    const draw = () => { g.fillStyle = '#0e0d0f'; g.fillRect(0, 0, 256, 96); g.strokeStyle = '#b89a5e'; g.lineWidth = 3; g.strokeRect(8, 8, 240, 80);
      g.fillStyle = '#d9c08a'; g.textAlign = 'center'; g.font = '40px "Great Vibes", Georgia, serif'; g.fillText('Faty Habilleur', 128, 52);
      g.font = '600 12px Jost, sans-serif'; g.fillText('S U R   M E S U R E', 128, 76); t.needsUpdate = true; };
    draw(); if (document.fonts) document.fonts.load('40px "Great Vibes"').then(() => { draw(); V.render(true); }).catch(() => {}); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    V._lab = new THREE.MeshPhysicalMaterial({map: t, roughness: .6, sheen: .6, sheenRoughness: .4, sheenColor: new THREE.Color(.6, .5, .3), side: THREE.DoubleSide});
  }
  const pos = [], uv = [], ix = [], NU = 8, NV = 2, y0 = 1.466, y1 = 1.49;
  for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
    const y = lerp(y0, y1, j / NV), H = S.H(y), w = .03 / H, u = H * (1 - w * (i / NU * 2 - 1) * 1) , p = S.P(u > H ? u - 2 * H : u, y, -.0022);
    pos.push(...p); uv.push(1 - i / NU, j / NV);
  }
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const a = j * (NU + 1) + i; ix.push(a, a + 1, a + NU + 1, a + 1, a + NU + 2, a + NU + 1); }
  const g = geoFrom(pos, uv, [ix]); V.add(g, V._lab, {shadow: false});
}
function neckForm(V) {
  const linen = V.plain(0xe6dccb, {roughness: .95, sheen: .4, sheenRoughness: .8, sheenColor: new THREE.Color(.9, .88, .8)});
  const n = new THREE.Mesh(new THREE.CylinderGeometry(.052, .057, .14, 40, 1, true), linen); n.position.set(0, 1.545, -.01); n.castShadow = n.receiveShadow = true; V.grp.add(n);
  const wood = V.plain(0x5a3820, {roughness: .38, clearcoat: .7, clearcoatRoughness: .3});
  const cap = new THREE.LatheGeometry([[0, .036], [.012, .036], [.016, .03], [.054, .016], [.06, .008], [.058, 0], [0, 0]].map(([x, y]) => new THREE.Vector2(x, y)).reverse(), 40);
  const c = new THREE.Mesh(cap, wood); c.position.set(0, 1.614, -.01); c.castShadow = true; V.grp.add(c);
}

// poignet de chemise qui dépasse de la manche de veste
function peek(V, j) { j.sleeves.forEach((tb, i) => { const sg = i ? -1 : 1, c = tb.curve.getPointAt(1); cuff(V, 'popeline', {poign: 'Simples'}, [c.x, c.y, c.z], sg, .08, true); }); }
// ---------------------------------------------------------------- tenue complète
const CAT_OF = {'2p': 'costumes', '3p': 'costumes', smok: 'costumes', ve: 'vestes', blazer: 'vestes', pant: 'pantalons', pantH: 'pantalons', gilet: 'gilets', chH: 'chemises', chD: 'chemises', pard: 'manteaux', caban: 'manteaux'};
function buildOutfit(V, spec) {
  const id = spec.fab, mod = spec.mod, cat = spec.cat || CAT_OF[mod], o = {...(spec.o || {})};
  const greyish = ['anthra', 'galles', 'tennis', 'mchevron', 'noir'].includes(id);
  const neutralP = greyish ? 'marine' : 'anthra';
  const D = {pinces: 'Sans pince', bas: 'Sans revers', ceint: 'Passants'};
  const black = ['noir', 'marine', 'velours', 'drap', 'anthra'].includes(id) || mod === 'smok';
  V._uj = ['costumes', 'vestes', 'manteaux'].includes(cat);
  if (V.opts.form) { neckForm(V); shoes(V, black || cat === 'chemises' || cat === 'gilets'); }
  if (cat === 'costumes') {
    trousers(V, id, o, {galon: mod === 'smok', noLoops: mod === 'smok'});
    const S = new Shell(SH); shirt(V, 'popeline', {col: mod === 'smok' ? 'Italien' : 'Italien'}, {});
    if (mod === 'smok') bowtie(V, S); else tie(V, S, TIE[id] || '#5c1f2c');
    if (mod === '3p') gilet(V, id, {...o}, {under: true});
    const j = jacket(V, id, o, mod === 'smok' ? {satin: true, revers: o.revers === 'Cranté' ? 'Châle' : o.revers, bout: 'Droit 1 bouton', noSquare: false} : {});
    peek(V, j);
  } else if (cat === 'vestes') {
    trousers(V, neutralP, D, {});
    const S = new Shell(SH); shirt(V, mod === 'blazer' ? 'oxford' : 'popeline', {col: mod === 'blazer' ? 'Boutonné' : 'Italien'}, {open: mod === 'blazer'});
    if (mod !== 'blazer') tie(V, S, TIE[id] || '#5c1f2c');
    const j = jacket(V, id, o, mod === 'blazer' ? {add: -.002} : {});
    peek(V, j);
  } else if (cat === 'pantalons') {
    trousers(V, id, o, {high: mod === 'pantH', belt: o.ceint !== 'Pattes de serrage'});
    shirt(V, 'popeline', {col: 'Italien', poign: 'Simples'}, {sleeves: true, y0: mod === 'pantH' ? 1.065 : .99, yw: mod === 'pantH' ? 1.1 : 1.025});
  } else if (cat === 'gilets') {
    trousers(V, neutralP, D, {});
    const S = new Shell(SH); shirt(V, 'popeline', {col: 'Italien', poign: 'Simples'}, {sleeves: true}); tie(V, S, TIE[id] || '#22345a');
    gilet(V, id, o, {back: o.gdos});
  } else if (cat === 'chemises') {
    trousers(V, 'anthra', D, {belt: mod !== 'chD'});
    shirt(V, id, o, {sleeves: true, out: mod === 'chD', open: mod === 'chD'});
  } else if (cat === 'manteaux') {
    trousers(V, 'anthra', D, {});
    const S = new Shell(SH); shirt(V, 'popeline', {col: 'Italien'}, {}); tie(V, S, '#22345a');
    const caban = mod === 'caban';
    const j = jacket(V, id, {...o, revers: o.mrev, bout: o.mbout}, {coat: true, k: 1.07, kd: 1.1, add: .006, hem: caban ? .7 : .43, bout: caban ? 'Croisé 6×2' : o.mbout === 'Croisé 6×2' ? 'Croisé 6×2' : 'Droit 3 boutons', revers: caban ? 'En pointe' : o.mrev, W: caban ? .1 : .088, pocketY: caban ? .86 : .84, cuff: .79});
    peek(V, j);
  }
}

// ---------------------------------------------------------------- API publique
window.Atelier3D = {
  THREE,
  create: (canvas, opts) => new Viewer(canvas, opts),
  supported: () => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; } },
};
