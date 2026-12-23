// The pitch is grown here: thousands of cut blades of ryegrass are laid over each other in one small tile (a height field), then its
// light and shade are measured. A second tile holds soft noise in several sizes, so the grass shader never has to compute any.
import * as THREE from 'three';
import { rng, clamp } from './math.js';
// r,g: surface direction; b: brightness of the blade; a: how open the spot is to the sky
export function turfTile(n = 512, seed = 5) {
  const r = rng(seed), N = n * n, Z = new Float32Array(N), L = new Uint8Array(N), X = new Int8Array(N), Y = new Int8Array(N), m = n - 1, S = n / 512, gs = () => (r() + r() + r() - 1.5) * .82;
  for (let i = 0; i < N; i++) L[i] = 26;
  for (let q = 0; q < 23000; q++) {
    let x = r() * n, y = r() * n, z = 0; const a = r() < .14 ? r() * 6.283 : gs() * .95, len = (23 + 17 * r()) * S, half = (1.05 + .75 * r()) * S, e0 = 1.22 + gs() * .16, e1 = .30 + .55 * r(), bend = gs() * .012 / S, cut = (24 + 5 * r()) * S, st = .8, dry = r() < .045, base = dry ? 205 + 40 * r() : 104 + 92 * r(); let an = a;
    for (let l = 0; l < len; l += st) {
      const s = l / len, el = e0 + (e1 - e0) * s, ca = Math.cos(an), sa = Math.sin(an), ce = Math.cos(el), se = Math.sin(el); x += ca * ce * st; y += sa * ce * st; z += se * st; an += bend; if (z > cut) break; const w = half * Math.min(1, (1.08 - s) * 2.6), b = base * (.50 + .62 * s);
      for (let t = -w; t <= w; t += .72) { const i = ((y + ca * t) & m) * n + ((x - sa * t) & m), zz = z - Math.abs(t) * .22; if (zz <= Z[i]) continue; const f = t / w * .42; Z[i] = zz; X[i] = clamp((-se * ca - sa * f) * 127, -127, 127); Y[i] = clamp((-se * sa + ca * f) * 127, -127, 127); L[i] = Math.min(255, b * (1 - .16 * (Math.abs(t) < .5 ? 1 : 0))); }
    }
  }
  const D = new Uint8Array(N * 4), K = []; for (let k = 0; k < 8; k++) for (const d of [2.2, 5, 11]) { const an = k * .7854 + d; K.push([Math.round(Math.cos(an) * d * S), Math.round(Math.sin(an) * d * S), d * S]); }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x, z = Z[i]; let o = 0; for (const [a, b, d] of K) { const h = (Z[((y + b) & m) * n + ((x + a) & m)] - z) / d; if (h > .12) o += Math.min(1.1, h - .12); } const j = i * 4; D[j] = 127 + X[i]; D[j + 1] = 127 + Y[i]; D[j + 2] = L[i]; D[j + 3] = 255 * Math.exp(-o * .155); }
  return D;
}
// tileable soft noise: r: patches, g: another set of patches, b: fine grain, a: long streaks along the mower's way
export function noiseTile(n = 256, seed = 9) {
  const D = new Uint8Array(n * n * 4), F = new Float32Array(n * n), r = rng(seed);
  const add = (fx, fy, amp) => { const G = new Float32Array(fx * fy); for (let i = 0; i < G.length; i++) G[i] = r(); for (let y = 0; y < n; y++) { const v = y / n * fy, j = v | 0, b = v - j, tb = b * b * (3 - 2 * b); for (let x = 0; x < n; x++) { const u = x / n * fx, i = u | 0, a = u - i, ta = a * a * (3 - 2 * a), p = G[j * fx + i], q = G[j * fx + (i + 1) % fx], s = G[(j + 1) % fy * fx + i], t = G[(j + 1) % fy * fx + (i + 1) % fx]; F[y * n + x] += amp * (p + (q - p) * ta + (s - p) * tb + (p - q - s + t) * ta * tb); } } };
  const put = c => { let lo = 1e9, hi = -1e9; for (const v of F) { if (v < lo) lo = v; if (v > hi) hi = v; } for (let i = 0; i < n * n; i++) D[i * 4 + c] = 255 * (F[i] - lo) / (hi - lo); F.fill(0); };
  add(4, 4, 1); add(9, 9, .6); add(21, 21, .35); add(47, 47, .2); put(0); add(5, 5, 1); add(11, 11, .55); add(27, 27, .3); add(64, 64, .2); put(1); add(64, 64, .8); add(128, 128, 1); add(32, 32, .4); put(2); add(3, 64, 1); add(6, 128, .7); add(11, 32, .4); put(3); return D;
}
export function tex(D, n, aniso = 8) { const t = new THREE.DataTexture(D, n, n, THREE.RGBAFormat, THREE.UnsignedByteType); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true; return t; }
