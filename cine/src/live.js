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
const SOLO = { back: ['back', 0], side: ['sideR', 0], sideL: ['sideR', 1] };
// clip root -> grass
function put(o, x, z, yaw, k) { const c = Math.cos(yaw), s = Math.sin(yaw), px = o.x * k, pz = o.z * k; o.x = x + px * c + pz * s; o.z = z - px * s + pz * c; qaxis(yq, 0, 0, 1, 0, yaw); qmul(yq, 4, yq, 0, o.q, 0); o.q.set(yq.subarray(4, 8), 0); return o; }
// the moment of the step at which the right foot comes down: that is when a runner can touch the ball
const TOUCH = {}; function touchAt(n) { if (TOUCH[n] != null) return TOUCH[n]; const c = clip(n); let r = 0; for (let i = 0; i < c.N; i++) if ((c.c[i] >> 1 & 1) && !(c.c[(i + c.N - 1) % c.N] >> 1 & 1)) { r = i / c.N; break; } return TOUCH[n] = r; }
// a curve through [time, value...] keys
function keys(K, t, o) { let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++; const a = K[Math.max(0, i - 1)], b = K[i], c = K[i + 1], d = K[Math.min(K.length - 1, i + 2)], f = clamp((t - b[0]) / (c[0] - b[0])), f2 = f * f, f3 = f2 * f; for (let j = 1; j < b.length; j++) { const m0 = (c[j] - a[j]) / Math.max(.01, c[0] - a[0]) * (c[0] - b[0]), m1 = (d[j] - b[j]) / Math.max(.01, d[0] - b[0]) * (c[0] - b[0]); o[j - 1] = (2 * f3 - 3 * f2 + 1) * b[j] + (f3 - 2 * f2 + f) * m0 + (3 * f2 - 2 * f3) * c[j] + (f3 - f2) * m1; } return o; }
const KICK = [[-.26, -.10, .02], [-.12, -.52, .30], [0, -.15, .10], [.10, .42, .26], [.20, .58, .44], [.42, .15, .14]], LONG = [[-.32, -.10, .02], [-.14, -.74, .52], [0, -.15, .10], [.11, .62, .55], [.22, .78, .92], [.52, .15, .16]], ko = [0, 0];
// a leg swings through the ball while the rest of the body keeps running
function swing(a, b, t, w, o) { const s = o.right ? 1 : 0, f = s ? B.footR : B.footL, P = b.P, C = o.at, K = o.long ? LONG : KICK, u = t + K[0][0]; keys(K, u, ko); const x = C[0] + o.dx * ko[0], y = Math.max(.06, .02 + ko[1]), z = C[2] + o.dz * ko[0], tw = (ss(-.30, -.10, u) - 1.9 * ss(-.10, .16, u) + .9 * ss(.16, .5, u)) * (o.long ? .42 : .24) * (s ? 1 : -1); b.turnLocal(B.chest, 0, 1, 0, tw * w); if (o.long) b.turnLocal(B.spine2, 1, 0, 0, (-.16 * ss(-.32, -.10, u) + .34 * ss(-.08, .2, u) - .18 * ss(.2, .5, u)) * w); b.leg(s, lerp(P[f * 3], x, w), lerp(P[f * 3 + 1], y, w), lerp(P[f * 3 + 2], z, w)); }
// the foot goes out to meet the ball and gives way with it
function trap(a, b, t, w, o) { const s = o.right ? 1 : 0, f = s ? B.footR : B.footL, P = b.P, C = o.at, give = ss(.20, .42, t) * .22; b.leg(s, lerp(P[f * 3], C[0] - o.dx * (.10 - give), w), lerp(P[f * 3 + 1], .13 + .05 * (1 - give * 4), w), lerp(P[f * 3 + 2], C[2] - o.dz * (.10 - give), w)); }

class Runner {
  constructor(a, sd, i, role, x, z) {
    Object.assign(this, { a, sd, i, role, x, z, vx: 0, vz: 0, v: 0, ax: 0, az: 0, yaw: sd ? -Math.PI / 2 : Math.PI / 2, tx: x, tz: z, vm: 2, go: false, slack: 1.2, st: 'std', old: null, fw: 1, stT: 9, ph: hash(a.name + i) % 97 / 97, fl: 0, one: null, idle: 'idle', idle0: 'idle', iw: 1, face: null, k: a.k, seed: hash(a.name) % 997, burst: 0, t: 0, near: false });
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
    this.style(st); if (this.st === 'back' && v > .25) fy = vy + Math.PI; else if (this.st === 'side' && v > .25) fy = vy + Math.PI / 2; else if (this.st === 'sideL' && v > .25) fy = vy - Math.PI / 2; const e = wrapA(fy - this.yaw), mr = lerp(9, 4.6, clamp(v / 7)) * dt; this.yaw = wrapA(this.yaw + clamp(e * (1 - Math.exp(-dt / .10)), -mr, mr));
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
      put(o, x, z, yaw, this.k); const al = hyp(this.ax, this.az), fw = this.st === 'std' ? .020 * Math.max(0, this.v - 3) : 0; let lx = this.ax / 9.8 * .55 + Math.sin(yaw) * fw, lz = this.az / 9.8 * .55 + Math.cos(yaw) * fw, l = hyp(lx, lz); if (al > .05 && l > .003) { const m = Math.min(l, .34); qaxis(yq, 0, lz / l, 0, -lx / l, m); qmul(yq, 4, yq, 0, o.q, 0); o.q.set(yq.subarray(4, 8), 0); } o.plant = 1;
    }
    if (wq > .001) { const T = Math.min(q.to, q.from + (this.t - q.t0) * q.rate), E = this.A; sample(q.c, T, E, q.m, q.ex); E.x *= q.sx; if (q.sh) E.z += q.sh(T); if (q.dy) E.y += q.dy(T); put(E, q.x, q.z, q.yaw, this.k); E.plant = q.dy ? 0 : 1; if (wq >= .999) return E; blend(o, o, E, wq); }
    return o;
  }
}

export class Live {
  constructor(eng) { this.e = eng; this.R = [[], []]; this.off = []; this.t = 0; this.q = []; this.act = null; this.bp = [52.5, .11, 34]; this.bv = [0, 0, 0]; this.b = { m: 'dead' }; this.car = null; this.poss = 0; this.think = 0; this.cx = 52.5; this.cz = 34; this.cvx = this.cvz = 0; this.mx = 52.5; this.mz = 34; this.calmv = 5; this.zoom = 1; this.zv = 0; this.rate = 1; this.lock = null; this.lk = 0; this.ready = false; this.seen = -9; this.names = [[], []]; this.swap = 0; this.ch = .25; this.fxs = []; this.set = null; this.word = null; this.ink = null; this.slow = 1; }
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
    this.q.length = 0; this.act = L.act; this.set = null; this.kk = null; this.steal = null; this.rc = null; this.fxs.length = 0; this.word = this.ink = null; for (const r of this.all()) r.sp = 0; this.lock = null; this.lk = 0; this.rate = 1; const ko = L.reset || L.now < 900 || Math.abs(L.ball.x - 52.5) < .02 && Math.abs(L.ball.y - 34) < .02; this.poss = L.poss; const h = this.R[L.poss][L.hold]; this.bp = ko ? [52.5, .11, 34] : [L.ball.x, .11, L.ball.y]; this.bv = [0, 0, 0]; this.brain(L);
    for (const r of this.all()) { let x = r.tx, z = r.tz; if (ko) { const q = L.T2[r.sd][r.i], u = Math.min(51, 6 + (r.sd ? PW - q.bx : q.bx) * .84); x = r.sd ? PW - u : u; z = q.by; if (r.sd !== L.poss) { const dx = x - 52.5, dz = z - 34, d = hyp(dx, dz) || 1; if (d < 9.6) { x = 52.5 + dx / d * 9.8; z = 34 + dz / d * 9.8; } } } r.set(x, z, Math.atan2(this.bp[0] - x, this.bp[2] - z)); }
    if (h) { const s = L.poss ? 1 : -1; if (ko) { h.set(52.5 + s * .55, 34.15, s > 0 ? -Math.PI / 2 : Math.PI / 2); const m = this.on(L.poss).filter(r => r !== h && r.role !== 'GK').sort((a, b) => hyp(a.x - 52.5, a.z - 34) - hyp(b.x - 52.5, b.z - 34))[0]; if (m) m.set(52.5 + s * 1.2, 37.4, Math.PI * .98); } else h.set(this.bp[0] + s * .5, this.bp[2], L.poss ? -Math.PI / 2 : Math.PI / 2); this.carry(h, 0); } else { this.car = null; this.b = { m: 'dead' }; }
    for (const r of this.off) { if (r.role === 'ref') r.set(this.bp[0] - 9, clamp(this.bp[2] + 8, 6, 62), 0); else if (r.role[0] === 'm') { r.set(r.sd ? 60.5 : 44.5, 70.7, Math.PI); r.idle = r.sd ? 'folded' : 'akimbo'; } else { const a = r.role === 'la'; r.set(a ? 79 : 26, a ? 69.0 : -1.0, a ? Math.PI : 0); } } this.snap(); this.think = 0;
  }
  // ---- what the match engine does, turned into football
  sync(L) {
    for (const sd of [0, 1]) L.T2[sd].forEach((q, i) => { if (!q.off && q.p.name && q.p.name !== 'Empty' && this.names[sd][i] !== q.p.name) this.change(sd, i, q.p.name); });
    const a = L.act; if (a && a !== this.act) { this.act = a; const by = this.R[L.poss][L.hold], e = { k: a.kind, by, T: a.dur / 1000, x: a.to.x, z: a.to.y, ev: a.ev, sd: L.poss };
      if (a.kind === 'pass') { let b = 1.2; for (const s of [0, 1]) L.T2[s].forEach((q, i) => { const d = hyp(q.x - a.to.x, q.y - a.to.y); if (d < b && !q.off && this.R[s][i] !== by) { b = d; e.to = this.R[s][i]; } }); if (!e.to) { let m = 1e9; for (const r of this.on(1 - L.poss)) { const d = hyp(r.x - e.x, r.z - e.z); if (r.role !== 'GK' && d < m) { m = d; e.to = r; } } e.clear = 1; } }
      if (this.q.length > 1) this.q.splice(0, this.q.length - 1); this.q.push(e); if (a.ev) this.focusOn(e); }
  }
  // the scorer-to-be: the rest of the ground fades, his colours light up
  focusOn(e) { if (!e.by) return; if (!this.lock || this.lock.r !== e.by) this.lock = { r: e.by, t0: this.t, st: styleOf(e.by.a.name, { gk: e.by.role === 'GK' }), k: e.k }; if (e.k === 'shot') { this.lock.hot = this.t; this.lock.hit = 0; } }
  carry(r, lag = .3) { this.car = r; this.poss = r.sd; this.b = { m: 'carry', t0: this.t, lag, x: this.bp[0], z: this.bp[2], y: this.bp[1], ph: r.ph }; r.lead = 0; r.through = 0; r.face = null; this.think = 0; this.held = this.t; }
  spot(r, o) { const v = r.v, h = v > .8 ? Math.atan2(r.vx, r.vz) : r.yaw, f = r.ph - touchAt(v > 6 ? 'sprint' : v > 2.9 ? 'run' : 'walk'), u = f - Math.floor(f), d = .40 + .05 * Math.min(v, 6) + lerp(.05, .62, ss(1, 7.5, v)) * Math.sin(Math.PI * Math.min(1, u * 1.04)) ** 1.3, s = -.09; o[0] = r.x + Math.sin(h) * d + Math.cos(h) * s; o[1] = .11; o[2] = r.z + Math.cos(h) * d - Math.sin(h) * s; return o; }
  // pass, clearance, long ball: how long it is in the air and how high it goes
  static time(L) { return L < 25 ? .10 + L / (10.5 + L * .30) : Math.sqrt(8 * Live.apex(L) / 9.81) * 1.10; }
  static apex(L) { return clamp((L - 14) * .22, 1.6, 9); }
  kick(e) {
    const r = this.car; if (!r) return; const to = e.to; let p, T, dist; const aim = m => { const k = .75, s = m.sd === r.sd ? (m.sd ? -1 : 1) * (m.role === 'ATT' && m.v > 3 ? 3.2 : 1.0) : 0; let T = Live.time(hyp(m.x - r.x, m.z - r.z)); const q = [clamp(m.x + m.vx * T * k + s, 1.5, PW - 1.5), .11, clamp(m.z + m.vz * T * k, 1.2, PH - 1.2)]; return q; };
    if (e.k === 'shot') { p = [e.x, e.ev ? 1.2 : 1.5 + 2.2 * noise(this.t, 3), e.z]; }
    else if (!to) p = [e.x, .11, e.z];
    else if (to.sd !== r.sd && !e.clear) { // he meant a team-mate, the other one steps in front
      let m = null, b = -1; for (const c of this.on(r.sd)) if (c !== r && c.role !== 'GK') { const dx = c.x - r.x, dz = c.z - r.z, d = hyp(dx, dz) || 1, ex = to.x - r.x, ez = to.z - r.z, f = hyp(ex, ez) || 1, k = (dx * ex + dz * ez) / d / f; if (d > f * .8 && k > b) { b = k; m = c; } } const g = m && b > .55 ? aim(m) : aim(to), dx = g[0] - r.x, dz = g[2] - r.z, l2 = dx * dx + dz * dz || 1, u = clamp(((to.x - r.x) * dx + (to.z - r.z) * dz) / l2, .35, .92); p = [r.x + dx * u, .11, r.z + dz * u]; T = Live.time(hyp(p[0] - r.x, p[2] - r.z)); if (hyp(p[0] - to.x, p[2] - to.z) > 6.4 * T + 1) p = aim(to); }
    else p = e.clear ? [e.x, .11, e.z] : aim(to);
    const dx = p[0] - r.x, dz = p[2] - r.z; dist = hyp(dx, dz) || .1; const long = e.k === 'shot' || dist > 25, dir = Math.atan2(dx, dz), off = Math.abs(wrapA(dir - r.yaw)), right = wrapA(dir - r.yaw) > -.9; this.kk = { e, r, p, dist, long, dir, right, hit: this.t + (long ? .32 : .26) + (off > 1.9 ? .18 : 0), dx: dx / dist, dz: dz / dist, set: 0 }; if (off > 1.2) { r.face = dir; r.vm = 1.6; } if (to) to.lead = 1; this.b.kick = 1;
  }
  strike() { // boot meets ball
    const K = this.kk, { r, p, e } = K, a = this.bp.slice(); this.kk = null; const L = hyp(p[0] - a[0], p[2] - a[2]); let T, h = 0, bounce = 0; if (e.k === 'shot') { T = L / 25 + .02; h = .4 + L * .02; } else if (K.long) { T = Live.time(L); h = Live.apex(L); bounce = 1; } else T = Live.time(L); this.b = { m: 'fly', t0: this.t, T, a, c: p, h, bounce, k: e.k, curve: (K.long ? 1.1 : .25) * (K.right ? 1 : -1) * clamp(L / 30, .1, 1) * (noise(this.t * 3.1, 5) * .5 + .7) }; r.face = null; this.car = null; this.rc = e.to || null; this.rcE = e; this.cue(e.k === 'shot' || K.long ? 'kick' : 'pass', L);
    const to = e.to; if (to) { this.poss = to.sd === r.sd ? r.sd : this.poss; to.tx = p[0]; to.tz = p[2]; to.vm = clamp(hyp(p[0] - to.x, p[2] - to.z) / Math.max(.3, T) * 1.25, 2.4, 8.3); to.go = true; to.lead = 1; to.through = 0; }
  }
  behind(L, max) { const r = this.R[L.poss][L.hold], b = this.kk || this.steal || this.q.length || this.car !== r; if (!b || !r) { this.bh = 0; return false; } const n = performance.now(); if (!this.bh) this.bh = n; if (n - this.bh > max) { if (this.car !== r) { this.q.length = 0; this.kk = null; this.steal = null; this.jump(r); } this.bh = 0; return false; } return true; }
  cue(k, L) { if (this.e.play) this.e.play('live:' + k, { L }); }
  ball(dt) {
    const b = this.b, p = this.bp, o = [p[0], p[1], p[2]], t = this.t; if (this.kk && t >= this.kk.hit) this.strike(); const c = this.b;
    if (this.kk && !this.kk.set && this.kk.hit - t < (this.kk.long ? .33 : .27)) { const K = this.kk; K.set = 1; const Q = { right: K.right, long: K.long, dx: K.dx, dz: K.dz, at: this.bp }; K.r.a.acts.push({ f: swing, t0: K.hit + (K.long ? LONG : KICK)[0][0], t1: K.hit + .20, fi: .10, fo: .24, o: Q }); K.Q = Q; }
    if (c.m === 'carry' && this.car) { const s = this.spot(this.car, [0, 0, 0]), w = c.lag ? s5(0, c.lag, t - c.t0) : 1; if (this.kk) { const K = this.kk, u = ss(K.hit - .22, K.hit - .02, t), sg = K.right ? -1 : 1, R = this.car, qx = R.x + R.vx * .02 + K.dx * .42 + K.dz * -sg * -.10, qz = R.z + R.vz * .02 + K.dz * .42 - K.dx * -sg * -.10; s[0] = lerp(s[0], qx, u); s[2] = lerp(s[2], qz, u); } p[0] = lerp(c.x + this.bv[0] * 0, s[0], w); p[1] = lerp(c.y, .11, Math.min(1, w * 1.4)); p[2] = lerp(c.z, s[2], w); }
    else if (c.m === 'run') { const q = c.f(t); p[0] = q[0]; p[1] = q[1]; p[2] = q[2]; }
    else if (c.m === 'hands') { const a = c.r.a, P = a.body.P, on = a.per.group.visible; if (on) { const f = a.body.dir(B.chest, 0, 0, 1); p[0] = (P[27] + P[39]) / 2 + f[0] * .10; p[1] = Math.max(.12, (P[28] + P[40]) / 2); p[2] = (P[29] + P[41]) / 2 + f[2] * .10; } else { p[0] = c.r.x; p[1] = 1.1; p[2] = c.r.z; } }
    else if (c.m === 'fly') { const u = clamp((t - c.t0) / c.T), L = hyp(c.c[0] - c.a[0], c.c[2] - c.a[2]) || 1; this.flyAt(c, t, p);
      const r = this.rc; if (this.set) { if (u >= 1) this.roll(o, dt); } else if (r && c.k !== 'shot') { const left = c.T - (t - c.t0); r.tx = c.c[0]; r.tz = c.c[2]; if (left < .20 && !c.trap) { c.trap = 1; const dx = (c.a[0] - c.c[0]) / L, dz = (c.a[2] - c.c[2]) / L; if (hyp(r.x - c.c[0], r.z - c.c[2]) < 1.5) r.a.acts.push({ f: trap, t0: c.t0 + c.T - .20, t1: c.t0 + c.T + .10, fi: .14, fo: .18, o: { right: ((c.c[0] - r.x) * Math.cos(r.yaw) - (c.c[2] - r.z) * Math.sin(r.yaw)) < .05, dx: -dx, dz: -dz, at: this.bp } }); } if (left <= 0) { const d = hyp(r.x - p[0], r.z - p[2]); if (d < 1.15) this.carry(r, .34); else this.roll(o, dt); } }
      else if (u >= 1) this.roll(o, dt); }
    else if (c.m === 'roll') { const d = Math.exp(-(.45 + (p[1] > .12 ? 0 : .35)) * dt); this.bv[0] *= d; this.bv[2] *= d; this.bv[1] -= 9.81 * dt; for (let i = 0; i < 3; i++) p[i] += this.bv[i] * dt; if (p[1] < .11) { p[1] = .11; this.bv[1] = this.bv[1] < -1 ? -this.bv[1] * .5 : 0; } const out = p[0] < -3.4 || p[0] > 108.4 || p[2] < -3.2 || p[2] > 71.6; if (out) { this.bv[0] *= -.25; this.bv[2] *= -.25; p[0] = clamp(p[0], -3.4, 108.4); p[2] = clamp(p[2], -3.2, 71.6); } const r = this.rc; if (r && c.k !== 'shot') { r.tx = p[0] + this.bv[0] * .25; r.tz = p[2] + this.bv[2] * .25; r.vm = 7.4; r.go = true; if (hyp(r.x - p[0], r.z - p[2]) < .95 || t - c.t0 > 2.2) this.carry(r, .3); } }
    if (dt > 0 && c.m !== 'roll') for (let i = 0; i < 3; i++) this.bv[i] = lerp(this.bv[i], (p[i] - o[i]) / dt, .5);
  }
  flyAt(c, t, p) { const u = clamp((t - c.t0) / c.T), L = hyp(c.c[0] - c.a[0], c.c[2] - c.a[2]) || 1, k = c.h ? .30 : .95, f = (1 - Math.exp(-k * u)) / (1 - Math.exp(-k)), nx = -(c.c[2] - c.a[2]) / L, nz = (c.c[0] - c.a[0]) / L, s = c.curve * 4 * u * (1 - u); p[0] = lerp(c.a[0], c.c[0], f) + nx * s; p[2] = lerp(c.a[2], c.c[2], f) + nz * s; if (c.bounce) { const m = .86; p[1] = u < m ? .11 + 4 * c.h * (u / m) * (1 - u / m) : .11 + 1.8 * ((u - m) / (1 - m)) * (1 - (u - m) / (1 - m)); } else p[1] = lerp(c.a[1], c.c[1], f) + 4 * c.h * u * (1 - u) + (c.h ? 0 : .03 * Math.abs(Math.sin(u * L * .9)) * (1 - u)); return p; }
  // ---- whole moments without a cut (sets.js)
  stage(kind, o) { if (this.set || !this.ready || this.dead) return false; let q = null; try { q = SETS[kind](this, o); } catch (e) { console.warn('live ' + kind, e); for (const r of this.all()) r.sp = 0; } this.set = q; return !!q; }
  get busy() { return !!this.set; }
  calm() { this.q.length = 0; this.kk = null; this.steal = null; this.rc = null; }
  nearest(sd) { let b = -1, m = 1e9; this.R[sd].forEach((r, i) => { if (!r || this.L.T2[sd][i].off || r.role === 'GK') return; const d = hyp(r.x - this.bp[0], r.z - this.bp[2]); if (d < m) { m = d; b = i; } }); return Math.max(0, b); }
  // the picture cuts to a chance: the scorer is already on his way to goal, the others are where such an attack puts them
  chance(sd, i) {
    const r = this.R[sd][i]; if (!r || r.role === 'GK') return null; const d = sd ? -1 : 1, X = u => sd ? PW - u : u, a = (hash(r.a.name + (this.t * 53 | 0)) % 997) / 997, x = X(76 + 6 * a), z = clamp(34 + (r.z > 34 ? 1 : -1) * (3 + 10 * ((a * 7) % 1)), 18, 50); this.calm(); this.set = null; this.lock = null; this.poss = sd; this.bp = [x + d * .7, .11, z]; this.bv = [d * 5, 0, 0]; this.car = r; this.b = { m: 'carry', t0: this.t, lag: 0, x: this.bp[0], y: .11, z, ph: 0 }; this.brain(this.L);
    for (const q of this.all()) { q.sp = 0; if (q !== r) q.set(q.tx, q.tz, Math.atan2(x - q.tx, z - q.tz)); } r.set(x, z, d * Math.PI / 2 - d * (z - 34) * .012); r.vx = d * 5.2; r.vz = (34 - z) * .05; r.v = 5.2; r.fl = 3.2; r.go = true; r.tx = x + d * 6; r.tz = z + (34 - z) * .15;
    const foe = this.on(1 - sd).filter(q => q.role !== 'GK').sort((p, q) => hyp(p.x - x, p.z - z) - hyp(q.x - x, q.z - z)); foe.slice(0, 3).forEach((q, k) => { const w = [[3.4, .5], [-1.9, -1.6], [5.6, -3.4]][k]; q.set(x + d * w[0], z + w[1] * (z > 34 ? 1 : -1), Math.atan2(x - q.x, z - q.z)); if (k === 1) { q.vx = d * 5.6; q.v = 5.6; q.fl = 3.2; q.go = true; } }); this.lastP = sd; this.held = this.t; this.snap(); return [this.bp[0], z];
  }
  near2(sd, i, sv, j) { const a = this.R[sd][i], b = this.R[sv][j]; return a && b ? hyp(a.x - b.x, a.z - b.z) : 99; }
  fx(t0, t1, f) { this.fxs.push({ t0, t1, f }); }
  cue2(k, i) { if (this.e.play) this.e.play(k, i); }
  snap() { const c = this.cut2; this.cut2 = null; this.cx = this.mx = c ? c[0] : this.aimX(); this.cz = this.mz = c ? c[1] : this.aimZ(); this.cvx = this.cvz = 0; this.lk = 0; this.lb = null; }
  roll(o, dt) { const p = this.bp; if (dt > 0) for (let i = 0; i < 3; i++) this.bv[i] = (p[i] - o[i]) / dt; const v = hyp(this.bv[0], this.bv[2]), m = this.b.k === 'shot' ? 24 : 9; if (v > m) { this.bv[0] *= m / v; this.bv[2] *= m / v; } this.b = { m: 'roll', t0: this.t, k: this.b.k }; }
  // the next thing in line, as soon as the ball is under control
  next(L) {
    if (!this.q.length || this.kk) return; const e = this.q[0]; if (!this.car) { if (this.b.m === 'roll' && this.b.k === 'shot' && this.t - this.b.t0 > .5 && e.by) this.jump(e.by); else if (this.b.m === 'dead' && e.by) this.jump(e.by); return; } if (this.t - this.held < .10) return; this.q.shift(); let r = this.car;
    if (e.k === 'drib') { r.tx = e.x; r.tz = e.z; r.vm = e.ev ? 7.6 : clamp(hyp(e.x - r.x, e.z - r.z) / Math.max(.4, e.T) * 1.15, 1.8, 6.4); r.go = true; r.lead = 1; r.through = 1; r.dr = this.t + e.T; return; }
    if (e.k === 'shot' && e.ev) { const g = r.sd ? 0 : PW; r.tx = r.x + (g - r.x) * .3; r.tz = r.z + (34 - r.z) * .25; r.vm = 5.5; r.go = true; r.lead = 1; r.through = 1; return; }
    if (e.k === 'pass' && e.to && e.to.sd !== r.sd && hyp(e.to.x - r.x, e.to.z - r.z) < 5.5) { this.steal = { r: e.to, v: r, t0: this.t }; return; }
    if (e.k === 'pass' && e.to === r) return; this.kick(e);
  }
  // a new ball for the goalkeeper after a shot that went wide
  jump(r) { this.bp = [r.x + (r.sd ? -.5 : .5), .11, r.z]; this.bv = [0, 0, 0]; this.rc = null; this.carry(r, 0); }
  tackle(dt) { const S = this.steal; if (!S) return; const { r, v } = S, d = hyp(r.x - this.bp[0], r.z - this.bp[2]); r.tx = this.bp[0] + this.bv[0] * .15; r.tz = this.bp[2] + this.bv[2] * .15; r.vm = 8; r.go = true; r.through = 1; r.lead = 1;
    if (!S.on && d < 2.3 && r.v > 3.5 && r.seed % 3 !== 0 && !r.one) { S.on = 1; r.play('slide', { from: .35, to: 1.75, rate: 1.15, fi: .14, fo: .3 }); } if (d < 1.0 || this.t - S.t0 > 1.3) { this.steal = null; if (!v.one && v.v > 2) v.play('stumble', { from: .2, to: 1.5, rate: 1.25, fi: .14, fo: .3 }); this.cue('tackle', 0); this.carry(r, .28); } }
  // ---- where everybody ought to be, a few times a second
  brain(L) {
    const bx = this.bp[0] + this.bv[0] * .35, bz = this.bp[2] + this.bv[2] * .35, ps = this.poss, t = this.t, T = [this.on(0), this.on(1)], ub = [bx, PW - bx], vb = [bz, PH - bz], U = (sd, x) => sd ? PW - x : x, W = (sd, z) => sd ? PH - z : z, line = [0, 1].map(sd => { const u = T[1 - sd].map(r => U(sd, r.x)).sort((a, b) => b - a); return u[1] == null ? 90 : Math.max(u[1], 52.5, ub[sd]); });
    for (const sd of [0, 1]) { const att = sd === ps, u0 = ub[sd], v0 = vb[sd], back = att ? clamp(u0 * .58 + 3, 14, 57) : clamp(u0 * .64 - 7, 8.5, 46), len = att ? 35 : 26, order = T[sd].filter(r => r.role !== 'GK').sort((a, b) => hyp(a.x - bx, a.z - bz) - hyp(b.x - bx, b.z - bz)), busy = this.steal ? this.steal.r : null;
      for (const r of T[sd]) { if (r.sp || r === this.car || r === this.rc && this.b.m !== 'carry' || r === busy || r.one && !r.one.out) continue; const q = L.T2[sd][r.i], uB = U(sd, q.bx), vB = W(sd, q.by), n1 = fbm(t * .10 + r.seed, 1), n2 = fbm(t * .12 + r.seed, 2); let u, v, vm = 0; r.lead = 0; r.through = 0; r.face = null;
        if (r.role === 'GK') { u = 1.3 + clamp((u0 - 30) * .13, 0, 8.5); v = 34 + clamp((v0 - 34) * (u0 < 25 ? .13 : .06), -3, 3); r.slack = .5; r.rest(u0 < 42 && !att ? 'ready' : 'idle'); vm = u0 < 30 ? 3.4 : 1.8; }
        else { const l = clamp((uB - 16) / 38); u = back + l * len; v = 34 + (vB - 34) * (att ? 1.04 : .66) + (v0 - 34) * (att ? .10 : .40); if (att) u = Math.min(u, line[sd] - .8);
          const k = order.indexOf(r); if (!att) { if (k === 0) { const s = this.car || this.rc, tx = s ? U(sd, s.x + s.vx * .25) : u0, tz = s ? W(sd, s.z + s.vz * .25) : v0; u = tx - 1.35; v = tz + (34 - tz) * .03; vm = hyp(u - U(sd, r.x), v - W(sd, r.z)) > 3 ? 7.2 : 4.2; r.slack = .35; } else if (k === 1) { u = lerp(u, u0 - 5.5, .75); v = lerp(v, v0 + (34 - v0) * .20 + (vB > v0 ? 3 : -3), .75); vm = 5.4; r.slack = .9; }
            else { let m = null, b = 11; for (const o of T[1 - sd]) { const ou = U(sd, o.x), d = hyp((ou - u) * .8, W(sd, o.z) - v); if (d < b && ou < u + 9 && o.role !== 'GK') { b = d; m = o; } } if (m) { const w = r.role === 'DEF' ? .62 : .42; u = lerp(u, U(sd, m.x) - 1.6, w); v = lerp(v, W(sd, m.z) + (34 - W(sd, m.z)) * .06, w); } r.slack = 1.1; } r.rest(u0 < 48 && k < 5 ? 'ready' : 'idle'); }
          else { if (k < 3 && this.car && r !== this.car) { const sg = W(sd, r.z) > v0 ? 1 : -1, an = (k === 1 ? 1.15 : .75) * sg, R = 9 + k * 2.6; if (l < .8 || k < 2) { u = lerp(u, u0 + Math.cos(an) * R, .5); v = lerp(v, v0 + Math.sin(an) * R, .5); } } // someone runs in behind now and then
            if (r.burst > t) { u = Math.min(line[sd] - .4, u + 13); vm = 7.9; r.slack = .4; } else { r.slack = 1.3; if (l > .5 && u0 > 38 && t > (r.nb || 0)) { r.nb = t + 3.5 + 5 * (noise(t * 1.7, r.seed) * .5 + .5); r.burst = t + 1.7; } } r.rest('idle'); } }
        u += n1 * 1.7; v += n2 * 2.0; u = clamp(u, r.role === 'GK' ? .8 : 3, 103); v = clamp(v, 1.6, 66.4); r.tx = sd ? PW - u : u; r.tz = sd ? PH - v : v; const d = hyp(r.tx - r.x, r.tz - r.z); if (!vm) vm = d < 3 ? 1.5 : d < 6.5 ? 2.9 : d < 13 ? 4.8 : 6.8; if (r.role !== 'GK' && this.t - (this.turn || -9) < 2.2 && d > 5) vm = Math.max(vm, 6.6); r.vm = r.vm > vm ? lerp(r.vm, vm, .35) : vm; } }
    if (this.lastP !== ps) { this.lastP = ps; this.turn = t; }
    for (const r of this.off) { if (r.role === 'ref') { const s = ps ? 1 : -1; r.tx = clamp(bx + s * 9 + fbm(t * .2, 7) * 3, 10, 95); r.tz = clamp(bz + (bz > 34 ? -8 : 8), 8, 60); const d = hyp(r.tx - r.x, r.tz - r.z); r.vm = d < 4 ? 1.6 : d < 10 ? 3.6 : 6.2; r.slack = 2.2; } else if (r.role === 'la' || r.role === 'lb') { const A = r.role === 'la', u = T[A ? 1 : 0].map(q => A ? q.x : PW - q.x).sort((a, b) => b - a), x = clamp(Math.max(u[1] || 70, A ? bx : PW - bx), 53, 104); r.tx = A ? x : PW - x; r.tz = A ? 69.0 : -1.0; r.vm = Math.abs(r.tx - r.x) > 3 ? 5.6 : 1.9; r.slack = .5; r.face = A ? Math.PI : 0; } }
  }
  // nobody runs through anybody
  apart(dt) { const A = this.live; for (let i = 0; i < A.length; i++) for (let j = i + 1; j < A.length; j++) { const a = A[i], b = A[j], dx = b.x - a.x, dz = b.z - a.z; if (Math.abs(dx) > .9 || Math.abs(dz) > .9) continue; const d = hyp(dx, dz) || .01, m = .62; if (d < m) { const s = (m - d) * Math.min(1, dt * 9) / d, wa = a === this.car ? .25 : a.one ? 0 : .5, wb = b === this.car ? .25 : b.one ? 0 : .5; a.x -= dx * s * wa; a.z -= dz * s * wa; b.x += dx * s * wb; b.z += dz * s * wb; } } }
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
    let tx = this.cx, tz = this.cz, ty = .75; if (K && hot > .001) { if (L) { tx = lerp(tx, K.x, .9 * hot); tz = lerp(tz, K.z, .9 * hot); this.ox = tx - this.cx; this.oz = tz - this.cz; } else { const q = Math.min(1, hot); tx += (this.ox || 0) * q * q; tz += (this.oz || 0) * q * q; } ty = lerp(ty, 1.05, hot); }
    // from the gantry; when somebody locks in, down towards him
    const X = lerp(52.5 + (tx - 52.5) * .62, tx - (tx - 52.5) * .10, hot), Y = lerp(16.4 + Math.max(0, tz - 34) * .06, 5.6, hot), Z = lerp(87 + (tz - 34) * .16, tz + 20.5, hot), D = hyp(tx - X, ty - Y, tz - Z), W = W0 * this.zoom;
    cam.fov = clamp(2 * Math.atan(W / (2 * D * as)) * 180 / Math.PI, 5, 60); cam.position.set(X, Y, Z); cam.up.set(0, 1, 0); cam.lookAt(tx, ty, tz); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); this.tg = [tx, ty, tz]; this.W = W;
  }
  // ---- one picture
  frame(L, now, ui) {
    const E = this.e, st = E.stage, gap = now - this.seen; this.seen = now; this.L = L; if (gap > .6 || gap < 0) this.place(L); const real = clamp(gap, 0, .05); let rate = 1; const K = this.lock; this.real = real; if (this.set) rate = this.set.slow == null ? 1 : this.set.slow; else if (K && K.hot != null) rate = lerp(1, .22, ss(0, .35, now - (K.rt || (K.rt = now)))); this.rate = rate; const dt = real * rate, n = dt > .021 ? 2 : 1;
    for (let i = 0; i < n; i++) { const h = dt / n; this.t += h; this.live = this.on(0).concat(this.on(1), this.off); if (this.set) { this.act = L.act; let done = true; try { done = this.set.step(h, now); } catch (e) { console.warn('live moment', e); for (const r of this.all()) r.sp = 0; } if (done) { this.set = null; this.lock = null; } } else { this.sync(L); this.next(L); } if (this.think <= 0) { this.think = .12; this.brain(L); } this.think -= h; if (!this.set) this.tackle(h); if (this.car && this.b.m === 'carry' && !this.set && !this.steal && !(this.car.dr > this.t) && !this.kk && !(K && K.r === this.car)) { const r = this.car, d = r.sd ? -1 : 1; r.tx = r.x + d * 1.6; r.tz = r.z; r.vm = 1.9; r.lead = 1; r.through = 1; r.go = true; } for (const r of this.live) r.move(h, this.bp, this.t); this.apart(h); this.ball(h); this.camera(Math.max(h, real / n * .92)); }
    if (K && this.car !== K.r && this.t - K.t0 > 3.5) this.lock = null; G.uT.value = this.t % 600; const cam = st.cam, t = this.t, tn = Math.tan(cam.fov * Math.PI / 360) * 1.04, V3 = this.v3 || (this.v3 = new THREE.Vector3()), on = new Set(this.live); this.shown = 0;
    for (const a of this.sh.A) { const r = this.find(a); if (!r || !on.has(r)) { a.per.group.visible = false; continue; } V3.set(r.x, .9, r.z).applyMatrix4(cam.matrixWorldInverse); const dz = -V3.z, vis = dz > .5 && Math.abs(V3.x) < dz * tn * cam.aspect + 2.4 && Math.abs(V3.y) < dz * tn + 2.6; a.per.group.visible = vis; if (!vis) { a.body.fresh = true; continue; } this.shown++; r.gz = [this.bp[0], this.bp[1] + .1, this.bp[2]]; for (let i = a.acts.length - 1; i >= 0; i--) if (t > a.acts[i].t1 + a.acts[i].fo) a.acts.splice(i, 1); a.per.lod(false); a.update(t); }
    const b = st.ball, p = this.bp; b.visible = true; if (this.lb) { const dx = p[0] - this.lb[0], dz = p[2] - this.lb[2], d = hyp(dx, dz); if (d > 1e-5 && d < 3) b.quaternion.premultiply(this.bq || (this.bq = new THREE.Quaternion())).premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(dz / d, 0, -dx / d), Math.min(1.1, d / .11 * (p[1] < .16 ? 1 : .4)))); } this.lb = p.slice(); const bs = lerp(1, 1.4, ss(9, 17, this.W)); b.scale.setScalar(bs); b.position.set(p[0], p[1] + .012 + .11 * (bs - 1), p[2]);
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
