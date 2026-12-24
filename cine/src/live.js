// Ordinary play as a television picture. The match engine says who has the ball, where it goes and when something happens;
// this layer lets 22 bodies live it: runs with weight behind them, pressing, covering, passing, trapping. Nothing in here can change a result.
import * as THREE from 'three';
import { Show } from './show.js';
import { B } from './body.js';
import { clip, sample, newPose, blend, gait, strideAt } from './anim.js';
import { G } from './mats.js';
import { styleOf, V, P } from './ego.js';
import { SETS } from './sets.js';
import { clamp, lerp, wrapA, ss, s5, fbm, noise, hash, qaxis, qmul } from './math.js';
const PW = 105, PH = 68, hyp = Math.hypot, yq = new Float32Array(8), gp = newPose();
// ---- the ball. Grass takes AL m/s2 plus a share BE of its speed every second; a dribbled ball is held back more (it sinks into the grass after each tap)
const RB = .11, AL = .7, BE = .22, TAP = 1.15;
const launch = (L, T, be = BE, al = AL) => (L + al * T / be) * be / (1 - Math.exp(-be * T)) - al / be; // speed that covers L metres in T seconds
const rolled = (v0, t, be = BE, al = AL) => (v0 + al / be) * (1 - Math.exp(-be * t)) / be - al * t / be;
const SOLO = { back: ['back', 0], side: ['sideR', 0], sideL: ['sideR', 1] };
// clip root -> grass
function put(o, x, z, yaw, k) { const c = Math.cos(yaw), s = Math.sin(yaw), px = o.x * k, pz = o.z * k; o.x = x + px * c + pz * s; o.z = z - px * s + pz * c; qaxis(yq, 0, 0, 1, 0, yaw); qmul(yq, 4, yq, 0, o.q, 0); o.q.set(yq.subarray(4, 8), 0); return o; }
// a curve through [time, value...] keys
function keys(K, t, o) { let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++; const a = K[Math.max(0, i - 1)], b = K[i], c = K[i + 1], d = K[Math.min(K.length - 1, i + 2)], f = clamp((t - b[0]) / (c[0] - b[0])), f2 = f * f, f3 = f2 * f; for (let j = 1; j < b.length; j++) { const m0 = (c[j] - a[j]) / Math.max(.01, c[0] - a[0]) * (c[0] - b[0]), m1 = (d[j] - b[j]) / Math.max(.01, d[0] - b[0]) * (c[0] - b[0]); o[j - 1] = (2 * f3 - 3 * f2 + 1) * b[j] + (f3 - 2 * f2 + f) * m0 + (3 * f2 - 2 * f3) * c[j] + (f3 - f2) * m1; } return o; }
const KICK = [[-.26, -.10, .02], [-.12, -.52, .30], [0, -.15, .10], [.10, .42, .26], [.20, .58, .44], [.42, .15, .14]], LONG = [[-.32, -.10, .02], [-.14, -.74, .52], [0, -.15, .10], [.11, .62, .55], [.22, .78, .92], [.52, .15, .16]], ko = [0, 0];
// a leg swings through the ball while the rest of the body keeps running
function swing(a, b, t, w, o) { const s = o.right ? 1 : 0, f = s ? B.footR : B.footL, P = b.P, C = o.at, K = o.long ? LONG : KICK, u = t + K[0][0]; keys(K, u, ko); const x = C[0] + o.dx * ko[0], y = Math.max(.06, .02 + ko[1]), z = C[2] + o.dz * ko[0], tw = (ss(-.30, -.10, u) - 1.9 * ss(-.10, .16, u) + .9 * ss(.16, .5, u)) * (o.long ? .42 : .24) * (s ? 1 : -1); b.turnLocal(B.chest, 0, 1, 0, tw * w); if (o.long) b.turnLocal(B.spine2, 1, 0, 0, (-.16 * ss(-.32, -.10, u) + .34 * ss(-.08, .2, u) - .18 * ss(.2, .5, u)) * w); b.leg(s, lerp(P[f * 3], x, w), lerp(P[f * 3 + 1], y, w), lerp(P[f * 3 + 2], z, w)); }
// the foot goes out to meet the ball and gives way with it
function trap(a, b, t, w, o) { const s = o.right ? 1 : 0, f = s ? B.footR : B.footL, P = b.P, C = o.at, give = ss(.20, .42, t) * .22; b.leg(s, lerp(P[f * 3], C[0] - o.dx * (.10 - give), w), lerp(P[f * 3 + 1], .13 + .05 * (1 - give * 4), w), lerp(P[f * 3 + 2], C[2] - o.dz * (.10 - give), w)); }

// a tap while running: the foot in the air reaches the back of the ball
function tap(a, b, t, w, o) { const s = o.right ? 1 : 0, f = s ? B.footR : B.footL, P = b.P, C = o.at; b.leg(s, lerp(P[f * 3], C[0] - o.dx * .17, w), lerp(P[f * 3 + 1], .11, w), lerp(P[f * 3 + 2], C[2] - o.dz * .17, w)); }
// a high ball: the chest gives way under it, or the thigh comes up
function chest(a, b, t, w, o) { if (o.thigh) { const s = o.right ? 1 : 0, f = s ? B.footR : B.footL, P = b.P; b.leg(s, lerp(P[f * 3], o.at[0], w * .9), lerp(P[f * 3 + 1], Math.max(.15, o.at[1] - .42), w * .9), lerp(P[f * 3 + 2], o.at[2], w * .9)); } b.turnLocal(B.spine2, 1, 0, 0, -.20 * w); b.turnLocal(B.chest, 1, 0, 0, -.18 * w); for (const s of [0, 1]) b.turnLocal(s ? B.armR : B.armL, 0, 0, 1, (s ? -1 : 1) * .35 * w); }

// one arm up: here I am
function call(a, b, t, w) { const p = b.at(B.chest, -.24, .60 + .03 * Math.sin(t * 9), .14); b.reach(1, p[0], p[1], p[2], w); }
const SPOTS = [[0, 0], [5, 0], [-5, 0], [0, 6], [0, -6], [4, 5], [4, -5]];

class Runner {
  constructor(a, sd, i, role, x, z) {
    Object.assign(this, { a, sd, i, role, x, z, vx: 0, vz: 0, v: 0, ax: 0, az: 0, yaw: sd ? -Math.PI / 2 : Math.PI / 2, tx: x, tz: z, vm: 2, go: false, slack: 1.2, st: 'std', old: null, fw: 1, stT: 9, ph: hash(a.name + i) % 97 / 97, fl: 0, one: null, idle: 'idle', idle0: 'idle', iw: 1, face: null, k: a.k, seed: hash(a.name) % 997, burst: 0, bx: 0, bz: 0, skt: 0, su: 0, sv: 0, t: 0, near: false });
    this.A = newPose(); this.C = newPose(); this.D = newPose(); this.O = newPose(); this.adopt(a);
  }
  adopt(a) { this.a = a; this.k = a.k; a.tr = { seg: [], at: () => this.pose(), rootAt: () => ({ x: this.x, z: this.z, yaw: this.yaw, v: this.v }) }; a.looks = [{ t0: -1, to: () => this.gz, w: .85, T: .16 }]; a.effort = .55; a.body.fresh = true; }
  set(x, z, yaw) { this.x = this.tx = x; this.z = this.tz = z; this.vx = this.vz = this.v = this.ax = this.az = 0; if (yaw != null) this.yaw = yaw; this.go = false; this.one = null; this.st = 'std'; this.fw = 1; this.fl = 0; this.a.acts.length = 0; this.a.body.fresh = true; }
  style(n) { if (n === this.st) return; if (this.stT < .28) return; this.old = this.st; this.ofl = this.fl; this.st = n; this.fw = 0; this.stT = 0; }
  // a recorded action takes over from exactly where he is now
  play(name, o = {}) {
    const c = clip(name), from = o.from || 0, m = !!o.mirror; sample(c, from, gp, m); gp.x *= o.sx || 1; const f = 2 * Math.atan2(gp.q[1], gp.q[3]), yaw = o.yaw != null ? o.yaw : wrapA(this.yaw - f), cy = Math.cos(yaw), sy = Math.sin(yaw), k = this.k;
    this.one = { c, t0: this.t, from, to: o.to || c.dur, rate: o.rate || 1, m, ex: o.ex || 0, sx: o.sx || 1, dy: o.dy || null, sh: o.shift || null, yaw: o.at ? o.at.yaw : yaw, x: o.at ? o.at.x : this.x - (gp.x * cy + gp.z * sy) * k, z: o.at ? o.at.z : this.z - (-gp.x * sy + gp.z * cy) * k, fi: o.fi || .16, fo: o.fo || .24, out: 0, lx: this.x, lz: this.z, ly: this.yaw, lvx: this.vx, lvz: this.vz, keep: o.keep }; return this.one;
  }
  rootOne(T) { const q = this.one, k = this.k, cy = Math.cos(q.yaw), sy = Math.sin(q.yaw); sample(q.c, T, gp, q.m); gp.x *= q.sx; if (q.sh) gp.z += q.sh(T); return [q.x + (gp.x * cy + gp.z * sy) * k, q.z + (-gp.x * sy + gp.z * cy) * k, wrapA(q.yaw + 2 * Math.atan2(gp.q[1], gp.q[3]))]; }
  move(dt, ball, t) {
    this.t = t; if (dt <= 0) return; this.stT += dt; this.fw = Math.min(1, this.fw + dt / .22); this.iw = Math.min(1, this.iw + dt / .5);
    if (this.one && !this.one.out) { // the recording leads
      const q = this.one, T = q.from + (t - q.t0) * q.rate, r = this.rootOne(Math.min(T, q.to)); this.vx = (r[0] - this.x) / dt; this.vz = (r[1] - this.z) / dt; const v = hyp(this.vx, this.vz), m = 8.4; if (v > m) { this.vx *= m / v; this.vz *= m / v; } this.v = Math.min(v, m); this.x = r[0]; this.z = r[1]; this.yaw = r[2]; q.lx += q.lvx * dt; q.lz += q.lvz * dt; this.ph += this.v * dt / 2.6; if (T >= q.to - q.fo * q.rate) { q.out = t; this.st = 'std'; this.fw = 1; this.fl = this.v > 2.6 ? 3.2 : 0; this.stT = 9; this.go = true; } return;
    }
    if (this.one && t - this.one.out > this.one.fo) this.one = null;
    const dx = this.tx - this.x, dz = this.tz - this.z, d = hyp(dx, dz); if (!this.go && d > this.slack) this.go = true; else if (this.go && d < .30 && this.v < 1.2) this.go = false;
    // speed he would like: never faster than he can still brake from
    let w = this.go ? Math.min(this.vm, Math.sqrt(2 * 4.4 * Math.max(0, d - .12)) + (this.through ? this.vm * .7 : 0)) : 0; const ux = d > 1e-3 ? dx / d : 0, uz = d > 1e-3 ? dz / d : 0; let ax = (ux * w - this.vx) / .26, az = (uz * w - this.vz) / .26; const al = hyp(ax, az), up = ax * this.vx + az * this.vz > 0, mx = up ? lerp(5.6, 2.6, clamp(this.v / 8.4)) : 7.4; if (al > mx) { ax *= mx / al; az *= mx / al; }
    this.vx += ax * dt; this.vz += az * dt; this.x += this.vx * dt; this.z += this.vz * dt; const v = this.v = hyp(this.vx, this.vz), kf = 1 - Math.exp(-dt / .12); this.ax += (ax - this.ax) * kf; this.az += (az - this.az) * kf;
    // which way the chest points, and with that which steps he takes
    const vy = v > .12 ? Math.atan2(this.vx, this.vz) : this.yaw, by = this.face != null ? this.face : Math.atan2(ball[0] - this.x, ball[2] - this.z); let fy = vy, st = 'std';
    if (v < .25) { fy = by; st = this.st; } else if (v < 2.5 && w < 2.7 && !this.lead) { const r = Math.abs(wrapA(by - vy)); if (r > 2.25) { st = 'back'; fy = vy + Math.PI; } else if (r > 1.05) { const R = Math.abs(wrapA(by - vy - Math.PI / 2)) < Math.abs(wrapA(by - vy + Math.PI / 2)); st = R ? 'side' : 'sideL'; fy = vy + (R ? 1 : -1) * Math.PI / 2; } }
    this.style(st); if (this.st === 'back' && v > .25) fy = vy + Math.PI; else if (this.st === 'side' && v > .25) fy = vy + Math.PI / 2; else if (this.st === 'sideL' && v > .25) fy = vy - Math.PI / 2; const e = wrapA(fy - this.yaw), mr = lerp(6.6, 3.9, clamp(v / 7)) * dt; this.yaw = wrapA(this.yaw + clamp(e * (1 - Math.exp(-dt / .10)), -mr, mr));
    if (this.st === 'std') { if (v > 2.9 || w > 3.0) this.fl = 3.2; else if (v < .4) this.fl = 0; } this.ph += v * dt / (this.stride(this.st) * this.k);
  }
  stride(st) { return SOLO[st] ? clip(SOLO[st][0]).s : strideAt(Math.max(.05, this.v), 'std', this.fl); }
  steps(st, fl, o) { const S = SOLO[st]; if (S) { const c = clip(S[0]); sample(c, this.ph * c.dur, o, !!S[1]); return o; } return gait(Math.max(.05, this.v), this.ph, 'std', o, fl); }
  rest(n) { if (n === this.idle || this.iw < 1) return; this.idle0 = this.idle; this.idle = n; this.iw = 0; }
  pose() {
    const o = this.O, wi = 1 - ss(.10, .55, this.v), q = this.one; let x = this.x, z = this.z, yaw = this.yaw; if (q && !q.out) { x = q.lx; z = q.lz; yaw = q.ly; }
    const wq = q ? q.out ? 1 - s5(0, 1, (this.t - q.out) / q.fo) : s5(0, 1, (this.t - q.t0) / q.fi) : 0;
    if (wq < .999) {
      if (wi < .999) { this.steps(this.st, this.fl, o); if (this.fw < .999 && this.old) { this.steps(this.old, this.ofl, this.C); blend(o, this.C, o, ss(0, 1, this.fw)); } }
      if (wi > .001) { const D = this.D, s = this.seed * .31; let c = clip(this.idle); sample(c, this.t + s, D); if (this.iw < .999) { c = clip(this.idle0); sample(c, this.t + s, this.C); blend(D, this.C, D, ss(0, 1, this.iw)); } blend(o, o, D, wi); if (wi >= .999) blend(o, D, D, 0); }
      put(o, x, z, yaw, this.k); const al = hyp(this.ax, this.az), fw = this.st === 'std' ? .020 * Math.max(0, this.v - 3) : 0; const lx = this.ax / 9.8 * .55 + Math.sin(yaw) * fw + this.bx, lz = this.az / 9.8 * .55 + Math.cos(yaw) * fw + this.bz, l = hyp(lx, lz); if ((al > .05 || hyp(this.bx, this.bz) > .01) && l > .003) { const m = Math.min(l, .34); qaxis(yq, 0, lz / l, 0, -lx / l, m); qmul(yq, 4, yq, 0, o.q, 0); o.q.set(yq.subarray(4, 8), 0); } o.plant = 1;
    }
    if (wq > .001) { const T = Math.min(q.to, q.from + (this.t - q.t0) * q.rate), E = this.A; sample(q.c, T, E, q.m, q.ex); E.x *= q.sx; if (q.sh) E.z += q.sh(T); if (q.dy) E.y += q.dy(T); put(E, q.x, q.z, q.yaw, this.k); E.plant = q.dy ? 0 : 1; if (wq >= .999) return E; blend(o, o, E, wq); }
    return o;
  }
}

export class Live {
  constructor(eng) { this.e = eng; this.R = [[], []]; this.off = []; this.t = 0; this.q = []; this.act = null; this.bp = [52.5, .11, 34]; this.bv = [0, 0, 0]; this.b = { m: 'dead' }; this.car = null; this.poss = 0; this.think = 0; this.cx = 52.5; this.cz = 34; this.cvx = this.cvz = 0; this.bl = [{ u: 30, v: 0 }, { u: 30, v: 0 }]; this.pr = [null, null]; this.gt = 3; this.mx = 52.5; this.mz = 34; this.calmv = 5; this.hy = 0; this.zoom = 1; this.zv = 0; this.rate = 1; this.lock = null; this.lk = 0; this.ready = false; this.seen = -9; this.names = [[], []]; this.swap = 0; this.ch = .25; this.fxs = []; this.set = null; this.word = null; this.ink = null; this.slow = 1; }
  // everyone on the pitch, dressed once and used again by the cutscenes
  async open(L, o) {
    const S = { type: 'live', name: '', side: 0, dur: 1e6, seed: 7, teams: o.teams, nos: o.nos }, sh = this.sh = new Show(this.e, S), list = []; this.L = L; this.o = o;
    for (const sd of [0, 1]) L.T2[sd].forEach((q, i) => { if (!q.off && q.p.name && q.p.name !== 'Empty') list.push({ name: q.p.name, side: sd, role: q.p.role === 'GK' ? 'gk' : 'player', far: 1, slot: i }); }); const low = this.e.tier === 'low'; list.push({ name: 'Referee', male: true, role: 'ref', skin: '#c98b62', far: 1, x: 'ref' }); if (!low) { list.push({ name: 'Linesman A', male: true, role: 'ref', skin: '#dfb491', far: 1, x: 'la' }, { name: 'Linesman B', male: false, role: 'ref', skin: '#a56f4a', far: 1, x: 'lb' }); (o.mgrs || []).forEach((m, i) => m && list.push({ name: m, role: 'mgr', side: i, far: 1, x: 'm' + i })); }
    const A = await sh.cast(list); if (this.dead) return this; A.forEach((a, n) => { const d = a.d; if (d.x) { const r = new Runner(a, d.x[0] === 'm' ? +d.x[1] : 0, 0, d.x, 52.5, 40); this.off.push(r); } else { const q = L.T2[d.side][d.slot]; this.R[d.side][d.slot] = new Runner(a, d.side, d.slot, q.p.role, q.x, q.y); this.names[d.side][d.slot] = q.p.name; } }); this.ready = true; this.place(L); return this;
  }
  all() { return this.R[0].concat(this.R[1]).filter(Boolean); }
  on(sd) { const T = this.L.T2[sd]; return this.R[sd].filter((r, i) => r && T[i] && !T[i].off); }
  // someone came on: his kit is made while the other one walks off
  async change(sd, i, name) { if (this.swap) return; this.swap = 1; try { const [a] = await this.sh.cast([{ name, side: sd, role: this.L.T2[sd][i].p.role === 'GK' ? 'gk' : 'player', far: 1 }]); const r = this.R[sd][i]; if (r) { r.a.per.group.visible = false; r.adopt(a); } else this.R[sd][i] = new Runner(a, sd, i, this.L.T2[sd][i].p.role, this.L.T2[sd][i].x, this.L.T2[sd][i].y); this.names[sd][i] = name; } catch (e) { console.warn('live change', e); } this.swap = 0; }
  // after a cutscene (or at kick-off) everybody is already where he should be: nobody saw him walk there
  place(L) {
    this.q.length = 0; this.act = L.act; this.set = null; this.kk = null; this.steal = null; this.rc = null; this.fxs.length = 0; this.word = this.ink = null; for (const r of this.all()) r.sp = 0; this.lock = null; this.lk = 0; this.rate = 1; const ko = L.reset || L.now < 900 || Math.abs(L.ball.x - 52.5) < .02 && Math.abs(L.ball.y - 34) < .02; this.poss = L.poss; const h = this.R[L.poss][L.hold]; this.bp = ko ? [52.5, .11, 34] : [L.ball.x, .11, L.ball.y]; this.bv = [0, 0, 0]; for (const o of this.bl) o.on = 0; this.brain(L);
    for (const r of this.all()) { let x = r.tx, z = r.tz; if (ko) { const q = L.T2[r.sd][r.i], u = Math.min(51, 6 + (r.sd ? PW - q.bx : q.bx) * .84); x = r.sd ? PW - u : u; z = q.by; if (r.sd !== L.poss) { const dx = x - 52.5, dz = z - 34, d = hyp(dx, dz) || 1; if (d < 9.6) { x = 52.5 + dx / d * 9.8; z = 34 + dz / d * 9.8; } } } r.set(x, z, Math.atan2(this.bp[0] - x, this.bp[2] - z)); }
    if (h) { const s = L.poss ? 1 : -1; if (ko) { h.set(52.5 + s * .55, 34.15, s > 0 ? -Math.PI / 2 : Math.PI / 2); const m = this.on(L.poss).filter(r => r !== h && r.role !== 'GK').sort((a, b) => hyp(a.x - 52.5, a.z - 34) - hyp(b.x - 52.5, b.z - 34))[0]; if (m) m.set(52.5 + s * 1.2, 37.4, Math.PI * .98); } else h.set(this.bp[0] + s * .5, this.bp[2], L.poss ? -Math.PI / 2 : Math.PI / 2); this.carry(h); } else { this.car = null; this.b = { m: 'dead' }; }
    for (const r of this.off) { if (r.role === 'ref') r.set(this.bp[0] - 9, clamp(this.bp[2] + 8, 6, 62), 0); else if (r.role[0] === 'm') { r.set(r.sd ? 60.5 : 44.5, 70.7, Math.PI); r.idle = r.sd ? 'folded' : 'akimbo'; } else { const a = r.role === 'la'; r.set(a ? 79 : 26, a ? 69.0 : -1.0, a ? Math.PI : 0); } } this.snap(); this.think = 0;
  }
  // ---- what the match engine does, turned into football
  sync(L) {
    for (const sd of [0, 1]) L.T2[sd].forEach((q, i) => { if (!q.off && q.p.name && q.p.name !== 'Empty' && this.names[sd][i] !== q.p.name) this.change(sd, i, q.p.name); });
    const a = L.act; if (a && a !== this.act) { this.act = a; const by = this.R[L.poss][L.hold], e = { k: a.kind, by, T: a.dur / 1000, x: a.to.x, z: a.to.y, ev: a.ev, sd: L.poss };
      if (a.kind === 'pass') { let b = 1.2; for (const s of [0, 1]) L.T2[s].forEach((q, i) => { const d = hyp(q.x - a.to.x, q.y - a.to.y); if (d < b && !q.off && this.R[s][i] !== by) { b = d; e.to = this.R[s][i]; } }); if (!e.to) { let m = 1e9; for (const r of this.on(1 - L.poss)) { const d = hyp(r.x - e.x, r.z - e.z); if (r.role !== 'GK' && d < m) { m = d; e.to = r; } } e.clear = 1; const T = L.T2, h = T[L.poss][L.hold]; let bi = 0; T[1 - L.poss].forEach((q, i) => { const o = T[1 - L.poss][bi]; if (!q.off && q.p.role !== 'GK' && hyp(q.x - h.x, q.y - h.y) < hyp(o.x - h.x, o.y - h.y)) bi = i; }); e.tk = this.R[1 - L.poss][bi]; if (e.to === e.tk) e.to = this.on(1 - L.poss).filter(r => r.role !== 'GK' && r !== e.tk).sort((p, q) => hyp(p.x - e.x, p.z - e.z) - hyp(q.x - e.x, q.z - e.z))[0]; } }
      if (this.q.length > 1) this.q.splice(0, this.q.length - 1); this.q.push(e); if (a.ev) this.focusOn(e); }
  }
  // the scorer-to-be: the rest of the ground fades, his colours light up
  focusOn(e) { if (!e.by) return; if (!this.lock || this.lock.r !== e.by) this.lock = { r: e.by, t0: this.t, st: styleOf(e.by.a.name, { gk: e.by.role === 'GK' }), k: e.k }; if (e.k === 'shot') { this.lock.hot = this.t; this.lock.hit = 0; } }
  // r has the ball: from now on it only moves when he touches it. It never jumps to him - he goes to it
  carry(r) { const h = this.b.m === 'hands'; this.car = r; this.poss = r.sd; this.b = { m: 'carry', t0: this.t, tn: this.t, be: TAP, ux: r.sd ? -1 : 1, uz: 0, w: 2, f: 0 }; if (h) this.bv = [(r.sd ? -1 : 1) * 1.6, -.4, 0]; r.lead = 0; r.through = 0; r.face = null; this.plan = null; this.think = 0; this.held = this.t; }
  // is it really under his foot?
  get ctl() { const r = this.car, p = this.bp; return !!r && this.b.m === 'carry' && !(r.one && !r.one.out) && p[1] < .4 && hyp(p[0] - r.x, p[2] - r.z) < .98 + .05 * r.v; }
  // a ball that nobody holds: air, gravity, bounces, grass
  free(dt, al = AL, be = BE) {
    const p = this.bp, v = this.bv; let n = Math.max(1, Math.ceil(dt / .009)); const h = dt / n; while (n--) {
      const d = 1 - .013 * hyp(v[0], v[1], v[2]) * h; v[0] *= d; v[1] *= d; v[2] *= d; if (p[1] <= RB + .004 && Math.abs(v[1]) < .35) { const q = hyp(v[0], v[2]), w = q > 1e-4 ? Math.max(0, q - (al + be * q) * h) / q : 0; v[0] *= w; v[2] *= w; v[1] = 0; p[1] = RB; } else v[1] -= 9.81 * h;
      for (let i = 0; i < 3; i++) p[i] += v[i] * h; if (p[1] < RB) { p[1] = RB; if (v[1] < -.7) { v[1] *= -.60; v[0] *= .76; v[2] *= .76; } else v[1] = 0; }
      if (p[0] < -3.4 || p[0] > 108.4) { p[0] = clamp(p[0], -3.4, 108.4); v[0] *= -.28; v[2] *= .7; } if (p[2] < -3.2 || p[2] > 71.6) { p[2] = clamp(p[2], -3.2, 71.6); v[2] *= -.28; v[0] *= .7; }
    }
  }
  // the man on the ball goes where he wants to go, but by way of the ball
  steer(r) {
    const c = this.b, p = this.bp, v = this.bv, d = r.sd ? -1 : 1, G = this.plan; if (r.one && !r.one.out) return; let x, z, vm; if (G && this.t < G.t1) { x = G.x; z = G.z; vm = G.vm; }
    else { let fx = d, fz = (34 - r.z) * .015, pr = 0; for (const q of this.on(1 - r.sd)) { const ex = r.x - q.x, ez = r.z - q.z, l = hyp(ex, ez) || 1; if (l < 5) { const k = (5 - l) / 5; pr = Math.max(pr, k); fx += ex / l * k * 1.7; fz += ez / l * k * 1.7; } } const l = hyp(fx, fz) || 1; x = r.x + fx / l * 3; z = r.z + fz / l * 3; vm = 1.9 + 1.6 * pr; } // no order yet: a few quiet steps, away from whoever comes close
    x = clamp(x, 1.4, PW - 1.4); z = clamp(z, 1.4, PH - 1.4); const gx = x - r.x, gz = z - r.z, gl = hyp(gx, gz), T = clamp(c.tn - this.t, 0, .5), k = (1 - Math.exp(-c.be * T)) / c.be; if (gl > .25) { c.ux = gx / gl; c.uz = gz / gl; } c.w = gl > .25 ? vm : 0;
    const bx = p[0] + v[0] * k, bz = p[2] + v[2] * k, ex = bx - r.x, ez = bz - r.z, bd = hyp(ex, ez) || 1, off = (ex * c.ux + ez * c.uz) / bd; r.go = true; r.lead = 1; r.slack = .2; if (bd > 1.35 + .10 * r.v || bd > .62 && off < .72) { r.tx = bx - c.ux * .40; r.tz = bz - c.uz * .40; r.vm = Math.max(vm, bd > 2.4 ? 6.6 : 3.4); r.through = bd > 1.8 ? 1 : 0; } else { r.tx = x; r.tz = z; r.vm = vm; r.through = gl > .25 ? 1 : 0; }
  }
  // one touch: the ball goes to where his next foot will be in T seconds, and he runs after it
  touch(r, T, hop = 0) {
    const c = this.b, p = this.bp, v = this.bv, w = c.w ? lerp(r.v, Math.max(r.v * .8, c.w), .45) : 0, vx = r.vx * .45 + c.ux * w * .55, vz = r.vz * .45 + c.uz * w * .55; if (T == null) T = w > .8 ? clamp((w > 5.4 ? 1.5 : 1) * r.stride('std') * r.k / w, .40, 1.0) : .5;
    c.f ^= 1; const sd = (c.f ? -1 : 1) * .07, x = r.x + vx * T + c.ux * (.44 + .035 * w) - c.uz * sd - p[0], z = r.z + vz * T + c.uz * (.44 + .035 * w) + c.ux * sd - p[2], D = hyp(x, z) || 1e-3, s = Math.min(launch(D, T, TAP, 0), 13); v[0] = x / D * s; v[2] = z / D * s; v[1] = hop; c.be = TAP; c.t0 = this.t; c.tn = this.t + T * .95; c.tap = 0;
  }
  dribble(c, r, dt) {
    const p = this.bp, v = this.bv, t = this.t; this.free(dt, .15, c.be); if (this.kk || this.set) return; const dx = p[0] - r.x, dz = p[2] - r.z, d = hyp(dx, dz), al = dx * c.ux + dz * c.uz, R = .64 + .055 * r.v, sp = hyp(v[0], v[2]); if (p[1] > .42 || r.one && !r.one.out) return;
    if (!c.tap && c.w && t > c.tn - .13 && d < R + .35) { c.tap = 1; const right = dx * Math.cos(r.yaw) - dz * Math.sin(r.yaw) < 0; r.a.acts.push({ f: tap, t0: t, t1: t + .16, fi: .11, fo: .15, o: { right, dx: c.ux, dz: c.uz, at: p } }); }
    if (c.w ? t >= c.tn && d < R || al < .20 && d < R && t - c.t0 > .16 : d < R && (sp > .5 && t - c.t0 > .3 || d > .72)) this.touch(r);
  }
  // the first touch takes the pace off the ball and lays it in his path. y: how high he meets it
  receive(r) {
    const y = this.bp[1], hd = this.b.hd; this.carry(r); this.steer(r); this.cue('pass', .1); if (hd) { const d = r.sd ? -1 : 1; this.bv = [d * (4.2 + 1.6 * noise(this.t, 2)), 1.3, (34 - r.z) * .05]; this.b.tn = this.t + .5; return; }
    this.touch(r, y > .5 ? .55 : .62, y > .9 ? .5 : y > .35 ? 0 : .55);
  }
  // pass, clearance, long ball: how long it is in the air and how high it goes
  static time(L) { return L < 25 ? .10 + L / (10.5 + L * .30) : Math.sqrt(8 * Live.apex(L) / 9.81) * 1.10; }
  static reach(T) { T += .25; return T < 1.5 ? 2.3 * T * T : 5.2 + 7 * (T - 1.5); } // how far somebody gets while the ball is on its way
  static apex(L) { return clamp((L - 14) * .22, 1.6, 9); }
  kick(e) {
    const r = this.car; if (!r) return; const to = e.to; let p, T, dist; const aim = m => { const k = .75, s = m.sd === r.sd ? (m.sd ? -1 : 1) * (m.role === 'ATT' && m.v > 3 ? 3.2 : 1.0) : 0; let T = Live.time(hyp(m.x - r.x, m.z - r.z)); const q = [clamp(m.x + m.vx * T * k + s, 1.5, PW - 1.5), .11, clamp(m.z + m.vz * T * k, 1.2, PH - 1.2)]; return q; };
    if (e.k === 'shot') { p = [e.x, e.ev ? 1.2 : 1.5 + 2.2 * noise(this.t, 3), e.z]; }
    else if (!to) p = [e.x, .11, e.z];
    else if (to.sd !== r.sd && !e.clear) { // he meant a team-mate, the other one steps in front
      let m = null, b = -1; for (const c of this.on(r.sd)) if (c !== r && c.role !== 'GK') { const dx = c.x - r.x, dz = c.z - r.z, d = hyp(dx, dz) || 1, ex = to.x - r.x, ez = to.z - r.z, f = hyp(ex, ez) || 1, k = (dx * ex + dz * ez) / d / f; if (d > f * .8 && k > b) { b = k; m = c; } } const g = m && b > .55 ? aim(m) : aim(to), dx = g[0] - r.x, dz = g[2] - r.z, l2 = dx * dx + dz * dz || 1, u = clamp(((to.x - r.x) * dx + (to.z - r.z) * dz) / l2, .35, .92); p = [r.x + dx * u, .11, r.z + dz * u]; T = Live.time(hyp(p[0] - r.x, p[2] - r.z)); if (hyp(p[0] - to.x - to.vx * .3, p[2] - to.z - to.vz * .3) > Live.reach(T)) p = aim(to); }
    else p = e.clear ? [e.x, .11, e.z] : aim(to);
    const dx = p[0] - r.x, dz = p[2] - r.z; dist = hyp(dx, dz) || .1; const long = e.k === 'shot' || dist > 25, dir = Math.atan2(dx, dz), off = Math.abs(wrapA(dir - r.yaw)), right = wrapA(dir - r.yaw) > -.9; this.kk = { e, r, p, dist, long, dir, right, hit: this.t + (long ? .32 : .26) + (off > 1.9 ? .18 : 0), dx: dx / dist, dz: dz / dist, set: 0 }; if (off > 1.2) { r.face = dir; r.vm = 1.6; } this.plan = null; if (to) this.expect(to, p[0] + dx / dist * .4, p[2] + dz / dist * .4, this.kk.hit - this.t + Live.time(dist));
    { const K = this.kk, q = K.hit - this.t, sg = right ? 1 : -1, v = this.bv, x = r.x + r.vx * q * .85 + K.dx * .42 - K.dz * sg * .10 - this.bp[0], z = r.z + r.vz * q * .85 + K.dz * .42 + K.dx * sg * .10 - this.bp[2], D = hyp(x, z) || 1e-3, s = Math.min(launch(D, q, TAP, 0), 7); v[0] = x / D * s; v[2] = z / D * s; r.tx = r.x + r.vx * .5; r.tz = r.z + r.vz * .5; r.through = r.v > 1.5 ? 1 : 0; r.vm = Math.min(r.vm, Math.max(1.6, r.v)); }
  }
  expect(r, x, z, T) { const w = hyp(x - r.x, z - r.z) / Math.max(.3, T), on = w > 3.4 && r.v > 2.5; r.tx = x; r.tz = z; r.vm = clamp(on ? w * 1.12 : w * 1.55 + .8, 1.8, 8.3); r.slack = .2; r.go = true; r.lead = 1; r.through = on ? 1 : 0; r.face = null; return on; }
  strike() { // boot meets ball
    const K = this.kk, { r, p, e } = K, a = this.bp.slice(), to = e.to; this.kk = null; const L = hyp(p[0] - a[0], p[2] - a[2]) || .1, c = p.slice(), b = { m: 'fly', t0: this.t, T: Live.time(L), a, c, h: 0, k: e.k, L }, q = noise(this.t * 3.1, 5) * .5 + .5; // q: his choice, 0..1
    if (e.k === 'shot') { b.T = L / 25 + .02; b.h = .4 + L * .02; b.curve = .9 * (K.right ? 1 : -1) * L / 30; }
    else if (K.long) { const T = b.T; b.curve = (K.right ? 1 : -1) * L * (.03 + .035 * q); if (to && to.sd !== r.sd && !e.clear) { c[1] = 2.22; b.hd = 1; b.h = 9.81 * T * T / 8; } else if (to && !e.clear && q > .45) { c[1] = q > .75 ? 1.18 : .72; b.h = 9.81 * T * T / 8; } else { b.T1 = T / 1.533; b.T2 = b.T1 * .62; b.s1 = 1 / 1.38; b.h = 9.81 * b.T1 * b.T1 / 8; b.h2 = b.h * .384; } } // from the air with head, chest or thigh, or after one bounce
    else b.curve = (K.right ? 1 : -1) * L * L * (.0009 + .0016 * q); // side of the foot: it bends a little
    this.b = b; r.face = null; this.car = null; this.rc = to || null; this.rcE = e; this.cue(e.k === 'shot' || K.long ? 'kick' : 'pass', L);
    // whoever gets it stands behind the ball when it comes; on the run he meets it without stopping
    if (to) { const dx = (p[0] - a[0]) / L, dz = (p[2] - a[2]) / L, k = b.hd ? .52 : .40; this.poss = to.sd === r.sd ? r.sd : this.poss; b.rx = p[0] + dx * k; b.rz = p[2] + dz * k; this.expect(to, b.rx, b.rz, b.T); }
  }
  behind(L, max) { const r = this.R[L.poss][L.hold], b = this.kk || this.steal || this.q.length || this.car !== r || !this.ctl; if (!b || !r) { this.bh = 0; return false; } const n = performance.now(); if (!this.bh) this.bh = n; if (n - this.bh > max) { if (this.car !== r && !this.kk && !this.steal && this.b.m !== 'fly') { this.q.length = 0; this.send(r); } this.bh = 0; return false; } return true; }
  cue(k, L) { if (this.e.play) this.e.play('live:' + k, { L }); }
  ball(dt) {
    const p = this.bp, o = [p[0], p[1], p[2]], t = this.t; if (this.kk && t >= this.kk.hit) this.strike(); const c = this.b;
    if (this.kk && !this.kk.set && this.kk.hit - t < (this.kk.long ? .33 : .27)) { const K = this.kk; K.set = 1; const Q = { right: K.right, long: K.long, dx: K.dx, dz: K.dz, at: this.bp }; K.r.a.acts.push({ f: swing, t0: K.hit + (K.long ? LONG : KICK)[0][0], t1: K.hit + .20, fi: .10, fo: .24, o: Q }); K.Q = Q; }
    if (dt <= 0) return;
    if (c.m === 'carry' && this.car) return this.dribble(c, this.car, dt);
    if (c.m === 'roll') { this.free(dt); const r = this.rc, d = r ? hyp(r.x - p[0], r.z - p[2]) : 9; if (r && c.k !== 'shot' && !this.set) { r.tx = p[0] + this.bv[0] * .3; r.tz = p[2] + this.bv[2] * .3; r.vm = clamp(2.5 + d * .9, 3, 7.6); r.go = true; r.through = d > 2.5 ? 1 : 0; if (d < .95 && p[1] < 1.3) this.receive(r); else if (t - c.t0 > 2.4) this.carry(r); } return; }
    if (c.m === 'run') { const q = c.f(t); p[0] = q[0]; p[1] = q[1]; p[2] = q[2]; }
    else if (c.m === 'hands') { const a = c.r.a, P = a.body.P, on = a.per.group.visible; if (on) { const f = a.body.dir(B.chest, 0, 0, 1); p[0] = (P[27] + P[39]) / 2 + f[0] * .10; p[1] = Math.max(.12, (P[28] + P[40]) / 2); p[2] = (P[29] + P[41]) / 2 + f[2] * .10; } else { p[0] = c.r.x; p[1] = 1.1; p[2] = c.r.z; } }
    else if (c.m === 'fly') { const left = c.T - (t - c.t0), r = this.rc; this.flyAt(c, t, p); if (r && !this.set && c.k !== 'shot') this.meet(c, r, left); if (this.b === c && left <= 0) this.loose(c); }
    for (let i = 0; i < 3; i++) this.bv[i] = lerp(this.bv[i], (p[i] - o[i]) / dt, .5);
  }
  // the end of a flight: it goes on with the speed it has
  loose(c) { const q = this.flyAt(c, c.t0 + c.T - .02, [0, 0, 0]), e = this.flyAt(c, c.t0 + c.T, [0, 0, 0]), m = 26; for (let i = 0; i < 3; i++) this.bv[i] = clamp((e[i] - q[i]) / .02, -m, m); this.b = { m: 'roll', t0: this.t, k: c.k }; }
  // the man it is meant for gets his body behind the ball
  meet(c, r, left) {
    const p = this.bp, t = this.t; r.tx = c.rx; r.tz = c.rz; const L = c.L || 1, dx = (c.c[0] - c.a[0]) / L, dz = (c.c[2] - c.a[2]) / L, d = hyp(r.x - p[0], r.z - p[2]), nr = hyp(r.x - c.rx, r.z - c.rz);
    if (c.hd && !c.jp && left < 1.02) { c.jp = 1; const y = Math.atan2(-dx, -dz), jump = (q, k) => q.play('jump', { yaw: y, from: .28, to: 1.95, rate: .92, fi: .22, fo: .3, dy: T => k * ss(.75, 1.15, T) * ss(1.6, 1.28, T), shift: T => .5 * clamp((T - .28) / 1.0) }); if (nr < 2.4 && !(r.one && !r.one.out)) { jump(r, .26); r.a.act('snap', t + left - .32, t + left + .35, { fi: .01 }); } const q = this.on(1 - r.sd).filter(q => q.role !== 'GK' && !(q.one && !q.one.out) && hyp(q.x - c.c[0], q.z - c.c[2]) < 2.6)[0]; if (q) jump(q, .08); }
    if (!c.hd && left < .20 && !c.trap && nr < 1.3) { c.trap = 1; const right = (c.c[0] - r.x) * Math.cos(r.yaw) - (c.c[2] - r.z) * Math.sin(r.yaw) < .05, y = c.c[1]; r.a.acts.push({ f: y > .6 ? chest : trap, t0: t + left - .20, t1: t + left + .12, fi: .14, fo: .20, o: { right, dx, dz, at: p, thigh: y < 1 } }); }
    if (left <= 0 && nr < 1.35 || !c.hd && c.c[1] < .3 && left < .22 && d < .62) this.receive(r);
  }
  flyAt(c, t, p) {
    const q = clamp(t - c.t0, 0, c.T), u = q / c.T, L = c.L || (c.L = hyp(c.c[0] - c.a[0], c.c[2] - c.a[2]) || 1), nx = -(c.c[2] - c.a[2]) / L, nz = (c.c[0] - c.a[0]) / L, s = (c.curve || 0) * 4 * u * (1 - u) * (.65 + .7 * u); let f, y;
    if (c.T1) { const w = q - c.T1; if (w < 0) { const g = q / c.T1, k = .01 * L; f = c.s1 * (1 - Math.exp(-k * g)) / (1 - Math.exp(-k)); y = RB + 4 * c.h * g * (1 - g); } else { f = c.s1 + (1 - c.s1) * w / (c.T - c.T1); y = RB + 4 * c.h2 * (w / c.T2) * (1 - w / c.T2); } }
    else if (c.h || c.k === 'shot') { const k = clamp(.013 * L, .04, .6); f = (1 - Math.exp(-k * u)) / (1 - Math.exp(-k)); y = lerp(c.a[1], c.c[1], f) + 4 * c.h * u * (1 - u); }
    else { f = rolled(c.v0 || (c.v0 = launch(L, c.T)), q) / L; y = lerp(c.a[1], c.c[1], f) + .05 * Math.abs(Math.sin(u * L * .75)) * (1 - u) ** 2; }
    p[0] = lerp(c.a[0], c.c[0], f) + nx * s; p[1] = Math.max(RB, y); p[2] = lerp(c.a[2], c.c[2], f) + nz * s; return p;
  }
  // ---- whole moments without a cut (sets.js)
  stage(kind, o) { if (this.set || !this.ready || this.dead) return false; let q = null; try { q = SETS[kind](this, o); } catch (e) { console.warn('live ' + kind, e); for (const r of this.all()) r.sp = 0; } this.set = q; return !!q; }
  get busy() { return !!this.set; }
  calm() { this.q.length = 0; this.kk = null; this.steal = null; this.rc = null; }
  nearest(sd) { let b = -1, m = 1e9; this.R[sd].forEach((r, i) => { if (!r || this.L.T2[sd][i].off || r.role === 'GK') return; const d = hyp(r.x - this.bp[0], r.z - this.bp[2]); if (d < m) { m = d; b = i; } }); return Math.max(0, b); }
  // the picture cuts to a chance: the scorer is already on his way to goal, the others are where such an attack puts them
  chance(sd, i) {
    const r = this.R[sd][i]; if (!r || r.role === 'GK') return null; const d = sd ? -1 : 1, X = u => sd ? PW - u : u, a = (hash(r.a.name + (this.t * 53 | 0)) % 997) / 997, x = X(76 + 6 * a), z = clamp(34 + (r.z > 34 ? 1 : -1) * (3 + 10 * ((a * 7) % 1)), 18, 50); this.calm(); this.set = null; this.lock = null; this.b = { m: 'dead' }; this.poss = sd; this.bp = [x + d * .7, .11, z]; this.bv = [d * 5, 0, 0]; this.car = r; this.carry(r); for (const o of this.bl) o.on = 0; this.brain(this.L);
    for (const q of this.all()) { q.sp = 0; if (q !== r) q.set(q.tx, q.tz, Math.atan2(x - q.tx, z - q.tz)); } r.set(x, z, d * Math.PI / 2 - d * (z - 34) * .012); r.vx = d * 5.2; r.vz = (34 - z) * .05; r.v = 5.2; r.fl = 3.2; r.go = true; r.tx = x + d * 6; r.tz = z + (34 - z) * .15;
    const foe = this.on(1 - sd).filter(q => q.role !== 'GK').sort((p, q) => hyp(p.x - x, p.z - z) - hyp(q.x - x, q.z - z)); foe.slice(0, 3).forEach((q, k) => { const w = [[3.4, .5], [-1.9, -1.6], [5.6, -3.4]][k]; q.set(x + d * w[0], z + w[1] * (z > 34 ? 1 : -1), Math.atan2(x - q.x, z - q.z)); if (k === 1) { q.vx = d * 5.6; q.v = 5.6; q.fl = 3.2; q.go = true; } }); this.lastP = sd; this.held = this.t; this.snap(); return [this.bp[0], z];
  }
  near2(sd, i, sv, j) { const a = this.R[sd][i], b = this.R[sv][j]; return a && b ? hyp(a.x - b.x, a.z - b.z) : 99; }
  fx(t0, t1, f) { this.fxs.push({ t0, t1, f }); }
  cue2(k, i) { if (this.e.play) this.e.play(k, i); }
  snap() { const c = this.cut2; this.cut2 = null; this.cx = this.mx = c ? c[0] : this.aimX(); this.cz = this.mz = c ? c[1] : this.aimZ(); this.cvx = this.cvz = 0; this.lk = 0; this.lb = null; }
  // the next thing in line, as soon as the ball is under control
  next(L) {
    if (!this.q.length || this.kk || this.steal) return; const e = this.q[0]; if (!this.car) { if (this.b.m === 'roll' && this.b.k === 'shot' && this.t - this.b.t0 > .5 && e.by) this.jump(e.by); else if (this.b.m === 'dead' && e.by) this.jump(e.by); return; } if (this.t - this.held < .10) return; const r = this.car; if (!this.ctl) { if (this.t - this.held > 4.5) this.jump(r); return; } this.q.shift();
    if (e.k === 'drib') { const vm = e.ev ? 7.4 : clamp(hyp(e.x - r.x, e.z - r.z) / Math.max(.4, e.T) * 1.15, 1.8, 6.2); this.plan = { x: e.x + (e.x - r.x) * .3, z: e.z, vm, t1: this.t + e.T + .1 }; return; }
    if (e.k === 'shot' && e.ev) { const g = r.sd ? 0 : PW; this.plan = { x: r.x + (g - r.x) * .3, z: r.z + (34 - r.z) * .25, vm: 5.6, t1: this.t + 1.4 }; return; }
    if (e.k === 'pass' && e.to && e.to.sd !== r.sd && hyp(e.to.x - r.x, e.to.z - r.z) < 5.5) { this.steal = { r: e.to, v: r, t0: this.t }; return; }
    if (e.k === 'pass' && e.to === r) return; if (e.clear && e.tk && e.tk.sd !== r.sd) { this.q.unshift(e); this.steal = { r: e.tk, v: r, t0: this.t }; return; } this.kick(e);
  }
  // the match engine has r on the ball, the picture somebody else: the ball gets to him by football, never by magic
  send(r) {
    const p = this.bp, c = this.car, pass = by => ({ k: 'pass', by, to: r, T: 1, x: r.x, z: r.z, sd: r.sd }); if (this.b.m === 'dead' || p[0] < -.2 || p[0] > PW + .2 || p[2] < -.2 || p[2] > PH + .2) return this.jump(r);
    const n = this.on(r.sd).filter(q => q !== c && (q.role !== 'GK' || q === r) && !(q.one && !q.one.out)).sort((a, b) => hyp(a.x - p[0], a.z - p[2]) - hyp(b.x - p[0], b.z - p[2]))[0], near = n && hyp(r.x - p[0], r.z - p[2]) < 6 ? r : n;
    if (c && c.sd === r.sd) this.q.push(pass(c)); else if (!near) this.jump(r); else { if (c) this.steal = { r: near, v: c, t0: this.t }; else { this.rc = near; if (this.b.m === 'carry') this.b = { m: 'roll', t0: this.t }; } if (near !== r) this.q.push(pass(near)); }
  }
  // a new ball for the goalkeeper after a shot that went wide
  jump(r) { const p = this.bp; this.rc = null; if (p[0] < -.2 || p[0] > PW + .2 || p[2] < -.2 || p[2] > PH + .2 || hyp(p[0] - r.x, p[2] - r.z) > 13 || this.b.m === 'dead') { this.bp = [r.x + (r.sd ? -.5 : .5), RB, r.z]; this.bv = [0, 0, 0]; } this.carry(r); }
  tackle(dt) {
    const S = this.steal; if (!S) return; if (this.car !== S.v) { this.steal = null; return; } const { r, v } = S, p = this.bp, d = hyp(r.x - p[0], r.z - p[2]), t = this.t, T = S.T || (S.T = clamp(d / 5.5 + .7, 1.3, 2.5)); if (dt <= 0) return;
    r.tx = p[0] + this.bv[0] * .2; r.tz = p[2] + this.bv[2] * .2; r.vm = d > 2.2 ? 7.9 : 5.2; r.go = true; r.through = d > 1.4 ? 1 : 0; r.lead = 1; r.slack = .1; const busy = r.one && !r.one.out;
    if (!S.on && !busy && d < 2.3 && d > 1.5 && r.v > 4.4 && r.seed % 5 < 2) { S.on = 1; r.play('slide', { yaw: Math.atan2(p[0] - r.x, p[2] - r.z), from: .35, to: 1.75, rate: 1.15, fi: .14, fo: .3 }); }
    if (!S.on && !S.leg && d < 1.35) { S.leg = 1; const dx = (p[0] - r.x) / d, dz = (p[2] - r.z) / d; r.a.acts.push({ f: tap, t0: t, t1: t + .22, fi: .10, fo: .20, o: { right: dx * Math.cos(r.yaw) - dz * Math.sin(r.yaw) < 0, dx, dz, at: p } }); S.hit = t + .10; }
    const got = S.on ? d < 1.05 : S.leg && t >= S.hit && d < 1.15; if (!got && t - S.t0 < T) return; this.steal = null; this.carry(r); if (!got) return;
    this.cue('tackle', 0); if (!v.one && v.v > 2 && (S.on || v.seed % 3 === 0)) v.play('stumble', { from: .2, to: 1.5, rate: 1.25, fi: .14, fo: .3 }); else { v.vx *= .55; v.vz *= .55; }
    const k = S.on ? 3.4 : 2.3, l = hyp(r.vx, r.vz) || 1; this.bv = [r.vx / l * k * .7 + (r.sd ? -1 : 1) * k * .3, S.on ? .9 : .4, r.vz / l * k]; this.b.tn = t + .3;
    this.fx(t, t + .8, (X, a) => V.turf(X, a, { x: p[0], y: .05, z: p[2], n: S.on ? 9 : 4, k: S.on ? .6 : .35, seed: 5 }));
  }
  // ---- where everybody ought to be, a few times a second. u: metres from a team's own goal line, v: across the pitch, both seen from that team
  brain(L) {
    const t = this.t, ps = this.poss, bx = this.bp[0] + clamp(this.bv[0], -12, 12) * .4, bz = this.bp[2] + clamp(this.bv[2], -12, 12) * .4, T = [this.on(0), this.on(1)], U = (sd, x) => sd ? PW - x : x, W = (sd, z) => sd ? PH - z : z, line = [0, 1].map(sd => { const u = T[1 - sd].map(r => U(sd, r.x)).sort((a, b) => b - a); return u[1] == null ? 90 : Math.max(u[1], 52.5, U(sd, bx)); }), busy = this.steal ? this.steal.r : null, free = r => !(r.sp || r === this.car || r === this.rc && this.b.m !== 'carry' || this.kk && r === this.kk.e.to || r === busy || r.one && !r.one.out);
    for (const sd of [0, 1]) {
      const att = sd === ps, u0 = U(sd, bx), v0 = W(sd, bz), M = T[sd], foes = T[1 - sd], F = M.filter(q => q.role !== 'GK'), db = q => hyp(q.x - bx, q.z - bz);
      // the block follows the ball as one body and a moment later
      const gu = att ? clamp(u0 * .56 + 3, 15, 57) : clamp(u0 * .62 - 6, 7.5, 45), gv = (v0 - 34) * (att ? .12 : .42), O = this.bl[sd], kb = O.on ? 1 - Math.exp(-.12 / (att ? 1.0 : .75)) : 1; O.on = 1; O.u += (gu - O.u) * kb; O.v += (gv - O.v) * kb;
      // one goes to the ball, one covers him, everybody else keeps his place
      let P = null, C = null, near = F; if (!att) { const D = q => db(q) + (U(sd, q.x) > u0 + 1 ? 3 : 0), A = F.filter(q => !q.sp && !(q.one && !q.one.out)).sort((a, b) => D(a) - D(b)), o = this.pr[sd]; P = A[0]; if (o && A.includes(o) && D(o) < D(P) + 1.6) P = o; this.pr[sd] = P; C = A.find(q => q !== P); } else near = F.filter(q => q !== this.car && q !== this.rc).sort((a, b) => db(a) - db(b));
      for (const r of M) {
        if (!free(r)) continue; const q = L.T2[sd][r.i], uB = U(sd, q.bx), vB = W(sd, q.by), l = clamp((uB - 16) / 38), wd = Math.abs(vB - 34) > 15, sg = Math.sign(vB - 34) || 1, bs = sg * (v0 - 34) > 4; let u, v, vm = 0; r.lead = 0; r.through = 0; r.face = null; r.slack = 1.2;
        if (r.role === 'GK') { u = 1.4 + clamp((u0 - 24) * .19, 0, 13); v = 34 + clamp((v0 - 34) * clamp(u / Math.max(6, u0), 0, .4), -3.2, 3.2); r.slack = .45; r.rest(u0 < 42 && !att ? 'ready' : 'idle'); vm = u0 < 32 ? 3.6 : 1.9; }
        else if (!att) {
          u = O.u + (r.role === 'DEF' ? 0 : 8.5 + l * 17); v = 34 + (vB - 34) * .64 + O.v; const hot = ss(46, 22, u0);
          if (r === P) { const s = this.car || this.rc, sx = s ? U(sd, s.x + s.vx * .3) : u0, sz = s ? W(sd, s.z + s.vz * .3) : v0, dd = hyp(sx - U(sd, r.x), sz - W(sd, r.z)), gap = lerp(2.1, 1.25, hot), gx = sx, gz = sz - 34, gl = hyp(gx, gz) || 1; u = sx - gx / gl * gap; v = sz - gz / gl * gap; vm = dd > 7 ? 7.0 : dd > 3.4 ? 5.4 : 3.3; r.slack = .3; } // between ball and goal, quick to get there, small steps when close
          else if (r === C) { u = lerp(u, u0 - 6, .65); v = lerp(v, v0 + (34 - v0) * .25 + (vB > v0 ? 3 : -3), .6); vm = 5.2; r.slack = .8; }
          else { let m = null, b = 11; for (const o of foes) { const ou = U(sd, o.x), d = hyp((ou - u) * .8, W(sd, o.z) - v); if (d < b && ou < u + 9 && o.role !== 'GK') { b = d; m = o; } } if (m) { const mu = U(sd, m.x) - 1.3, mv = W(sd, m.z), D = r.role === 'DEF'; v = lerp(v, mv + (34 - mv) * .07, D ? lerp(.34, .80, hot) : lerp(.28, .60, hot)); u = lerp(u, mu, D ? hot * .72 : lerp(.25, .60, hot)); } }
          r.rest(u0 < 48 && db(r) < 24 ? 'ready' : 'idle');
        } else {
          u = O.u + l * 36; v = 34 + (vB - 34) * 1.05 + O.v; const k = near.indexOf(r);
          if (r.role === 'DEF') { if (wd && u0 > 38) u += bs ? 13 : 3; } else if (wd) { v = 34 + sg * (bs ? 27.5 : u0 > 68 ? 13 : 22); u = Math.max(u, Math.min(u0 + 5, line[sd] - 2)); } else if (r.role === 'ATT') u = Math.max(u, Math.min(u0 + 7, line[sd] - 1)); // the full back joins on the ball's side, the winger keeps the pitch wide, the striker stays on the last man
          if (k > -1 && k < 3 && r.role !== 'ATT' || !k) { const s = W(sd, r.z) > v0 ? 1 : -1, [a, b] = [[-3.5, 9.5], [7.5, 8.5], [-7, -8]][k]; u = lerp(u, u0 + a, .6); v = lerp(v, v0 + b * s, .6); } // two or three always offer an angle
          if (t > r.skt) { r.skt = t + .7 + r.seed % 9 * .07; let best = -1e9; for (const [a, b] of SPOTS) { const X = U(sd, Math.min(u + a, line[sd] - .8)), Z = W(sd, clamp(v + b, 3, 65)); let m = 7, ln = 4; const px = X - bx, pz = Z - bz, l2 = px * px + pz * pz || 1; for (const f of foes) { m = Math.min(m, hyp(f.x - X, f.z - Z)); const w = clamp(((f.x - bx) * px + (f.z - bz) * pz) / l2); ln = Math.min(ln, hyp(f.x - bx - px * w, f.z - bz - pz * w)); } let sc = m + ln * 1.3 - hyp(a, b) * .32; for (const f of F) if (f !== r) sc -= Math.max(0, 8 - hyp(f.x - X, f.z - Z)) * .8; if (sc > best) { best = sc; r.su = a; r.sv = b; } } } // a step into free space, where the pass can reach him
          u += r.su; v += r.sv; u = Math.min(u, line[sd] - .8);
          if (r.burst > t) { u = Math.min(line[sd] - .3, u + 14); v += (34 - v) * .22; vm = 7.9; r.slack = .4; } else if (r.role !== 'DEF' && l > .5 && u0 > 36 && this.car && t > (r.nb || 0)) { const h = noise(t * 1.7, r.seed) * .5 + .5; r.nb = t + 3.5 + 6 * h; if (U(sd, r.x) < line[sd] + 1) { r.burst = t + 1.7; if (h > .5) r.a.act('point', t + .15, t + .95, { fi: .2, to: () => [r.x + (sd ? -7 : 7), 1.1, r.z] }); } } // someone runs in behind now and then, and shows where he wants it
          r.rest('idle');
        }
        u += fbm(t * .10 + r.seed, 1) * .9; v += fbm(t * .12 + r.seed, 2) * 1.0; u = clamp(u, r.role === 'GK' ? .8 : 3, 103); v = clamp(v, 1.8, 66.2); r.tx = U(sd, u); r.tz = W(sd, v); r.wv = vm;
      }
      // nobody takes the place of a team-mate
      const R = F.filter(free), G = att ? 7 : 4.6; for (let n = 0; n < 2; n++) for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) { const a = R[i], b = R[j]; if (a === P || b === P) continue; const dx = b.tx - a.tx, dz = b.tz - a.tz, d = hyp(dx, dz) || .01; if (d < G) { const s = (G - d) / d * .5; a.tx -= dx * s; a.tz -= dz * s; b.tx += dx * s; b.tz += dz * s; } }
      for (const r of M) if (free(r)) { r.tx = clamp(r.tx, 1, PW - 1); r.tz = clamp(r.tz, 1.6, PH - 1.6); const d = hyp(r.tx - r.x, r.tz - r.z), away = db(r) > 34 ? .8 : 1; let vm = r.wv || (d < 2.6 ? 1.5 : d < 6 ? 3.2 : d < 13 ? 5.0 : 6.8) * away; if (r.role !== 'GK' && t - (this.turn || -9) < 2.4 && d > 4.5) vm = Math.max(vm, 6.6); r.vm = r.vm > vm ? lerp(r.vm, vm, .35) : vm; }
    }
    // somebody waves for the ball or puts a team-mate in his place
    if (t > this.gt) { const n = noise(t * 7.7, 3) * .5 + .5, sd = n > .45 ? ps : 1 - ps, A = T[sd].filter(r => { const d = hyp(r.x - bx, r.z - bz); return free(r) && d > 8 && d < 26 && r.v < 4.8; }), r = A[Math.floor(n * 997) % (A.length || 1)]; this.gt = t + 2.6 + 3 * n; if (r) { if (sd === ps) r.a.acts.push({ f: call, t0: t, t1: t + .9 + .5 * n, fi: .25, fo: .3, o: {} }); else { const m = T[1 - sd].slice().sort((a, b) => hyp(a.x - r.x, a.z - r.z) - hyp(b.x - r.x, b.z - r.z))[0]; if (m) r.a.act('point', t, t + 1.1, { fi: .24, to: () => [m.x, 1.1, m.z] }); } } }
    if (this.lastP !== ps) { this.lastP = ps; this.turn = t; }
    for (const r of this.off) { if (r.role === 'ref') { const s = ps ? 1 : -1; r.tx = clamp(bx + s * 9 + fbm(t * .2, 7) * 3, 10, 95); r.tz = clamp(bz + (bz > 34 ? -8 : 8), 8, 60); const d = hyp(r.tx - r.x, r.tz - r.z); r.vm = d < 4 ? 1.6 : d < 10 ? 3.6 : 6.2; r.slack = 2.2; } else if (r.role === 'la' || r.role === 'lb') { const A = r.role === 'la', u = T[A ? 1 : 0].map(q => A ? q.x : PW - q.x).sort((a, b) => b - a), x = clamp(Math.max(u[1] || 70, A ? bx : PW - bx), 53, 104); r.tx = A ? x : PW - x; r.tz = A ? 69.0 : -1.0; r.vm = Math.abs(r.tx - r.x) > 3 ? 5.6 : 1.9; r.slack = .5; r.face = A ? Math.PI : 0; } }
  }
  // nobody runs through anybody. Opponents side by side lean on each other, and a bump takes speed from both
  apart(dt) {
    const A = this.live, kd = Math.exp(-dt / .14); for (const r of A) { r.bx *= kd; r.bz *= kd; }
    for (let i = 0; i < A.length; i++) for (let j = i + 1; j < A.length; j++) {
      const a = A[i], b = A[j], dx = b.x - a.x, dz = b.z - a.z; if (Math.abs(dx) > 1.15 || Math.abs(dz) > 1.15) continue; const d = hyp(dx, dz) || .01, ux = dx / d, uz = dz / d, foe = a.sd !== b.sd && a.role[0] !== 'r' && b.role[0] !== 'r', m = foe || a.sp || b.sp ? .62 : .95, oa = a.one && !a.one.out, ob = b.one && !b.one.out;
      if (foe && d < 1.1 && !oa && !ob && a.v > 1.8 && b.v > 1.8 && (a.vx * b.vx + a.vz * b.vz) > 0) { const w = ss(1.1, .70, d) * .19 * (1 - kd); a.bx += ux * w; a.bz += uz * w; b.bx -= ux * w; b.bz -= uz * w; }
      if (d < m) { const s = (m - d) * Math.min(1, dt * 9), wa = a === this.car ? .25 : a.one ? 0 : .5, wb = b === this.car ? .25 : b.one ? 0 : .5; a.x -= ux * s * wa; a.z -= uz * s * wa; b.x += ux * s * wb; b.z += uz * s * wb; const rv = (b.vx - a.vx) * ux + (b.vz - a.vz) * uz; if (foe && rv < 0) { const q = rv * .5 * (1 - Math.exp(-dt * 16)); if (!oa) { a.vx += ux * q; a.vz += uz * q; } if (!ob) { b.vx -= ux * q; b.vz -= uz * q; } } }
    }
  }
  // ---- the television camera: a long lens on the gantry of the main stand. It pans, tilts and zooms like an operator who reads
  // the game: he looks where the ball will be by the time his picture gets there, and leaves room in the direction of play.
  ahead(T) {
    const c = this.b, p = this.bp, t = this.t + T, o = this.fu || (this.fu = [0, 0, 0]), K = this.kk, r = c.m === 'carry' && this.car; if (K) { const u = clamp((t - K.hit) / Live.time(K.dist)); o[0] = lerp(p[0], K.p[0], u); o[2] = lerp(p[2], K.p[2], u); return o; }
    if (c.m === 'fly') { if (t - c.t0 < c.T) this.flyAt(c, t, o); else { o[0] = c.c[0]; o[2] = c.c[2]; } return o; }
    const f = c.m === 'roll' ? (1 - Math.exp(-.8 * T)) / .8 : T * .85, v = r ? [r.vx, 0, r.vz] : this.bv; o[0] = p[0] + clamp(v[0], -14, 14) * f; o[2] = p[2] + clamp(v[2], -14, 14) * f; return o;
  }
  wide() { const as = this.e.stage.cam.aspect || 1.6; return as < 1.54 ? 11 + 6.2 * as : 20.5 + (as - 1.54) * 17; } // metres across the picture
  aimX() { if (this.set && this.set.aim) return this.set.aim[0]; const m = this.wide() * this.zoom / 2 - 3.4; return clamp(this.ahead(this.set ? .30 : .55)[0] + (this.poss ? -2.1 : 2.1), m, PW - m); }
  aimZ() { if (this.set && this.set.aim) return this.set.aim[1]; const d = this.ahead(this.set ? .30 : .55)[2] - 34; return clamp(34 + d * (d > 0 ? .78 : .60), 12, 56); }
  camera(dt) {
    const cam = this.e.stage.cam, as = cam.aspect || 1.6, L = this.lock, S = this.set, c = this.b, rl = this.real || dt, W0 = this.wide(), sp = (x, v, to, w) => { v += (w * w * (to - x) - 2 * w * v) * dt; return [x + v * dt, v]; };
    if (L) this.lr = L.r; const goal = L ? L.hot != null || L.set ? 1 : .5 : 0, fast = S && c.m !== 'run' && !L; this.lk += (goal - this.lk) * (1 - Math.exp(-rl / (goal > this.lk ? .30 : .42))); const hot = s5(0, 1, this.lk), K = this.lr;
    // two filters in a row: neither the speed nor the push of the pan ever jumps. The ball may not come near the edge of the picture
    const kf = 1 - Math.exp(-dt / (fast ? .05 : .13)), room = W0 * this.zoom * .33, over = this.bp[0] - this.cx, ex = S && S.aim || Math.abs(over) < room ? 0 : (over - Math.sign(over) * room) * 2; this.mx += (this.aimX() + ex - this.mx) * kf; this.mz += (this.aimZ() - this.mz) * kf;
    [this.cx, this.cvx] = sp(this.cx, this.cvx, this.mx, fast ? 6 : 3.1);[this.cz, this.cvz] = sp(this.cz, this.cvz, this.mz, fast ? 5 : 2.4);
    // the lens: tighter in front of goal and while nothing happens, wider for a long ball
    const far = this.kk ? this.kk.dist : c.m === 'fly' ? hyp(c.c[0] - c.a[0], c.c[2] - c.a[2]) : 0, fin = ss(24, 8, Math.min(this.bp[0], PW - this.bp[0])), r = this.car; this.calmv += ((r ? r.v : 9) - this.calmv) * (1 - Math.exp(-dt / 1.6));
    const zt = lerp(1, .87, fin) * lerp(.92, 1, ss(1.5, 4.5, this.calmv)) * (S && S.aim ? 1 : clamp((far * .8 + 6) / W0, 1, 1.24)) * lerp(1, .50, hot);[this.zoom, this.zv] = sp(this.zoom, this.zv, zt, L ? 5 : fast ? 4 : 2.2);
    this.hy += (clamp((this.bp[1] - 1.8) * .62, 0, 5) - this.hy) * (1 - Math.exp(-dt / .22)); let tx = this.cx, tz = this.cz, ty = .75 + this.hy; if (K && hot > .001) { if (L) { tx = lerp(tx, K.x, .9 * hot); tz = lerp(tz, K.z, .9 * hot); this.ox = tx - this.cx; this.oz = tz - this.cz; } else { const q = Math.min(1, hot); tx += (this.ox || 0) * q * q; tz += (this.oz || 0) * q * q; } ty = lerp(ty, 1.05, hot); }
    // from the gantry; when somebody locks in, down towards him
    const X = lerp(52.5 + (tx - 52.5) * .62, tx - (tx - 52.5) * .10, hot), Y = lerp(16.4 + Math.max(0, tz - 34) * .06, 5.6, hot), Z = lerp(87 + (tz - 34) * .16, tz + 20.5, hot), D = hyp(tx - X, ty - Y, tz - Z), W = W0 * this.zoom;
    cam.fov = clamp(2 * Math.atan(W / (2 * D * as)) * 180 / Math.PI, 5, 60); cam.position.set(X, Y, Z); cam.up.set(0, 1, 0); cam.lookAt(tx, ty, tz); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); this.tg = [tx, ty, tz]; this.W = W;
  }
  // ---- one picture
  frame(L, now, ui) {
    const E = this.e, st = E.stage, gap = now - this.seen; this.seen = now; this.L = L; if (gap > .6 || gap < 0) this.place(L); const real = clamp(gap, 0, .05); let rate = 1; const K = this.lock; this.real = real; if (this.set) rate = this.set.slow == null ? 1 : this.set.slow; else if (K && K.hot != null) rate = lerp(1, .22, ss(0, .35, now - (K.rt || (K.rt = now)))); this.rate = rate; const dt = real * rate, n = dt > .021 ? 2 : 1;
    for (let i = 0; i < n; i++) { const h = dt / n; this.t += h; this.live = this.on(0).concat(this.on(1), this.off); if (this.set) { this.act = L.act; let done = true; try { done = this.set.step(h, now); } catch (e) { console.warn('live moment', e); for (const r of this.all()) r.sp = 0; } if (done) { this.set = null; this.lock = null; } } else { this.sync(L); this.next(L); } if (this.think <= 0) { this.think = .12; this.brain(L); } this.think -= h; if (!this.set) this.tackle(h); if (this.car && this.b.m === 'carry' && !this.set && !this.kk) this.steer(this.car); for (const r of this.live) r.move(h, this.bp, this.t); this.apart(h); this.ball(h); this.camera(Math.max(h, real / n * .92)); }
    if (K && this.car !== K.r && this.t - K.t0 > 3.5) this.lock = null; G.uT.value = this.t % 600; const cam = st.cam, t = this.t, tn = Math.tan(cam.fov * Math.PI / 360) * 1.04, V3 = this.v3 || (this.v3 = new THREE.Vector3()), on = new Set(this.live); this.shown = 0;
    for (const a of this.sh.A) { const r = this.find(a); if (!r || !on.has(r)) { a.per.group.visible = false; continue; } V3.set(r.x, .9, r.z).applyMatrix4(cam.matrixWorldInverse); const dz = -V3.z, vis = dz > .5 && Math.abs(V3.x) < dz * tn * cam.aspect + 2.4 && Math.abs(V3.y) < dz * tn + 2.6; a.per.group.visible = vis; if (!vis) { a.body.fresh = true; continue; } this.shown++; { const c = this.b, far = r === this.car && c.m === 'carry' ? t < c.tn - .24 : r.v > 2 && noise(t * .8, r.seed) > .30; r.gz = far && !this.set ? [r.x + r.vx * 1.6 + Math.sin(r.yaw) * 4, 1.2, r.z + r.vz * 1.6 + Math.cos(r.yaw) * 4] : [this.bp[0], this.bp[1] + .1, this.bp[2]]; } for (let i = a.acts.length - 1; i >= 0; i--) if (t > a.acts[i].t1 + a.acts[i].fo) a.acts.splice(i, 1); a.per.lod(false); a.update(t); }
    const b = st.ball, p = this.bp; b.visible = true; if (this.lb) { const dx = p[0] - this.lb[0], dz = p[2] - this.lb[2], d = hyp(dx, dz); if (d > 1e-5 && d < 3) { const air = p[1] > .2, q = this.spq || (this.spq = new THREE.Quaternion()), x = this.spa || (this.spa = new THREE.Vector3()), k = this.b.h2 || this.b.hd ? -.55 : .35, c = air ? clamp((this.b.curve || 0) * .5, -.8, .8) : 0; x.set(dz / d, 0, -dx / d); if (air) { x.multiplyScalar(k); x.y = c; x.normalize(); } b.quaternion.premultiply(q.setFromAxisAngle(x, Math.min(.55, d / RB * (air ? .35 : 1)))); } } this.lb = p.slice(); const bs = lerp(1, 1.4, ss(9, 17, this.W)); b.scale.setScalar(bs); b.position.set(p[0], p[1] + .012 + .11 * (bs - 1), p[2]);
    { const F = st.floor; F.begin(); for (const a of this.sh.A) if (a.per.group.visible) { F.body(a.body.P, a.per.scale); st.wear.body(a.body.P, a, t); } F.ball(p[0], p[1], p[2]); }
    for (const i of [0, 1]) st.nets[i].pose(null, t); st.focus.set(this.tg[0], 0, this.tg[2]); st.aim(this.tg[0], this.tg[2] + 1, clamp(this.W * .85, 9, 30)); st.u.C.value.set(-99, 0, -99); const bl = st.bl && st.bl.visible; if (st.bl) st.bl.visible = false;
    { const dg = ss(34, 10, Math.min(p[0], PW - p[0])) * .32 + .20 + (K ? .45 * this.lk : 0); this.ch += (dg - this.ch) * (1 - Math.exp(-real / .7)); st.u.cheer.value = this.ch * .8; E.level(this.ch); st.u.flash.value = this.lk * .4; }
    const X = st.fx; X.begin(t, cam); X.rt = now % 600; if (this.lk > .02 && this.lr) this.ignite(X, now); for (let i = this.fxs.length - 1; i >= 0; i--) { const f = this.fxs[i]; if (t > f.t1) this.fxs.splice(i, 1); else if (t >= f.t0) f.f(X, t - f.t0, t); } { const I = this.ink; if (I) { const a = (now - I.t) / .36; if (a > 1) this.ink = null; else if (!E.calm) { const c = X.onScreen(I.p[0], I.p[1], I.p[2]); Object.assign(X.post, { ink: .30 * ss(0, .30, a) * ss(1, .25, a), inkPal: P[I.pal], inkStyle: 0, inkSeed: .31, cx: clamp(c[0], .05, .95), cy: clamp(c[1], .05, .95) }); } } } X.end(); st.render({ focus: 8, blur: 0, vig: .16, ao: this.lk > .5 ? 1 : 0, sharp: .75, grade: [.03 + .02 * this.lk, .42 + .2 * this.lk, .18 + .08 * this.lk] }); if (st.bl) st.bl.visible = bl; if (ui) this.captions(ui);
  }
  find(a) { for (const s of this.R) for (const r of s) if (r && r.a === a) return r; for (const r of this.off) if (r.a === a) return r; return null; }
  ignite(X, now) { const r = this.lr, a = r.a, st = (this.lock && this.lock.st) || this.lst; this.lst = st; if (!st || !a.per.group.visible) return; const w = this.lk, P0 = a.body.P, hd = X.onScreen(P0[15], P0[16], P0[17]); V.aura(X, this.t, { who: a, c: [P0[0], P0[1], P0[2]], pal: st.pal, air: st.air, k: w * .95, v: [r.vx, 0, r.vz], lit: ss(0, .85, w), wear: this.lock ? 0 : 1 - w }); X.max('dim', .62 * w); X.max('fire', .80 * w, { firePal: P[st.pal] }); X.max('line', .22 * w * (this.rate < .6 ? 1 : 0), { cx: clamp(hd[0], .1, .9), cy: clamp(hd[1], .1, .9) }); }
  captions(ui) { const cam = this.e.stage.cam, V3 = this.v3, T = [], tag = (r, k) => { if (!r || !r.a.per.group.visible) return; const P = r.a.body.P; V3.set(P[15], P[16] + .36, P[17]).project(cam); if (V3.z < 1 && Math.abs(V3.x) < 1.05 && Math.abs(V3.y) < 1.05) T.push({ x: (V3.x + 1) / 2, y: (1 - V3.y) / 2, s: r.a.name, bg: r.a.per.sp.kit.s, k }); }; tag(this.lock ? this.lock.r : this.car || this.rc, 1); ui.live({ tags: T, radar: this.radar(), lock: this.lk, w: this.W }); const W = this.word; if (W && ui.move) { if (this.t > W.t1 + .2) this.word = null; else ui.move(W.t, W.who, W.pal, clamp((this.t - W.t0) / .10), clamp((W.t1 + .2 - this.t) / .12)); } }
  radar() { return { p: [0, 1].map(sd => this.on(sd).map(r => [r.x, r.z, r === this.car ? 1 : 0, r.role === 'GK' ? 1 : 0])), b: [this.bp[0], this.bp[2]], v: [this.tg[0], this.tg[2], this.W] }; }
  hide() { for (const a of this.sh ? this.sh.A : []) a.per.group.visible = false; this.lb = null; this.seen = -9; this.e.stage.ball.scale.setScalar(1); }
  close() { this.dead = true; this.hide(); this.ready = false; }
}
