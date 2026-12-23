// The goal net as real cloth: knots on strings, hung from bar, posts and pegs. A hit is worked out once when the scene is built,
// so slow motion and replays can run through it forwards and backwards.
import * as THREE from 'three';
import { clamp } from './math.js';
const NW = 28, NH = 10, ND = 7, WD = 3.72, HT = 2.47, DP = 2.05, H = 1 / 120, FPS = 40; // strings across, up, deep
export class Net {
  // d: +1 / -1 which way the net hangs behind the line (group origin is the middle of the goal line)
  constructor(d, mat) {
    this.d = d; const id = new Map(), X = [], pin = [], knot = (x, y, z, p) => { const k = [x, y, z].map(v => Math.round(v * 500)).join(); if (id.has(k)) { const i = id.get(k); if (p) pin[i] = 1; return i; } id.set(k, X.length); X.push([x, y, z]); pin.push(p ? 1 : 0); return X.length - 1; }, L = [], P = [], U = [], M = [], I = [];
    const sheet = (nu, nv, at, uv, pn) => { const g = []; for (let v = 0; v <= nv; v++) for (let u = 0; u <= nu; u++) { const p = at(u / nu, v / nv), k = knot(p[0], p[1], p[2], pn(u, v)); g.push(k); M.push(k); P.push(...p); U.push(...uv(u / nu, v / nv)); } const b = P.length / 3 - (nu + 1) * (nv + 1), q = (u, v) => v * (nu + 1) + u; for (let v = 0; v <= nv; v++) for (let u = 0; u <= nu; u++) { if (u < nu) L.push([g[q(u, v)], g[q(u + 1, v)]]); if (v < nv) L.push([g[q(u, v)], g[q(u, v + 1)]]); if (u < nu && v < nv) I.push(b + q(u, v), b + q(u + 1, v), b + q(u, v + 1), b + q(u + 1, v), b + q(u + 1, v + 1), b + q(u, v + 1)); } };
    sheet(NW, NH, (u, v) => [DP, v * HT, (u * 2 - 1) * WD], (u, v) => [u * WD * 2 / .24, v * HT / .24], (u, v) => v === 0 || u === 0 || u === NW);
    sheet(NW, ND, (u, v) => [v * DP, HT, (u * 2 - 1) * WD], (u, v) => [u * WD * 2 / .24, v * DP / .24], (u, v) => v === 0);
    for (const s of [-1, 1]) sheet(ND, NH, (u, v) => [u * DP, v * HT, s * WD], (u, v) => [u * DP / .24, v * HT / .24], (u, v) => v === 0 || u === 0 || u === ND);
    const n = this.n = X.length; this.X0 = new Float32Array(X.flat()); this.pin = pin; const seen = new Set(); this.L = L.filter(([a, b]) => { const k = a < b ? a + '_' + b : b + '_' + a; if (seen.has(k)) return false; seen.add(k); return true; }); this.R = new Float32Array(this.L.map(([a, b]) => Math.hypot(X[a][0] - X[b][0], X[a][1] - X[b][1], X[a][2] - X[b][2]) * 1.035)); this.LI = new Uint16Array(this.L.flat()); this.map = M;
    const g = this.g = new THREE.BufferGeometry(); this.pa = new THREE.BufferAttribute(new Float32Array(P), 3); this.pa.setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', this.pa); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); const N = new Float32Array(P.length); for (let i = 0; i < N.length; i += 3) N[i + 1] = 1; g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setIndex(I); this.mesh = new THREE.Mesh(g, mat); this.mesh.renderOrder = 3; this.mesh.frustumCulled = false;
    // hang it up: gravity and slack find the resting shape
    const x = this.X0.slice(), p = x.slice(); for (let i = 0; i < 200; i++) this.step(x, p, .96); this.rest = x; this.cur = null; this.show(this.rest);
  }
  step(x, p, damp, ball) {
    const { pin, n, LI, R } = this, g = -9.81 * H * H; for (let i = 0; i < n; i++) { if (pin[i]) continue; const o = i * 3; for (let c = 0; c < 3; c++) { const v = (x[o + c] - p[o + c]) * damp; p[o + c] = x[o + c]; x[o + c] += v + (c === 1 ? g : 0); } if (x[o + 1] < .02) x[o + 1] = .02; }
    for (let k = 0; k < 4; k++) {
      if (ball) { const [bx, by, bz] = ball; for (let i = 0; i < n; i++) { if (pin[i]) continue; const o = i * 3, dy = x[o + 1] - by, dz = x[o + 2] - bz, r2 = dy * dy + dz * dz; if (r2 < .16) { const lim = bx + .11 - r2 * 1.7; if (x[o] > bx - .5 && x[o] < lim) x[o] = lim; } } }
      for (let j = 0, m = R.length; j < m; j++) { const a = LI[j * 2], b = LI[j * 2 + 1], ao = a * 3, bo = b * 3, dx = x[bo] - x[ao], dy = x[bo + 1] - x[ao + 1], dz = x[bo + 2] - x[ao + 2], l = Math.sqrt(dx * dx + dy * dy + dz * dz); if (l <= R[j]) continue; const wa = pin[a] ? 0 : 1, wb = pin[b] ? 0 : 1; if (!(wa + wb)) continue; const f = (l - R[j]) / l / (wa + wb); if (wa) { x[ao] += dx * f; x[ao + 1] += dy * f; x[ao + 2] += dz * f; } if (wb) { x[bo] -= dx * f; x[bo + 1] -= dy * f; x[bo + 2] -= dz * f; } }
    }
  }
  // at(t): the ball in goal space (x outwards behind the line, y up, z along the line)
  hit(at, t0, T = 2.6) { const x = this.rest.slice(), p = x.slice(), F = [], every = Math.round(1 / H / FPS), N = Math.round(T / H); for (let i = 0; i <= N; i++) { if (i % every === 0) F.push(Float32Array.from(x)); const b = at(t0 + i * H); this.step(x, p, i * H < .6 ? .992 : .982, b && b[0] > .3 && b[0] < 4 && Math.abs(b[2]) < 4 ? b : null); } return { t0, F }; }
  // which: result of hit(), t: story time
  pose(sim, t, wind) { if (!sim || t < sim.t0) { if (this.cur !== 0) { this.show(this.rest); this.cur = 0; } return; } const x = clamp((t - sim.t0) * FPS, 0, sim.F.length - 1), i = Math.min(sim.F.length - 2, Math.floor(x)); this.show(sim.F[i], sim.F[i + 1], x - i); this.cur = 1; }
  show(a, b, f = 0) { const A = this.pa.array, M = this.map, d = this.d; for (let i = 0; i < M.length; i++) { const o = M[i] * 3, q = i * 3; if (b) { A[q] = (a[o] + (b[o] - a[o]) * f) * d; A[q + 1] = a[o + 1] + (b[o + 1] - a[o + 1]) * f; A[q + 2] = a[o + 2] + (b[o + 2] - a[o + 2]) * f; } else { A[q] = a[o] * d; A[q + 1] = a[o + 1]; A[q + 2] = a[o + 2]; } } this.pa.needsUpdate = true; }
}
