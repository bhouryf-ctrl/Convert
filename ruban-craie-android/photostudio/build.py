#!/usr/bin/env python3
"""Fabrique les scènes photo du configurateur.

Pour chaque photo de src/ : recadrage 4:5 (720×900), masque du vêtement
(seuils de couleur + nettoyage), carte d'ombrage (luminance du vêtement
normalisée, qui garde plis et lumière).

Sortie dans app/src/main/assets/www/scenes/ :
  <id>.jpg      photo de base
  <id>.png      R = ombrage × 127.5 (1.0 = luminance moyenne), A = masque
et scenes.json (échelle du tissu par scène).

Usage : python3 build.py [--preview dossier]
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as ndi

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'app', 'src', 'main', 'assets', 'www', 'scenes')
W, H = 720, 900

# fx : centre horizontal du recadrage (0..1) ; ppm : pixels par mètre de tissu (pour l'échelle du motif)
# sel : règle de sélection du vêtement en HSV (h en degrés, s et v entre 0 et 1)
# blur : flou de la carte d'ombrage (efface le motif d'origine, garde les plis)
# drop : rectangles (x0, y0, x1, y1 en fraction de l'image recadrée) à exclure du masque
SCENES = {
    'costumes':  dict(fx=.5,  ppm=1250, blur=1.5, sel=lambda h, s, v: (h > 200) & (h < 250) & (s > .3) & (v > .06) & (v < .8),
                      grow=lambda h, s, v: ((h > 190) & (h < 270) & (s > .12) & (v < .45)) | ((v < .3) & ((s < .2) | ((h > 180) & (h < 300)))),
                      close=7, dropif=[((.43, .05, .535, .6), lambda h, s, v: (v < .3) & ((s < .3) | (h < 190) | (h > 260))),
                              ((.4, 0, .7, .1), lambda h, s, v: (h < 190) | (h > 260) | (s < .15))]),
    'vestes':    dict(fx=.5,  ppm=1150, blur=4.0, close=15, fill=True, sel=lambda h, s, v: (h > 195) & (h < 255) & (s > .18) & (v > .05) & (v < .9),
                      grow=lambda h, s, v: ((h > 180) & (h < 270) & (s > .08) & (v < .5)) | (v < .16),
                      drop=[(.28, .0, .64, .17)],
                      post=[((0, 0, 1, 1), lambda h, s, v: (h > 70) & (h < 170) & (s > .25)),
                            ((0, .8, 1, 1), lambda h, s, v: v < .14),
                            ((.28, .0, .64, .17), lambda h, s, v: v > -1)]),
    'pantalons': dict(fx=.5,  ppm=1500, blur=1.5, sel=lambda h, s, v: (h > 205) & (h < 245) & (s > .3) & (v > .06) & (v < .5),
                      grow=lambda h, s, v: (h > 195) & (h < 246) & (s > .15) & (v > .04) & (v < .4),
                      drop=[(0, .545, 1, 1)]),
    'gilets':    dict(fx=.3,  ppm=1600, blur=2.0, close=5, fill=True, sel=lambda h, s, v: (s < .2) & (v > .1) & (v < .84),
                      post=[((0, 0, .2, .2), lambda h, s, v: v > -1), ((0, 0, 1, .3), lambda h, s, v: (v > .84) | ((h > 60) & (h < 170) & (s > .1))), ((.7, .18, 1, .32), lambda h, s, v: (v > .7) | ((h > 60) & (h < 170) & (s > .12))),
                            ((.66, .36, .95, .82), lambda h, s, v: (s > .22) | (v > .86) | (((h < 30) | (h > 300)) & (s > .1))),
                              ((.18, .36, .64, .57), lambda h, s, v: (v > .62) | ((h > 190) & (h < 250) & (s > .1)))]),
    'chemises':  dict(fx=.47, ppm=2600, blur=1.5, sel=lambda h, s, v: ((s < .16) & (v > .6)) | ((h > 170) & (h < 260) & (s < .35) & (v > .42))),
    'etoffe':    dict(fx=.5,  ppm=3200, blur=1.2, sel=lambda h, s, v: (s < .22) & (v > .08) & (v < .8), dropc=[(.935, .215, .06)]),
}


def crop(im, fx):
    w, h = im.size
    cw = min(w, int(h * 4 / 5)); ch = int(cw * 5 / 4)
    x = int(min(max(0, fx * w - cw / 2), w - cw)); y = (h - ch) // 2
    return im.crop((x, y, x + cw, y + ch)).resize((W, H), Image.LANCZOS)


def hsv(a):
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx, mn = a.max(-1), a.min(-1); d = mx - mn
    s = np.where(mx > 0, d / np.maximum(mx, 1e-6), 0)
    h = np.zeros_like(mx); nz = d > 1e-6
    rr = nz & (mx == r); gg = nz & (mx == g) & ~rr; bb = nz & ~rr & ~gg
    h[rr] = (60 * ((g - b)[rr] / d[rr])) % 360
    h[gg] = 60 * ((b - r)[gg] / d[gg]) + 120
    h[bb] = 60 * ((r - g)[bb] / d[bb]) + 240
    return h, s, mx


def build(sid, cfg, preview=None):
    im = crop(Image.open(os.path.join(HERE, 'src', sid + '.jpg')).convert('RGB'), cfg['fx'])
    a = np.asarray(im).astype(np.float32) / 255
    # sélection sur une image lissée : la teinte des pixels sombres est instable (bruit JPEG)
    h, s, v = hsv(ndi.gaussian_filter(a, (1.6, 1.6, 0)))
    m = cfg['sel'](h, s, v)
    if cfg.get('grow'):
        weak = cfg['grow'](h, s, v)
        lab, n = ndi.label(m | weak)
        m = np.isin(lab, np.unique(lab[m])) & (lab > 0)
    # exclusions
    yy, xx = np.mgrid[0:H, 0:W]
    for cx, cy, r in cfg.get('dropc', []):
        m &= (xx - cx * W) ** 2 + (yy - cy * H) ** 2 > (r * W) ** 2
    for (x0, y0, x1, y1), rule in cfg.get('dropif', []):
        sl = (slice(int(y0 * H), int(y1 * H)), slice(int(x0 * W), int(x1 * W)))
        m[sl] &= ~rule(h[sl], s[sl], v[sl])
    for x0, y0, x1, y1 in cfg.get('drop', []):
        m[int(y0 * H):int(y1 * H), int(x0 * W):int(x1 * W)] = False
    # nettoyage : fermeture (bouche les fils clairs d'un motif), ouverture (retire les poussières)
    k = cfg.get('close', 3)
    disk = np.hypot(*np.mgrid[-(k // 2):k // 2 + 1, -(k // 2):k // 2 + 1]) <= k / 2
    m = ndi.binary_closing(m, disk, iterations=1)
    m = ndi.binary_opening(m, np.ones((3, 3)), iterations=1)
    if cfg.get('fill'):
        m = ndi.binary_fill_holes(m)
    else:  # bouche seulement les petits trous (ombres de poche, reflets)
        hl, hn = ndi.label(ndi.binary_fill_holes(m) & ~m)
        if hn:
            hs = ndi.sum(np.ones_like(m), hl, range(1, hn + 1))
            m |= np.isin(hl, 1 + np.flatnonzero(hs < 0.003 * W * H))
    # exclusions tardives, après bouchage (nœud papillon, boutonnière…)
    for (x0, y0, x1, y1), rule in cfg.get('post', []):
        sl = (slice(int(y0 * H), int(y1 * H)), slice(int(x0 * W), int(x1 * W)))
        m[sl] &= ~rule(h[sl], s[sl], v[sl])
    m = ndi.binary_opening(m, np.ones((3, 3)), iterations=1)
    # ne garde que les régions assez grandes
    lab, n = ndi.label(m)
    if n:
        sizes = ndi.sum(m, lab, range(1, n + 1))
        keep = np.isin(lab, 1 + np.flatnonzero(sizes > 0.004 * W * H))
        m = keep
    alpha = Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(.8))
    # ombrage : luminance du vêtement / médiane, lissée
    L = (0.2126 * a[..., 0] + 0.7152 * a[..., 1] + 0.0722 * a[..., 2])
    med = float(np.median(L[m])) if m.any() else .5
    Ls = ndi.gaussian_filter(np.where(m, L, med), cfg['blur'])
    sh = np.clip(Ls / max(med, 1e-3), 0.15, 2.0)
    shade = Image.fromarray((sh * 127.5).astype(np.uint8))
    rgba = Image.merge('RGBA', (shade, shade, shade, alpha))
    os.makedirs(OUT, exist_ok=True)
    im.save(os.path.join(OUT, sid + '.jpg'), quality=86, optimize=True, progressive=True)
    rgba.save(os.path.join(OUT, sid + '.png'), optimize=True)
    if preview:
        ov = Image.new('RGB', (W, H), (230, 40, 160))
        Image.composite(Image.blend(im, ov, .55), im, alpha).save(os.path.join(preview, sid + '-mask.jpg'), quality=80)
    return dict(ppm=cfg['ppm'], cover=round(float(m.mean()), 3))


if __name__ == '__main__':
    pv = sys.argv[sys.argv.index('--preview') + 1] if '--preview' in sys.argv else None
    meta = {sid: build(sid, cfg, pv) for sid, cfg in SCENES.items()}
    json.dump(meta, open(os.path.join(OUT, 'scenes.json'), 'w'), indent=1)
    print(json.dumps(meta))
