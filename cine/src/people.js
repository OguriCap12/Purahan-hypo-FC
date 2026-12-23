// Players, keepers, referees, managers: one skeleton, layered meshes, a different face for everyone.
import * as THREE from 'three';
import { charset, image } from './assets.js';
import { hash, rng, clamp, TAU } from './math.js';
import { kitCanvas, numberCanvas, fonts } from './paint.js';
import { skinMat, clothMat, hairMat, eyeMat, farMat } from './mats.js';
const SET = {};
export const EXPR = ['blink', 'squint', 'wide', 'browDn', 'browUp', 'sad', 'smile', 'open', 'frown', 'grit', 'pucker'];
export async function loadSet(k) { return SET[k] || (SET[k] = prepare(k).catch(e => { delete SET[k]; throw e; })); }
async function prepare(k) {
  const m = await charset(k), n = m.bones.length, S = { m, k, n, par: m.par, geo: {}, tex: {} };
  S.head = new Float32Array(m.head.flat()); S.bi = Object.fromEntries(m.bones.map((b, i) => [b, i]));
  // rest pose -> T-pose turns as quaternions, plus inverses
  S.T = new Float32Array(n * 4); const M = new THREE.Matrix4(), q = new THREE.Quaternion();
  for (let i = 0; i < n; i++) { const t = m.T[i]; M.set(t[0][0], t[0][1], t[0][2], 0, t[1][0], t[1][1], t[1][2], 0, t[2][0], t[2][1], t[2][2], 0, 0, 0, 0, 1); q.setFromRotationMatrix(M); q.toArray(S.T, i * 4); }
  // face points, their triangles and the shapes
  S.E = pos(m, 'E.p'); S.Ef = m.get('E.f'); S.nE = S.E.length / 3;
  S.id = {}; for (const [a, sc] of m.id) S.id[a] = [m.get(`id.${a}.i`), m.get(`id.${a}.d`), sc];
  S.ex = EXPR.map(a => { const e = m.ex.find(x => x[0] === a), d = new Float32Array(S.nE * 3), I = m.get(`ex.${a}.i`), D = m.get(`ex.${a}.d`); for (let i = 0; i < I.length; i++) for (let c = 0; c < 3; c++) d[I[i] * 3 + c] = D[i * 3 + c] * e[1]; return d; });
  seam(S); jaw(S); morphTexture(S); fingers(S); return S;
}
// where the skin of the head meets the skin of the neck: nobody's own face may move that line, and both sides share one shading
function seam(S) {
  const m = S.m, H = m.get('head.p'), he = m.get('head.e'), L = m.get('limb.p'), LN = m.get('limb.n'), li = m.get('limb.i'), r = m.limb[0], K = (a, i) => a[i * 3] + ',' + a[i * 3 + 1] + ',' + a[i * 3 + 2], M = new Map(), N0 = normals(S.E, S.Ef), on = [];
  for (let i = r[0]; i < r[0] + r[1]; i++) { const v = li[i], k = K(L, v); if (!M.has(k)) M.set(k, new Set()); M.get(k).add(v); }
  S.seamN = new Map(); const w = S.hold = new Float32Array(S.nE).fill(1);
  for (let i = 0; i < he.length; i++) { const q = M.get(K(H, i)); if (!q) continue; const e = he[i]; if (!S.seamN.has(e)) { let x = N0[e * 3] * 127, y = N0[e * 3 + 1] * 127, z = N0[e * 3 + 2] * 127; const v = [...q][0]; x += LN[v * 4]; y += LN[v * 4 + 1]; z += LN[v * 4 + 2]; const l = Math.hypot(x, y, z) || 1; S.seamN.set(e, [x / l, y / l, z / l]); on.push(e); } const n = S.seamN.get(e); for (const v of q) for (let c = 0; c < 3; c++) LN[v * 4 + c] = Math.round(n[c] * 127); }
  for (let i = 0; i < S.nE; i++) { let d = 9; for (const e of on) { const x = S.E[i * 3] - S.E[e * 3], y = S.E[i * 3 + 1] - S.E[e * 3 + 1], z = S.E[i * 3 + 2] - S.E[e * 3 + 2], q = x * x + y * y + z * z; if (q < d) d = q; } const k = clamp(Math.sqrt(d) / .032); w[i] = k * k * (3 - 2 * k); }
}
const pos = (m, k) => { const a = m.get(k), o = new Float32Array(a.length), q = m.qp, c = m.cy; for (let i = 0; i < a.length; i += 3) { o[i] = a[i] * q; o[i + 1] = a[i + 1] * q + c; o[i + 2] = a[i + 2] * q; } return o; };
function normals(P, F, o = new Float32Array(P.length)) {
  o.fill(0); for (let i = 0; i < F.length; i += 3) { const a = F[i] * 3, b = F[i + 1] * 3, c = F[i + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const k of [a, b, c]) { o[k] += x; o[k + 1] += y; o[k + 2] += z; } }
  for (let i = 0; i < o.length; i += 3) { const l = 1 / (Math.hypot(o[i], o[i + 1], o[i + 2]) || 1); o[i] *= l; o[i + 1] *= l; o[i + 2] *= l; } return o;
}
const upper = S => { if (S.lashI) return S.lashI; const P = pos(S.m, 'lash.p'), I = S.m.get('lash.i'), y = S.m.eye[0].c[1] - .0015, o = []; for (let i = 0; i < I.length; i += 3) if ((P[I[i] * 3 + 1] + P[I[i + 1] * 3 + 1] + P[I[i + 2] * 3 + 1]) / 3 > y) o.push(I[i], I[i + 1], I[i + 2]); return S.lashI = new Uint16Array(o); };
const BOUND = ['teeth', 'tongue', 'brow0', 'brow1', 'brow2', 'lash'];
const bound = (a, b, i, d, k) => { const w0 = b[i * 2] / 16000, w1 = b[i * 2 + 1] / 16000; return d[a[i * 3] * 3 + k] * w0 + d[a[i * 3 + 1] * 3 + k] * w1 + d[a[i * 3 + 2] * 3 + k] * (1 - w0 - w1); };
// teeth do not stretch with the lips: the upper row stays put, the lower row and the tongue swing with the jaw as one piece
function jaw(S) {
  const m = S.m, P = pos(m, 'teeth.p'), I = m.get('teeth.i'), a = m.get('teeth.a'), b = m.get('teeth.b'), n = a.length / 3, op = S.ex[EXPR.indexOf('open')], mp = new Map(), id = new Int32Array(n), par = []; for (let i = 0; i < n; i++) { const k = P[i * 3].toFixed(5) + P[i * 3 + 1].toFixed(5) + P[i * 3 + 2].toFixed(5); if (!mp.has(k)) { mp.set(k, par.length); par.push(par.length); } id[i] = mp.get(k); } const f = x => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; }; for (let i = 0; i < I.length; i += 3) { par[f(id[I[i]])] = f(id[I[i + 1]]); par[f(id[I[i + 1]])] = f(id[I[i + 2]]); }
  const C = new Map(), dy = new Float32Array(n), low = new Uint8Array(n); for (let i = 0; i < n; i++) { dy[i] = bound(a, b, i, op, 1); const r = f(id[i]); if (!C.has(r)) C.set(r, []); C.get(r).push(i); } let top = 0, bot = 0, nt = 0, nb = 0; const gum = []; for (const v of C.values()) { if (v.length > 60) { gum.push(v); continue; } const s = v.map(i => dy[i]).sort((x, y) => x - y), md = s[s.length >> 1], y = v.reduce((q, i) => q + P[i * 3 + 1], 0) / v.length; if (md < -.004) { for (const i of v) low[i] = 1; bot += y; nb++; } else { top += y; nt++; } } const mid = (top / (nt || 1) + bot / (nb || 1)) / 2; for (const v of gum) for (const i of v) low[i] = P[i * 3 + 1] < mid ? 1 : 0;
  // jaw swing measured from well-bound lower teeth: straight-line fit of the movement against depth
  const L = []; for (let i = 0; i < n; i++) if (low[i] && dy[i] < -.004) L.push(i); let sz = 0, szz = 0; for (const i of L) { sz += P[i * 3 + 2]; szz += P[i * 3 + 2] ** 2; } const N = L.length || 1, det = N * szz - sz * sz || 1, fit = [0, 1, 2].map(k => { let s0 = 0, s1 = 0; for (const i of L) { const v = bound(a, b, i, op, k); s0 += v; s1 += v * P[i * 3 + 2]; } const g = (N * s1 - sz * s0) / det; return [(s0 - g * sz) / N, g]; }); fit[0] = [0, 0]; fit[1] = fit[1].map(x => x * 1.2); S.jaw = { low, fit };
}
// where a tooth goes when somebody has another face: rows move as a whole
function setTeeth(S, D, P) { const a = S.m.get('teeth.a'), b = S.m.get('teeth.b'), q = S.jaw.low, u = [[0, 0, 0, 0], [0, 0, 0, 0]], n = q.length; for (let i = 0; i < n; i++) { const r = u[q[i]]; for (let k = 0; k < 3; k++) r[k] += bound(a, b, i, D, k); r[3]++; } for (let i = 0; i < n; i++) { const r = u[q[i]]; for (let k = 0; k < 3; k++) P[i * 3 + k] += r[k] / (r[3] || 1) - (k === 2 ? .0015 : k === 1 ? (q[i] ? .0030 : .0060) : 0); } return P; }
// every expression as a picture the graphics chip can read: offsets and normal changes for each face point
function morphTexture(S) {
  const m = S.m, parts = [['head', m.get('head.e'), null]]; for (const b of BOUND) parts.push([b, m.get(b + '.a'), m.get(b + '.b')]);
  S.mo = {}; let V = 0; for (const [n, a, b] of parts) { S.mo[n] = V; V += b ? a.length / 3 : a.length; } S.nV = V;
  const W = 1024, H = Math.ceil(V * EXPR.length * 2 / W), A = new Uint16Array(W * H * 4), h = THREE.DataUtils.toHalfFloat, N0 = normals(S.E, S.Ef), P = new Float32Array(S.E.length), N1 = new Float32Array(S.E.length); let o = 0;
  const TP = { teeth: pos(m, 'teeth.p'), tongue: pos(m, 'tongue.p') };
  for (const d of S.ex) {
    const wide = d === S.ex[EXPR.indexOf('open')]; for (let i = 0; i < P.length; i++) P[i] = S.E[i] + d[i]; normals(P, S.Ef, N1);
    for (const [n, a, b] of parts) { const c = b ? a.length / 3 : a.length; for (let i = 0; i < c; i++) { if (TP[n]) { const on = wide && (n === 'tongue' || S.jaw.low[i]), z = TP[n][i * 3 + 2]; for (let k = 0; k < 3; k++) A[o + k] = h(on ? (S.jaw.fit[k][0] + S.jaw.fit[k][1] * z) * 100 : 0); } else if (!b) { const e = a[i] * 3; for (let k = 0; k < 3; k++) { A[o + k] = h(d[e + k] * 100); A[o + 4 + k] = h(N1[e + k] - N0[e + k]); } } else { const w0 = b[i * 2] / 16000, w1 = b[i * 2 + 1] / 16000, w2 = 1 - w0 - w1; for (let k = 0; k < 3; k++) A[o + k] = h((d[a[i * 3] * 3 + k] * w0 + d[a[i * 3 + 1] * 3 + k] * w1 + d[a[i * 3 + 2] * 3 + k] * w2) * 100); } o += 8; } }
  }
  const t = new THREE.DataTexture(A, W, H, THREE.RGBAFormat, THREE.HalfFloatType); t.magFilter = t.minFilter = THREE.NearestFilter; t.needsUpdate = true; S.morph = t; S.morphN = V;
}
// how each finger joint bends, measured from the hand itself
function fingers(S) {
  const P = n => { const i = S.bi[n] * 3; return new THREE.Vector3(S.head[i], S.head[i + 1], S.head[i + 2]); }; S.fing = [];
  for (const s of ['l', 'r']) { const hand = P('hand_' + s), mid = P('middle_01_' + s), idx = P('index_01_' + s), pk = P('pinky_01_' + s), across = idx.clone().sub(pk).normalize(), len = mid.clone().sub(hand).normalize(), palm = new THREE.Vector3().crossVectors(across, len).multiplyScalar(s === 'l' ? -1 : 1).normalize();
    for (const f of ['thumb', 'index', 'middle', 'ring', 'pinky']) for (let k = 1; k <= 3; k++) { const b = `${f}_0${k}_${s}`, a = P(b), c = k < 3 ? P(`${f}_0${k + 1}_${s}`) : a.clone().add(a.clone().sub(P(`${f}_0${k - 1}_${s}`))), d = c.sub(a).normalize(); let ax = new THREE.Vector3().crossVectors(d, palm).normalize(); if (f === 'thumb') ax = new THREE.Vector3().crossVectors(d, palm.clone().multiplyScalar(.35).addScaledVector(across, -1)).normalize(); const sp = palm.clone(); S.fing.push({ b: S.bi[b], ax: ax.toArray(), sp: sp.toArray(), f: ['thumb', 'index', 'middle', 'ring', 'pinky'].indexOf(f), k, s: s === 'l' ? 0 : 1 }); }
    S['palm_' + s] = palm.toArray(); S['fdir_' + s] = len.toArray(); }
}
// ---- shared geometry pieces
export function geo(S, name) {
  if (S.geo[name]) return S.geo[name]; const m = S.m, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos(m, name + '.p'), 3)); addCommon(g, m, name); g.setIndex(new THREE.BufferAttribute(m.get(name + '.i'), 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.4); return S.geo[name] = g;
}
function addCommon(g, m, name) { const N = m.get(name + '.n'), c = N.length / 4, ao = new Uint8Array(c); for (let i = 0; i < c; i++) ao[i] = clamp(N[i * 4 + 3] / 127) * 255; g.setAttribute('normal', new THREE.BufferAttribute(N, 4, true)); g.setAttribute('ao', new THREE.BufferAttribute(ao, 1, true)); g.setAttribute('uv', new THREE.BufferAttribute(m.get(name + '.u'), 2, true)); g.setAttribute('skinIndex', new THREE.BufferAttribute(m.get(name + '.j'), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(m.get(name + '.w'), 4, true)); }
// the same for the bare leg, so the legs of the shorts are pushed by the thigh instead of trailing through it
function legShape(S, H, D) {
  if (S.legT) return S.legT; const NA = 24, NT = 10, T0 = .10, T1 = .40, A = new Float32Array(NA * NT), P = pos(S.m, 'limb.p'), kn = S.head[S.bi.calf_l * 3 + 1]; for (let i = 0; i < P.length; i += 3) { if (P[i + 1] > 1.05 || P[i + 1] < kn - .05) continue; const sg = P[i] > 0 ? 1 : -1, x = P[i] * sg - H[0], y = P[i + 1] - H[1], z = P[i + 2] - H[2], t = x * D[0] + y * D[1] + z * D[2], a = x - D[0] * t, b = y - D[1] * t, c = z - D[2] * t, d = Math.hypot(a, b, c), f = (t - T0) / (T1 - T0) * (NT - 1); if (d > .16) continue; const n = Math.round((Math.atan2(a, c) / (Math.PI * 2) + 1) * NA) % NA; for (const j of [Math.floor(f), Math.ceil(f)]) if (j >= 0 && j < NT) for (const e of [-1, 0, 1]) { const m = j * NA + ((n + e) % NA + NA) % NA; A[m] = Math.max(A[m], d - (e ? .001 : 0)); } }
  const O = new Uint16Array(NA * NT); for (let i = 0; i < O.length; i++) O[i] = THREE.DataUtils.toHalfFloat(A[i]); const t = new THREE.DataTexture(O, NA, NT, THREE.RedFormat, THREE.HalfFloatType); t.wrapS = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return S.legT = t;
}
// how far the shorts (or trousers) stand out from the thigh bone, all the way round: the shirt is kept outside this at run time
export function thighShape(S, of) {
  S.thigh = S.thigh || {}; if (S.thigh[of]) return S.thigh[of]; const NA = 24, NT = 10, T0 = -.05, T1 = .25, A = new Float32Array(NA * NT), r = S.m.reg, h = S.bi.thigh_l * 3, k = S.bi.calf_l * 3, H = [S.head[h], S.head[h + 1], S.head[h + 2]], D = [S.head[k] - H[0], S.head[k + 1] - H[1], S.head[k + 2] - H[2]], L = Math.hypot(...D); for (let i = 0; i < 3; i++) D[i] /= L;
  if (of !== 'suit') { const P = pos(S.m, of + '.p'), U = S.m.get(of + '.u'); for (let i = 0; i < P.length / 3; i++) { const u = U[i * 2] / 65535 * 1024, v = (1 - U[i * 2 + 1] / 65535) * 1024; for (const [q, sg] of [[r.shL, 1], [r.shR, -1]]) { if (u < q[0] || u > q[0] + q[2] || v < q[1] || v > q[1] + q[3]) continue; const x = P[i * 3] * sg - H[0], y = P[i * 3 + 1] - H[1], z = P[i * 3 + 2] - H[2], t = x * D[0] + y * D[1] + z * D[2], a = x - D[0] * t, b = y - D[1] * t, c = z - D[2] * t, d = Math.hypot(a, b, c), n = Math.round((Math.atan2(a, c) / (Math.PI * 2) + 1) * NA) % NA, j = Math.round((t - T0) / (T1 - T0) * (NT - 1)); if (j < 0 || j >= NT) continue; for (const e of [-1, 0, 1]) { const w = ((n + e) % NA + NA) % NA, m = j * NA + w; A[m] = Math.max(A[m], d - (e ? .002 : 0)); } } }
    for (let j = 0; j < NT; j++) for (let pass = 0; pass < NA; pass++) for (let n = 0; n < NA; n++) if (!A[j * NA + n]) { const a = A[j * NA + (n + 1) % NA], b = A[j * NA + (n + NA - 1) % NA]; if (a || b) A[j * NA + n] = a && b ? (a + b) / 2 : a || b; } }
  const O = new Uint16Array(NA * NT); for (let i = 0; i < O.length; i++) O[i] = THREE.DataUtils.toHalfFloat(A[i]); const t = new THREE.DataTexture(O, NA, NT, THREE.RedFormat, THREE.HalfFloatType); t.wrapS = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return S.thigh[of] = { t, H: new THREE.Vector3(...H), D: new THREE.Vector3(...D), leg: legShape(S, H, D) };
}
// ---- a person's own face
const MIX = { light: [.62, .22, .12], tan: [.45, .18, .32], dark: [.08, .06, .92] };
// what every woman's face shares before the personal part: bigger eyes, lifted brows, a finer nose, fuller lips, a softer jaw
const FEM = { 'es+': .42, 'eh+': .26, eup: .30, bru: .42, bra: .22, 'nw-': .50, 'nv-': .16, 'nd-': .20, 'nvol-': .35, npu: .20, 'ul+': .34, 'll+': .36, 'mw-': .10, 'cw-': .45, 'jaw-': .60, 'cp-': .14, 'cb+': .22, 'cv+': .16, oval: .30, inv: .20, 'es2': -.0 };
function identity(S, sp) {
  const fem = S.k === 'f', r = rng(hash(sp.name + '#face')), w = {}, k = fem ? .55 : 1, mx = MIX[sp.tone] || MIX.tan, j = mx.map(x => x * (.6 + r() * .8)), s = j[0] + j[1] + j[2]; w.caucasian = j[0] / s * 1.15; w.asian = j[1] / s * 1.1; w.african = j[2] / s * 1.1;
  const add = (n, x) => { w[n] = (w[n] || 0) + x; }, pick = (a, b, amp) => { const x = (r() * 2 - 1) * amp * k; if (x > 0) add(a, x); else if (b) add(b, -x); };
  const shapes = fem ? ['oval', 'round', 'inv', 'dia', 'oval', 'round', 'tri'] : ['oval', 'round', 'rect', 'square', 'tri', 'inv', 'dia']; add(shapes[r() * 7 | 0], r() * .42 * k); add(shapes[r() * 7 | 0], r() * .22 * k); if (fem) for (const n in FEM) add(n, FEM[n]);
  pick('fat+', 'fat-', .45); pick('narrow', null, .32); pick('longh', null, .22); add('age+', sp.age || (fem ? 0 : r() * .25));
  pick('nv+', 'nv-', .5); pick('nw+', 'nw-', .6); pick('nd+', 'nd-', .38); pick('hump+', 'conc', fem ? .25 : .45); pick('npu', 'npd', .28); pick('nvol+', 'nvol-', .35); pick('flare', null, .4);
  pick('mw+', 'mw-', .5); pick('ul+', 'ul-', .55); pick('ll+', 'll-', .5); pick('mu', 'md', .3); pick('es+', 'es-', .55); pick('ein', 'eout', .38); pick('eup', 'edn', .6); pick('eh+', 'eh-', .4); pick('bag', null, fem ? .1 : .5);
  pick('cb+', 'cb-', .5); pick('cv+', 'cv-', .4); pick('cw+', 'cw-', fem ? .3 : .5); pick('ch+', 'ch-', .22); pick('cp+', 'cp-', .5); pick('jaw+', 'jaw-', fem ? .3 : .45); pick('ft', null, .4); pick('wing', null, .35); pick('es2', null, .3); pick('bru', 'brd', .35); pick('bra', null, .45);
  const D = new Float32Array(S.nE * 3), eye = [[0, 0, 0], [0, 0, 0]];
  for (const n in w) { const t = S.id[n], a = w[n]; if (!t || !a) continue; const [I, X, sc] = t, f = a * sc; for (let i = 0; i < I.length; i++) { const e = I[i] * 3; D[e] += X[i * 3] * f; D[e + 1] += X[i * 3 + 1] * f; D[e + 2] += X[i * 3 + 2] * f; } for (let q = 0; q < 2; q++) { const v = S.m.eye[q].id[n]; if (v) for (let c = 0; c < 3; c++) eye[q][c] += v[c] * a; } }
  for (let i = 0; i < S.nE; i++) { const h = S.hold[i]; if (h < 1) { D[i * 3] *= h; D[i * 3 + 1] *= h; D[i * 3 + 2] *= h; } }
  return { D, eye };
}
// inside the mouth it gets dark quickly: shade by depth, the lower row and the tongue more than the upper row
function inMouth(S, p, low) { const N = p.N.slice(), n = N.length / 4; let z1 = -9; for (let i = 0; i < n; i++) z1 = Math.max(z1, p.P[i * 3 + 2]); for (let i = 0; i < n; i++) { const d = clamp((p.P[i * 3 + 2] - z1 + .030) / .028); N[i * 4 + 3] = 127 * d * d * (3 - 2 * d) * (low ? low[i] ? .80 : 1 : .60); } return N; }
const bindMove = (S, n, D, P) => { const a = S.m.get(n + '.a'), b = S.m.get(n + '.b'), c = a.length / 3; for (let i = 0; i < c; i++) { const w0 = b[i * 2] / 16000, w1 = b[i * 2 + 1] / 16000, w2 = 1 - w0 - w1; for (let k = 0; k < 3; k++) P[i * 3 + k] += D[a[i * 3] * 3 + k] * w0 + D[a[i * 3 + 1] * 3 + k] * w1 + D[a[i * 3 + 2] * 3 + k] * w2; } return P; };
const tex = (m, st) => st && m.htex && m.htex[st] || st; // several styles share one picture of strands
// glue several pieces into one mesh so a player costs few draw calls
function merge(list) {
  let nv = 0, ni = 0; for (const p of list) { nv += p.P.length / 3; ni += p.I.length; } const P = new Float32Array(nv * 3), N = new Int8Array(nv * 4), A = new Uint8Array(nv), U = new Uint16Array(nv * 2), J = new Uint8Array(nv * 4), W = new Uint8Array(nv * 4), M = new Float32Array(nv), I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni); let v = 0, q = 0;
  for (const p of list) { const c = p.P.length / 3; P.set(p.P, v * 3); N.set(p.N, v * 4); for (let i = 0; i < c; i++) { const tie = p.tie && !p.N[i * 4 + 3]; A[v + i] = tie ? 255 : clamp(p.N[i * 4 + 3] / 127) * 255; M[v + i] = tie ? -2 : p.mo == null ? -1 : p.mo + i; } U.set(p.U, v * 2); J.set(p.J, v * 4); W.set(p.W, v * 4); for (let i = 0; i < p.I.length; i++) I[q + i] = p.I[i] + v; v += c; q += p.I.length; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 4, true)); g.setAttribute('ao', new THREE.BufferAttribute(A, 1, true)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2, true)); g.setAttribute('skinIndex', new THREE.BufferAttribute(J, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(W, 4, true)); g.setAttribute('mi', new THREE.BufferAttribute(M, 1)); g.setIndex(new THREE.BufferAttribute(I, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.4); return g;
}
const piece = (S, n, P, I) => ({ P: P || pos(S.m, n + '.p'), N: S.m.get(n + '.n'), U: S.m.get(n + '.u'), J: S.m.get(n + '.j'), W: S.m.get(n + '.w'), I: I || S.m.get(n + '.i'), mo: S.mo[n] });
const DUMMY = Array.from({ length: 63 }, () => new THREE.Bone()), INV = DUMMY.map(() => new THREE.Matrix4());
class Bones extends THREE.Skeleton { constructor() { super(DUMMY, INV); } update() { if (this.boneTexture) this.boneTexture.needsUpdate = true; } pose() { } calculateInverses() { } }
const CASTER = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
// a suit covers the shoulders: only the neck itself stays
function neckOnly(S, I) { if (S.neckI) return S.neckI; const P = pos(S.m, 'limb.p'), y0 = S.head[13] - .012, o = []; for (let i = 0; i < I.length; i += 3) { let ok = true; for (let c = 0; c < 3; c++) { const v = I[i + c] * 3; if (P[v + 1] < y0 || Math.abs(P[v]) > .078) ok = false; } if (ok) o.push(I[i], I[i + 1], I[i + 2]); } return S.neckI = new Uint16Array(o); }
const browOf = sp => hash(sp.name) % 2 ? sp.male ? 'brow2' : 'brow1' : 'brow0'; // the third pair is too thin and pointed: it makes everyone look cross
// people further away: the light body with two small eyeballs, the light hair with brows; still three draws each
function farSkin(S, n) {
  const key = n + '+eyes'; if (S.geo[key]) return S.geo[key]; const m = S.m, E = eyeCaps(S), b = piece(S, n), nb = b.P.length / 3, g = merge([b, E]), ey = new Float32Array((nb + E.e.length / 3) * 3); ey.set(E.e, nb * 3); g.deleteAttribute('mi'); g.setAttribute('ey', new THREE.BufferAttribute(ey, 3)); return S.geo[key] = g;
}
function eyeCaps(S) {
  const m = S.m, ep = m.get('eye.p'); let R = 0; for (let i = 0; i < ep.length; i += 3) R = Math.max(R, Math.hypot(ep[i], ep[i + 1], ep[i + 2]) * 1e-6); const an = [0, .14, .34, .62, 1.3], P = [], N = [], e = [], J = [], I = [], NA = 9; R *= .985;
  for (let s = 0; s < 2; s++) { const c = m.eye[s].c, o = P.length / 3, b = S.bi[s ? 'eye_r' : 'eye_l']; for (let r = 0; r < an.length; r++) for (let a = 0; a < (r ? NA : 1); a++) { const q = a / NA * TAU, x = Math.sin(an[r]) * Math.cos(q), y = Math.sin(an[r]) * Math.sin(q), z = Math.cos(an[r]); P.push(c[0] + x * R, c[1] + y * R, c[2] + z * R); N.push(x * 127, y * 127, z * 127, 127); e.push(an[r] * Math.cos(q), an[r] * Math.sin(q), 1); J.push(b, 0, 0, 0); if (r) { const i = o + 1 + (r - 1) * NA + a, j = o + 1 + (r - 1) * NA + (a + 1) % NA; if (r === 1) I.push(o, i, j); else I.push(i - NA, i, j, i - NA, j, j - NA); } } }
  const n = P.length / 3, W = new Uint8Array(n * 4); for (let i = 0; i < n; i++) W[i * 4] = 255; return { P: new Float32Array(P), N: new Int8Array(N), U: new Uint16Array(n * 2), J: new Uint8Array(J), W, I: new Uint16Array(I), mo: null, e };
}
function farHair(S, st, br) { const key = 'fh_' + st + br; if (S.geo[key]) return S.geo[key]; const L = [piece(S, br)]; if (st) L.push({ ...piece(S, 'lh_' + st), mo: null, tie: true }); return S.geo[key] = merge(L); }
const LIMB = { kit: [0, 1, 2], gk: [0, 2], track: [0], suit: [0] };
// sp: {name,male,tone,skin,hair:{style,color},stub,outfit:'kit|gk|track|suit',club,kit:{s,d,sh,so},num,label,boot,iris,tall}
export class Person {
  constructor(S, sp) {
    this.S = S; this.sp = sp; this.group = new THREE.Group(); this.group.matrixAutoUpdate = false; this.sk = new Bones(); this.sk.boneMatrices = new Float32Array(63 * 16); this.near = null; this.far = null; this.ex = new Float32Array(EXPR.length); this.scale = (sp.tall || 1); this.show = 'near';
  }
  // shadows are cast by a lighter twin of the body: same outline, a fifth of the work
  proxy(of, st) { const S = this.S, G = this.near; for (const n of [{ kit: 'skK', gk: 'skG', track: 'skT', suit: 'skT' }[of], 'l_' + of, st && S.m.has('lh_' + st + '.p') ? 'lh_' + st : null]) if (n) { const o = this.mesh(geo(S, n), CASTER); o.receiveShadow = false; o.renderOrder = -5; G.add(o); } }
  mesh(g, m, shadow = true) { const o = new THREE.SkinnedMesh(g, m); o.bindMode = 'attached'; o.bind(this.sk, new THREE.Matrix4()); o.frustumCulled = false; o.castShadow = shadow; o.receiveShadow = true; o.matrixAutoUpdate = false; return o; }
  async build(q) { // full detail; pictures arrive before the first frame
    const S = this.S, sp = this.sp, m = S.m, of = sp.outfit, k = S.k, dark = sp.tone === 'dark' ? 1 : 0, st = m.has('hair_' + sp.hair.style + '.p') ? sp.hair.style : null;
    const [skin, mask, hairT, nm, suit] = await Promise.all([image(`skin_${k}${dark}.webp`), image(`mask_${k}.webp`, false), image(`h_${tex(m, st) || (k === 'm' ? 'short04' : 'pony')}.webp`), of === 'suit' ? null : image(`n_${k}_${of === 'kit' ? 'kit' : 'gk'}.webp`, false), of === 'suit' ? image(`suit_${k}.webp`) : null, fonts()]);
    const id = identity(S, sp), E = new Float32Array(S.E.length); for (let i = 0; i < E.length; i++) E[i] = S.E[i] + id.D[i]; const EN = normals(E, S.Ef); for (const [e, n] of S.seamN) EN.set(n, e * 3); const he = m.get('head.e'), hp = new Float32Array(he.length * 3), hn = new Int8Array(he.length * 4), h0 = m.get('head.n');
    for (let i = 0; i < he.length; i++) { const e = he[i] * 3; for (let c = 0; c < 3; c++) { hp[i * 3 + c] = E[e + c]; hn[i * 4 + c] = EN[e + c] * 127; } hn[i * 4 + 3] = h0[i * 4 + 3]; }
    const hd = piece(S, 'head', hp); hd.N = hn; const tg = piece(S, 'tongue', bindMove(S, 'tongue', id.D, pos(m, 'tongue.p'))), th = piece(S, 'teeth', setTeeth(S, id.D, pos(m, 'teeth.p'))); tg.N = inMouth(S, tg); th.N = inMouth(S, th, S.jaw.low); const L = [hd, th, tg];
    const li = m.get('limb.i'), rg = LIMB[of].map(i => m.limb[i]); if (rg.length) { const I = new Uint16Array(rg.reduce((a, r) => a + r[1], 0)); let o = 0; for (const [a, c] of rg) { I.set(li.subarray(a, a + c), o); o += c; } L.push(piece(S, 'limb', null, of === 'suit' ? neckOnly(S, I) : I)); } if (of !== 'gk') L.push(piece(S, 'hand'));
    this.eyeC = [0, 1].map(i => m.eye[i].c.map((x, c) => x + id.eye[i][c])); this.near = new THREE.Group(); this.near.matrixAutoUpdate = false; const U = this.U = { ex: { value: this.ex } };
    this.near.add(this.mesh(merge(L), skinMat(skin, mask, S, sp, this.U), false));
    this.near.add(this.mesh(geo(S, of), clothMat(of === 'suit' ? suit : kitCanvas(sp, m), nm, numberCanvas(sp), S, sp, thighShape(S, of)), false));
    const br = browOf(sp), H = [piece(S, br, bindMove(S, br, id.D, pos(m, br + '.p'))), piece(S, 'lash', bindMove(S, 'lash', id.D, pos(m, 'lash.p')), upper(S))]; if (st) { const n = 'hair_' + st; H.push({ ...piece(S, n, bindMove(S, n, id.D, pos(m, n + '.p'))), mo: null, tie: true }); }
    this.near.add(this.mesh(merge(H), hairMat(hairT, S, sp, this.U), false)); this.proxy(of, st); this.near.add(this.mesh(this.eyes(), eyeMat(sp), false)); this.group.add(this.near); return this;
  }
  eyes() {
    const m = this.S.m, ep = m.get('eye.p'), u = m.get('eye.u'), I = m.get('eye.i'), n = ep.length / 3, P = new Float32Array(n * 6), N = new Float32Array(n * 6), U = new Uint16Array(n * 4), J = new Uint8Array(n * 8), W = new Uint8Array(n * 8), X = new Uint16Array(I.length * 2);
    for (let s = 0; s < 2; s++) { const c = this.eyeC[s], b = this.S.bi[s ? 'eye_r' : 'eye_l'], o = s * n; for (let i = 0; i < n; i++) { const x = ep[i * 3] * 1e-6, y = ep[i * 3 + 1] * 1e-6, z = ep[i * 3 + 2] * 1e-6, l = Math.hypot(x, y, z); P.set([x + c[0], y + c[1], z + c[2]], (o + i) * 3); N.set([x / l, y / l, z / l], (o + i) * 3); U[(o + i) * 2] = u[i * 2]; U[(o + i) * 2 + 1] = u[i * 2 + 1]; J[(o + i) * 4] = b; W[(o + i) * 4] = 255; } for (let i = 0; i < I.length; i++) X[s * I.length + i] = I[i] + o; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2, true)); g.setAttribute('skinIndex', new THREE.BufferAttribute(J, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(W, 4, true)); g.setIndex(new THREE.BufferAttribute(X, 1)); return g;
  }
  async buildFar() {
    const S = this.S, sp = this.sp, m = S.m, of = sp.outfit, k = S.k, dark = sp.tone === 'dark' ? 1 : 0, st = m.has('lh_' + sp.hair.style + '.p') ? sp.hair.style : null, [skin, mask, hairT, suit, nm] = await Promise.all([image(`skin_${k}${dark}.webp`), image(`mask_${k}.webp`, false), image(`h_${tex(m, st) || (k === 'm' ? 'short04' : 'pony')}.webp`), of === 'suit' ? image(`suit_${k}.webp`) : null, of === 'suit' ? null : image(`n_${k}_${of === 'kit' ? 'kit' : 'gk'}.webp`, false), fonts()]);
    this.far = new THREE.Group(); this.far.matrixAutoUpdate = false; this.far.add(this.mesh(farSkin(S, { kit: 'skK', gk: 'skG', track: 'skT', suit: 'skT' }[of]), farMat('skin', skin, sp, { mask }))); this.far.add(this.mesh(geo(S, 'l_' + of), farMat('cloth', of === 'suit' ? suit : kitCanvas(sp, m), sp, { S, nm, num: numberCanvas(sp), th: thighShape(S, of) }))); this.far.add(this.mesh(farHair(S, st, browOf(sp)), farMat('hair', hairT, sp, { S }))); this.group.add(this.far); return this;
  }
  lod(near) { const n = near && this.near ? true : !this.far; if (this.near) this.near.visible = n; if (this.far) this.far.visible = !n; }
  dispose() { this.group.removeFromParent(); this.sk.dispose(); for (const g of [this.near, this.far]) g && g.traverse(o => { if (o.isMesh) { if (o.geometry && !Object.values(this.S.geo).includes(o.geometry)) o.geometry.dispose(); if (o.material !== CASTER) o.material.dispose(); } }); }
}
