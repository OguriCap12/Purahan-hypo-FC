// The movement library and the way movements are joined: recorded clips, step cycles matched to real speed, smooth changes.
import { library } from './assets.js';
import { qmul, qaxis, qnlerp, qnorm, clamp, lerp, lerpA, wrapA, ss, s5 } from './math.js';
let LIB = null;
export async function loadLib() { if (!LIB) LIB = await library(); return LIB; }
const CL = {};
export function clip(n) {
  if (CL[n]) return CL[n]; const h = LIB.h[n]; if (!h) throw new Error('no movement ' + n); const N = h.n, d = new Uint16Array(LIB.b, LIB.o + h.o, N * 66), Q = new Float32Array(N * 88), r = new Int16Array(LIB.b, LIB.o + h.o + N * 132, N * 3), R = new Float32Array(N * 3), c = new Uint8Array(LIB.b, LIB.o + h.o + N * 138, N), K = Math.SQRT2 / 32767;
  for (let i = 0; i < N * 22; i++) { const a = d[i * 3], b = d[i * 3 + 1], e = d[i * 3 + 2], m = (a >> 15) | ((b >> 15) << 1), x = (a & 32767) * K - Math.SQRT1_2, y = (b & 32767) * K - Math.SQRT1_2, z = e * K - Math.SQRT1_2, w = Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z)), o = i * 4, t = [x, y, z]; let k = 0; for (let j = 0; j < 4; j++) Q[o + j] = j === m ? w : t[k++]; }
  for (let i = 0; i < R.length; i++) R[i] = r[i] / 4000;
  // neighbours on the same side, so curves through the frames are short
  for (let b = 0; b < 22; b++) for (let i = 1; i < N; i++) { const o = (i * 22 + b) * 4, p = o - 88; if (Q[o] * Q[p] + Q[o + 1] * Q[p + 1] + Q[o + 2] * Q[p + 2] + Q[o + 3] * Q[p + 3] < 0) for (let k = 0; k < 4; k++) Q[o + k] *= -1; }
  return CL[n] = { n, N, f: h.f, loop: !!h.l, dur: h.l ? N / h.f : (N - 1) / h.f, v: h.v || 0, s: h.s || 0, k: h.k || null, Q, R, c };
}
export const newPose = () => ({ x: 0, y: 1, z: 0, q: new Float32Array(88), c: [0, 0], plant: 1, rec: 0 }); // rec: how much of the braking or pushing off in it is recorded
// four-frame smooth sampling: slow motion stays perfectly fluid
export function sample(c, t, o, mir = false, ex = 0) {
  const N = c.N; let x = t * c.f, i0, i1, i2, i3, f; if (c.loop) { x = ((x % N) + N) % N; i1 = Math.floor(x); f = x - i1; i1 %= N; i0 = (i1 + N - 1) % N; i2 = (i1 + 1) % N; i3 = (i1 + 2) % N; } else { x = clamp(x, 0, N - 1); i1 = Math.min(Math.floor(x), N - 2); f = x - i1; i0 = Math.max(0, i1 - 1); i2 = i1 + 1; i3 = Math.min(N - 1, i1 + 2); }
  const f2 = f * f, f3 = f2 * f, w0 = -.5 * f3 + f2 - .5 * f, w1 = 1.5 * f3 - 2.5 * f2 + 1, w2 = -1.5 * f3 + 2 * f2 + .5 * f, w3 = .5 * f3 - .5 * f2, Q = c.Q, R = c.R, q = o.q;
  for (let b = 0; b < 88; b += 4) { const a0 = i0 * 88 + b, a1 = i1 * 88 + b, a2 = i2 * 88 + b, a3 = i3 * 88 + b; let s0 = 1, s2 = 1, s3 = 1; if (c.loop) { const d = (m, n) => Q[m] * Q[n] + Q[m + 1] * Q[n + 1] + Q[m + 2] * Q[n + 2] + Q[m + 3] * Q[n + 3]; s0 = d(a0, a1) < 0 ? -1 : 1; s2 = d(a2, a1) < 0 ? -1 : 1; s3 = d(a3, a2) < 0 ? -s2 : s2; } for (let k = 0; k < 4; k++) q[b + k] = Q[a0 + k] * w0 * s0 + Q[a1 + k] * w1 + Q[a2 + k] * w2 * s2 + Q[a3 + k] * w3 * s3; qnorm(q, b); }
  o.x = R[i0 * 3] * w0 + R[i1 * 3] * w1 + R[i2 * 3] * w2 + R[i3 * 3] * w3; o.y = R[i0 * 3 + 1] * w0 + R[i1 * 3 + 1] * w1 + R[i2 * 3 + 1] * w2 + R[i3 * 3 + 1] * w3; o.z = R[i0 * 3 + 2] * w0 + R[i1 * 3 + 2] * w1 + R[i2 * 3 + 2] * w2 + R[i3 * 3 + 2] * w3;
  const a = c.c[i1], b = c.c[i2]; o.c[0] = (a & 1) * (1 - f) + (b & 1) * f; o.c[1] = (a >> 1 & 1) * (1 - f) + (b >> 1 & 1) * f; o.rec = 0; if (ex) bolder(o, c, ex); if (mir) mirror(o); return o;
}
// the same movement with more in it: every joint goes further from its average, like a drawn key pose
const BOLD = [[1, .7], [2, .8], [3, .9], [4, .25], [6, .5], [7, .9], [8, .55], [10, .5], [11, .9], [12, .55], [18, .75], [19, .45]];
const ARMS = [[1, .3], [2, .4], [3, .5], [6, .5], [7, .9], [8, .6], [10, .5], [11, .9], [12, .6]];
function bolder(o, c, k, L = BOLD) { let A = c.A; if (!A) { A = c.A = new Float32Array(88); for (let b = 0; b < 88; b += 4) { for (let i = 0; i < c.N; i++) { const q = i * 88 + b, d = c.Q[q] * c.Q[b] + c.Q[q + 1] * c.Q[b + 1] + c.Q[q + 2] * c.Q[b + 2] + c.Q[q + 3] * c.Q[b + 3] < 0 ? -1 : 1; for (let j = 0; j < 4; j++) A[b + j] += c.Q[q + j] * d; } qnorm(A, b); } } for (const [b, w] of L) qnlerp(o.q, b * 4, A, b * 4, o.q, b * 4, 1 + k * w); }
const SW = [0, 1, 2, 3, 4, 5, 10, 11, 12, 13, 6, 7, 8, 9, 18, 19, 20, 21, 14, 15, 16, 17], tm = new Float32Array(88);
function mirror(o) { tm.set(o.q); for (let b = 0; b < 22; b++) { const s = SW[b] * 4, d = b * 4; o.q[d] = tm[s]; o.q[d + 1] = -tm[s + 1]; o.q[d + 2] = -tm[s + 2]; o.q[d + 3] = tm[s + 3]; } o.x = -o.x; const c = o.c[0]; o.c[0] = o.c[1]; o.c[1] = c; }
export function blend(o, a, b, w) { // o = a..b
  if (w <= 0) { if (o !== a) copy(o, a); return o; } if (w >= 1) { if (o !== b) copy(o, b); return o; } for (let i = 0; i < 88; i += 4) qnlerp(o.q, i, a.q, i, b.q, i, w); o.x = lerp(a.x, b.x, w); o.y = lerp(a.y, b.y, w); o.z = lerp(a.z, b.z, w); o.c[0] = lerp(a.c[0], b.c[0], w); o.c[1] = lerp(a.c[1], b.c[1], w); o.plant = lerp(a.plant, b.plant, w); o.rec = lerp(a.rec, b.rec, w); return o;
}
const copy = (o, a) => { o.q.set(a.q); o.x = a.x; o.y = a.y; o.z = a.z; o.c[0] = a.c[0]; o.c[1] = a.c[1]; o.plant = a.plant; o.rec = a.rec; };
const yq = new Float32Array(8);
// how far a recorded player has turned by time t (counted on through full circles)
function turnOf(c, t) { if (!c.Y) { const Y = c.Y = new Float32Array(c.N); for (let i = 0; i < c.N; i++) { const f = 2 * Math.atan2(c.Q[i * 88 + 1], c.Q[i * 88 + 3]); Y[i] = i ? Y[i - 1] + wrapA(f - Y[i - 1]) : f; } } const x = clamp(t * c.f, 0, c.N - 1), i = Math.min(c.N - 2, Math.floor(x)); return lerp(c.Y[i], c.Y[i + 1], x - i); }
const spinRoot = (o, a) => { qaxis(yq, 0, 0, 1, 0, a); qmul(yq, 4, yq, 0, o.q, 0); o.q.set(yq.subarray(4, 8), 0); };
function place(o, x, z, yaw, k) { // library space -> pitch: size, turn, move
  const c = Math.cos(yaw), s = Math.sin(yaw), px = o.x * k, pz = o.z * k; o.x = x + px * c + pz * s; o.z = z - px * s + pz * c; qaxis(yq, 0, 0, 1, 0, yaw); qmul(yq, 4, yq, 0, o.q, 0); o.q.set(yq.subarray(4, 8), 0);
}
// ---- walking and running at any speed: neighbours in speed are mixed in step with each other
const GAIT = { std: ['stroll', 'walk', 'brisk', 'jog', 'run', 'sprint'], sad: ['sad'], angry: ['angry'], proud: ['proud'], strut: ['strut'], limp: ['limp'], back: ['back'], side: ['sideR'] };
const g1 = newPose(), g2 = newPose();
const slowK = (v, a) => v < a ? Math.max(.10, v / a) ** .62 : 1; // short steps below the pace of the recording
// fl: a run never drops into a walk while it starts or stops - it takes shorter, quicker steps
function gaitAt(v0, style, fl = 0) { const v = Math.max(v0, fl), kf = slowK(v0, fl); const L = (GAIT[style] || GAIT.std).map(clip); if (L.length === 1) { const a = L[0], k = slowK(v, a.v) * kf; return [a, a, 0, a.s * k, k]; } let i = 0; while (i < L.length - 2 && v > L[i + 1].v) i++; const a = L[i], b = L[i + 1]; let w = clamp((v - a.v) / (b.v - a.v)); if (a.n === 'brisk') w = ss(.30, .58, w); const k = slowK(v, a.v) * kf; return [a, b, w, lerp(a.s, b.s, w) * k, k]; } // walking and running never mix half and half: their feet would skate
export const strideAt = (v, style, fl) => gaitAt(v, style, fl)[3];
// ---- pushing off and braking are recorded movements too. They are played on the spot at the moment whose speed is his speed now
const RAMP = {}, r1 = newPose(), r2 = newPose();
function ramp(n, a, b) { if (RAMP[n]) return RAMP[n]; const c = clip(n), i0 = Math.round(a * c.f), i1 = Math.round(b * c.f), up = n === 'start', V = new Float32Array(c.N), at = (i, k) => c.R[clamp(i, 0, c.N - 1) * 3 + k]; for (let i = 0; i < c.N; i++) V[i] = Math.hypot(at(i + 6, 0) - at(i - 6, 0), at(i + 6, 2) - at(i - 6, 2)) * c.f / (Math.min(c.N - 1, i + 6) - Math.max(0, i - 6)); for (let i = i0 + 1; i <= i1; i++) V[i] = up ? Math.max(V[i], V[i - 1]) : Math.min(V[i], V[i - 1]); { const a0 = V[i0], a1 = V[i1]; for (let i = i0; i <= i1; i++) V[i] = lerp(V[i], lerp(a0, a1, (i - i0) / (i1 - i0)), .5); } // steadily faster, or slower, never level: a level stretch would be jumped over
  return RAMP[n] = { c, a, b, th: Math.atan2(at(i1, 0) - at(i0, 0), at(i1, 2) - at(i0, 2)), v0: V[i0], v1: V[i1], time: v => { let l = i0, h = i1; while (h - l > 1) { const m = l + h >> 1; if (up ? V[m] < v : V[m] > v) l = m; else h = m; } return (l + clamp((v - V[l]) / ((V[h] - V[l]) || 1e-6))) / c.f; } }; }
const PUSH = () => ramp('start', .10, 1.45), HARD = () => ramp('brake', .30, 1.22), SOFT = () => ramp('stop', .15, 1.80);
function onSpot(r, T, o, mir) { sample(r.c, T, o); spinRoot(o, -r.th); o.x = o.z = 0; if (mir) mirror(o); o.rec = 1; return o; }
// the step of a walk or run whose legs are nearest to pose p
export function nearPh(p, v, style, fl) { let bi = 0, be = 1e9; for (let k = 0; k < 32; k++) { gait(v, k / 32, style, m2, fl); const e = far(p, m2); if (e < be) { be = e; bi = k / 32; } } return bi; }
// ordinary play knows no future: one player's memory of whether he is pushing off or braking. Set by the actor before the pose is asked for
export const NOW = { legs: null, dt: 0, a: 0, t: 0 };
export class Legs { constructor() { this.m = 0; this.w = 0; this.T = 0; this.mir = false; this.r = null; this.po = 0; this.t = -9; }
  step(v, ph, o, fl) { const dt = NOW.dt, a = NOW.a; if (NOW.t !== this.t) { this.t = NOW.t; if (dt <= 0 || dt > .2) { this.m = 0; this.w = 0; this.po = 0; } this.po *= Math.exp(-dt / 1.1); this.since = (this.since || 0) + dt;
      if (!this.m && this.since > .35) { const go = a > 2.0 && v > .10 && v < 1.6, br = a < -2.7 && v > 1.2 && v < 3.9; if (go || br) { this.r = go ? PUSH() : a < -4.6 ? HARD() : SOFT(); this.m = go ? 1 : 2; this.T = this.r.time(v); let e0 = far(o, onSpot(this.r, this.T, r1, false)), e1 = far(o, onSpot(this.r, this.T, r1, true)); this.mir = e1 < e0; this.since = 0; } }
      if (this.m) { const T = this.r.time(v), end = this.m === 1 ? this.T > this.r.b - .06 || a < .5 : v < .12 || a > -.4 && v > .7; this.T = v < .5 && this.m === 2 ? this.T + dt : clamp(T, this.T + dt * .55, this.T + dt * 1.4); if (end && this.since > .16) { onSpot(this.r, this.T, r1, this.mir); let d = nearPh(r1, Math.max(.05, v), 'std', fl) - ph; this.po = d - Math.round(d); this.m = 0; this.since = 0; } }
      this.w = clamp(this.w + (this.m ? dt / .10 : -dt / .20)); if (!this.m && this.w > 0) this.T += dt; }
    return this.w; } }
const STILL = newPose(), tilt0 = (o, a) => { qaxis(yq, 0, 1, 0, 0, a); qmul(yq, 4, yq, 0, o.q, 0); o.q.set(yq.subarray(4, 8), 0); };
export function gait(v, ph, style, o, fl) { const G = style === 'std' && NOW.legs; if (G) { NOW.legs = null; gait(v, ph + G.po, style, o, fl); const w = G.step(v, ph, o, fl); if (w > .001) { onSpot(G.r, G.T, r2, G.mir); tilt0(r2, -clamp(NOW.a / 9.8 * .55, -.34, .34) * .85); blend(o, o, r2, s5(0, 1, w)); } return o; }
  const [a, b, w, , k] = gaitAt(v, style, fl); sample(a, ph * a.dur, g1); if (w > .001 && b !== a) { sample(b, ph * b.dur, g2); blend(o, g1, g2, w); } else copy(o, g1); const hot = ss(4.2, 7.5, Math.max(v, fl || 0) * (style && style !== 'std' ? 0 : 1)); if (hot > .01) bolder(o, w > .5 ? b : a, .38 * hot, ARMS); if (k < .995) { sample(clip('idle'), 0, STILL); STILL.x = o.x; STILL.z = o.z; blend(o, STILL, o, k); } return o; }
// speed over time for a run of length L in D seconds: speed up, hold, brake, never harder than legs allow (m/s2)
const UP = 5.0, DOWN = 7.2, TOP = 8.7;
function profile(L, D, a, b, trim, top = TOP) {
  const N = 72, m = L / D; let v0 = a == null ? m : a, v1 = b == null ? m : b; const ramp = (x, y) => 1.5 * Math.abs(y - x) / (y > x ? UP : DOWN), plan = c => { let p = ramp(v0, c), q = ramp(c, v1); if (p + q > D) { const f = D / (p + q); p *= f; q *= f; } return [p, q, (v0 + c) / 2 * p + c * (D - p - q) + (c + v1) / 2 * q]; };
  if (trim) { if (v0 < m) v0 = Math.min(top, Math.max(v0, m * .9)); const far = plan(top)[2]; if (far < L) L = far; } let lo = 0, hi = 16; for (let i = 0; i < 34; i++) { const c = (lo + hi) / 2; if (plan(c)[2] < L) lo = c; else hi = c; } const c = (lo + hi) / 2, [p, q] = plan(c), v = new Float32Array(N + 1), s = new Float32Array(N + 1); for (let i = 0; i <= N; i++) { const t = i / N * D; v[i] = t < p ? lerp(v0, c, ss(0, p, t)) : t > D - q ? lerp(c, v1, ss(D - q, D, t)) : c; if (i) s[i] = s[i - 1] + (v[i] + v[i - 1]) / 2 * D / N; } const f = s[N] > 1e-6 ? L / s[N] : 1; for (let i = 0; i <= N; i++) { s[i] *= f; v[i] *= f; } return { L, N, v, s };
}
// ---- 2. where one movement hands over to the next, the legs should already be in the same step
const m1 = newPose(), m2 = newPose(), LEGB = [[14, 1.3], [15, 1], [16, .4], [18, 1.3], [19, 1], [20, .4], [7, .25], [11, .25]];
const far = (a, b) => { let e = 0; for (const [n, w] of LEGB) { const i = n * 4, d = Math.abs(a.q[i] * b.q[i] + a.q[i + 1] * b.q[i + 1] + a.q[i + 2] * b.q[i + 2] + a.q[i + 3] * b.q[i + 3]); e += w * (1 - Math.min(1, d)); } return e; };
// a run that starts from standing begins with the recorded push-off, a run that ends in standing ends with recorded braking; the steps in between are fitted to both
function ramps(L) {
  for (let i = 0; i < L.length; i++) { const g = L[i], a = L[i - 1], b = L[i + 1]; if (g.kind !== 'move' || g.style !== 'std' || g.turned || g.plan) continue; g.plan = 1; const D = g.t1 - g.t0, v = t => g.speed(t), end = b ? Math.min(b.t0, g.t1) : g.t1; let vm = 0, tm = g.t0; for (let k = 0; k <= 60; k++) { const t = g.t0 + D * k / 60; if (v(t) > vm + .02) { vm = v(t); tm = t; } } if (vm < 2.6 || g.t0 < -.5 && !b) continue;
    if (v(g.t0) < 1.3 && !(a && a.kind === 'move' && a.speed(Math.min(a.t1, g.t0)) > 1.3)) { const top = Math.min(4.5, vm * .93), r = PUSH(); let te = g.t0, th = g.t0; while (te < end && v(te) < top) te += .01; while (th < end && v(th) < .6) th += .01; const rate = (r.time(v(te)) - r.time(v(th))) / Math.max(.02, te - th); if (te < end - .15 && rate > .55 && rate < 2.1) { let mir = false; if (a) { a.at(g.t0 + .05, m1); mir = far(m1, onSpot(r, r.time(.5), r1, true)) < far(m1, onSpot(r, r.time(.5), r1, false)); } g.go = { r, te, mir, T: t => r.time(v(t)) }; } }
    if (b && (b.kind === 'idle' || b.kind === 'move' && b.speed(b.t0) < 1.3) && v(g.t1) < 2.3 && vm - v(g.t1) > 1.6) { const dy = wrapA(b.root(b.t0 + .6).yaw - g.root(g.t1).yaw), side = Math.abs(dy) > .6 ? dy > 0 : null; /* he skids to a stop with that side towards where he goes next */ let tb = g.t1; while (tb > tm && v(tb - .01) >= v(tb) - 1e-4 && v(tb) < Math.min(3.9, vm * .94)) tb -= .01; const dec = (v(tb) - v(g.t1)) / Math.max(.05, g.t1 - tb), r = dec > 4.3 ? HARD() : SOFT(), T1 = r.time(v(g.t1)), T = t => t < g.t1 ? r.time(v(t)) : T1 + (t - g.t1), rate = (T1 - r.time(v(tb))) / Math.max(.05, g.t1 - tb); if (g.t1 - tb > .22 && rate > .55 && rate < 2.2 && (!g.go || tb > g.go.te + .1)) g.br = { r, tb, T, mir: false, side }; }
    const fit = (q, t, W) => { const e = (q.side == null ? [false, true] : [q.side, q.side]).map(m => { let bi = 0, be = 1e9; onSpot(q.r, q.T(t), r1, m); m1.q.set(r1.q); for (let k = 0; k < 32; k++) { gait(v(t), k / 32, 'std', m2, g.fl); const e = far(m1, m2); if (e < be) { be = e; bi = k / 32; } } let d = bi - g.phase(t); d -= Math.round(d); return [be + (W ? Math.abs(d) * W : 0), d, m]; }), c = e[0][0] <= e[1][0] ? e[0] : e[1]; return c; };
    if (g.go) { const q = g.go; onSpot(q.r, q.T(q.te), r1, q.mir); m1.q.set(r1.q); let bi = 0, be = 1e9; for (let k = 0; k < 32; k++) { gait(v(q.te), k / 32, 'std', m2, g.fl); const e = far(m1, m2); if (e < be) { be = e; bi = k / 32; } } g.shiftPhase(bi - g.phase(q.te)); g.fixed = true; g.held = 1; }
    if (g.br) { const q = g.br, t = q.tb + .06, c = fit(q, t, g.go ? .5 : 0); q.mir = c[2]; if (g.go) g.warp(g.go.te, q.tb, c[1]); else if (!(a && a.kind === 'move')) { g.shiftPhase(c[1]); g.fixed = true; } else g.warp(g.t0, q.tb, c[1]); }
  }
}
function matchSteps(L) {
  ramps(L);
  for (let i = 1; i < L.length; i++) { const a = L[i - 1], b = L[i], t = b.t0 + Math.min(.12, (b.fade || 0) * .45); if (b.kind === 'move' && !b.fixed) { if (a.kind === 'move' && a.style === b.style) b.shiftPhase(a.phase(b.t0) - b.phase(b.t0)); else { a.at(t, m1); let bi = 0, be = 1e9; const v = Math.max(.05, b.speed(t)); for (let k = 0; k < 32; k++) { gait(v, k / 32, b.style, m2, b.fl); const e = far(m1, m2); if (e < be) { be = e; bi = k / 32; } } b.shiftPhase(bi - b.phase(t)); } b.fixed = true; }
    else if (a.kind === 'move' && b.kind !== 'move' && !a.locked) { b.at(t, m1); let bi = 0, be = 1e9; const v = Math.max(.05, a.speed(Math.min(t, a.t1))); for (let k = 0; k < 32; k++) { gait(v, k / 32, a.style, m2, a.fl); const e = far(m1, m2); if (e < be) { be = e; bi = k / 32; } } let d = bi - a.phase(t); d -= Math.round(d); if (a.held) a.warp(a.go.te, t, d); else if (!a.br) a.shiftPhase(d); a.locked = 1; } }
}
// ---- one player's story: a list of pieces, each knows where the body is at any moment
export class Track {
  constructor(k = 1) { this.k = k; this.seg = []; this.o = [newPose(), newPose(), newPose()]; this.layers = []; }
  get last() { return this.seg[this.seg.length - 1]; }
  // a new piece replaces whatever was planned for later: nobody blends out of a movement that never happened
  add(g) { const S = this.seg; while (S.length && S[S.length - 1].t0 >= g.t0) S.pop(); S.push(g); this.fit = 0; return this; }
  // stand or loop on the spot. yaw may be a number or a function of time
  idle(name, t0, x, z, yaw, fade = .35, o = {}) { const c = clip(name), k = this.k, ph = o.phase || 0, r = o.rate || 1, f = typeof yaw === 'function' ? yaw : () => yaw; this.fit = 0; this.add({ t0, fade, kind: 'idle', at: (t, p) => { sample(c, ph * c.dur + (t - t0) * r, p, o.mirror); place(p, typeof x === 'function' ? x(t) : x, typeof z === 'function' ? z(t) : z, f(t), k); p.plant = 1; return p; }, root: t => ({ x: typeof x === 'function' ? x(t) : x, z: typeof z === 'function' ? z(t) : z, yaw: f(t), v: 0 }) }); return this; }
  // recorded action. Anchor: where the library's origin sits. rate can be a function giving clip time
  clip(name, t0, x, z, yaw, fade = .25, o = {}) {
    const c = clip(name), k = this.k, from = o.from || 0, r = o.rate || 1, hold = o.to || c.dur, T = t => Math.min(o.time ? o.time(t) : from + (t - t0) * r, hold), sx = o.sx || 1, fx = o.shift || null, dy = o.dy || null; // sx stretches the sideways travel, shift adds a slide, dy lifts, turn sets how far the body turns in total
    const Y0 = o.turn == null ? 0 : turnOf(c, from), net = o.turn == null ? 0 : turnOf(c, hold) - Y0, xt = o.turn == null ? null : t => (turnOf(c, T(t)) - Y0) * (o.turn / net - 1) * (o.mirror ? -1 : 1);
    let H = null; const hit = !c.k ? null : () => { if (H) return H; let a = t0, b = t0 + 8; for (let i = 0; i < 30; i++) { const m = (a + b) / 2; if (T(m) < c.k.t) a = m; else b = m; } const m = o.mirror ? -1 : 1, cy = Math.cos(yaw), sy = Math.sin(yaw), vx = c.k.v[0] * m, vz = c.k.v[2], l = Math.hypot(vx, vz) || 1, px = c.k.p[0] * m * k, pz = c.k.p[2] * k; return H = { t: b, x: x + px * cy + pz * sy, z: z - px * sy + pz * cy, dx: (vx * cy + vz * sy) / l, dz: (-vx * sy + vz * cy) / l }; }; // when and where the boot meets the ball, and which way it goes
    this.fit = 0; this.add({ t0, fade, kind: 'clip', c, hit, at: (t, p) => { sample(c, T(t), p, o.mirror, o.ex ? typeof o.ex === 'function' ? o.ex(T(t)) : o.ex : 0); p.x *= sx; place(p, x, z, yaw, k); if (xt) spinRoot(p, xt(t)); if (fx) { const q = fx(t); p.x += q[0]; p.z += q[1]; } if (dy) p.y += dy(t); p.plant = o.plant == null ? 1 : typeof o.plant === 'function' ? o.plant(t) : o.plant; return p; }, root: t => { sample(c, T(t), g1, o.mirror); g1.x *= sx; const cy = Math.cos(yaw), sy = Math.sin(yaw), f = 2 * Math.atan2(g1.q[1], g1.q[3]), q = fx ? fx(t) : [0, 0]; return { x: x + (g1.x * cy + g1.z * sy) * k + q[0], z: z + (-g1.x * sy + g1.z * cy) * k + q[1], yaw: wrapA(yaw + f + (xt ? xt(t) : 0)), v: 0, rec: 1 + .43 * ss(.80, .55, 1 - 2 * (g1.q[0] * g1.q[0] + g1.q[2] * g1.q[2])) }; } }); return this;
  }
  // start a recorded action from wherever the player is now (position and direction carry over)
  then(name, t0, fade = .25, o = {}) { const r = this.rootAt(t0), c = clip(name); sample(c, o.time ? o.time(t0) : o.from || 0, g1, o.mirror); const f = 2 * Math.atan2(g1.q[1], g1.q[3]), yaw = o.yaw != null ? o.yaw : wrapA(r.yaw - f), cy = Math.cos(yaw), sy = Math.sin(yaw), k = this.k; return this.clip(name, t0, r.x - (g1.x * cy + g1.z * sy) * k, r.z - (-g1.x * sy + g1.z * cy) * k, yaw, fade, o); }
  // travel along a path: pts [[x,z],...], speeds chosen from the timing. style: std, sad, angry, back, side, limp ...
  move(t0, t1, pts, o = {}) {
    const P = curve(pts, o.d0, o.d1), D = t1 - t0, k = this.k, style = o.style || 'std', free = !this.seg.length && o.trim !== false, C = profile(P.len, D, o.v0, o.v1, free, o.vmax), L = C.L, off = P.len - L, N = C.N, v0 = C.v[0], v1 = C.v[N], vm = Math.max(...C.v), fl = style === 'std' && vm > 2.9 ? Math.min(vm, 3.6) : 0; // too far for the time: he simply starts nearer
    const look = (A, u) => { const x = clamp(u) * N, i = Math.min(N - 1, Math.floor(x)); return lerp(A[i], A[i + 1], x - i); }, S = u => look(C.s, u), V = u => look(C.v, u);
    const ph = new Float32Array(N + 1); for (let i = 1; i <= N; i++) ph[i] = ph[i - 1] + (C.s[i] - C.s[i - 1]) / (strideAt(Math.max(.02, (C.v[i] + C.v[i - 1]) / 2), style, fl) * k);
    let p0 = o.phaseEnd != null ? o.phaseEnd - ph[N] : o.phase || 0; const PH = u => p0 + look(ph, u) + (u > 1 ? (u - 1) * D * Math.max(v1, 0) / (strideAt(Math.max(v1, .3), style, fl) * k) : u < 0 ? u * D * v0 / (strideAt(Math.max(v0, .3), style, fl) * k) : 0), T = u => off + S(u) + (u > 1 ? (u - 1) * D * v1 : u < 0 ? u * D * v0 : 0);
    let wp = null; const face = o.face || 0, g = { warp: (a, b, d) => { wp = [a, Math.max(.05, b - a), d]; }, turned: !!o.face, go: null, br: null, t0, t1, fade: o.fade == null ? .25 : o.fade, kind: 'move', info: [L, D, v0, v1], fixed: o.phaseEnd != null || o.phase != null, style, fl, shiftPhase: d => { p0 += d; }, phase: t => PH((t - t0) / D) + (wp ? wp[2] * clamp((t - wp[0]) / wp[1]) : 0), speed: t => Math.max(0, V((t - t0) / D)) };
    g.at = (t, p) => { const u = (t - t0) / D, uc = clamp(u), s = T(u), v = Math.max(.05, V(uc)), q = P.at(s); gait(v, g.phase(t), style, p, fl); let wr = 0; if (g.go && t < g.go.te + .14) { wr = 1 - s5(g.go.te - .10, g.go.te + .14, t); blend(p, p, onSpot(g.go.r, g.go.T(t), r1, g.go.mir), wr); } else if (g.br && t > g.br.tb) { wr = s5(g.br.tb, g.br.tb + .15, t); blend(p, p, onSpot(g.br.r, g.br.T(t), r1, g.br.mir), wr); } const a = P.at(s + .35), b = P.at(s - .35), turn = wrapA(a.yaw - b.yaw) / .7; place(p, q.x, q.z, q.yaw + (typeof face === 'function' ? face(t) : face), k); // lean into bends like a real runner
      const lean = clamp(-turn * v * v / 9.8, -.40, .40) * .8, acc = clamp((V(uc + .10 / D) - V(uc - .10 / D)) / (.20) / 9.8, -.42, .40) * (style === 'std' ? .62 : .25) * (1 - .85 * wr) + (style === 'std' ? .020 * Math.max(0, v - 3) * (1 - wr) : 0); if (Math.abs(lean) + Math.abs(acc) > .004) { const cx = Math.cos(q.yaw), sx = Math.sin(q.yaw); qaxis(yq, 0, sx * lean + cx * acc, 0, cx * lean - sx * acc, Math.hypot(lean, acc)); qmul(yq, 4, yq, 0, p.q, 0); p.q.set(yq.subarray(4, 8), 0); } p.plant = 1; return p; };
    g.root = t => { const u = (t - t0) / D, q = P.at(T(u)); return { x: q.x, z: q.z, yaw: q.yaw + (typeof face === 'function' ? face(t) : face), v: Math.max(0, V(u)) }; }; this.add(g); this.fit = 0; return this;
  }
  custom(t0, fade, at, root) { this.fit = 0; this.add({ t0, fade, kind: 'fn', at, root }); return this; }
  // upper body of another clip over the legs that are running underneath
  layer(name, t0, t1, w = 1, o = {}) { this.layers.push({ c: clip(name), t0, t1, w, fi: o.fi || .25, fo: o.fo || .3, sync: o.sync, from: o.from || 0, rate: o.rate || 1, mirror: o.mirror, mask: o.mask || 'up' }); return this; }
  segAt(t) { let i = this.seg.length - 1; while (i > 0 && this.seg[i].t0 > t) i--; return i; }
  rootAt(t) { const i = this.segAt(t), s = this.seg[i], r = s.root(t); if (i > 0 && s.fade > 0 && t < s.t0 + s.fade) { const w = s5(0, 1, (t - s.t0) / s.fade), a = this.seg[i - 1].root(t); return { x: lerp(a.x, r.x, w), z: lerp(a.z, r.z, w), yaw: lerpA(a.yaw, r.yaw, w), v: lerp(a.v, r.v, w), rec: lerp(a.rec || 0, r.rec || 0, w) }; } return r; }
  at(t) {
    if (!this.fit) { this.fit = 1; matchSteps(this.seg); } const i = this.segAt(t), [A, C, D] = this.o, s = this.seg[i]; s.at(t, A);
    if (i > 0 && t < s.t0 + s.fade) { const w = s5(0, 1, (t - s.t0) / s.fade), b = this.seg[i - 1]; b.at(t, C); if (i > 1 && t < b.t0 + b.fade) { this.seg[i - 2].at(t, D); blend(C, D, C, s5(0, 1, (t - b.t0) / b.fade)); } blend(A, C, A, w); }
    for (const l of this.layers) { if (t < l.t0 || t > l.t1 + l.fo) continue; const w = l.w * ss(l.t0, l.t0 + l.fi, t) * (1 - ss(l.t1, l.t1 + l.fo, t)); if (w <= .001) continue; let sg = null; if (l.sync) for (let j = i; j >= 0 && !sg; j--) if (this.seg[j].phase) sg = this.seg[j]; sample(l.c, l.sync && sg ? sg.phase(t) * l.c.dur : l.from + (t - l.t0) * l.rate, D, l.mirror);
      const a = MASK[l.mask]; for (const [b, m] of a) qnlerp(A.q, b * 4, A.q, b * 4, D.q, b * 4, w * m); }
    return A;
  }
}
const MASK = { up: [[1, .35], [2, .6], [3, .85], [4, 1], [5, 1], [6, 1], [7, 1], [8, 1], [9, 1], [10, 1], [11, 1], [12, 1], [13, 1]], arms: [[6, 1], [7, 1], [8, 1], [9, 1], [10, 1], [11, 1], [12, 1], [13, 1]], armR: [[10, 1], [11, 1], [12, 1], [13, 1]], armL: [[6, 1], [7, 1], [8, 1], [9, 1]] };
export function curve(pts, d0, d1) { // smooth path through points, measured in metres
  const n = pts.length, T = []; for (let i = 0; i < n; i++) { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)]; T.push([(b[0] - a[0]) / (i === 0 || i === n - 1 ? 1 : 2), (b[1] - a[1]) / (i === 0 || i === n - 1 ? 1 : 2)]); } const L0 = n > 1 ? Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) : 1, L1 = n > 1 ? Math.hypot(pts[n - 1][0] - pts[n - 2][0], pts[n - 1][1] - pts[n - 2][1]) : 1; if (d0 != null) T[0] = [Math.sin(d0) * L0, Math.cos(d0) * L0]; if (d1 != null) T[n - 1] = [Math.sin(d1) * L1, Math.cos(d1) * L1];
  const M = 24 * Math.max(1, n - 1), X = new Float32Array(M + 1), Z = new Float32Array(M + 1), S = new Float32Array(M + 1); for (let i = 0; i <= M; i++) { const u = i / 24, j = Math.min(n - 2, Math.floor(u)), f = u - j; if (n < 2) { X[i] = pts[0][0]; Z[i] = pts[0][1]; continue; } const a = pts[j], b = pts[j + 1], ta = T[j], tb = T[j + 1], f2 = f * f, f3 = f2 * f, h0 = 2 * f3 - 3 * f2 + 1, h1 = f3 - 2 * f2 + f, h2 = -2 * f3 + 3 * f2, h3 = f3 - f2; X[i] = a[0] * h0 + ta[0] * h1 + b[0] * h2 + tb[0] * h3; Z[i] = a[1] * h0 + ta[1] * h1 + b[1] * h2 + tb[1] * h3; if (i) S[i] = S[i - 1] + Math.hypot(X[i] - X[i - 1], Z[i] - Z[i - 1]); }
  const len = S[M] || 1e-4, y0 = d0 != null ? d0 : Math.atan2(X[1] - X[0], Z[1] - Z[0]), y1 = d1 != null ? d1 : Math.atan2(X[M] - X[M - 1], Z[M] - Z[M - 1]);
  const xy = s => { if (s <= 0) return [X[0] + Math.sin(y0) * s, Z[0] + Math.cos(y0) * s]; if (s >= len) return [X[M] + Math.sin(y1) * (s - len), Z[M] + Math.cos(y1) * (s - len)]; let a = 0, b = M; while (b - a > 1) { const m = a + b >> 1; if (S[m] > s) b = m; else a = m; } const f = (s - S[a]) / (S[b] - S[a] || 1); return [lerp(X[a], X[b], f), lerp(Z[a], Z[b], f)]; };
  return { len, at: s => { const p = xy(s), a = xy(s - .14), b = xy(s + .14); return { x: p[0], z: p[1], yaw: Math.atan2(b[0] - a[0], b[1] - a[1]) }; } };
}

// bend the clock of a recording: keys [[clip time, speed], ...]. lead = seconds from its start to the hit, at(x) = clip time x seconds after the hit
export function bend(from, hit, end, keys) { const N = 160, T = new Float32Array(N + 1), rate = c => { let i = 0; while (i < keys.length - 2 && c > keys[i + 1][0]) i++; const a = keys[i], b = keys[Math.min(keys.length - 1, i + 1)]; return lerp(a[1], b[1], ss(a[0], b[0], c)); }, C = i => from + (end - from) * i / N; for (let i = 1; i <= N; i++) T[i] = T[i - 1] + (C(i) - C(i - 1)) / rate((C(i) + C(i - 1)) / 2); const when = c => { const x = clamp((c - from) / (end - from)) * N, i = Math.min(N - 1, Math.floor(x)); return lerp(T[i], T[i + 1], x - i); }, h = when(hit); return { lead: h, r0: rate(from), len: T[N], at: x => { const t = x + h; if (t <= 0) return from; if (t >= T[N]) return end; let a = 0, b = N; while (b - a > 1) { const m = a + b >> 1; if (T[m] > t) b = m; else a = m; } return lerp(C(a), C(b), (t - T[a]) / (T[b] - T[a] || 1)); } }; }
