// An actor = a person + a body + a story. Gestures, faces and glances are laid over the recorded movement.
import * as THREE from 'three';
import { Body, Flow, B, SOLE } from './body.js';
import { Track, Legs, NOW } from './anim.js';
import { EXPR } from './people.js';
import { clamp, lerp, ss, s5, win, fbm, noise, hash, D2R } from './math.js';
const EI = Object.fromEntries(EXPR.map((e, i) => [e, i]));
// how hard he speeds up (+) or brakes (-) along his way, m/s2
const push = (F, v) => { const l = Math.hypot(F[2], F[3]); return l > .25 ? (F[4] * F[2] + F[5] * F[3]) / l : v > .05 ? Math.hypot(F[4], F[5]) : 0; };
export class Actor {
  constructor(per) { this.per = per; this.body = new Body(per); this.flow = new Flow(); this.k = this.body.legK; this.tr = new Track(this.k); this.name = per.sp.name; this.looks = []; this.faces = []; this.acts = []; this.fin = []; this.talks = []; this.seed = hash(this.name || 'x') % 97; this.effort = .4; this.hold = null; this.vis = null; this.items = []; this.lift = null; }
  reset() { this.tr = new Track(this.k); this.flow = new Flow(); this.looks.length = this.faces.length = this.acts.length = this.fin.length = this.talks.length = this.items.length = 0; this.vis = null; this.lift = null; this.effort = .4; this.body.fresh = true; this.body.springs = null; this.per.ex.fill(0); return this; }
  // who or what to look at from t0 on: a point, a function of time, or another actor
  look(t0, to, w = 1, T = .13) { this.looks.push({ t0, to, w, T }); return this; }
  face(t0, t1, w, fi = .18, fo = .35) { this.faces.push({ t0, t1, w, fi, fo }); return this; }
  talk(t0, t1, loud = 1) { this.talks.push({ t0, t1, loud }); return this; }
  fingers(t0, l, r, T = .09) { this.fin.push({ t0, l, r: r || l, T }); return this; }
  // gesture by name (see GEST) or a function (actor, body, time since start, strength)
  act(name, t0, t1, o = {}) { this.acts.push({ f: typeof name === 'function' ? name : GEST[name], t0, t1, fi: o.fi == null ? .28 : o.fi, fo: o.fo == null ? .32 : o.fo, o }); if (typeof name === 'string' && !GEST[name]) console.warn('no gesture', name); return this; }
  headAt() { const P = this.body.P; return [P[15], P[16] + .07, P[17]]; }
  chestAt() { const P = this.body.P; return [P[9], P[10], P[11]]; }
  update(t) {
    const b = this.body, R = this.tr.rootAt(t), live = !this.tr.seg.length, fl = live ? this.flow.run(R, t) : this.flow.at(this.tr, t); if (live) { NOW.legs = this.legs || (this.legs = new Legs()); NOW.dt = t - this.legs.t; NOW.t = t; NOW.a = push(fl, R.v); } const p = this.tr.at(t); NOW.legs = null; p.y = b.hip(p.y); let give = 0; if (this.lift) { const y = this.lift(t), up = this.lift(t + .09) - y, dn = this.lift(t - .09) - y; p.y += y; give = .052 * ss(.01, .07, up) * ss(.05, 0, y) + .070 * ss(.01, .07, dn) * ss(.06, 0, y); } // knees load before a hop and give when he lands
    const still = p.c[0] > .5 && p.c[1] > .5 && p.y > .84 * this.k ? (1 - ss(.10, .55, R.v)) * (1 - clamp(p.rec)) * (p.plant == null ? 1 : p.plant) * (1 - clamp(R.rec || 0)) : 0; this.still = (this.still || 0) + (still - (this.still || 0)) * (b.fresh || t < b.last ? 1 : 1 - Math.exp(-Math.max(0, t - b.last) / .30));
    let L = null; for (const l of this.looks) if (l.t0 <= t) L = l; let tg = null; if (L && L.to) { const q = typeof L.to === 'function' ? L.to(t) : L.to; tg = q && q.body ? q.headAt() : q; } let lT = L ? L.T : .13; if (tg && this.tr.seg.length) { const g = this.tr.seg[this.tr.segAt(t)], H = g.hit && g.hit(), u = H ? t - H.t : 0; if (H && u > .015 && u < 1.5 && L.t0 < H.t) { tg = [H.x + H.dx * 24 * u, .4 + Math.min(1.5, 7 * u), H.z + H.dz * 24 * u]; lT = .05; } } // eyes on the ball until the boot has met it, then the head comes up and follows it
    this.lk = tg; const w = L ? L.w : 0;
    let F = null; for (const f of this.fin) if (f.t0 <= t) F = f; const dt = Math.max(0, Math.min(.1, t - b.last)), kf = b.fresh || t < b.last ? 1 : 1 - Math.exp(-dt / (F ? F.T : .09)); b.fingers(0, F ? F.l : 'rest', kf); b.fingers(1, F ? F.r : 'rest', kf);
    this.fw = kf; b.pose(p, t, { flow: fl, still: this.still, give, yaw: R.yaw, look: tg, lookW: w, lookT: lT, breath: this.effort, hands: () => { for (const a of this.acts) { if (t < a.t0 || t > a.t1 + a.fo) continue; const g = s5(a.t0, a.t0 + a.fi, t) * (1 - s5(a.t1, a.t1 + a.fo, t)); if (g > .001) a.f(this, b, t - a.t0, g, a.o, t); } } }); this.expr(t); b.finish(t); for (const i of this.items) i(this, t);
  }
  expr(t) {
    const e = this.per.ex; e.fill(0); for (const f of this.faces) { if (t < f.t0 || t > f.t1 + f.fo) continue; const w = ss(f.t0, f.t0 + f.fi, t) * (1 - ss(f.t1, f.t1 + f.fo, t)); for (const k in f.w) e[EI[k]] += f.w[k] * w; }
    // blinking, small twitches, breathing through the mouth when tired, moving lips when talking
    const c = t * .31 + this.seed * .173, i = Math.floor(c), f = (c - i) / .31, bt = (noise(i * 3.7, this.seed) * .5 + .5) * 2.6; const q = f - bt; if (q > 0 && q < .19) e[0] += q < .07 ? q / .07 : 1 - (q - .07) / .12; e[EI.squint] += .10 + .10 * this.effort + .06 * fbm(t * .8, this.seed); e[EI.browDn] += .08 * fbm(t * .5, this.seed + 4); e[EI.smile] += .05 * fbm(t * .4, this.seed + 7); e[EI.open] += Math.max(0, this.effort - .35) * (.24 + .14 * Math.sin(t * (1.5 + this.effort * 1.9)));
    for (const s of this.talks) if (t > s.t0 && t < s.t1) { const m = win(t, s.t0, s.t0 + .12, s.t1 - .15, s.t1), y = Math.max(0, .5 + .5 * Math.sin(t * 13.7 + this.seed) * Math.sin(t * 7.3 + 1)) * (.45 + .55 * noise(t * 3.1, this.seed)); e[EI.open] += m * y * .75 * s.loud; e[EI.grit] += m * (.25 + .3 * noise(t * 5.7, this.seed + 2)) * s.loud; e[EI.pucker] += m * Math.max(0, noise(t * 6.1, this.seed + 5)) * .35; }
    for (let j = 0; j < e.length; j++) e[j] = clamp(e[j], -.4, 1.25); if (e[0] > 1) e[0] = 1;
  }
}
// ---- helpers for gestures. Points are given for the left hand in a bone's own axes and mirrored for the right.
const pt = [0, 0, 0], fd = [0, 0, 0], pm = [0, 0, 0], pl = [0, 0, 0];
export function hand(b, side, bone, p, w, o = {}) { const s = side ? -1 : 1, a = b.at(bone, p[0] * s, p[1], p[2], pt); let F = null, N = null, E = null; if (o.f) { const fb = o.fb == null ? 3 : o.fb; F = b.dir(fb, o.f[0] * s, o.f[1], o.f[2], fd); N = b.dir(fb, o.n[0] * s, o.n[1], o.n[2], pm); } if (o.e) E = b.dir(3, o.e[0] * s, o.e[1], o.e[2], pl); b.reach(side, a[0] + (o.d ? o.d[0] : 0), a[1] + (o.d ? o.d[1] : 0), a[2] + (o.d ? o.d[2] : 0), w, E, F, N); }
export const handTo = (b, side, x, y, z, w, f, n, e) => b.reach(side, x, y, z, w, e || null, f || null, n || null);
const H = B.head, C = B.chest, fg = (b, s, n, w) => b.fingers(s, n, clamp(w * 1.2) * .5);
const both = f => { f(0); f(1); };
// body language on top of the hands: nod, lean, twist (chest axes, radians)
const tilt = (b, x, y, z, w) => { if (x) b.turnLocal(C, 1, 0, 0, x * w); if (y) b.turnLocal(C, 0, 1, 0, y * w); if (z) b.turnLocal(C, 0, 0, 1, z * w); }, nod = (b, x, y, z, w) => { if (x) b.turnLocal(H, 1, 0, 0, x * w); if (y) b.turnLocal(H, 0, 1, 0, y * w); if (z) b.turnLocal(H, 0, 0, 1, z * w); };
const beat = (t, f, sharp = 3) => Math.pow(Math.abs(Math.sin(t * f * Math.PI)), 1 / sharp);
export const GEST = {
  shush(a, b, t, w) { const u = Math.sin(t * 2.2) * .008; nod(b, -.10, .10 * Math.sin(t * 1.4), 0, w); fg(b, 1, 'point', w); hand(b, 1, H, [-.018, -.165 + u, .135], w, { f: [.10, 1, .02], n: [.9, 0, -.3], fb: H, e: [-.7, -.7, -.1] }); },
  ears(a, b, t, w, o) { const q = Math.sin(t * 2.6) * .012; nod(b, .05, 0, .10 * Math.sin(t * 1.1), w); for (const s of o.one ? [1] : [0, 1]) { fg(b, s, 'cup', w); hand(b, s, H, [.150 + q, -.055, -.005], w, { f: [-.28, .90, .16], n: [-.25, .05, 1], fb: H, e: [1, -.15, -.2] }); } },
  ear(a, b, t, w) { GEST.ears(a, b, t, w, { one: 1 }); tilt(b, .10, -.18, -.08, w); },
  mask(a, b, t, w) { const u = ss(.1, .55, t) - ss(1.7, 2.1, t); nod(b, .06, 0, 0, w); fg(b, 1, 'flat', w); hand(b, 1, H, [lerp(.02, .05, u), lerp(-.13, -.035, u), .155], w, { f: [-.95, .22, .10], n: [0, .1, -1], fb: H, e: [.9, -.4, .1] }); },
  calm(a, b, t, w) { const u = beat(t, 1.15, 1.6) * .05; both(s => { fg(b, s, 'open', w); hand(b, s, C, [.20, -.20 - u, .40], w, { f: [-.12, .10, 1], n: [0, -1, .1], e: [.7, -.7, -.3] }); }); nod(b, -.07, .08 * Math.sin(t * 1.3), 0, w); },
  heart(a, b, t, w) { both(s => { fg(b, s, 'cup', w); hand(b, s, C, [.072, .05, .36], w, { f: [-.62, .72, .10], n: [-.2, 0, -1], e: [1, -.35, 0] }); }); },
  sky(a, b, t, w) { nod(b, -.38, 0, 0, w); both(s => { fg(b, s, 'point', w); hand(b, s, C, [.20 + .02 * Math.sin(t * 2), .66, .12], w, { f: [-.05, 1, .05], n: [0, 0, 1], e: [1, -.2, 0] }); }); },
  oneSky(a, b, t, w) { nod(b, -.30, 0, 0, w); fg(b, 1, 'point', w); hand(b, 1, C, [.18, .66, .14], w, { f: [-.05, 1, .05], n: [0, 0, 1], e: [1, -.2, 0] }); },
  spread(a, b, t, w) { const u = .02 * Math.sin(t * 2.1); tilt(b, -.10, 0, 0, w); nod(b, -.10, 0, 0, w); both(s => { fg(b, s, 'open', w); hand(b, s, C, [.62, .06 + u, .12], w, { f: [.92, .25, .15], n: [0, .55, .85], e: [.2, -1, -.4] }); }); },
  wide(a, b, t, w) { const u = beat(t, .9, 1.4) * .06; both(s => { fg(b, s, 'open', w); hand(b, s, C, [.42, -.10 + u, .34], w, { f: [.45, .1, .9], n: [0, 1, .15], e: [.5, -1, -.3] }); }); nod(b, .04, .14 * Math.sin(t * 2.4), 0, w); },
  shrug(a, b, t, w) { b.turnLocal(B.clavL, 0, 0, 1, .22 * w); b.turnLocal(B.clavR, 0, 0, 1, -.22 * w); both(s => { fg(b, s, 'open', w); hand(b, s, C, [.36, -.14, .26], w, { f: [.7, .1, .7], n: [0, 1, .1], e: [.3, -1, -.4] }); }); nod(b, 0, 0, .12, w); },
  headHands(a, b, t, w) { nod(b, .10 + .03 * Math.sin(t * 1.6), .05 * Math.sin(t * .9), 0, w); both(s => { fg(b, s, 'cup', w); hand(b, s, H, [.085, .150, .035], w, { f: [-.72, .30, -.62], n: [-.25, -1, -.05], fb: H, e: [1, .1, .05] }); }); },
  facePalm(a, b, t, w) { nod(b, .32, .10, 0, w); tilt(b, .10, 0, 0, w); fg(b, 1, 'flat', w); hand(b, 1, H, [.005, -.09, .150], w, { f: [-.10, .97, -.12], n: [0, 0, -1], fb: H, e: [.55, -.9, .1] }); },
  faceBoth(a, b, t, w) { nod(b, .42, 0, 0, w); tilt(b, .16, 0, 0, w); both(s => { fg(b, s, 'flat', w); hand(b, s, H, [.055, -.10, .145], w, { f: [-.12, .97, -.10], n: [0, 0, -1], fb: H, e: [.6, -.9, .1] }); }); },
  clap(a, b, t, w, o) { const f = o.f || 2.3, x = Math.abs(Math.sin(t * f * Math.PI)), g = .012 + .13 * Math.pow(x, .8), y = o.high ? .40 : -.10; both(s => { fg(b, s, 'flat', w); hand(b, s, C, [g + .012, y + (s ? -.012 : .012), o.high ? .26 : .36], w, { f: [-.30, .82, .48], n: [-1, -.1, s ? .10 : -.10], e: [.9, -.6, -.1] }); }); },
  fist(a, b, t, w) { const u = beat(t, 2.1, 1.3); tilt(b, .06, -.12, 0, w); fg(b, 1, 'fist', w); hand(b, 1, C, [.20, -.06 + .10 * u, .34], w, { f: [.05, .92, .38], n: [.95, .05, -.1], e: [.5, -1, -.2] }); fg(b, 0, 'fist', w); },
  fists(a, b, t, w) { const u = beat(t, 1.9, 1.4); tilt(b, .10, 0, 0, w); nod(b, -.12, 0, 0, w); both(s => { fg(b, s, 'fist', w); hand(b, s, C, [.27, .02 + .09 * u, .28], w, { f: [-.05, .95, .30], n: [-.9, 0, -.2], e: [.8, -.8, -.2] }); }); },
  thump(a, b, t, w) { const u = Math.pow(Math.abs(Math.sin(t * 2.4 * Math.PI)), .7); fg(b, 1, 'fist', w); hand(b, 1, C, [-.045, -.02, .165 + .16 * u], w, { f: [-.96, .18, .15], n: [0, 0, -1], e: [.7, -.7, .2] }); },
  badge(a, b, t, w) { fg(b, 1, 'pinch', w); hand(b, 1, C, [-.085, -.02, .175], w, { f: [-.9, .35, -.1], n: [0, 0, -1], e: [.7, -.8, .1] }); nod(b, .12, .10, 0, w); },
  kiss(a, b, t, w) { const u = s5(.0, .35, t) - s5(.75, 1.2, t); fg(b, 1, 'pinch', w); const p = [lerp(.28, .015, u), lerp(.42, -.115, u), lerp(.30, .135, u)]; hand(b, 1, H, [p[0], p[1] - (1 - u) * .1, p[2]], w, { f: [-.1 * u, 1, -.05], n: [lerp(-.2, .1, u), 0, lerp(1, -1, u)], fb: H, e: [.8, -.7, 0] }); },
  wrist(a, b, t, w) { fg(b, 0, 'fist', w); fg(b, 1, 'point', w); hand(b, 0, C, [-.03, -.02, .36], w, { f: [-1, .12, .05], n: [0, -.2, -1], e: [1, -.4, 0] }); const k = beat(t, 1.5, 1.2); hand(b, 1, C, [.10, .035 + .035 * k, .47], w, { f: [-.78, -.55, -.25], n: [0, -.8, .4], e: [1, .1, .2] }); nod(b, .10, 0, 0, w); },
  n304(a, b, t, w) { const u = .012 * Math.sin(t * 5); fg(b, 1, 'w3', w); fg(b, 0, 'four', w); hand(b, 1, C, [.155, .16 + u, .33], w, { f: [-.12, 1, .06], n: [0, 0, 1], e: [.8, -.9, 0] }); hand(b, 0, C, [.155, .16 - u, .33], w, { f: [-.12, 1, .06], n: [0, 0, 1], e: [.8, -.9, 0] }); },
  salute(a, b, t, w) { fg(b, 1, 'flat', w); hand(b, 1, H, [.232, -.015, .062], w, { f: [-.86, .50, .02], n: [-.25, -.62, .60], fb: H, e: [1, -.45, .05] }); },
  thumb(a, b, t, w) { fg(b, 1, [[-26, -8, 0], [74, 88, 52], [78, 92, 54], [80, 94, 54], [80, 92, 52], 0], w); hand(b, 1, C, [.24, .02, .44], w, { f: [.1, .05, 1], n: [1, 0, 0], e: [.6, -1, -.2] }); },
  wave(a, b, t, w, o) { const s = o.left ? 0 : 1; fg(b, s, 'open', w); const u = Math.sin(t * 7.5) * .10; hand(b, s, C, [.36 + u, .46, .16], w, { f: [.12 + u * 2.2, 1, 0], n: [0, 0, 1], e: [.9, -.6, 0] }); },
  point(a, b, t, w, o) { const s = o.left ? 0 : 1, q = typeof o.to === 'function' ? o.to(t) : o.to || a.lk || b.at(C, 0, 0, 5), P = b.P, c = s ? 11 : 7, x = q[0] - P[c * 3], y = q[1] - P[c * 3 + 1], z = q[2] - P[c * 3 + 2], l = Math.hypot(x, y, z) || 1, r = b.arm * (.93 + .03 * Math.sin(t * 9)), jab = o.jab ? .10 * beat(t, 1.7, 1.2) : 0; fg(b, s, 'point', w); b.reach(s, P[c * 3] + x / l * (r - jab), P[c * 3 + 1] + y / l * (r - jab) + (o.up || 0), P[c * 3 + 2] + z / l * (r - jab), w, null, [x / l, y / l, z / l], [0, -1, .001]); },
  jab(a, b, t, w, o) { const u = beat(t, o.f || 1.9, 1.5); tilt(b, .14, .10 * Math.sin(t * 3), 0, w); nod(b, .06 * u, 0, 0, w); fg(b, 1, 'point', w); hand(b, 1, C, [.12, .02 + .05 * (1 - u), .36 + .13 * u], w, { f: [-.05, .10, 1], n: [.3, -1, 0], e: [.8, -.7, -.1] }); },
  whistle(a, b, t, w) { fg(b, 1, 'pinch', w); hand(b, 1, H, [.012, -.075, .165], w, { f: [-.35, .45, -.80], n: [-.3, .2, -.9], fb: H, e: [.9, -.6, .2] }); },
  armUp(a, b, t, w, o) { const s = o.left ? 0 : 1; fg(b, s, 'flat', w); hand(b, s, C, [.17, .67, .05], w, { f: [0, 1, 0], n: [0, 0, 1], e: [1, 0, -.2] }); },
  armFwd(a, b, t, w, o) { GEST.point(a, b, t, w, o); fg(b, o.left ? 0 : 1, 'flat', w); },
  shin(a, b, t, w, o) { // clutching the hurt leg
    const s = o.leg === 'l' ? 0 : 1, k = s ? 19 : 15, f = s ? 20 : 16, P = b.P, u = .55 + .05 * Math.sin(t * 5), x = lerp(P[k * 3], P[f * 3], u), y = lerp(P[k * 3 + 1], P[f * 3 + 1], u), z = lerp(P[k * 3 + 2], P[f * 3 + 2], u); both(q => { fg(b, q, 'grip', w); const d = b.dir(0, q ? -.07 : .07, 0, .05); b.reach(q, x + d[0], y + d[1] + .05, z + d[2], w, null); }); },
  back(a, b, t, w) { fg(b, 1, 'flat', w); hand(b, 1, B.pelvis, [.10, .10, -.13], w, { f: [-.7, -.6, -.2], n: [0, 0, 1], fb: 0, e: [1, -.3, -.7] }); },
  knees(a, b, t, w) { both(s => { fg(b, s, 'cup', w); const k = s ? 19 : 15, P = b.P, d = b.dir(0, s ? -.02 : .02, .06, .08); b.reach(s, P[k * 3] + d[0], P[k * 3 + 1] + d[1], P[k * 3 + 2] + d[2], w, null); }); },
  pray(a, b, t, w) { both(s => { fg(b, s, 'flat', w); hand(b, s, C, [.022, .06, .30], w, { f: [-.05, 1, .10], n: [-1, 0, 0], e: [1, -.6, 0] }); }); nod(b, .18, 0, 0, w); },
  camera(a, b, t, w) { both(s => { fg(b, s, 'cup', w); hand(b, s, H, [.085, -.03, .185], w, { f: [-.3, .9, .1], n: [-.95, 0, .1], fb: H, e: [1, -.5, 0] }); }); },
  arrow(a, b, t, w) { const u = s5(.15, .75, t) - s5(.95, 1.05, t); fg(b, 0, 'fist', w); fg(b, 1, 'grip', w); hand(b, 0, C, [.62, .22, .24], w, { f: [.95, .2, .2], n: [0, -.3, -1], e: [.2, -1, -.4] }); hand(b, 1, C, [lerp(-.36, .10, u), .20, lerp(.34, .16, u)], w, { f: [-.95, .1, .1], n: [0, 0, -1], e: [.9, .5, -.4] }); tilt(b, 0, .5, 0, w); },
  // whatever is being carried: both hands on its sides
  carry(a, b, t, w, o) { const q = o.at(t), r = o.r || .12, f = b.dir(0, 1, 0, 0), g = [f[0], f[1], f[2]]; both(s => { fg(b, s, o.fing || 'ball', w); const m = s ? -1 : 1; b.reach(s, q[0] + g[0] * r * m, q[1] + (o.dy || 0), q[2] + g[2] * r * m, w, null, o.up ? [0, 1, 0] : null, o.up ? [-g[0] * m, 0, -g[2] * m] : null); }); },
  hug(a, b, t, w, o) { // arms round a team-mate's back
    const m = o.who.body, q = o.pat ? .02 * Math.sin(t * 11) : 0; both(s => { fg(b, s, 'cup', w); const hi = s === (o.over || 0), p = m.at(C, (s ? .10 : -.10), hi ? .13 : -.10, -.155 - Math.max(0, q)), n = m.dir(C, 0, 0, 1); b.reach(s, p[0], p[1], p[2], w, b.dir(C, s ? -1 : 1, hi ? .1 : -.5, .2).slice(), null, null); }); nod(b, .05, 0, o.over ? -.18 : .18, w); },
  embrace(a, b, t, w, o) { // both arms round someone; in a pile the free hand ruffles the hair
    const m = o.who.body, q = Math.max(0, Math.sin(t * 9 + a.seed)); both(s => { fg(b, s, 'cup', w); let p; if (o.near != null && s !== o.near) p = m.at(H, (s ? .05 : -.05) + .03 * Math.sin(t * 8), .175 + .015 * q, -.03); else p = m.at(C, s ? .11 : -.11, s === (o.near == null ? a.seed % 2 : o.near) ? .12 : -.10, -.150 - .015 * q); b.reach(s, p[0], p[1], p[2], w, b.dir(C, s ? -1 : 1, s ? .1 : -.4, .2).slice(), null, null); }); nod(b, .10, 0, o.near == null ? (a.seed % 2 ? .2 : -.2) : 0, w); },
  shoulder(a, b, t, w, o) { // arm over the next person's shoulders
    const s = o.side, m = o.who.body, p = m.at(C, o.far ? (s ? -.13 : .13) : (s ? .09 : -.09), .165, -.03); fg(b, s, 'cup', w); b.reach(s, p[0], p[1], p[2], w, b.dir(C, s ? -.5 : .5, -.2, -1).slice()); },
  pat(a, b, t, w, o) { const s = o.side == null ? 1 : o.side, m = o.who.body, u = .05 * beat(t, 1.7, 1.3), p = m.at(o.bone || C, o.x || 0, o.y == null ? .12 : o.y, (o.z == null ? -.14 : o.z) - u); fg(b, s, 'flat', w); b.reach(s, p[0], p[1], p[2], w, null); },
  shakeH(a, b, t, w, o) { const m = o.who.body, x = (b.P[33] + m.P[33]) / 2, y = (b.P[34] + m.P[34]) / 2 - .30 + .035 * Math.sin(t * 9) * ss(.2, .4, t), z = (b.P[35] + m.P[35]) / 2, dx = m.P[33] - b.P[33], dz = m.P[35] - b.P[35], l = Math.hypot(dx, dz) || 1; fg(b, 1, 'cup', w); b.reach(1, x - dx / l * .085, y, z - dz / l * .085, w, null, [dx / l, .05, dz / l], [dz / l, 0, -dx / l]); },
  dance(a, b, t, w) { const u = Math.sin(t * Math.PI * 2 * 1.05), v = Math.cos(t * Math.PI * 2 * 1.05); tilt(b, .05, .22 * u, .10 * v, w); both(s => { const m = s ? -1 : 1; fg(b, s, 'fist', w); hand(b, s, C, [.24 + .05 * u * m, -.06 + .10 * u * m, .30], w, { e: [.9, -.7, -.2] }); }); },
  shine(a, b, t, w, o) { const u = Math.sin(t * 7); nod(b, .28, 0, 0, w); fg(b, 1, 'flat', w); fg(b, 0, 'cup', w); const q = o.at(t); b.reach(1, q[0] + .08 * u, q[1] + .06, q[2], w, null); b.reach(0, q[0], q[1] - .02, q[2] - .06, w, null); },
  drink(a, b, t, w) { nod(b, -.25, 0, 0, w); fg(b, 1, 'grip', w); hand(b, 1, H, [.03, -.05, .20], w, { f: [-.3, .5, -.6], n: [-.9, .1, 0], fb: H, e: [.8, -.6, .2] }); },
  noddy(a, b, t, w) { nod(b, .16 * Math.sin(t * 6.5), 0, 0, w); }, nope(a, b, t, w) { nod(b, .05, .30 * Math.sin(t * 7), 0, w); }, bowed(a, b, t, w) { nod(b, .45, 0, 0, w); tilt(b, .16, 0, 0, w); }, proud(a, b, t, w) { nod(b, -.16, 0, 0, w); tilt(b, -.10, 0, 0, w); },
  lean(a, b, t, w, o) { tilt(b, o.x || 0, o.y || 0, o.z || 0, w); }, snap(a, b, t, w) { /* header: arch back, then whip through the ball */ const h = .32, u = -s5(0, h * .8, t) * .42 + s5(h * .8, h + .09, t) * .95 - s5(h + .12, h + .5, t) * .53; tilt(b, u * .75, 0, 0, 1); nod(b, u * .55, 0, 0, 1); }
};
