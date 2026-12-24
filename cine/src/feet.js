// Boot meets ball. Everything here works towards one exact moment: where a player has to stand, which foot comes through,
// and where that foot is before, at and after the touch.
import { B } from './body.js';
import { clip, sample, newPose } from './anim.js';
import { clamp, lerp, ss, wrapA } from './math.js';
import { RB } from './ball.js';
const hyp = Math.hypot, gp = newPose();
export const reach = T => { T -= .10; return T <= 0 ? 0 : T < 1.45 ? 2.5 * T * T : 5.26 + 7.2 * (T - 1.45); }; // how far somebody gets in T seconds from a standing start
export const MEET = [.91, .41];                     // the point of a step cycle at which the left, right foot comes through in front of the body, just before it lands
const LAND = [0, .5];
// where a recorded movement hits the ball: t clip time, p foot, v its way. The kicks carry theirs in the library
const HIT = { slide: { t: .42, p: [.35, .12, 2.76], v: [.02, 0, 1] }, poke: { t: 1.27, p: [-.40, .12, .90], v: [-.36, 0, .94] }, pokeB: { t: .76, p: [.10, .12, .30], v: [0, 0, 1] } };
export const hitOf = n => HIT[n] || clip(n).k;
export function rootAt(name, t, k, mirror) { sample(clip(name), t, gp, mirror); return { x: gp.x * k, z: gp.z * k, yaw: 2 * Math.atan2(gp.q[1], gp.q[3]) }; }
// a recorded kick or tackle that starts from where he is now. dir: way of the ball, s: 0 left foot, 1 right foot (the recordings are right-footed).
// gives the anchor of the recording, the place C where the ball has to be `lead` seconds from now, and how far he has to turn on the way
export function swingFrom(r, dir, name, s, lead, o = {}) {
  const K = hitOf(name), m = s ? 1 : -1, k = r.k, from = Math.max(0, K.t - lead * (o.rate || 1)), yaw = wrapA(dir - Math.atan2(K.v[0] * m, K.v[2]) + (o.open || 0)), c = Math.cos(yaw), d = Math.sin(yaw), q = rootAt(name, from, k, !s), x = r.x - (q.x * c + q.z * d), z = r.z - (-q.x * d + q.z * c), px = K.p[0] * m * k, pz = K.p[2] * k, g = o.gap == null ? .17 : o.gap;
  return { name, from, mirror: !s, at: { x, z, yaw }, C: [x + px * c + pz * d + Math.sin(dir) * g, RB, z - px * d + pz * c + Math.cos(dir) * g], turn: wrapA(r.yaw - yaw - q.yaw), hit: K.t };
}
// the other way round: the ball lies at C. Where he has to stand at clip time `from` so that the recorded kick hits it
export function standFor(r, C, dir, name, s, from, o = {}) { const K = hitOf(name), m = s ? 1 : -1, k = r.k, yaw = wrapA(dir - Math.atan2(K.v[0] * m, K.v[2])), c = Math.cos(yaw), d = Math.sin(yaw), px = K.p[0] * m * k, pz = K.p[2] * k, g = o.gap == null ? .17 : o.gap, x = C[0] - Math.sin(dir) * g - (px * c + pz * d), z = C[2] - Math.cos(dir) * g - (-px * d + pz * c), q = rootAt(name, from, k, !s); return { at: { x, z, yaw }, x: x + q.x * c + q.z * d, z: z - q.x * d + q.z * c, yaw: wrapA(yaw + q.yaw), mirror: !s, hit: K.t }; }
// a curve through [time, value...] keys
function keys(K, t, o) { let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++; const a = K[Math.max(0, i - 1)], b = K[i], c = K[i + 1], d = K[Math.min(K.length - 1, i + 2)], f = clamp((t - b[0]) / (c[0] - b[0])), f2 = f * f, f3 = f2 * f; for (let j = 1; j < b.length; j++) { const m0 = (c[j] - a[j]) / Math.max(.01, c[0] - a[0]) * (c[0] - b[0]), m1 = (d[j] - b[j]) / Math.max(.01, d[0] - b[0]) * (c[0] - b[0]); o[j - 1] = (2 * f3 - 3 * f2 + 1) * b[j] + (f3 - 2 * f2 + f) * m0 + (3 * f2 - 2 * f3) * c[j] + (f3 - f2) * m1; } return o; }
const ko = [0, 0], AN = { laces: .225, side: .185, out: .185 };
// the ankle belongs behind the ball: seen along the way d of the ball. part: laces (toes point at it), side (inside of the boot), out (outside of the boot)
function ankle(s, C, dx, dz, part, o) { const g = AN[part], q = part === 'laces' ? 0 : (part === 'side' ? 1 : -1) * (s ? 1 : -1) * .05; o[0] = C[0] - dx * g + dz * q; o[1] = Math.max(.085, C[1] - .02); o[2] = C[2] - dz * g - dx * q; return o; }
const ak = [0, 0, 0];
function setFoot(b, s, x, y, z, w, turn) { const f = s ? B.footR : B.footL, P = b.P; b.leg(s, lerp(P[f * 3], x, w), lerp(P[f * 3 + 1], y, w), lerp(P[f * 3 + 2], z, w)); if (turn) b.turn(f, 0, 1, 0, turn * w); }
// how far the boot has to be turned so that the wanted part of it faces along d
function boot(b, s, dx, dz, part) { const f = b.dir(s ? B.footR : B.footL, 0, 0, 1), a = Math.atan2(f[0], f[2]), d = Math.atan2(dx, dz) + (part === 'laces' ? 0 : (part === 'side' ? -1 : .75) * (s ? 1 : -1) * 1.15); return clamp(wrapA(d - a), -1.25, 1.25); }
// ---- overlays for the legs. They get (actor, body, seconds since start, weight, options, time); o.tc is the moment of the touch
// a tap while running: the foot that is coming through anyway reaches the back of the ball
export function tap(a, b, _, w, o, T) { const u = T - o.tc, C = o.C; ankle(o.s, C, o.dx, o.dz, o.part || 'laces', ak); const g = u < 0 ? u * o.v * .9 : Math.min(.16, u * o.v * .55); setFoot(b, o.s, ak[0] + o.dx * g, ak[1] + (u > 0 ? .10 * u : .3 * u * u * 10), ak[2] + o.dz * g, w, boot(b, o.s, o.dx, o.dz, o.part || 'laces')); }
// a pass or a shot on the run: the leg is drawn back, goes through the ball and follows it
const SHORT = [[-.24, -.34, .16], [-.12, -.46, .24], [0, 0, 0], [.09, .30, .10], [.19, .40, .22], [.36, .16, .06]], HARD = [[-.28, -.46, .30], [-.13, -.70, .44], [0, 0, 0], [.09, .52, .34], [.20, .66, .66], [.44, .22, .10]];
export function swing(a, b, _, w, o, T) {
  const u = T - o.tc, C = o.C, s = o.s, p = o.pow || 0, part = o.part || 'side'; ankle(s, C, o.dx, o.dz, part, ak); keys(SHORT, u, ko); let f = ko[0], h = ko[1]; keys(HARD, u, ko); f = lerp(f, ko[0], p); h = lerp(h, ko[1], p); const sg = s ? 1 : -1, tw = (ss(-.28, -.09, u) - 1.9 * ss(-.09, .16, u) + .9 * ss(.18, .5, u)) * lerp(.22, .44, p) * sg;
  b.turnLocal(B.chest, 0, 1, 0, tw * w); b.turnLocal(B.spine2, 1, 0, 0, (-.05 - .13 * p) * ss(-.3, -.08, u) * w + (.08 + .22 * p) * ss(-.06, .2, u) * ss(.5, .2, u) * w); b.turnLocal(s ? B.armL : B.armR, 0, 0, 1, sg * (.22 + .5 * p) * w * ss(.42, .1, Math.abs(u))); // the arm on the other side goes out for balance
  setFoot(b, s, ak[0] + o.dx * f, ak[1] + h, ak[2] + o.dz * f, w, boot(b, s, o.dx, o.dz, part));
}
// the foot goes out to meet a coming ball and gives way with it. ix, iz: the way the ball comes
export function cushion(a, b, _, w, o, T) { const u = T - o.tc, C = o.C, s = o.s, give = ss(-.01, .16, u) * .20, out = ss(-.22, -.03, u); ankle(s, C, -o.ix, -o.iz, 'side', ak); const g = .05 * (1 - out) - give; setFoot(b, s, ak[0] - o.ix * g, ak[1] + .03 * (1 - ss(0, .16, u)), ak[2] - o.iz * g, w, boot(b, s, -o.ix, -o.iz, 'side')); }
// sole on the ball
export function sole(a, b, _, w, o) { const C = o.C; setFoot(b, o.s, C[0] - o.dx * .10, C[1] + .155, C[2] - o.dz * .10, w, 0); }
// a high ball: thigh or chest give way under it, arms out
export function thigh(a, b, t, w, o, T) { const s = o.s, k = s ? B.calfR : B.calfL, P = b.P, C = o.C, f = b.dir(0, 0, 0, 1), u = ss(0, .15, T - o.tc) * .10; b.leg(s, lerp(P[(k + 1) * 3], C[0] - f[0] * .02, w), lerp(P[(k + 1) * 3 + 1], Math.max(.2, C[1] - .52 - u), w), lerp(P[(k + 1) * 3 + 2], C[2] - f[2] * .02, w)); open2(b, .30 * w); }
export function chest(a, b, t, w) { b.turnLocal(B.spine2, 1, 0, 0, -.22 * w); b.turnLocal(B.chest, 1, 0, 0, -.20 * w); open2(b, .50 * w); }
const open2 = (b, w) => { for (const s of [0, 1]) b.turnLocal(s ? B.armR : B.armL, 0, 0, 1, (s ? -1 : 1) * w); };
// a leg stretched into the way of the ball
export function block(a, b, _, w, o) { setFoot(b, o.s, o.C[0], Math.max(.10, o.C[1] * .85), o.C[2], w * .95, 0); }
// weight and shoulder thrown to one side to send somebody the wrong way. o.d: +1 left, -1 right
export function drop(a, b, _, w, o) { const d = o.d * w; b.turnLocal(B.spine1, 0, 0, 1, .16 * -d); b.turnLocal(B.spine2, 0, 0, 1, .14 * -d); b.turnLocal(B.chest, 0, 1, 0, .22 * d); b.turnLocal(B.spine2, 1, 0, 0, .12 * w); open2(b, .22 * w); }
// one arm up: here I am
export function call(a, b, t, w) { const p = b.at(B.chest, -.24, .60 + .03 * Math.sin(t * 9), .14); b.reach(1, p[0], p[1], p[2], w); }
// from the phase he is in, how many step cycles until foot s comes through
export const until = (ph, s, min = .12) => { let d = (MEET[s] - ph) % 1; if (d < 0) d += 1; while (d < min) d += 1; return d; };
export { LAND };
