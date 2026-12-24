// Club kits, tracksuits, keepers' kits, badges, names and numbers. Everything is painted here at run time from each club's own colours.
// Folds, seams, hems and stitches are not painted: they live in the relief pictures (n_*.webp), the same for every club.
import * as THREE from 'three';
import { hash } from './math.js';
const C = new Map(), S = 1024, F = '"Barlow Condensed","Roboto Condensed","Arial Narrow",system-ui,Roboto,Arial,sans-serif';
const col = c => new THREE.Color(c), lum = c => { const k = col(c); return .3 * k.r + .59 * k.g + .11 * k.b; };
const mixc = (a, b, t) => '#' + col(a).lerp(col(b), t).getHexString(), ink = c => lum(c) > .22 ? '#14161b' : '#ffffff';
function tex(cv, key) { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; C.set(key, t); return t; }
export function clearPaint() { for (const t of C.values()) t.dispose(); C.clear(); }
// the lettering is the page's own font; wait a moment for it, never for long
let FR = null; export const fonts = () => FR || (FR = Promise.race([Promise.resolve().then(() => document.fonts.load('800 90px "Barlow Condensed"', 'HYPO 0123456789')).catch(() => { }), new Promise(r => setTimeout(r, 1500))]));
const rowOf = (p, y) => { const r = p.rows; if (y <= r[0][0]) return r[0][1] * S; for (let i = 1; i < r.length; i++) if (y <= r[i][0]) { const t = (y - r[i - 1][0]) / (r[i][0] - r[i - 1][0] || 1); return (r[i - 1][1] + (r[i][1] - r[i - 1][1]) * t) * S; } return r[r.length - 1][1] * S; };
// openings (hem, cuffs, neck) and sewing lines of a garment, read from its own mesh: trims and side panels follow them exactly
function sewn(m, of) {
  const W = m.sew = m.sew || {}; if (W[of]) return W[of]; const P = m.get(of + '.p'), U = m.get(of + '.u'), I = m.get(of + '.i'), n = P.length / 3, id = new Uint32Array(n), K = new Map(), E = new Map(), open = [], seam = [];
  for (let i = 0; i < n; i++) { const k = (P[i * 3] + 32768) * 4294967296 + (P[i * 3 + 1] + 32768) * 65536 + P[i * 3 + 2] + 32768; let q = K.get(k); if (q === undefined) K.set(k, q = K.size); id[i] = q; }
  const N = K.size, X = i => U[i * 2] / 65535 * S, Y = i => (1 - U[i * 2 + 1] / 65535) * S;
  for (let t = 0; t < I.length; t += 3) for (let c = 0; c < 3; c++) { const a = I[t + c], b = I[t + (c + 1) % 3], u = id[a], v = id[b]; if (u === v) continue; const k = u < v ? u * N + v : v * N + u, e = E.get(k); if (!e) E.set(k, [a, b, 1]); else { e[2]++; if (e[0] !== b || e[1] !== a) { seam.push([X(e[0]), Y(e[0]), X(e[1]), Y(e[1])], [X(a), Y(a), X(b), Y(b)]); } } }
  for (const e of E.values()) if (e[2] === 1) open.push([X(e[0]), Y(e[0]), X(e[1]), Y(e[1])]); return W[of] = { open, seam };
}
const inside = (L, [x, y, w, h], f) => L.filter(s => s[0] > x - 3 && s[0] < x + w + 3 && s[1] > y - 3 && s[1] < y + h + 3 && s[2] > x - 3 && s[2] < x + w + 3 && (!f || f(s)));
function run(c, L, w, st) { c.strokeStyle = st; c.lineWidth = w; c.lineCap = 'round'; c.beginPath(); for (const s of L) { c.moveTo(s[0], s[1]); c.lineTo(s[2], s[3]); } c.stroke(); }
// ---- shirt designs: our own, tone on tone. c is set to body measures: x in metres from the middle, y in metres down from the neck
const poly = (c, ...p) => { c.beginPath(); p.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath(); c.fill(); };
const DESIGN = {
  // two halves that meet on a slant; beside the join the darker half breaks up into slimmer and slimmer lines
  slant(c, t, q) { const L = (x, w, f) => { c.fillStyle = f; poly(c, [q * (.10 + x), -.1], [q * (.10 + x + w), -.1], [q * (-.14 + x + w), .8], [q * (-.14 + x), .8]); }; L(0, .7, t.dark); L(-.016, .0095, t.dark); L(-.029, .0065, t.dark); L(-.040, .0040, t.dark); L(-.049, .0022, t.dark); L(-.0012, .0024, t.lite); },
  // fine hoops
  hoops(c, t) { c.fillStyle = t.dark; for (let y = -.08; y < .8; y += .030) c.fillRect(-.4, y, .8, .0135); c.fillStyle = t.lite; for (let y = -.0705; y < .8; y += .090) c.fillRect(-.4, y, .8, .0028); },
  // pinstripes: a thin light line with a soft shadow beside it
  pins(c, t) { for (let i = -7; i <= 7; i++) { c.fillStyle = t.dark; c.fillRect(i * .050 - .0105, -.1, .021, .9); c.fillStyle = t.lite; c.fillRect(i * .050 - .0018, -.1, .0036, .9); } },
  // deep shoulders that dissolve into the shirt in small bars
  yoke(c, t) { const g = c.createLinearGradient(0, .02, 0, .36); g.addColorStop(0, t.deep); g.addColorStop(.35, t.deep); g.addColorStop(1, t.zero); c.fillStyle = g; c.fillRect(-.4, -.12, .8, .49); c.fillStyle = t.deep; for (let r = 0; r < 17; r++) { const h = .0165 * (1 - r / 17.5); for (let i = -9; i <= 9; i++) c.fillRect(i * .044 + (r % 2) * .022 - .0195, .10 + r * .0205, .039, h); } c.fillStyle = t.lite; for (let i = -9; i <= 9; i++) c.fillRect(i * .044 - .0195, .092, .039, .0025); },
  // one broad band across the chest, edged with fine lines, a shallow arrow in the middle
  band(c, t) { const V = (y, h, f) => { c.fillStyle = f; poly(c, [-.4, y - .055], [0, y + .030], [.4, y - .055], [.4, y + h - .055], [0, y + h + .030], [-.4, y + h - .055]); }; V(.105, .150, t.dark); V(.088, .0045, t.lite); V(.268, .0045, t.lite); for (let i = 0; i < 9; i++) V(.300 + i * .034, .010 * (1 - i / 10), t.dark); },
  // woven zigzag all over
  zigzag(c, t) { c.lineJoin = 'miter'; for (let y = -.12, k = 0; y < .84; y += .0235, k++) { c.strokeStyle = k % 4 ? t.dark : t.deep; c.lineWidth = k % 4 ? .0085 : .0105; c.beginPath(); for (let i = -11; i <= 11; i++) c[i > -11 ? 'lineTo' : 'moveTo'](i * .038, y + (i & 1 ? .017 : 0)); c.stroke(); } },
  // broad upright panels, each with a fine line
  panels(c, t) { for (let i = -3; i <= 3; i++) { c.fillStyle = t.dark; c.fillRect(i * .110 - .0275, -.1, .055, .9); c.fillStyle = t.lite; c.fillRect(i * .110 - .0325, -.1, .0025, .9); } },
  // keepers: folded paper, a net of diamonds, rising bars
  shards(c, t, q) { const T = [[-.34, -.1, -.05, .16, -.30, .34], [-.05, -.1, .24, .12, -.05, .22], [.32, -.02, .10, .26, .34, .42], [-.30, .30, -.02, .24, -.10, .56], [.02, .26, .26, .40, .06, .60], [-.36, .50, -.08, .60, -.28, .80], [.30, .46, .34, .80, .06, .66], [-.02, .58, .14, .78, -.18, .80]]; T.forEach((a, i) => { c.fillStyle = i % 3 ? t.dark : t.deep; poly(c, [a[0] * q, a[1]], [a[2] * q, a[3]], [a[4] * q, a[5]]); }); c.strokeStyle = t.lite; c.lineWidth = .003; c.beginPath(); for (const a of T) { c.moveTo(a[0] * q, a[1]); c.lineTo(a[2] * q, a[3]); } c.stroke(); },
  diamonds(c, t) { for (let y = -.12, k = 0; y < .84; y += .032, k++) for (let i = -8; i <= 8; i++) { const x = i * .052 + (k & 1) * .026, s = .0245 * (.45 + .55 * Math.min(1, Math.max(0, .15 + y * 1.5))); c.fillStyle = (i + k * 3) % 5 ? t.dark : t.deep; poly(c, [x, y - s * 1.2], [x + s, y], [x, y + s * 1.2], [x - s, y]); } },
  rise(c, t) { for (let i = -8; i <= 8; i++) { const a = Math.abs(i), y = .11 + a * .034 + (i & 1) * .03; c.fillStyle = a & 1 ? t.dark : t.deep; poly(c, [i * .047 - .017, .8], [i * .047 - .017, y], [i * .047, y - .024], [i * .047 + .017, y], [i * .047 + .017, .8]); } },
  plain() { }
};
// every club keeps its own design; clubs made later get one from their colours
const CLUB = { '#ff5a36': 'slant', '#2d6fd6': 'hoops', '#e83e8c': 'yoke', '#0fb5b0': 'pins', '#f5b700': 'band', '#1f9d55': 'zigzag', '#8a1538': 'panels' }, ANY = ['slant', 'hoops', 'pins', 'yoke', 'band', 'zigzag', 'panels'], KEEP = ['shards', 'diamonds', 'rise'], OLD = { pin: 'pins', fade: 'yoke', sash: 'band', hoop: 'hoops', side: 'plain', half: 'slant' };
const design = sp => { const K = sp.kit, p = K.pat && (OLD[K.pat] || K.pat); if (p && DESIGN[p]) return p; const h = hash(K.s + (K.d || '')); return sp.outfit === 'gk' ? KEEP[h % 3] : CLUB[String(K.s).toLowerCase()] || ANY[h % 7]; };
// a small invented badge: four outlines, two fields, the club's first letter
function badge(c, x, y, r, sp, d) {
  const h = hash(sp.club || 'H') % 4, L = (String(sp.club || 'H').trim()[0] || 'H').toUpperCase(), path = q => { c.beginPath(); if (h === 0) { c.moveTo(-q * .84, -q * .92); c.quadraticCurveTo(0, -q * 1.12, q * .84, -q * .92); c.lineTo(q * .84, q * .10); c.quadraticCurveTo(q * .74, q * .80, 0, q * 1.14); c.quadraticCurveTo(-q * .74, q * .80, -q * .84, q * .10); } else if (h === 1) c.arc(0, 0, q, 0, 7); else if (h === 2) { for (let i = 0; i < 6; i++) c.lineTo(Math.sin(i * Math.PI / 3) * q * 1.08, -Math.cos(i * Math.PI / 3) * q * 1.08); } else { c.moveTo(0, -q * 1.10); c.lineTo(q * .90, -q * .62); c.lineTo(q * .74, q * .52); c.lineTo(0, q * 1.12); c.lineTo(-q * .74, q * .52); c.lineTo(-q * .90, -q * .62); } c.closePath(); };
  c.save(); c.translate(x, y); path(r); c.fillStyle = '#f4f2ec'; c.fill(); path(r * .88); c.fillStyle = d; c.fill(); c.save(); c.clip(); c.fillStyle = mixc(d, '#000000', .45); c.fillRect(0, -r * 1.2, r * 1.2, r * 2.4); c.fillStyle = 'rgba(244,242,236,.92)'; c.fillRect(-r, r * .50, r * 2, r * .07); c.restore(); path(r * .80); c.lineWidth = r * .045; c.strokeStyle = 'rgba(244,242,236,.55)'; c.stroke();
  c.font = `800 ${r * 1.22}px ${F}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#f7f5ef'; c.fillText(L, 0, -r * .10); for (let i = -1; i <= 1; i++) { c.beginPath(); c.arc(i * r * .24, r * .74, r * .062, 0, 7); c.fill(); } c.restore();
}
export function kitCanvas(sp, m) {
  const K = sp.kit, of = sp.outfit, key = ['k', of, sp.male ? 'm' : 'f', K.s, K.d, K.sh, K.so, K.pat || '', sp.accent || ''].join('|'); if (C.has(key)) return C.get(key);
  const cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d'), R = m.reg, P = of === 'kit' ? m.kit : m.long, W = sewn(m, of), r = (n, f) => { const [x, y, w, h] = R[n]; c.save(); c.beginPath(); c.rect(x - 4, y - 4, w + 8, h + 8); c.clip(); f(x, y, w, h); c.restore(); };
  const s = K.s, d = K.d || mixc(s, '#000000', .35), sh = K.sh, so = K.so, acc = sp.accent || d, name = of === 'track' ? 'plain' : design(sp), low = lum(s) < .02, tone = { dark: mixc(s, low ? '#ffffff' : d, low ? .035 : .52), deep: low ? mixc(s, '#ffffff', .07) : mixc(d, '#000000', .10), lite: mixc(s, '#ffffff', low ? .10 : .26) }, sy = m.head[7][1]; { const k = col(tone.deep).convertLinearToSRGB(); tone.zero = `rgba(${k.r * 255 | 0},${k.g * 255 | 0},${k.b * 255 | 0},0)`; }
  const trim = Math.abs(lum(d) - lum(s)) < .012 ? mixc(d, '#ffffff', .4) : d, edge = lum(s) > .45 ? mixc(d, '#000000', .25) : '#f3f1ea', plain = K.pat === 'side'; c.fillStyle = s; c.fillRect(0, 0, S, S);
  for (const n of ['front', 'back']) r(n, (x, y, w, h) => {
    const p = P[n], k = p.k * S, cx = p.cx * S, top = rowOf(p, sy + .045), q = n === 'back' ? -1 : 1; c.fillStyle = s; c.fillRect(x - 4, y - 4, w + 8, h + 8);
    c.save(); c.translate(cx, top); c.scale(k, k); DESIGN[name](c, tone, q); c.restore();
    // side panels: they follow the side seams, narrower at the waist, with a thin piping
    const sm = inside(W.seam, R[n]); let ya = 0, wd = 0; for (const e of sm) if (e[1] < y + h * .6 && Math.abs(e[0] - cx) > wd) { wd = Math.abs(e[0] - cx); ya = e[1]; } const side = sm.filter(e => Math.min(e[1], e[3]) > ya - 2), arm = sm.filter(e => Math.max(e[1], e[3]) <= ya + 2 && Math.abs(e[0] - cx) > wd * .45);
    if (of === 'track') { c.fillStyle = mixc(s, '#000000', .30); const yy = rowOf(p, sy - .055); poly(c, [x - 4, y - 4], [x + w + 4, y - 4], [x + w + 4, yy - 34], [cx, yy + 10], [x - 4, yy - 34]); c.strokeStyle = acc; c.lineWidth = 5; c.beginPath(); c.moveTo(x - 4, yy - 31); c.lineTo(cx, yy + 13); c.lineTo(x + w + 4, yy - 31); c.stroke(); run(c, side, .055 * k * 2, mixc(s, '#000000', .30)); }
    else { run(c, side, .050 * k * 2, edge); run(c, side, .046 * k * 2, plain ? d : tone.deep); if (!plain) { c.globalAlpha = .5; run(c, side, .040 * k * 2, mixc(tone.deep, '#000000', .16)); c.globalAlpha = 1; } }
    void arm; const op = inside(W.open, R[n]), hem = op.filter(e => e[1] > y + h * .5), neck = op.filter(e => e[1] < y + h * .5);
    run(c, hem, .0105 * k * 2, of === 'track' ? mixc(s, '#000000', .35) : tone.deep);
    // crew neck: ribbed, a shade deeper, a fine light line where it meets the shirt
    if (of === 'track') run(c, neck, .024 * k * 2, mixc(s, '#000000', .30)); else { run(c, neck, .0290 * k * 2, edge); run(c, neck, .0252 * k * 2, trim); }
  });
  r('sleeve', (x, y, w, h) => {
    const vm = h * .965 / P.sleeve.len, cuff = [[x - 4, y + h * .965, x + w + 4, y + h * .965]]; c.fillStyle = s; c.fillRect(x - 4, y - 4, w + 8, h + 8);
    if (of === 'track') { c.fillStyle = acc; for (const u of [.24, .76]) c.fillRect(x + w * u - 6, y, 12, h); run(c, cuff, .034 * vm * 2, mixc(s, '#000000', .32)); return; }
    // the design runs on over the arm; the picture is stretched along the arm, so it is drawn in the same measures as the shirt
    c.save(); c.translate(x + w / 2, y + 6); c.scale(w / .40, vm); if (name === 'slant') { c.fillStyle = tone.dark; c.fillRect(-.21, -.02, .42, .8); } else if (name === 'yoke') { c.fillStyle = tone.deep; c.fillRect(-.21, -.02, .42, .8); } else if (name === 'panels' || name === 'pins') DESIGN.pins(c, tone); else if (name === 'band') { } else DESIGN[name](c, tone, 1); c.restore();
    if (of === 'gk') { c.fillStyle = tone.deep; c.globalAlpha = .9; c.beginPath(); c.moveTo(x - 4, y + h * .50); c.lineTo(x + w * .16, y + h * .53); c.lineTo(x + w * .16, y + h * .70); c.lineTo(x - 4, y + h * .74); c.fill(); c.beginPath(); c.moveTo(x + w + 4, y + h * .50); c.lineTo(x + w * .84, y + h * .53); c.lineTo(x + w * .84, y + h * .70); c.lineTo(x + w + 4, y + h * .74); c.fill(); c.globalAlpha = 1; run(c, cuff, .034 * vm * 2, trim); return; }
    run(c, cuff, .0235 * vm * 2, edge); run(c, cuff, .0195 * vm * 2, trim);
  });
  r('collar', (x, y, w, h) => { c.fillStyle = of === 'track' ? mixc(s, '#000000', .30) : trim; c.fillRect(x - 4, y - 4, w + 8, h + 8); });
  // shorts: a panel down the outside that widens towards the hem, a thin line beside it, a narrow trim round the leg
  const st = of === 'track' ? acc : Math.abs(lum(sh) - lum(s)) > .05 ? s : mixc(sh, '#ffffff', .35), dk = lum(sh) < .06;
  for (const n of ['shL', 'shR']) r(n, (x, y, w, h) => {
    const cx = x + w / 2, hem = inside(W.open, R[n], e => e[1] > y + h * .5); c.fillStyle = sh; c.fillRect(x - 4, y - 4, w + 8, h + 8);
    if (of === 'track') { c.fillStyle = st; c.fillRect(cx - 5, y, 10, h); return; }
    c.fillStyle = st; poly(c, [cx - 9, y], [cx + 9, y], [cx + 21, y + h], [cx - 21, y + h]); c.fillStyle = dk ? mixc(st, '#000000', .30) : mixc(st, '#000000', .18); poly(c, [cx - 4, y], [cx + 4, y], [cx + 11, y + h], [cx - 11, y + h]); c.strokeStyle = edge; c.lineWidth = 1.6; c.globalAlpha = dk ? .55 : .8; c.beginPath(); c.moveTo(cx - 12, y); c.lineTo(cx - 25, y + h); c.moveTo(cx + 12, y); c.lineTo(cx + 25, y + h); c.stroke(); c.globalAlpha = 1; run(c, hem, 9, st);
  });
  // socks: folded top in the second colour with two rings, a fine ring above the ankle, a paler foot under the laces
  r('sock', (x, y, w, h) => { const t = lum(so) > .35 ? mixc(d, '#000000', .1) : lum(so) < .03 ? acc : '#f3f1ea', top = inside(W.open, R.sock, e => e[1] < y + h * .4), y0 = top.length ? top.reduce((a, e) => a + e[1], 0) / top.length : y; c.fillStyle = so; c.fillRect(x - 4, y - 4, w + 8, h + 8); if (of === 'track') return; c.fillStyle = mixc(so, '#000000', .16); c.fillRect(x - 4, y - 4, w + 8, y0 - y + 31); c.fillStyle = t; c.fillRect(x - 4, y0 + 8, w + 8, 5.5); c.fillRect(x - 4, y0 + 17, w + 8, 5.5); c.fillStyle = mixc(so, '#000000', .20); c.fillRect(x - 4, y + h * .70, w + 8, 3); c.fillRect(x - 4, y + h * .725, w + 8, 1.6); });
  boot(c, r, W, R); if (of === 'gk') glove(c, r, W, R, s, d);
  if (of === 'track') r('front', () => { const f = P.front, k = f.k * S, cx = f.cx * S; c.strokeStyle = mixc(s, '#000000', .45); c.lineWidth = 4; c.beginPath(); c.moveTo(cx, R.front[1]); c.lineTo(cx, R.front[1] + R.front[3]); c.stroke(); c.strokeStyle = mixc(s, '#ffffff', .45); c.lineWidth = 1.4; c.setLineDash([2.4, 2.2]); c.stroke(); c.setLineDash([]); c.fillStyle = 'rgba(0,0,0,.30)'; for (const q of [-1, 1]) { c.save(); c.translate(cx + q * .115 * k, rowOf(f, sy - .40)); c.rotate(q * .22); c.fillRect(-1.6, -.055 * k, 3.2, .11 * k); c.restore(); } c.fillStyle = '#f3f1ea'; c.font = `800 ${.036 * k}px ${F}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(sp.badge || 'HYPO', cx + .085 * k, rowOf(f, sy - .115)); });
  return tex(cv, key);
}
// boots are stored as masks, so that every player can have his own colours: red = light and shade, green = second colour, blue = sole, laces and lining
function boot(c, r, W, R) {
  r('boot', (x, y, w, h) => {
    const G = (v, g = 0, b = 0) => `rgb(${v},${g},${b})`; // v light, g second colour, b dark parts
    c.fillStyle = G(236); c.fillRect(x - 4, y - 4, w + 8, h + 8);
    [0, .49].forEach((o, i) => {
      const u = a => x + (o + .02 + a * .47) * w, v = b => y + (1 - .26 - .72 * b) * h, T = (p, f) => { c.fillStyle = f; c.beginPath(); p.forEach((q, j) => j ? q.length > 2 ? c.quadraticCurveTo(u(q[0]), v(q[1]), u(q[2]), v(q[3])) : c.lineTo(u(q[0]), v(q[1])) : c.moveTo(u(q[0]), v(q[1]))); c.closePath(); c.fill(); };
      const g = c.createLinearGradient(0, v(.0), 0, v(.62)); g.addColorStop(0, G(196)); g.addColorStop(.35, G(236)); g.addColorStop(1, G(246)); c.fillStyle = g; c.fillRect(u(-.04), v(1.02), w * .49, h * .76);
      // heel counter and a wing of the second colour sweeping up from the toe
      T([[-.06, .02], [-.06, 1.0], [.03, 1.0], [.10, .55, .25, .30], [.33, .15, .40, .02]], G(232, 255));
      if (!i) { T([[.36, .10], [.52, .20, .66, .47], [.72, .42], [.60, .15, .44, .03]], G(236, 255)); T([[.50, .07], [.64, .16, .77, .38], [.81, .34], [.72, .12, .57, .03]], G(236, 255)); } else T([[.40, .06], [.62, .18, .74, .42], [.79, .37], [.70, .10, .50, .02]], G(236, 255));
      c.fillStyle = 'rgba(0,0,0,.16)'; for (let k = 0; k < 6; k++) for (let j = 0; j < 4; j++) c.fillRect(u(.80 + k * .022), v(.30 - j * .055 - k * .012), 1.6, 1.6); // small grip pattern at the toe
      // tongue, laces and the lining at the ankle
      T([[.40, .98], [.47, .98], [.86, .42], [.79, .40], [.52, .66]], G(120, 0, 200)); c.strokeStyle = G(255, 255, 0); c.lineWidth = 2.6; for (let k = 0; k < 6; k++) { const a = .50 + k * .058, b = .83 - k * .085; c.beginPath(); c.moveTo(u(a - .085), v(b - .085)); c.lineTo(u(a + .02), v(b + .045)); c.stroke(); }
      // sole plate with the tops of the studs
      T([[-.06, .115], [.30, .075], [.55, .105, .80, .115], [1.06, .16], [1.06, -.08], [-.06, -.08]], G(255, 0, 255)); c.fillStyle = G(200, 60, 255); for (const a of [.06, .17, .58, .70, .82]) c.fillRect(u(a), v(.050), w * .026, h * .05);
    });
    run(c, inside(W.open, R.boot), 9, 'rgb(90,0,255)');
    // underneath: the plate, two colours, with round studs
    const Y = a => y + (.755 + .245 * a) * h; c.fillStyle = G(255, 0, 255); c.fillRect(x - 4, Y(0), w + 8, h * .3); c.fillStyle = G(230, 255, 0); c.beginPath(); c.moveTo(x + w * .30, Y(.42)); c.quadraticCurveTo(x + w * .5, Y(.20), x + w * .74, Y(.44)); c.quadraticCurveTo(x + w * .5, Y(.70), x + w * .30, Y(.42)); c.fill(); for (const [a, b] of [[.10, .34], [.10, .70], [.20, .30], [.20, .74], [.58, .26], [.58, .78], [.70, .22], [.70, .80], [.82, .32], [.82, .72], [.92, .52]]) { c.fillStyle = G(150, 0, 255); c.beginPath(); c.arc(x + a * w, Y(b), 5.6, 0, 7); c.fill(); c.fillStyle = G(255, 120, 120); c.beginPath(); c.arc(x + a * w - .8, Y(b) - .8, 3.4, 0, 7); c.fill(); }
  });
}
// keeper's gloves: pale latex palm on the left half, the padded back on the right half with finger spines, knuckle panel and strap
function glove(c, r, W, R, s, d) {
  r('glove', (x, y, w, h) => {
    const X = a => x + a * w, Y = b => y + b * h, dark = lum(d) > .5 ? '#23262d' : mixc(d, '#000000', .25), pale = '#dedbd3'; c.fillStyle = pale; c.fillRect(x - 4, y - 4, w + 8, h + 8);
    // palm: grippy latex in two tones, cut lines round thumb and heel of the hand, seams across the fingers
    c.fillStyle = '#c9c6bd'; c.fillRect(X(0) - 4, y - 4, w * .5 + 4, h + 8); c.fillStyle = mixc(s, '#c9c6bd', .55); c.beginPath(); c.moveTo(X(.30), Y(.44)); c.quadraticCurveTo(X(.20), Y(.56), X(.21), Y(.80)); c.lineTo(X(.50), Y(.80)); c.lineTo(X(.50), Y(.30)); c.fill(); c.strokeStyle = 'rgba(30,32,38,.55)'; c.lineWidth = 1.8; c.beginPath(); c.moveTo(X(.30), Y(.44)); c.quadraticCurveTo(X(.20), Y(.56), X(.21), Y(.80)); c.moveTo(X(.07), Y(.60)); c.quadraticCurveTo(X(.16), Y(.62), X(.28), Y(.50)); for (let i = 0; i < 4; i++) for (const q of [.24, .36]) { c.moveTo(X(.035 + i * .078), Y(q + (i ? 0 : .08))); c.lineTo(X(.095 + i * .078), Y(q + (i ? 0 : .08))); } c.stroke();
    c.fillStyle = dark; c.beginPath(); c.moveTo(X(.52), Y(.50)); c.quadraticCurveTo(X(.68), Y(.42), X(.86), Y(.50)); c.lineTo(X(.86), Y(.72)); c.quadraticCurveTo(X(.70), Y(.66), X(.55), Y(.74)); c.fill(); c.fillStyle = s; for (let i = 0; i < 4; i++) { const a = .541 + i * .078; c.fillRect(X(a), Y(i ? .09 : .20), w * .034, h * (i ? .34 : .26)); c.fillRect(X(a + .004), Y(.53 + Math.abs(i - 1.5) * .012), w * .026, h * .11); }
    c.save(); c.translate(X(.915), Y(.52)); c.rotate(.55); c.fillStyle = s; c.fillRect(-w * .016, -h * .09, w * .032, h * .20); c.restore(); for (const o of [0, .5]) { c.fillStyle = dark; c.fillRect(X(o), Y(.80), w * .5, h * .125); c.fillStyle = s; c.fillRect(X(o), Y(.845), w * .5, h * .022); } run(c, inside(W.open, R.glove), 8, dark);
  });
}
// ---- prints on one sheet: name and number for the back, the number again (leg), badge, club word. ZONE: where each one is (x, y, w, h of 0..1, y down)
const PW = 400, PH = 432, zone = (x, y, w, h) => [x / PW, y / PH, w / PW, h / PH]; export const ZONE = { back: zone(0, 0, 288, 360), leg: zone(292, 120, 104, 130), badge: zone(288, 0, 112, 112), word: zone(0, 364, 320, 68), cap: zone(292, 256, 104, 100) };
export function numberCanvas(sp) {
  if (sp.outfit === 'track' || sp.outfit === 'suit' || !sp.num && !sp.label && !sp.club) return blank(); const key = ['n', sp.num, sp.label, sp.club, sp.plain ? 1 : 0, sp.cap ? 1 : 0, sp.kit.s, sp.kit.d, sp.kit.sh].join('|'); if (C.has(key)) return C.get(key);
  const cv = document.createElement('canvas'); cv.width = PW; cv.height = PH; const c = cv.getContext('2d'), K = sp.kit, base = mixc(K.s, K.d || K.s, .3), k = ink(base), e = k === '#ffffff' ? mixc(K.d || K.s, '#000000', .45) : '#f6f4ee', ks = ink(K.sh); c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.lineJoin = 'round';
  // the drawn height of the letters is measured, so every font fills its box in the same way
  const T = (t, x, y, w, h, fill, line, lw) => { c.save(); c.font = `800 200px ${F}`; const q = c.measureText(t), up = q.actualBoundingBoxAscent || 140, dn = q.actualBoundingBoxDescent || 0, z = h / (up + dn), sx = Math.min(z * 1.10, w / (q.width || 1)); c.translate(x, y); c.scale(sx, z); c.translate(0, (up - dn) / 2); if (line) { c.strokeStyle = line; c.lineWidth = lw * 2 / z; c.strokeText(t, 0, 0); } c.fillStyle = fill; c.fillText(t, 0, 0); c.restore(); };
  if (sp.label) T(String(sp.label).toUpperCase(), 144, 27, 268, 38, k, null, 0); if (sp.num) { T(String(sp.num), 144, 205, 250, 262, k, e, 5.5); T(String(sp.num), 344, 185, 92, 112, ks, null, 0); }
  if (sp.cap) T('C', 344, 306, 80, 74, '#14161b', null, 0); if (sp.club) { badge(c, 344, 55, 47, sp, mixc(K.d || K.s, '#000000', lum(K.d || K.s) > .3 ? .45 : .12)); if (!sp.plain) T('HYPO FC', 160, 398, 306, 56, k, null, 0); } return tex(cv, key);
}
let B0; const blank = () => { if (B0) return B0; const cv = document.createElement('canvas'); cv.width = cv.height = 4; return B0 = new THREE.CanvasTexture(cv); };
