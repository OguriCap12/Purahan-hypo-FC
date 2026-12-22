// Club kits, tracksuits, names and numbers are painted here at run time from each club's own colours.
import * as THREE from 'three';
import { hash } from './math.js';
const C = new Map(), S = 1024;
const col = c => new THREE.Color(c), lum = c => { const k = col(c); return .3 * k.r + .59 * k.g + .11 * k.b; };
const mixc = (a, b, t) => '#' + col(a).lerp(col(b), t).getHexString(), ink = c => lum(c) > .22 ? '#14161b' : '#ffffff';
function tex(cv, key) { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; C.set(key, t); return t; }
export function clearPaint() { for (const t of C.values()) t.dispose(); C.clear(); }
const rowOf = (p, y) => { const r = p.rows; if (y <= r[0][0]) return r[0][1] * S; for (let i = 1; i < r.length; i++) if (y <= r[i][0]) { const t = (y - r[i - 1][0]) / (r[i][0] - r[i - 1][0] || 1); return (r[i - 1][1] + (r[i][1] - r[i - 1][1]) * t) * S; } return r[r.length - 1][1] * S; };
export function kitCanvas(sp, m) {
  const K = sp.kit, of = sp.outfit, key = ['k', of, sp.male ? 'm' : 'f', K.s, K.d, K.sh, K.so, K.pat || '', sp.club || '', sp.accent || ''].join('|'); if (C.has(key)) return C.get(key);
  const cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d'), R = m.reg, P = of === 'kit' ? m.kit : m.long, r = (n, f) => { const [x, y, w, h] = R[n]; c.save(); c.beginPath(); c.rect(x - 4, y - 4, w + 8, h + 8); c.clip(); f(x, y, w, h); c.restore(); };
  const s = K.s, d = K.d || mixc(s, '#000000', .35), pat = K.pat || ['pin', 'fade', 'sash', 'hoop', 'side', 'half'][hash(s + d) % 6], sh = K.sh, so = K.so, acc = sp.accent || d; c.fillStyle = s; c.fillRect(0, 0, S, S);
  const torso = (n, back) => r(n, (x, y, w, h) => {
    const p = P[n === 'front' ? 'front' : 'back'], k = p.k * S, cx = p.cx * S; c.fillStyle = s; c.fillRect(x - 4, y - 4, w + 8, h + 8);
    if (of === 'track') { const g = c.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, s); g.addColorStop(1, mixc(s, '#000000', .12)); c.fillStyle = g; c.fillRect(x - 4, y - 4, w + 8, h + 8); c.fillStyle = acc; const yy = rowOf(p, m.head[7][1] - .075); c.beginPath(); c.moveTo(x - 4, yy - 26); c.lineTo(cx, yy + 4); c.lineTo(x + w + 4, yy - 26); c.lineTo(x + w + 4, yy - 40); c.lineTo(cx, yy - 10); c.lineTo(x - 4, yy - 40); c.fill(); }
    else if (pat === 'pin') { c.fillStyle = d; for (let i = -7; i <= 7; i++) c.fillRect(cx + i * .055 * k - .0035 * k, y, .007 * k, h); }
    else if (pat === 'fade') { const g = c.createLinearGradient(0, y, 0, y + h); g.addColorStop(.1, s); g.addColorStop(1, d); c.fillStyle = g; c.fillRect(x - 4, y - 4, w + 8, h + 8); }
    else if (pat === 'sash') { c.fillStyle = d; c.beginPath(); const q = back ? -1 : 1; c.moveTo(cx - q * .30 * k, y); c.lineTo(cx - q * .16 * k, y); c.lineTo(cx + q * .30 * k, y + h); c.lineTo(cx + q * .16 * k, y + h); c.fill(); }
    else if (pat === 'hoop') { c.fillStyle = d; for (let i = 0; i < 12; i++) c.fillRect(x - 4, y + 20 + i * .09 * k, w + 8, .034 * k); }
    else if (pat === 'half') { const g = c.createLinearGradient(cx - .1 * k, 0, cx + .1 * k, 0); g.addColorStop(.5, s); g.addColorStop(.5, d); c.fillStyle = g; c.fillRect(x - 4, y - 4, w + 8, h + 8); }
    else { c.fillStyle = d; c.fillRect(x - 4, y, cx - .19 * k - x + 4, h); c.fillRect(cx + .19 * k, y, w, h); }
    // soft weave and side shading
    c.globalAlpha = .05; c.fillStyle = '#000'; for (let i = 0; i < h; i += 4) c.fillRect(x, y + i, w, 1); c.globalAlpha = 1;
    // hem
    const hy = P[n === 'front' ? 'front' : 'back'].rows[0][1] * S; c.fillStyle = of === 'track' ? mixc(s, '#000000', .3) : d; c.fillRect(x - 4, hy - .013 * k, w + 8, 20); });
  torso('front'); torso('back', true);
  r('sleeve', (x, y, w, h) => { c.fillStyle = pat === 'side' || pat === 'half' || pat === 'sash' ? d : s; if (of !== 'kit') c.fillStyle = s; c.fillRect(x - 4, y - 4, w + 8, h + 8); if (of === 'track') { c.fillStyle = acc; c.fillRect(x + w * .5 - 7, y, 14, h); } c.fillStyle = of === 'kit' ? ink(s) === '#ffffff' ? '#f4f4f4' : d : d; const cu = of === 'kit' ? .055 : .035; c.fillRect(x - 4, y + h * (1 - cu), w + 8, h * cu + 8); });
  r('collar', (x, y, w, h) => { c.fillStyle = of === 'track' ? mixc(s, '#000000', .25) : d; c.fillRect(x - 4, y - 4, w + 8, h + 8); c.fillStyle = 'rgba(255,255,255,.16)'; c.fillRect(x, y + h * .05, w, 4); });
  for (const n of ['shL', 'shR']) r(n, (x, y, w, h) => { c.fillStyle = sh; c.fillRect(x - 4, y - 4, w + 8, h + 8); const st = of === 'track' ? acc : lum(sh) > .5 || lum(sh) < .05 ? s : d; c.fillStyle = st; if (of === 'track') c.fillRect(x + w / 2 - 5, y, 10, h); else { c.fillRect(x + w / 2 - 9, y, 18, h); c.fillRect(x - 4, y + h - 9, w + 8, 5); } });
  r('sock', (x, y, w, h) => { c.fillStyle = so; c.fillRect(x - 4, y - 4, w + 8, h + 8); c.fillStyle = lum(so) > .35 ? d : '#ffffff'; c.fillRect(x - 4, y + 18, w + 8, 9); c.fillRect(x - 4, y + 33, w + 8, 5); });
  // boots: light upper (tinted per player), dark sole, laces and stitched panels
  r('boot', (x, y, w, h) => {
    c.fillStyle = '#ffffff'; c.fillRect(x - 4, y - 4, w + 8, h + 8); c.fillStyle = '#17181c'; c.fillRect(x - 4, y + h * .76, w + 8, h * .3); if (of === 'track') { c.fillStyle = '#e9e9ea'; c.fillRect(x - 4, y + h * .70, w + 8, h * .07); }
    for (const o of [0, .49]) { const u = a => x + (o + .02 + a * .47) * w, v = b => y + (1 - .26 - .72 * b) * h; c.strokeStyle = 'rgba(0,0,0,.22)'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(u(.02), v(.42)); c.quadraticCurveTo(u(.30), v(.30), u(.44), v(.05)); c.stroke(); c.beginPath(); c.moveTo(u(.72), v(.02)); c.quadraticCurveTo(u(.80), v(.30), u(.70), v(.52)); c.stroke();
      c.fillStyle = 'rgba(0,0,0,.72)'; c.beginPath(); c.moveTo(u(.30), v(.12)); c.lineTo(u(.40), v(.12)); c.lineTo(u(.62), v(.46)); c.lineTo(u(.56), v(.50)); c.fill(); c.beginPath(); c.moveTo(u(.20), v(.10)); c.lineTo(u(.26), v(.10)); c.lineTo(u(.46), v(.50)); c.lineTo(u(.40), v(.54)); c.fill();
      c.strokeStyle = 'rgba(30,30,34,.9)'; c.lineWidth = 2; for (let i = 0; i < 5; i++) { c.beginPath(); c.moveTo(u(.46 + i * .062), v(.80 - i * .072)); c.lineTo(u(.50 + i * .062), v(.70 - i * .072)); c.stroke(); } c.fillStyle = 'rgba(0,0,0,.10)'; c.fillRect(u(0), v(.06), w * .47, h * .05); } });
  r('glove', (x, y, w, h) => { c.fillStyle = '#f3f4f6'; c.fillRect(x - 4, y - 4, w + 8, h + 8); c.fillStyle = d; c.fillRect(x + w * .02, y + h * .84, w * .46, h * .14); c.fillRect(x + w * .52, y + h * .84, w * .46, h * .14); c.fillStyle = s; for (let i = 0; i < 4; i++) c.fillRect(x + w * (.10 + i * .085), y + h * .10, w * .035, h * .48); c.fillStyle = 'rgba(0,0,0,.10)'; for (let i = 0; i < 14; i++) c.fillRect(x + w * .52, y + h * (.05 + i * .055), w * .46, 1.5); });
  // chest: crest and shirt sponsor (our own name, no real brands)
  const f = P.front, k = f.k * S, cx = f.cx * S, sy = m.head[7][1], by = rowOf(f, sy - .115), ik = ink(pat === 'half' ? mixc(s, d, .5) : s);
  if (of !== 'track') { const bx = cx + .082 * k, q = .026 * k; c.fillStyle = d; c.strokeStyle = '#ffffff'; c.lineWidth = 2; c.beginPath(); c.moveTo(bx - q, by - q); c.lineTo(bx + q, by - q); c.lineTo(bx + q, by + q * .3); c.quadraticCurveTo(bx + q * .8, by + q * 1.1, bx, by + q * 1.5); c.quadraticCurveTo(bx - q * .8, by + q * 1.1, bx - q, by + q * .3); c.closePath(); c.fill(); c.stroke(); c.fillStyle = '#fff'; c.font = `900 ${q * 1.25}px system-ui,Roboto,Arial,sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText((sp.club || 'H').trim()[0], bx, by + q * .12);
    if (!sp.plain) { c.save(); c.translate(cx, rowOf(f, sy - .215)); c.scale(.92, 1); c.font = `900 ${.062 * k}px system-ui,Roboto,Arial,sans-serif`; c.fillStyle = ik; c.fillText('HYPO FC', 0, 0); c.restore(); } }
  else { c.strokeStyle = mixc(s, '#ffffff', .35); c.lineWidth = 2.4; c.beginPath(); c.moveTo(cx, R.front[1]); c.lineTo(cx, R.front[1] + R.front[3]); c.stroke(); c.fillStyle = '#ffffff'; c.font = `900 ${.03 * k}px system-ui,Roboto,Arial,sans-serif`; c.textAlign = 'center'; c.fillText(sp.badge || 'HYPO', cx + .085 * k, by); }
  return tex(cv, key);
}
export function numberCanvas(sp) { // back: name and number (also used small on the shorts)
  if (!sp.num && !sp.label) return blank(); const key = 'n|' + sp.num + '|' + sp.label + '|' + sp.kit.s + '|' + sp.kit.d; if (C.has(key)) return C.get(key);
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 320; const c = cv.getContext('2d'), k = ink(mixc(sp.kit.s, sp.kit.d || sp.kit.s, .3)), e = k === '#ffffff' ? 'rgba(0,0,0,.45)' : 'rgba(255,255,255,.55)'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
  const F = (z, t, x, y, w) => { c.save(); c.translate(x, y); c.font = `900 ${z}px system-ui,Roboto,"Arial Black",Arial,sans-serif`; const mw = c.measureText(t).width; c.scale(Math.min(.86, w / mw), 1); c.strokeStyle = e; c.lineWidth = z * .07; c.strokeText(t, 0, 0); c.fillStyle = k; c.fillText(t, 0, 0); c.restore(); };
  if (sp.label) F(46, String(sp.label).toUpperCase(), 128, 34, 236); if (sp.num) F(236, String(sp.num), 128, 196, 236); return tex(cv, key);
}
let B0; const blank = () => { if (B0) return B0; const cv = document.createElement('canvas'); cv.width = cv.height = 4; return B0 = new THREE.CanvasTexture(cv); };
