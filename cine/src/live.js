// Ordinary play as a television picture: 22 bodies, one ball, one gantry camera. The match engine has decided what happens;
// mind.js turns that into football, this file moves the men and lets every touch happen at one exact moment.
import * as THREE from 'three';
import { Show } from './show.js';
import { B } from './body.js';
import { clip, sample, newPose, blend, gait, strideAt, nearPh } from './anim.js';
import { G } from './mats.js';
import * as V from './vfx.js';
import { SETS } from './sets.js';
import { Path, send, flight, RB, Spin } from './ball.js';
import * as F from './feet.js';
import { Mind } from './mind.js';
import { clamp, lerp, wrapA, ss, s5, noise, hash, qaxis, qmul } from './math.js';
const PW = 105, PH = 68, hyp = Math.hypot, yq = new Float32Array(8), gp = newPose(), MEET = F.MEET, reach = F.reach;
const SOLO = { back: ['back', 0], side: ['sideR', 0], sideL: ['sideR', 1] };
// clip root -> grass
function put(o, x, z, yaw, k) { const c = Math.cos(yaw), s = Math.sin(yaw), px = o.x * k, pz = o.z * k; o.x = x + px * c + pz * s; o.z = z - px * s + pz * c; qaxis(yq, 0, 0, 1, 0, yaw); qmul(yq, 4, yq, 0, o.q, 0); o.q.set(yq.subarray(4, 8), 0); return o; }
const still = p => ({ t0: -1e9, T: 2e9, rest: 1, at: (t, o = [0, 0, 0]) => { o[0] = p[0]; o[1] = p[1]; o[2] = p[2]; return o; }, vel: (t, o = [0, 0, 0]) => { o[0] = o[1] = o[2] = 0; return o; }, out: () => 1e9 });
const off = [0, 0, 0];
// speed of a recording at one moment
const paceOf = (c, T) => { const i = Math.round(T * c.f), a = Math.max(0, i - 3), b = Math.min(c.N - 1, i + 3); return hyp(c.R[b * 3] - c.R[a * 3], c.R[b * 3 + 2] - c.R[a * 3 + 2]) * c.f / Math.max(1, b - a); };
// the rest of the angle of a recorded turn, spread over the time in which he swings round: n.e more, about the place where he stands
const swing = (o, T, n) => { const a = n.e * ss(n.a, n.b, T); if (!a) return; const c = Math.cos(a), s = Math.sin(a), x = o.x - n.x, z = o.z - n.z; o.x = n.x + x * c + z * s; o.z = n.z - x * s + z * c; qaxis(yq, 0, 0, 1, 0, a); qmul(yq, 4, yq, 0, o.q, 0); o.q.set(yq.subarray(4, 8), 0); };
// turning at a run, as recorded. P: the slowest moment, way(a, b): where he runs between two pictures of the recording
const TURNS = {}, turnOf = n => { if (TURNS[n]) return TURNS[n]; const c = clip(n), way = (a, b) => Math.atan2(c.R[b * 3] - c.R[a * 3], c.R[b * 3 + 2] - c.R[a * 3 + 2]); let P = 0, m = 9; for (let i = 6; i < c.N - 6; i++) { const v = paceOf(c, i / c.f); if (v < m) { m = v; P = i / c.f; } } return TURNS[n] = { c, P, way, I: way(0, Math.round(c.f * .35)) }; };

export class Runner {
  constructor(a, sd, i, q, x, z, o = {}) { const role = typeof q === 'string' ? q : q.role, pos = q.pos, at = q.v || [75, 70, 72, 74, 70, 74];
    Object.assign(this, { a, sd, i, role, pos: pos || role, x, z, vx: 0, vz: 0, v: 0, ax: 0, az: 0, yaw: sd ? -Math.PI / 2 : Math.PI / 2, tx: x, tz: z, vm: 2, go: false, slack: 1.2, st: 'std', old: null, fw: 1, stT: 9, ph: hash(a.name + i) % 97 / 97, fl: 0, fs: 0, calm: 0, one: null, idle: 'idle', idle0: 'idle', iw: 1, face: null, k: a.k, seed: hash(a.name) % 997, burst: 0, bx: 0, bz: 0, skt: 0, su: 0, sv: 0, t: 0, arr: null, syn: null, foot: 1, slow: 0 });
    this.gifts(at, (o.feet || {})[a.name]); this.A = newPose(); this.C = newPose(); this.D = newPose(); this.O = newPose(); this.adopt(a);
  }
  // what he can do: his feet, his pace, his ball control
  gifts(at, f) { f = f || [/^(LB|LWB|LM)$/.test(this.pos) ? 'Left' : 'Right', 3, 3]; this.dom = f[0] === 'Left' ? 0 : 1; this.weak = lerp(.62, .06, clamp((f[1] - 1) / 4)); this.skill = f[2]; this.top = lerp(7.3, 8.9, clamp((at[0] - 55) / 40)); this.dri = clamp((at[3] - 50) / 45); this.pas = clamp((at[2] - 50) / 45); this.def = clamp((at[4] - 40) / 52); }
  adopt(a) { this.a = a; this.k = a.k; a.tr = { seg: [], at: () => this.pose(), rootAt: () => ({ x: this.x, z: this.z, yaw: this.yaw, v: this.v }) }; a.looks = [{ t0: -1, to: () => this.gz, w: .85, T: .16 }]; a.effort = .55; a.body.fresh = true; }
  set(x, z, yaw, v = 0) { this.x = this.tx = x; this.z = this.tz = z; if (yaw != null) this.yaw = yaw; this.v = v; this.vx = Math.sin(this.yaw) * v; this.vz = Math.cos(this.yaw) * v; this.ax = this.az = 0; this.go = v > 0; this.one = this.arr = this.syn = null; this.st = 'std'; this.fw = 1; this.fl = this.fs = v > 2.4 ? 3.2 : 0; this.slow = this.burst = 0; this.a.acts.length = 0; this.a.body.fresh = true; }
  get led() { return !!(this.one && !this.one.out); } // a recording moves him
  get busy() { return this.led && !this.one.tn; }     // and he cannot leave it. Turning round at a run can be broken off
  // can he be at x, z with speed vx, vz in T seconds? 1: with everything he has, below 1: easily
  effort(x, z, vx, vz, T) { const T2 = T * T, dx = x - this.x, dz = z - this.z, a = hyp(6 * dx - T * (4 * this.vx + 2 * vx), 6 * dz - T * (4 * this.vz + 2 * vz)) / T2, b = hyp(6 * dx - T * (2 * this.vx + 4 * vx), 6 * dz - T * (2 * this.vz + 4 * vz)) / T2, w = hyp(1.5 * dx / T - (this.vx + vx) / 4, 1.5 * dz / T - (this.vz + vz) / 4); return Math.max(a / 6.6, b / 7.2, w / this.top) + (this.slow > this.t ? .5 : 0); }
  halt() { if (this.led) this.free(this.one.from + (this.t - this.one.t0) * this.one.rate); }
  // the recording lets go of him: he goes on with the step that is nearest to where his legs are now
  free(T) { const q = this.one; q.out = this.t; this.st = 'std'; this.fw = 1; this.stT = 9; this.fl = this.v > 1.6 ? 3.2 : 0; this.fs = this.fl; sample(q.c, Math.min(T, q.to), gp, q.m); this.ph = nearPh(gp, Math.max(.6, this.v), 'std', this.fs); }
  style(n) { if (n === this.st) return; if (this.stT < .28) return; this.old = this.st; this.ofl = this.fs; this.st = n; this.fw = 0; this.stT = 0; }
  // a recorded action takes over from exactly where he is, at the speed he has: the difference to the recording fades away on the first steps
  play(name, o = {}) {
    const c = clip(name), from = o.from || 0, m = !!o.mirror, k = this.k; sample(c, from, gp, m); gp.x *= o.sx || 1; const f = 2 * Math.atan2(gp.q[1], gp.q[3]), yaw = o.at ? o.at.yaw : o.yaw != null ? o.yaw : wrapA(this.yaw - f), cy = Math.cos(yaw), sy = Math.sin(yaw), wx = (gp.x * cy + gp.z * sy) * k, wz = (-gp.x * sy + gp.z * cy) * k;
    const q = this.one = { c, t0: this.t, from, to: o.to || c.dur, rate: o.rate || 1, m, ex: o.ex || 0, tn: o.tn || null, sx: o.sx || 1, dy: o.dy || null, sh: o.shift || null, yaw, x: o.at ? o.at.x : this.x - wx, z: o.at ? o.at.z : this.z - wz, fi: o.fi || .16, fo: o.fo || .24, out: 0, tw: o.tw || .32, ph: o.ph, ex0: 0, ez0: 0, ey0: 0, evx: 0, evz: 0 };
    const r = this.rootOne(from, this.t), r2 = this.rootOne(from + .05 * q.rate, this.t); q.ex0 = this.x - r[0]; q.ez0 = this.z - r[1]; q.ey0 = o.yaw != null || o.at ? wrapA(this.yaw - r[2]) : 0; q.evx = this.vx - (r2[0] - r[0]) / .05; q.evz = this.vz - (r2[1] - r[1]) / .05; const l = hyp(q.evx, q.evz); if (l > 4) { q.evx *= 4 / l; q.evz *= 4 / l; } this.arr = null; return q;
  }
  // another way at a run: he plants the outside foot, swings round and is off again. d: how far round (+ to his left); he turns past the ball if there is a choice
  round(d, by) {
    if (Math.abs(d) > 2.6 && wrapA(by - this.yaw) * d < 0) d -= Math.sign(d) * Math.PI * 2; const n = Math.abs(d) < 1.95 ? 'cut' : this.v > 3.3 ? 'turn' : 'turnQ', { c, P, I, way } = turnOf(n), rate = 1.22, m = d < 0; let a = 0, b = P + .3; while (a < P - .1 && paceOf(c, a) * rate * this.k > this.v) a += .04; while (b < c.dur - .28 && paceOf(c, b) * rate * this.k < this.vm) b += .05; const j = Math.round(b * c.f), A = Math.abs(wrapA(way(j - 4, j) - I));
    sample(c, P, gp, m); this.play(n, { yaw: Math.atan2(this.vx, this.vz) - (m ? -I : I), from: a, to: b + .22 * rate, rate, mirror: m, tn: { e: d - (m ? -A : A), a: Math.max(a, P - .45), b: Math.min(P + .35, b - .04), x: gp.x, z: gp.z }, fi: .15, fo: .22, tw: .4 }); this.trn = this.t + 1.6;
  }
  off(t) { const q = this.one, u = clamp((t - q.t0) / q.tw), g = 1 - s5(0, 1, u), h = q.tw * u * (1 - u) * (1 - u); off[0] = q.ex0 * g + q.evx * h; off[1] = q.ez0 * g + q.evz * h; off[2] = q.ey0 * g; return off; }
  rootOne(T, t) { const q = this.one, k = this.k, cy = Math.cos(q.yaw), sy = Math.sin(q.yaw); sample(q.c, T, gp, q.m); gp.x *= q.sx; if (q.tn) swing(gp, T, q.tn); if (q.sh) gp.z += q.sh(T); const e = this.off(t); return [q.x + (gp.x * cy + gp.z * sy) * k + e[0], q.z + (-gp.x * sy + gp.z * cy) * k + e[1], wrapA(q.yaw + 2 * Math.atan2(gp.q[1], gp.q[3]) + e[2])]; }
  move(dt, ball, t) {
    this.t = t; if (dt <= 0) return; this.stT += dt; this.fw = Math.min(1, this.fw + dt / .22); this.iw = Math.min(1, this.iw + dt / .5);
    if (this.led && this.one.tn && (this.arr || this.sp || this.lead)) this.halt(); // something more important
    if (this.led) { // the recording leads
      const q = this.one, T = q.from + (t - q.t0) * q.rate, r = this.rootOne(Math.min(T, q.to), t); this.vx = (r[0] - this.x) / dt; this.vz = (r[1] - this.z) / dt; const v = hyp(this.vx, this.vz), m = 8.4; if (v > m) { this.vx *= m / v; this.vz *= m / v; } this.v = Math.min(v, m); this.x = r[0]; this.z = r[1]; this.yaw = r[2]; this.ph += this.v * dt / 2.6; if (T >= q.to - q.fo * q.rate) { this.go = true; this.free(T); } return;
    }
    if (this.one && t - this.one.out > this.one.fo) this.one = null;
    const A = this.arr && this.arr.t > t ? this.arr : this.arr = null; let ax, az, w;
    if (A) { const T = Math.max(A.t - t, dt); ax = (6 * (A.x - this.x) - T * (4 * this.vx + 2 * A.vx)) / (T * T); az = (6 * (A.z - this.z) - T * (4 * this.vz + 2 * A.vz)) / (T * T); const l = hyp(ax, az), m = T < .2 ? 16 : 9; if (l > m) { ax *= m / l; az *= m / l; } w = 3; } // to be there at one exact moment, at one exact speed
    else {
      const dx = this.tx - this.x, dz = this.tz - this.z, d = hyp(dx, dz); if (!this.go && d > this.slack) this.go = true; else if (this.go && d < .30 && this.v < 1.2) this.go = false;
      // speed he would like: never faster than he can still brake from
      w = this.go ? Math.min(this.vm, Math.sqrt(2 * 4.4 * Math.max(0, d - .12)) + (this.through ? this.vm * .7 : 0)) : 0; const ux = d > 1e-3 ? dx / d : 0, uz = d > 1e-3 ? dz / d : 0; ax = (ux * w - this.vx) / .26; az = (uz * w - this.vz) / .26; const al = hyp(ax, az), up = ax * this.vx + az * this.vz > 0, mx = (up ? lerp(5.0, 2.6, clamp(this.v / 8.4)) * lerp(.46, 1, ss(2.2, 7.0, w)) : lerp(4.6, 7.4, ss(2.0, 6.0, this.v))) * (this.slow > t ? .35 : 1); if (al > mx) { ax *= mx / al; az *= mx / al; } // slow: sent the wrong way, his weight is on the wrong foot
    }
    if (!A && this.go && !this.lead && !this.sp && this.role !== 'GK' && this.v > 2.1 && this.v < 5.5 && w > 2.4 && !(this.trn > t) && this.st === 'std') { const dx = this.tx - this.x, dz = this.tz - this.z, d = wrapA(Math.atan2(dx, dz) - Math.atan2(this.vx, this.vz)); if ((Math.abs(d) > 1.95 ? this.v < 4.4 : Math.abs(d) > 1.05 && this.v > 3 && w > 3.4) && dx * dx + dz * dz > 9) { this.round(d, Math.atan2(ball[0] - this.x, ball[2] - this.z)); this.one.t0 -= dt; return this.move(dt, ball, t); } }
    this.vx += ax * dt; this.vz += az * dt; { const v = hyp(this.vx, this.vz); if (v > this.top) { this.vx *= this.top / v; this.vz *= this.top / v; } } this.x += this.vx * dt; this.z += this.vz * dt; const v = this.v = hyp(this.vx, this.vz), kf = 1 - Math.exp(-dt / .12); this.ax += (ax - this.ax) * kf; this.az += (az - this.az) * kf;
    // which way the chest points, and with that which steps he takes
    const vy = v > .12 ? Math.atan2(this.vx, this.vz) : this.yaw, by = this.face != null ? this.face : Math.atan2(ball[0] - this.x, ball[2] - this.z); let fy = vy, st = 'std';
    this.far = v < .4 && this.role !== 'GK' && (this.seed + (t / 13 | 0)) % 4 === 0 && hyp(ball[0] - this.x, ball[2] - this.z) > 32; if (v < .25) { fy = by; st = this.st; } else if (v < 2.6 && w < 3.1 && !this.lead) { const r = Math.abs(wrapA(by - vy)); if (r > 2.25) { st = 'back'; fy = vy + Math.PI; } else if (r > 1.05) { const R = Math.abs(wrapA(by - vy - Math.PI / 2)) < Math.abs(wrapA(by - vy + Math.PI / 2)); st = R ? 'side' : 'sideL'; fy = vy + (R ? 1 : -1) * Math.PI / 2; } } else if (this.face != null && this.lead) fy = vy + clamp(wrapA(this.face - vy), -.9, .9);
    this.style(st); if (this.st === 'back' && v > .25) fy = vy + Math.PI; else if (this.st === 'side' && v > .25) fy = vy + Math.PI / 2; else if (this.st === 'sideL' && v > .25) fy = vy - Math.PI / 2; const e = wrapA(fy - this.yaw), mr = lerp(7.4, 4.4, clamp(v / 7)) * dt; this.yaw = wrapA(this.yaw + clamp(e * (1 - Math.exp(-dt / .10)), -mr, mr));
    if (this.st === 'std') { if (v > 2.9 || !A && w > 3.0) this.fl = 3.2; else if (v < .4) this.fl = 0; } this.fs = this.fl > this.fs ? Math.min(this.fl, Math.max(this.fs, Math.min(v, this.fl)) + dt * 9) : Math.max(this.fl, this.fs - dt * 7); let dp = v * dt / (this.stride(this.st) * this.k); const S = this.syn; if (S) { const T = S.t - t; if (T <= dt) this.syn = null; else { let d = S.ph - this.ph - v * T / (this.stride(this.st) * this.k); d -= Math.round(d); dp += clamp(d / T, -.8, .8) * dt; } } this.ph += Math.max(0, dp); // steps a little longer or shorter, so that the right foot arrives at the right moment
  }
  stride(st) { return SOLO[st] ? clip(SOLO[st][0]).s : strideAt(Math.max(.05, this.v), 'std', this.fs); }
  strideOf(v) { return strideAt(Math.max(.05, v), 'std', v > 2.4 ? 3.2 : 0) * this.k; }
  steps(st, fl, o) { const S = SOLO[st]; if (S) { const c = clip(S[0]); sample(c, this.ph * c.dur, o, !!S[1]); return o; } return gait(Math.max(.05, this.v), this.ph, 'std', o, fl); }
  rest(n) {
    if (n === 'idle' && this.far) n = 'akimbo'; // far from the ball one or the other stands with his hands on his hips
    if (n === this.idle || this.iw < 1) return; this.idle0 = this.idle; this.idle = n; this.iw = 0;
  }
  pose() {
    const o = this.O, wi = 1 - ss(.10, .55, this.v), q = this.one, x = this.x, z = this.z, yaw = this.yaw, wq = q ? q.out ? 1 - s5(0, 1, (this.t - q.out) / q.fo) : s5(0, 1, (this.t - q.t0) / q.fi) : 0;
    if (wq < .999) {
      if (wi < .999) { this.steps(this.st, this.fs, o); if (this.fw < .999 && this.old) { this.steps(this.old, this.ofl, this.C); blend(o, this.C, o, ss(0, 1, this.fw)); } }
      if (wi > .001) { const D = this.D, s = this.seed * .31; let c = clip(this.idle); sample(c, this.t + s, D); if (this.iw < .999) { c = clip(this.idle0); sample(c, this.t + s, this.C); blend(D, this.C, D, ss(0, 1, this.iw)); } blend(o, o, D, wi); if (wi >= .999) blend(o, D, D, 0); }
      put(o, x, z, yaw, this.k); const al = hyp(this.ax, this.az), fw = this.st === 'std' ? .020 * Math.max(0, this.v - 3) : 0; const lx = this.ax / 9.8 * .55 + Math.sin(yaw) * fw + this.bx, lz = this.az / 9.8 * .55 + Math.cos(yaw) * fw + this.bz, l = hyp(lx, lz); if ((al > .05 || hyp(this.bx, this.bz) > .01) && l > .003) { const m = Math.min(l, .36); qaxis(yq, 0, lz / l, 0, -lx / l, m); qmul(yq, 4, yq, 0, o.q, 0); o.q.set(yq.subarray(4, 8), 0); } o.plant = 1;
    }
    if (wq > .001) { const T = Math.min(q.to, q.from + (this.t - q.t0) * q.rate), E = this.A; sample(q.c, T, E, q.m, q.ex); E.x *= q.sx; if (q.tn) swing(E, T, q.tn); if (q.sh) E.z += q.sh(T); if (q.dy) E.y += q.dy(T); put(E, q.x, q.z, q.yaw, this.k); const e = this.off(this.t); E.x += e[0]; E.z += e[1]; if (Math.abs(e[2]) > .002) { qaxis(yq, 0, 0, 1, 0, e[2]); qmul(yq, 4, yq, 0, E.q, 0); E.q.set(yq.subarray(4, 8), 0); } E.plant = q.dy ? 0 : 1; if (wq >= .999) return E; blend(o, o, E, wq); }
    return o;
  }
}

export class Live {
  constructor(eng) { this.e = eng; this.R = [[], []]; this.off = []; this.t = 0; this.path = still([52.5, RB, 34]); this.bp = [52.5, RB, 34]; this.bv = [0, 0, 0]; this.nx = null; this.car = null; this.rc = null; this.flt = null; this.poss = 0; this.think = 0; this.cx = 52.5; this.cz = 34; this.cvx = this.cvz = 0; this.mx = 52.5; this.mz = 34; this.calmv = 5; this.hy = 0; this.zoom = 1; this.zv = 0; this.ready = false; this.seen = -9; this.names = [[], []]; this.swap = 0; this.ch = .25; this.fxs = []; this.set = null; this.hook = null; this.F = F; this.mind = new Mind(this); }
  // everyone on the pitch, dressed once and used again by the cutscenes
  async open(L, o) {
    const S = { type: 'live', name: '', side: 0, dur: 1e6, seed: 7, teams: o.teams, nos: o.nos }, sh = this.sh = new Show(this.e, S), list = []; this.L = L; this.o = o;
    for (const sd of [0, 1]) L.T2[sd].forEach((q, i) => { if (!q.off && q.p.name && q.p.name !== 'Empty') list.push({ name: q.p.name, side: sd, role: q.p.role === 'GK' ? 'gk' : 'player', far: 1, slot: i }); }); const low = this.e.tier === 'low'; list.push({ name: 'Referee', male: true, role: 'ref', skin: '#c98b62', far: 1, x: 'ref' }); if (!low) { list.push({ name: 'Linesman A', male: true, role: 'ref', skin: '#dfb491', far: 1, x: 'la' }, { name: 'Linesman B', male: false, role: 'ref', skin: '#a56f4a', far: 1, x: 'lb' }); (o.mgrs || []).forEach((m, i) => m && list.push({ name: m, role: 'mgr', side: i, far: 1, x: 'm' + i })); }
    const A = await sh.cast(list); if (this.dead) return this; A.forEach((a, n) => { const d = a.d; if (d.x) { const r = new Runner(a, d.x[0] === 'm' ? +d.x[1] : 0, 0, d.x, 52.5, 40); this.off.push(r); } else { const q = L.T2[d.side][d.slot]; this.R[d.side][d.slot] = new Runner(a, d.side, d.slot, q.p, q.x, q.y, { feet: (o.feet || [])[d.side] }); this.names[d.side][d.slot] = q.p.name; } }); this.ready = true; this.place(L); return this;
  }
  all() { return this.R[0].concat(this.R[1]).filter(Boolean); }
  on(sd) { const T = this.L.T2[sd]; return this.R[sd].filter((r, i) => r && T[i] && !T[i].off); }
  // someone came on: his kit is made while the other one walks off
  async change(sd, i, name) { if (this.swap) return; this.swap = 1; try { const [a] = await this.sh.cast([{ name, side: sd, role: this.L.T2[sd][i].p.role === 'GK' ? 'gk' : 'player', far: 1 }]); const r = this.R[sd][i]; if (r) { const p = this.L.T2[sd][i].p; r.a.per.group.visible = false; r.pos = p.pos || r.pos; r.role = p.role; r.gifts(p.v, (this.o.feet || [])[sd] && this.o.feet[sd][name]); r.adopt(a); this.mind.style(this.L); } else this.R[sd][i] = new Runner(a, sd, i, this.L.T2[sd][i].p, this.L.T2[sd][i].x, this.L.T2[sd][i].y, { feet: (this.o.feet || [])[sd] }); this.names[sd][i] = name; } catch (e) { console.warn('live change', e); } this.swap = 0; }
  // the managers changed something: men change places, get another position or another job. Everybody starts from where he is
  orders(L, sd, sw) { const R = this.R[sd], N = this.names[sd]; for (const [i, j] of sw || []) { [R[i], R[j]] = [R[j], R[i]]; [N[i], N[j]] = [N[j], N[i]]; } L.T2[sd].forEach((q, i) => { const r = R[i]; if (r) { r.i = i; if (q.p.pos) { r.pos = q.p.pos; r.role = q.p.role; } } }); this.mind.style(L); this.mind.e = null; }
  // the pitch as the match engine knows it: who has the ball, and is it a restart?
  place(L) {
    this.set = null; this.fxs.length = 0; const ko = L.reset || L.now < 900 || Math.abs(L.ball.x - 52.5) < .02 && Math.abs(L.ball.y - 34) < .02, h = this.R[L.poss][L.hold]; this.mind.style(L); for (const r of this.all()) r.sp = 0; this.hook = null;
    if (ko) this.kickoff(L.poss); else if (h && h.role === 'GK') { if (L.wide) this.goalKick(L.poss); else this.keeper(h); } else this.settle(L.poss, h, [L.ball.x, L.ball.y]); L.wide = 0;
    for (const r of this.off) { if (r.role === 'ref') r.set(clamp(this.bp[0] - 9, 6, 99), clamp(this.bp[2] + 8, 6, 62), 0); else if (r.role[0] === 'm') { r.set(r.sd ? 60.5 : 44.5, 70.7, Math.PI); r.idle = r.sd ? 'folded' : 'akimbo'; } else { const a = r.role === 'la'; r.set(a ? 79 : 26, a ? 69.0 : -1.0, a ? Math.PI : 0); } }
  }
  clear() { this.netS = null; this.nx = null; this.car = null; this.rc = null; this.flt = null; this.kk = null; this.idle = null; this.hands = null; this.duel = null; this.hook = null; }
  // everybody is already where such a moment finds him: used after a cut. v: speed of the man on the ball, dir: which way he goes
  settle(sd, h, at, o = {}) {
    this.clear(); const d = sd ? -1 : 1, x = clamp(at[0], 1, PW - 1), z = clamp(at[1], 1, PH - 1), dir = o.dir == null ? d * Math.PI / 2 : o.dir, v = o.v || 0, ux = Math.sin(dir), uz = Math.cos(dir); this.poss = sd; this.bp = [x, RB, z]; this.bv = [ux * v, 0, uz * v]; this.path = still(this.bp.slice()); if (h) this.car = h; this.mind.reset(sd);
    for (const r of this.all()) { r.sp = 0; if (r !== h) { const g = Math.atan2(x - r.tx, z - r.tz); r.set(r.tx, r.tz, o.v && !r.role.startsWith('G') ? r.sd === sd ? d * Math.PI / 2 : g : g, o.v && r.role !== 'GK' ? Math.min(3.2, v * .6) : 0); } }
    if (h) { h.set(x - ux * .44, z - uz * .44, dir, v); this.own(h); if (v > 1) this.push(h, { x: ux, z: uz, w: v }, { s: h.dom }); else this.rest(h, .25); } this.snap(); this.think = 0;
  }
  kickoff(sd) {
    this.clear(); const s = sd ? 1 : -1; this.poss = sd; this.bp = [52.5, RB, 34]; this.bv = [0, 0, 0]; this.path = still(this.bp.slice()); this.mind.reset(sd); const T = this.L.T2;
    for (const r of this.all()) { const q = T[r.sd][r.i], u = Math.min(51, 6 + (r.sd ? PW - q.bx : q.bx) * .84); let x = r.sd ? PW - u : u, z = q.by; if (r.sd !== sd) { const dx = x - 52.5, dz = z - 34, d = hyp(dx, dz) || 1; if (d < 9.6) { x = 52.5 + dx / d * 9.8; z = 34 + dz / d * 9.8; } } r.set(x, z, Math.atan2(52.5 - x, 34 - z)); }
    const m = this.on(sd).filter(r => r.role !== 'GK').sort((a, b) => (a.role === 'ATT' ? 0 : 20) - (b.role === 'ATT' ? 0 : 20) + hyp(a.x - 52.5, a.z - 34) - hyp(b.x - 52.5, b.z - 34)); if (!m[0]) return; m[0].set(52.5 - s * .30, 34.34, s > 0 ? Math.PI * .62 : -Math.PI * .62); this.own(m[0]); this.rest(m[0], .55); this.start = 1; this.snap(); this.think = .1; for (const r of this.all()) { r.plan = [r.x, r.z, this.t + .3 + (r.seed % 83) / 83 * 1.3]; r.calm = this.t + 3 + (r.seed % 7) * .3; }
  }
  // the keeper has it in his hands
  keeper(g) { this.settle(g.sd, null, [g.sd ? PW - 7 : 7, 34 + clamp((g.z - 34) * .4, -3, 3)]); g.set(this.bp[0], this.bp[2], g.sd ? -Math.PI / 2 : Math.PI / 2); this.hold(g, 1.0); this.snap(); }
  // the ball between two hands. up: held over the head
  grip(g, up) { this.gripped = 1; g.thr = null; const y0 = up ? 1.95 : 1.1; return { t0: -1e9, T: 1e9, at: (t, o = [0, 0, 0]) => { const a = g.a, P = a.body.P; if (a.per.group.visible && P[27]) { const f = a.body.dir(B.chest, 0, 0, 1), k = up ? 0 : .10; o[0] = (P[27] + P[39]) / 2 + f[0] * k; o[1] = Math.max(.12, (P[28] + P[40]) / 2 + (up ? .10 : 0)); o[2] = (P[29] + P[41]) / 2 + f[2] * k; if (g.thr != null) { const h = g.dom ? B.handR : B.handL, u = a.body.dir(h, g.dom ? -1 : 1, 0, 0), w = ss(0, .3, t - g.thr); for (let i = 0; i < 3; i++) o[i] = lerp(o[i], P[h * 3 + i] + u[i] * .12, w); } } else { o[0] = g.x; o[1] = y0; o[2] = g.z; } return o; }, vel: (t, o = [0, 0, 0]) => { o[0] = g.vx; o[1] = 0; o[2] = g.vz; return o; }, out: () => 1e9 }; }
  hold(g, wait) { this.clear(); this.hands = g; this.car = g; this.poss = g.sd; this.path = this.grip(g); this.gripped = 0; this.mind.got(g); this.idle = { r: g, t0: this.t, wait, hands: 1 }; }
  own(r) { this.car = r; this.poss = r.sd; this.rc = null; this.flt = null; this.held = this.t; r.lead = 1; r.face = null; r.through = 0; this.mind.got(r); }

  // ---- the man on the ball. A touch sends the ball to where his foot comes through next, and he runs there too
  push(r, W, o = {}) {
    r.halt();     const t = this.t, p = this.bp.slice(), v = r.v, s0 = o.s == null ? r.dom : o.s, w = W.w, tight = W.tight || 0, n = o.n || W.n || (v > 5.6 ? 3 : tight > .4 || v < 2 ? 1 : 2), s1 = o.to != null ? o.to : n % 2 ? 1 - s0 : s0; let T = .45, ax = r.vx, az = r.vz;
    for (let k = 0; k < 3; k++) { const dx = W.x * w - r.vx, dz = W.z * w - r.vz, l = hyp(dx, dz), lim = (w >= v ? 4.6 : 6.4) * T + .3, f = l > lim ? lim / l : 1; ax = r.vx + dx * f; az = r.vz + dz * f; const vb = Math.max(1.5, (v + hyp(ax, az)) / 2); T = clamp(F.until(r.ph, s1, n / 2 - .24) * r.strideOf(vb) / vb, .28, 1.0); }
    let x = r.x + (r.vx + ax) / 2 * T, z = r.z + (r.vz + az) / 2 * T; const v1 = hyp(ax, az), ux = v1 > .9 ? ax / v1 : W.x, uz = v1 > .9 ? az / v1 : W.z, f = .33 + .032 * v1, q = (s1 ? -1 : 1) * .085; let cx = x + ux * f + uz * q, cz = z + uz * f - ux * q; const bx = clamp(cx, .5, PW - .5) - cx, bz = clamp(cz, .5, PH - .5) - cz; cx += bx; x += bx; cz += bz; z += bz;
    const C = [cx, RB, cz]; this.path = send(t, p, C, T, { tap: 1 }); r.arr = { t: t + T, x, z, vx: ax, vz: az }; r.syn = { t: t + T, ph: MEET[s1] }; r.lead = 1; r.face = null; if (v1 > 2.4 || v > 2.4) r.fl = 3.2; this.idle = null;
    this.nx = { t: t + T, r, k: 'tap', do: () => o.then ? o.then(r, s1) : this.touched(r, s1) }; r.a.acts.push({ f: o.act || F.tap, t0: t + T - .15, t1: t + T + .02, fi: .13, fo: .14, o: { s: s1, C, dx: ux, dz: uz, v: v1, tc: t + T, part: W.part, pow: o.pow } }); return C;
  }
  touched(r, s) { r.foot = s; if (this.car !== r) return; this.cue('touch', 0); this.obey(r, s, this.hook && this.hook.r === r ? this.hook.f(r, s) : this.mind.touch(r, s)); }
  // what he does with this touch: strike (A), a trick (more than one touch), stop, or go on in a direction
  obey(r, s, q) { if (q && q.A) return this.prep(r, s, q.A); if (q && q.scis) return this.scissors(r, s, q); if (!q || q.w < .5) return this.stop(r, s, q || {}); if (q.drop) r.a.acts.push({ f: F.drop, t0: this.t, t1: this.t + .26, fi: .16, fo: .22, o: { d: q.drop } }); this.push(r, q, { s }); }
  stop(r, s, q) { r.halt(); const t = this.t, T = .46, x = r.x + r.vx * T * .42, z = r.z + r.vz * T * .42, y = q.face == null ? r.yaw : q.face, C = [clamp(x + Math.sin(y) * .46, .5, PW - .5), RB, clamp(z + Math.cos(y) * .46, .5, PH - .5)]; this.path = send(t, this.bp.slice(), C, T, { tap: 1 }); r.arr = { t: t + T, x, z, vx: 0, vz: 0 }; r.face = y; r.lead = 0; this.nx = { t: t + T, r, k: 'stop', do: () => { this.path = still(C); this.rest(r, q.wait || 0, q.sole); } }; if (q.sole) r.a.acts.push({ f: F.sole, t0: t + T - .05, t1: t + T + q.wait * .8, fi: .14, fo: .16, o: { s: r.dom, C, dx: Math.sin(y), dz: Math.cos(y) } }); }
  rest(r, wait = 0) { this.nx = null; this.idle = { r, t0: this.t, wait }; r.go = false; r.tx = r.x; r.tz = r.z; }
  // out of standing: a short step, and the first touch
  leave(r, q) {
    const t = this.t, A = q.A, dir = A ? Math.atan2(A.x - this.bp[0], A.z - this.bp[2]) : Math.atan2(q.x, q.z), ux = Math.sin(dir), uz = Math.cos(dir), tn = Math.abs(wrapA(dir - r.yaw)), T = .30 + .16 * clamp(tn / 1.6), s = A ? A.foot == null ? r.dom : A.foot : r.dom, C = this.bp.slice(), g = (s ? -1 : 1) * .085, k = A ? .55 : 1.5; this.idle = null; r.arr = { t: t + T, x: C[0] - ux * .40 - uz * g, z: C[2] - uz * .40 + ux * g, vx: ux * k, vz: uz * k }; r.face = dir; r.lead = 1;
    r.a.acts.push({ f: F.tap, t0: t + T - .17, t1: t + T + .02, fi: .15, fo: .14, o: { s, C, dx: ux, dz: uz, v: k, tc: t + T, part: tn > 1 ? 'side' : 'laces' } }); this.nx = { t: t + T, r, k: 'tap', do: () => { r.foot = s; r.ph = MEET[s]; this.obey(r, s, q); } };
  }
  // the strike is prepared with this touch: the ball rolls to where the boot will come through, he steps up and hits it
  prep(r, s, A) {
    const t = this.t, p = this.bp, hv = r.v > .9 ? Math.atan2(r.vx, r.vz) : r.yaw, hard = (A.pow || 0) > .45, dir = Math.atan2(A.x - p[0], A.z - p[2]), of = wrapA(dir - hv), name = A.clip || (hard ? r.v > 3.6 ? 'penA' : 'kick' : 'pass'); let b = null;
    // on the run and not too far round: in the stride. Otherwise with the recorded kick
    const run = A.run || !hard && r.v > 2.7 && Math.abs(of) < 1.25; for (const f of [0, 1]) { const own = f === r.dom ? 0 : r.weak; if (run) { const side = (f ? 1 : -1) * of, c = own + Math.max(0, -side - .35) * .5 + (f === s ? .10 : 0); if (!b || c < b.c) b = { c, f }; } else for (const l of hard ? [.50, .62, .78] : [.40, .50, .64]) { const q = F.swingFrom(r, dir, name, f, l, { open: 0 }), c = own + Math.max(0, Math.abs(q.turn) - .5) / l * .30 + l * .5 + (s != null && f !== s ? .10 : 0) + Math.max(0, hyp(q.C[0] - p[0], q.C[2] - p[2]) / l - 3.4) * .3; if (!b || c < b.c) b = { c, f, l, q }; } }
    this.mind.ready(r, A); if (run) { const turn = clamp(of, -.45, .45), y = hv + turn, w = Math.max(2.4, r.v * (hard ? .86 : .92)), part = Math.abs(of) > .30 && of * (b.f ? 1 : -1) < 0 ? 'out' : hard ? 'laces' : 'side', C = this.push(r, { x: Math.sin(y), z: Math.cos(y), w, part }, { s, to: b.f, n: b.f === s ? 2 : 1, act: F.swing, pow: A.pow || 0, then: () => this.strike(r, A, b.f) }), a = r.a.acts[r.a.acts.length - 1], d = Math.atan2(A.x - C[0], A.z - C[2]); a.t0 = this.nx.t - .27; a.t1 = this.nx.t + .15; a.fi = .15; a.fo = .26; a.o.dx = Math.sin(d); a.o.dz = Math.cos(d); this.nx.k = 'strike'; this.kk = { r, t: this.nx.t, A, C }; r.face = y; return; }
    const q = b.q, l = b.l; this.path = send(t, p.slice(), q.C, l, { tap: 1 }); r.play(name, { from: q.from, to: q.hit + (hard ? A.end || .52 : .30), mirror: q.mirror, at: q.at, tw: l * .72, fi: Math.min(.17, l * .4), fo: hard ? .34 : .26, ex: A.ex || (hard ? .12 : 0), ph: b.f ? .44 : .94 }); this.idle = null; this.nx = { t: t + l, r, k: 'strike', do: () => this.strike(r, A, b.f) }; this.kk = { r, t: t + l, A, C: q.C };
  }
  strike(r, A, f) { this.kk = null; r.foot = f; if (this.car === r) this.car = null; r.lead = 0; r.face = null; r.tx = r.x + r.vx * .4; r.tz = r.z + r.vz * .4; const p = this.bp.slice(); this.cue((A.pow || 0) > .45 ? 'kick' : 'pass', hyp(A.x - p[0], A.z - p[2])); if (A.go) return A.go(p, r); this.launch(r, A, p); }
  // a pass, a cross, a clearance: he has one last look at where the man will be
  launch(r, A, p) {
    const t = this.t, m = A.to; let x = A.x, z = A.z, T = A.T; if (m && !A.fix) { const k = Math.min(T, 1.2) * .75, qx = m.x + m.vx * k, qz = m.z + m.vz * k, e = hyp(qx - x, qz - z), w = clamp(e / 6) * (A.kind === 'feet' ? .8 : .35); x = lerp(x, qx, w); z = lerp(z, qz, w); } x = clamp(x, A.dead ? -3 : 1.2, A.dead ? 108 : PW - 1.2); z = clamp(z, A.dead ? -3 : 1.0, A.dead ? 71 : PH - 1.0); const L = hyp(x - p[0], z - p[2]); T = A.up ? A.T * clamp(L / Math.max(1, hyp(A.x - p[0], A.z - p[2])), .85, 1.2) : flight(L) * (A.soft || 1);
    const lay = () => { this.path = send(t, p, [x, A.h || RB, z], T, { up: A.up, curl: A.curl || (A.up ? 0 : (r.foot ? 1 : -1) * -.03) }); return m && !A.fix && !A.cut && !A.loose && !this.meet(m); }, x0 = x, z0 = z, T0 = T;
    if (lay()) for (const [k, w] of [[0, 1.18], [.5, 1], [.5, 1.2], [1, 1.1], [1, 1.35]]) { x = lerp(x0, m.x + m.vx * .25, k); z = lerp(z0, m.z + m.vz * .25, k); T = T0 * w; if (!lay()) break; } // the right weight: a pass he can get to
    for (let k = 0; k < 5 && this.inNet(); k++) { T *= 1.16; lay(); } // one that nobody gets to dies in front of the goal line instead of rolling in
    this.flt = { k: A.kind, from: r, to: m, t0: t, T, c: [x, A.h || RB, z], L, A }; this.nx = null; this.mind.sent(r, A, this.flt);
  }
  inNet() { const o = this.path.out(); if (o > 1e8) return false; const q = this.path.at(o); return (q[0] < 0 || q[0] > PW) && Math.abs(q[2] - 34) < 4.2 && q[1] < 2.7; }
  // who gets it, where and with what: the best place on its way that he can reach in time
  meet(m, o = {}) {
    const P = this.path, t = this.t, q = [0, 0, 0], u = [0, 0, 0], end = Math.min(P.t0 + P.T - t, P.out() - t, 7); let b = null;
    for (let T = o.min || .14; T < end; T += .05) {
      P.at(t + T, q); const h = q[1], how = h < .40 ? 'foot' : h < .95 ? 'thigh' : h > 1.02 && h < 1.46 ? 'chest' : h > 1.56 && h < 2.42 ? 'head' : null; if (!how || o.how && o.how !== how || q[0] < -.05 || q[0] > PW + .05 || q[2] < -.05 || q[2] > PH + .05) continue; P.vel(t + T, u); const sp = hyp(u[0], u[2]) || 1e-3, ix = u[0] / sp, iz = u[2] / sp, dx = q[0] - m.x, dz = q[2] - m.z, D = hyp(dx, dz) || 1e-3, wt = D > 2.6 && (dx * ix + dz * iz) / D > (o.at ? -.5 : -.15) && how === 'foot'; // wt: he runs onto it instead of waiting for it
      const g = how === 'foot' ? .42 : how === 'head' ? .10 : .20, up = how === 'head' && h > 1.92, Ta = up ? T - .95 : T, sx = wt ? q[0] - dx / D * .46 : q[0] + ix * g, sz = wt ? q[2] - dz / D * .46 : q[2] + iz * g, w = wt ? clamp(D / Math.max(.3, T) * 1.02, 1.6, 7.6) : 0; if (Ta < .12) continue; const ef = m.effort(sx, sz, dx / D * w, dz / D * w, Ta); if (ef > 1) continue;
      const c = T + (how === 'foot' ? 0 : how === 'chest' ? .22 : how === 'thigh' ? .30 : .45) + Math.max(0, sp - 15) * .04 + Math.max(0, hyp(sx - m.x, sz - m.z) - 2) * .06 + Math.max(0, ef - .75) * 1.2 + (o.at ? Math.min(3, hyp(q[0] - o.at[0], q[2] - o.at[2]) * .16) : 0); if (!b || c < b.c) b = { c, T, how, up, C: q.slice(), ix, iz, sp, sx, sz, wt, D }; else if (T > b.T + 1.2) break;
    }
    return b;
  }
  // he goes there. q: what he wants to do with it (from the mind), decided before the ball arrives
  await(m, b) {
    m.halt(); m.a.acts = m.a.acts.filter(a => !a.o.mood); const t = this.t, tc = t + b.T; this.rc = m; m.lead = 1; m.go = true; const q = b.q = this.mind.expect(m, b), W = q.A ? null : q; let vx, vz, s;
    if (b.wt) { const w = clamp(b.D / Math.max(.3, b.T) * 1.02, 1.6, 7.6); vx = (b.C[0] - m.x) / b.D * w; vz = (b.C[2] - m.z) / b.D * w; } else { const w = W ? Math.min(Math.max(1.7, this.mind.stride(m, b, W)), W.w || 0) : .5; vx = W ? W.x * w || 0 : 0; vz = W ? W.z * w || 0 : 0; }
    const vb = Math.max(1.4, (m.v + hyp(vx, vz)) / 2); { const e = [0, 1].map(f => { let d = MEET[f] - m.ph - vb * b.T / m.strideOf(vb); d -= Math.round(d); return Math.abs(d) * (vb > 2 ? 1 : .2) + (f === m.dom ? 0 : .16) + (W && !b.wt ? Math.max(0, (f ? -1 : 1) * (W.x * -b.iz + W.z * b.ix)) * -.2 : 0); }); s = e[0] < e[1] ? 0 : 1; }
    const f = b.wt ? Math.atan2(vx, vz) : Math.atan2(-b.ix, -b.iz), g = (s ? 1 : -1) * .09; m.arr = { t: tc, x: b.sx + Math.cos(f) * g, z: b.sz - Math.sin(f) * g, vx, vz }; if (vb > 2) m.syn = { t: tc, ph: MEET[s] }; m.face = b.wt ? null : f + (W && W.w > .5 ? clamp(wrapA(Math.atan2(W.x, W.z) - f), -.8, .8) * .7 : 0); b.s = s; b.t = tc;
    const act = (F2, a, z, o) => m.a.acts.push({ f: F2, t0: tc - a, t1: tc + z, fi: Math.min(.18, a * .8), fo: .20, o: { s, C: b.C, ix: b.ix, iz: b.iz, dx: Math.sin(f), dz: Math.cos(f), v: hyp(vx, vz), tc, ...o } });
    if (q.A && b.how !== 'head') { const A = q.A, d = Math.atan2(A.x - b.C[0], A.z - b.C[2]); m.face = f + clamp(wrapA(d - f), -.9, .9); act(F.swing, .27, .14, { dx: Math.sin(d), dz: Math.cos(d), pow: A.pow || 0, part: 'side' }); this.kk = { r: m, t: tc, A, C: b.C }; this.mind.ready(m, A); } else if (b.how === 'foot') b.wt ? act(F.tap, .15, .02) : act(F.cushion, .24, .08); else if (b.how === 'head') this.leap(m, b, tc); else act(b.how === 'thigh' ? F.thigh : F.chest, .24, .10);
    this.nx = { t: tc, r: m, k: 'take', do: () => this.control(m, b) };
  }
  // ---- headers as recorded: 'headR' on the run, 'head' out of a crouch. Where does he have to be, when and how fast, so that his forehead meets a ball at C in T seconds, looking along y? e: how hard that is
  header(r, C, y, n, T) {
    const K = clip(n).k, run = n === 'headR', from = Math.max(run ? .20 : .06, K.t - Math.max(.1, T - .05)), lead = K.t - from, q = F.standFor(r, C, y, n, 1, from, { gap: .12 }), V = (run ? 5.4 : .3) * r.k, vx = Math.sin(y) * V, vz = Math.cos(y) * V;
    return { n, y, lead, at: q.at, x: q.x, z: q.z, vx, vz, lift: clamp(C[1] - .04 - K.p[1] * r.k, -.34, .30), e: r.effort(q.x, q.z, vx, vz, T - lead) };
  }
  rise(r, h, tC) { const K = clip(h.n).k; r.syn = null; r.arr = { t: tC - h.lead, x: h.x, z: h.z, vx: h.vx, vz: h.vz }; if (h.n === 'head') r.a.act('snap', tC - .32, tC + .35, { fi: .01 }); this.later(tC - h.lead, () => { if (r.busy) return; r.arr = null; r.play(h.n, { from: K.t - (tC - this.t), at: h.at, fi: .16, fo: .3, tw: .34, dy: T => { const u = clamp((T - K.a) / (K.b - K.a)); return h.lift * 4 * u * (1 - u); } }); }); }
  // high balls are fought for: the nearest opponent goes up with him, a little lower. Too late for that: he jumps where he stands
  leap(m, b, tc) {
    const y = Math.atan2(-b.ix, -b.iz), T = tc - this.t, o = b.up && this.on(1 - m.sd).filter(q => q.role !== 'GK' && !q.busy && !q.sp).sort((p, q) => hyp(p.x - b.C[0], p.z - b.C[2]) - hyp(q.x - b.C[0], q.z - b.C[2]))[0], h = b.up && this.header(m, b.C, y, 'head', T); if (h && h.e <= 1) this.rise(m, h, tc); else { m.a.act('snap', tc - .32, tc + .35, { fi: .01 }); if (!b.up) return; m.syn = null; m.arr = { t: tc - .95, x: b.sx, z: b.sz, vx: 0, vz: 0 }; this.later(tc - .95, () => { if (m.busy) return; m.arr = null; m.play('jump', { yaw: y, from: .28 + Math.max(0, .94 - (tc - this.t) * .92), to: 1.95, rate: .92, fi: .22, fo: .3, tw: .7, dy: T => clamp(b.C[1] - 2.30, -.30, .16) * ss(.75, 1.15, T) * ss(1.6, 1.28, T), shift: T => .5 * clamp((T - .28) / 1.0) }); }); }
    if (o) { const c = Math.cos(y), n = Math.sin(y), g = (o.x - b.C[0]) * c - (o.z - b.C[2]) * n > 0 ? 1 : -1, k = this.header(o, [b.C[0] + c * .66 * g, b.C[1] - .20, b.C[2] - n * .66 * g], y - .25 * g, 'head', T + .04); if (k.e <= 1) this.rise(o, k, tc + .04); }
  }
  control(m, b) {
    this.kk = null; const q = b.q, A = q.A, was = this.poss; m.foot = b.s; if (A && b.how !== 'head') { this.poss = m.sd; this.mind.got(m, 1); return this.strike(m, A, b.s); } this.own(m); this.mind.took(m, was, b); if (this.hands) return; this.cue('pass', .1); if (b.how === 'head') { const c = this.mind.nod(m, b); this.car = null; this.path = send(this.t, this.bp.slice(), [c.x, RB, c.z], c.T, { up: 1 }); this.flt = { k: 'nod', from: m, to: c.to, t0: this.t, T: c.T, c: [c.x, RB, c.z], L: hyp(c.x - m.x, c.z - m.z), A: {} }; this.mind.sent(m, { to: c.to, kind: 'nod', q: c.q }, this.flt); return; }
    if (q.w > .5) this.push(m, q, { s: b.s, n: b.how === 'foot' ? 0 : 2 }); else this.stop(m, b.s, { ...q, face: q.face == null ? m.face == null ? m.yaw : m.face : q.face });
  }
  // step-overs, played from a recording: one, two or three, then away past the last foot. q.d: 1 leaves to his left, -1 to his right
  scissors(r, s, q) {
    const n = q.scis, T0 = [1.07, .62, .12][n - 1], T1 = 1.72, m = q.d > 0, sg = m ? -1 : 1, y = Math.atan2(q.x, q.z), c = Math.cos(y), d = Math.sin(y), k = r.k, at = T => [sg * (-.16 - .10 * (T - .4)) * k, (.50 + 1.03 * (T - .4)) * k], w = ([x, z], A) => [A.x + x * c + z * d, A.z - x * d + z * c], a = at(T0), p = this.bp, A = { x: p[0] - (a[0] * c + a[1] * d), z: p[2] - (-a[0] * d + a[1] * c), yaw: y }, e = w(at(T1), A), C = [e[0], RB, e[1]], T = T1 - T0;
    this.path = send(this.t, p.slice(), C, T, { tap: 1 }); r.play('scis', { from: T0, to: 1.96, mirror: m, at: A, tw: Math.min(.42, T * .8), fi: .18, fo: .22, ph: m ? .42 : .92 }); this.idle = null; this.mind.feint(r, -q.d, T - .25); this.nx = { t: this.t + T, r, k: 'tap', do: () => { r.foot = m ? 1 : 0; const f = y + q.d * .62; if (r.one) r.one.to = Math.min(r.one.to, T1 + .24); this.mind.gone(r, q.d); this.push(r, { x: Math.sin(f), z: Math.cos(f), w: 5.8 }, { s: r.foot, n: 2 }); } };
  }
  // ---- a defender takes the ball away: t the moment, C the place, k: slide | poke
  tackle(q, v, k, t, C) {
    const lead = t - this.t, D = Math.atan2(C[0] - q.x, C[2] - q.z), s = k === 'slide' ? 1 : q.dom, f = F.swingFrom(q, D, k, s, Math.min(lead, k === 'slide' ? .40 : .38), { gap: .12 }), x = C[0] - f.C[0], z = C[2] - f.C[2]; q.a.acts.length = 0; const go = () => { const g = F.swingFrom(q, D, k, s, Math.max(.12, t - this.t), { gap: .12 }); g.at.x += C[0] - g.C[0]; g.at.z += C[2] - g.C[2]; q.play(k, { from: g.from, to: k === 'slide' ? 1.95 : 1.9, mirror: g.mirror, at: g.at, tw: Math.max(.1, (t - this.t) * .85), fi: .12, fo: .34, ph: .3 }); };
    const w = lead - (k === 'slide' ? .40 : .38); if (w > .05) { const u = Math.sin(D), h = Math.cos(D), sp = k === 'slide' ? 5.4 : 2.4; q.arr = { t: this.t + w, x: q.x + x, z: q.z + z, vx: u * sp, vz: h * sp }; this.later(this.t + w, go); } else go(); q.sp = 1; this.duel = { q, v, t, k }; const old = this.nx; this.nx = { t, r: q, k: 'tackle', do: () => { q.sp = 0; this.won(q, v, k, C, old); } };
  }
  won(q, v, k, C) {
    this.duel = null; this.cue('tackle', 0); const was = this.car; if (was) { was.lead = 0; was.arr = null; } this.car = null; this.kk = null; const c = this.mind.loot(q, v, k), T = c.T; this.path = send(this.t, this.bp.slice(), [c.x, RB, c.z], T, { tap: 1 }); this.flt = { k: 'loose', from: q, to: c.to, t0: this.t, T, c: [c.x, RB, c.z], L: 3, A: {} }; this.poss = q.sd;
    if (v && !v.busy) { v.arr = null; if (k === 'slide' && v.v > 2.2) { const w = (v.seed + this.t * 7 | 0) % 5; if (w === 0 && v.v > 3.2) v.play(v.seed & 1 ? 'fallT' : 'fallD', { from: .15, rate: 1.15, fi: .12, fo: .6 }); else if (w < 3) v.play('stumR', { rate: 1.1, fi: .14, fo: .3 }); else v.play('stumble', { from: .2, to: 1.5, rate: 1.25, fi: .14, fo: .3 }); } else { v.vx *= .5; v.vz *= .5; v.slow = this.t + .5; } } this.fx(this.t, this.t + .8, (X, a) => V.turf(X, a, { x: C[0], y: .05, z: C[2], n: k === 'slide' ? 10 : 4, k: k === 'slide' ? .6 : .35, seed: 5 })); this.mind.sent(q, { to: c.to, kind: 'loose', dead: c.dead }, this.flt);
  }
  make(p, c, T, o) { return send(this.t, p, c, T, o); }
  fly(p, v, o) { this.path = new Path(this.t, p, v, o); this.nx = null; this.car = null; this.kk = null; }
  lay(p) { this.path = still(p.slice()); this.bp = p.slice(); this.nx = null; }
  // a free kick where the whistle went: the nearest man plays it on
  freeKick(sd, x, z) { x = clamp(x, 5, PW - 5); z = clamp(z, 2, PH - 2); this.settle(sd, null, [x, z]); const r = this.on(sd).filter(q => q.role !== 'GK').sort((a, b) => hyp(a.x - x, a.z - z) - hyp(b.x - x, b.z - z))[0]; if (!r) return; r.set(x - (sd ? -1 : 1), z, sd ? -Math.PI / 2 : Math.PI / 2); const A = this.mind.options(r, this.mind.read(r, [x, 0, z]), [x, 0, z]).filter(o => o.kind !== 'cross' && o.p > .4)[0]; if (A) this.setKick(r, [x, RB, z], { ...A, cut: null }, .45); else { this.own(r); this.rest(r, .3); } this.snap(); }
  // a ball that lies still is kicked: goal kick, free kick. He takes his run-up and hits it
  setKick(r, C, A, wait = .7) {
    this.clear(); this.path = still(C.slice()); this.bp = C.slice(); this.car = null; this.poss = r.sd; const hard = (A.pow || 0) > .45, name = hard ? 'kick' : 'pass', from = hard ? .15 : .30, dir = Math.atan2(A.x - C[0], A.z - C[2]), q = F.standFor(r, C, dir, name, r.dom, from); r.set(q.x, q.z, q.yaw); r.sp = 1; const t = this.t + wait + q.hit - from; this.later(this.t + wait, () => r.play(name, { from, to: q.hit + (hard ? .55 : .3), mirror: q.mirror, at: q.at, fi: .22, fo: .34 })); this.kk = { r, t, A, C }; this.nx = { t, r, k: 'strike', do: () => { r.sp = 0; this.strike(r, A, r.dom); } };
  }
  goalKick(sd) { const g = this.on(sd).find(r => r.role === 'GK'); if (!g) return; const C = [sd ? PW - 5.6 : 5.6, RB, 34 + (this.bp[2] > 34 ? 5 : -5)]; this.settle(sd, null, [C[0], C[2]]); g.set(C[0] - (sd ? -1 : 1), C[2], 0); const A = this.mind.serve(g); if (A) this.setKick(g, C, { ...A, h: 0 }, .8); else this.keeper(g); this.snap(); }
  // a hand throw from the touch line
  throwIn(sd, x, z) {
    const top = z > 34, h = this.on(sd).filter(r => r.role !== 'GK').sort((a, b) => hyp(a.tx - x, a.tz - z) + (/B$/.test(a.pos) && a.pos !== 'CB' ? -12 : 0) - hyp(b.tx - x, b.tz - z) - (/B$/.test(b.pos) && b.pos !== 'CB' ? -12 : 0))[0]; if (!h) return; this.settle(sd, null, [x, top ? 67.6 : .4]); const Z = top ? 68.5 : -.5, y = top ? Math.PI : 0; h.set(x, Z, y); this.hold(h, 0); this.idle = null; h.a.fingers(this.t, 'ball', 'ball', .05); const A = this.mind.throwTo(h), dir = Math.atan2(A.x - x, A.z - Z); h.yaw = dir; h.play('throw', { yaw: dir, from: .10, to: 2.0, rate: 1.25, fi: .01, fo: .3 }); this.path = this.grip(h, 1); this.gripped = 0;
    this.nx = { t: this.t + (1.0 - .10) / 1.25, r: h, k: 'throw', do: () => { this.hands = null; this.car = null; h.lead = 0; this.launch(h, A, this.bp.slice()); } }; this.snap();
  }
  // nobody has it: the first man there gets it
  scramble(o = {}) {
    if (this.t > this.path.t0 + this.path.T - 1.2) this.path = still(this.path.at(this.t)); let b = null; for (const r of this.all()) { if (o.only != null && r.sd !== o.only || r.role === 'GK' && !(r.sd ? this.bp[0] > PW - 17 : this.bp[0] < 17) || r.busy || r.sp && !o.sp) continue; const q = this.meet(r); if (!q) continue; const c = q.T + (o.sd != null && r.sd !== o.sd ? .8 : 0) + (o.not === r ? 1.2 : 0); if (!b || c < b.c) b = { c, r, q }; } if (b) { this.lastB = b.q; this.await(b.r, b.q); } return b && b.r;
  }
  // pushed off his line, or the touch was too long: he runs after the ball and has it one step later
  after(n) { const r = n.r, b = this.meet(r, { min: .08, how: 'foot' }); if (!b || b.T > 1.6) { if (this.hook && this.hook.r === r && hyp(this.bp[0] - r.x, this.bp[2] - r.z) < 2) return false; this.car = null; return true; } const t = this.t + b.T, s = r.dom, w = b.wt ? clamp(b.D / b.T, 1.6, 7.6) : .6, f = b.wt ? Math.atan2(b.C[0] - r.x, b.C[2] - r.z) : Math.atan2(-b.ix, -b.iz); r.arr = { t, x: b.sx, z: b.sz, vx: Math.sin(f) * w, vz: Math.cos(f) * w }; r.a.acts.push({ f: F.tap, t0: t - .15, t1: t + .02, fi: .13, fo: .14, o: { s, C: b.C, dx: Math.sin(f), dz: Math.cos(f), v: w, tc: t } }); this.nx = { t, r, k: 'tap', do: n.do }; return true; }
  later(t, f) { (this.todo || (this.todo = [])).push({ t, f }); }
  ball(dt) {
    const T = this.t; if (this.todo) { const L = this.todo.filter(q => q.t <= T); if (L.length) { this.todo = this.todo.filter(q => q.t > T); for (const q of L) q.f(); } }
    for (let g = 0; g < 4 && this.nx && this.nx.t <= T; g++) { const n = this.nx, now = this.t; this.nx = null; this.path.at(n.t, this.bp); this.t = Math.max(n.t, now - dt); try { if (n.k === 'tap' && hyp(this.bp[0] - n.r.x, this.bp[2] - n.r.z) > .52 + .034 * n.r.v && this.after(n)) continue; n.do(n); } finally { this.t = now; } }
    this.path.at(T, this.bp); this.path.vel(T, this.bv); if (this.idle && !this.set) { const q = this.idle; if (T - q.t0 >= q.wait) { const d = this.mind.rested(q.r, T - q.t0, q); if (d) q.hands ? this.release(q.r, d) : this.leave(q.r, d); } }
    if (!this.set && !this.nx && !this.idle && !this.hands) { if (this.path.out() <= T) this.mind.out(this.path.at(this.path.out())); else if (!this.car && (!this.sw || T > this.sw)) { this.sw = T + .15; if (!this.scramble()) { const s = this.bp; for (const sd of [0, 1]) { const r = this.on(sd)[this.nearest(sd)]; if (r) { r.tx = s[0]; r.tz = s[2]; r.vm = 7; r.go = true; } } } } }
  }
  // the keeper lets go of the ball: rolls it to a full back, or drops it and kicks it far
  release(g, d) {
    const A = d.A; if (!A) return; this.idle = null; const dir = Math.atan2(A.x - g.x, A.z - g.z); g.face = dir; if (A.up) { g.tx = g.x + Math.sin(dir) * 2.4; g.tz = g.z + Math.cos(dir) * 2.4; g.go = true; g.vm = 3; const s = g.dom; g.arr = { t: this.t + .8, x: g.tx, z: g.tz, vx: Math.sin(dir) * 2.6, vz: Math.cos(dir) * 2.6 }; this.nx = { t: this.t + .8, r: g, k: 'drop', do: () => { this.hands = null; const q = F.swingFrom(g, dir, 'kick', s, .50); q.C[1] = .32; this.path = send(this.t, this.bp.slice(), q.C, .50, { up: 1 }); g.play('kick', { from: q.from, to: q.hit + .6, mirror: q.mirror, at: q.at, tw: .36, fi: .16, fo: .34, ex: .15 }); this.kk = { r: g, t: this.t + .5, A, C: q.C }; this.nx = { t: this.t + .5, r: g, k: 'strike', do: () => this.strike(g, A, s) }; } }; return; }
    const L = hyp(A.x - g.x, A.z - g.z); if (L > 13) { // a longer one: over the arm
      const K = clip('throwR').k, rate = 1.2, m = !g.dom; g.play('throwR', { yaw: dir - Math.atan2(K.v[0], K.v[2]) * (m ? -1 : 1), from: .05, rate, mirror: m, fi: .2, fo: .35, tw: .4 }); g.thr = this.t; this.later(this.t + (K.t - .05) / rate, () => { g.thr = null; if (this.hands !== g) return; this.hands = this.car = null; this.launch(g, { ...A, up: 1, h: RB, T: Math.max(.6, L / 16) }, this.bp.slice()); }); return;
    }
    this.later(this.t + .22, () => { if (this.hands !== g) return; this.hands = null; this.path = send(this.t, this.bp.slice(), [g.x + Math.sin(dir) * 1.5, RB, g.z + Math.cos(dir) * 1.5], .34, { up: 1 }); this.nx = { t: this.t + .34, r: g, k: 'roll', do: () => { this.car = null; this.launch(g, A, this.bp.slice()); } }; }); g.a.act((a, b, t, w) => { const p = b.at(B.pelvis, -.22, lerp(-.10, -.35, ss(0, .25, t)), lerp(-.25, .55, ss(.05, .32, t))); b.turnLocal(B.spine1, 1, 0, 0, .55 * w); b.reach(1, p[0], p[1], p[2], w); }, this.t, this.t + .45, { fi: .16, fo: .25 });
  }

  // ---- whole moments of the match engine without a cut (sets.js)
  stage(kind, o) { if (this.set || !this.ready || this.dead) return false; let q = null; try { q = SETS[kind](this, o); } catch (e) { console.warn('live ' + kind, e); for (const r of this.all()) r.sp = 0; } this.set = q; return !!q; }
  get busy() { return !!this.set; }
  nearest(sd) { let b = -1, m = 1e9; this.R[sd].forEach((r, i) => { if (!r || this.L.T2[sd][i].off || r.role === 'GK') return; const d = hyp(r.x - this.bp[0], r.z - this.bp[2]); if (d < m) { m = d; b = i; } }); return Math.max(0, b); }
  holder() { const r = this.car || this.rc || this.kk && this.kk.r; return r && r.i != null && r.sd === this.poss ? r.i : this.nearest(this.poss); }
  fx(t0, t1, f) { this.fxs.push({ t0, t1, f }); }
  cue(k, L) { if (this.e.play) this.e.play('live:' + k, { L }); }
  cue2(k, i) { if (k === 'ooh' || k === 'clang') this.pain = { sd: this.flt && this.flt.from ? this.flt.from.sd : this.poss, t: this.t }; if (this.e.play) this.e.play(k, i); }
  snap() { const c = this.cut2; this.cut2 = null; this.cx = this.mx = c ? c[0] : this.aimX(); this.cz = this.mz = c ? c[1] : this.aimZ(); this.cvx = this.cvz = 0; this.lb = null; }
  // nobody runs through anybody. Opponents side by side lean on each other, and a bump takes speed from both
  apart(dt) {
    const A = this.live, kd = Math.exp(-dt / .14); for (const r of A) { r.bx *= kd; r.bz *= kd; }
    for (let i = 0; i < A.length; i++) for (let j = i + 1; j < A.length; j++) {
      const a = A[i], b = A[j], dx = b.x - a.x, dz = b.z - a.z; if (Math.abs(dx) > 1.15 || Math.abs(dz) > 1.15) continue; const d = hyp(dx, dz) || .01, ux = dx / d, uz = dz / d, foe = a.sd !== b.sd && a.role[0] !== 'r' && b.role[0] !== 'r', m = foe || a.sp || b.sp ? .62 : .95, oa = a.one && !a.one.out, ob = b.one && !b.one.out;
      if (foe && d < 1.1 && !oa && !ob && a.v > 1.8 && b.v > 1.8 && (a.vx * b.vx + a.vz * b.vz) > 0) { const w = ss(1.1, .70, d) * .19 * (1 - kd); a.bx += ux * w; a.bz += uz * w; b.bx -= ux * w; b.bz -= uz * w; }
      if (d < m) { for (const r of [a, b]) if (r.led && r.one.tn) r.halt(); const s = (m - d) * Math.min(1, dt * 9), wa = a === this.car ? .25 : a.one ? 0 : .5, wb = b === this.car ? .25 : b.one ? 0 : .5; a.x -= ux * s * wa; a.z -= uz * s * wa; b.x += ux * s * wb; b.z += uz * s * wb; const rv = (b.vx - a.vx) * ux + (b.vz - a.vz) * uz; if (foe && rv < 0) { const q = rv * .5 * (1 - Math.exp(-dt * 16)); if (!oa) { a.vx += ux * q; a.vz += uz * q; } if (!ob) { b.vx -= ux * q; b.vz -= uz * q; } } }
    }
  }
  // ---- the television camera: a long lens high in the main stand, on a rail along the touchline. Everything closer than 17 m (the
  // people in front of the lens) is left out, and the ball sits low in the picture so that the far stand shows above it.
  // It pans, tilts and zooms like an operator who reads
  // the game: he looks where the ball will be by the time his picture gets there, and leaves room in the direction of play.
  ahead(T) { const o = this.fu || (this.fu = [0, 0, 0]), K = this.kk, t = this.t + T, r = this.car; if (K && t > K.t && !K.A.go) { const u = clamp((t - K.t) / Math.max(.3, K.A.T || .8)); o[0] = lerp(K.C[0], K.A.x, u); o[2] = lerp(K.C[2], K.A.z, u); return o; } if (r && !this.hands && r.v > 1) { o[0] = this.bp[0] + r.vx * T * .85; o[2] = this.bp[2] + r.vz * T * .85; return o; } return this.path.at(t, o); }
  wide() { const as = this.e.stage.cam.aspect || 1.6; return as < 1.54 ? 12.1 + 6.8 * as : 22.6 + (as - 1.54) * 18; } // metres across the picture
  // the ball is out wide near the box, or a cross is on its way: the picture already shows who waits in front of goal
  boxed() { const u = this.poss ? PW - this.bp[0] : this.bp[0]; return this.flt && this.flt.k === 'cross' ? .78 * ss(50, 70, u) : .42 * ss(11, 19, Math.abs(this.bp[2] - 34)) * ss(64, 80, u); }
  aimX() { if (this.set && this.set.aim) return this.set.aim[0]; const m = this.wide() * this.zoom / 2 - 3.4; const b = this.bp, q = this.wide() * this.zoom * .29 * Math.min(1, (98 - b[2]) / (98 - this.cz)); // the nearer the ball, the narrower the picture there: it never leaves it
    return clamp(lerp(clamp(this.ahead(this.set ? .30 : .55)[0] + (this.poss ? -2.1 : 2.1), m, PW - m), this.poss ? 15 : PW - 15, this.boxed()), b[0] - q, b[0] + q); }
  aimZ() { if (this.set && this.set.aim) return this.set.aim[1]; const d = this.ahead(this.set ? .30 : .55)[2] - 34; const z = lerp(clamp(34 + d * (d > 0 ? .86 : .60), 12, 57), 34 + (this.bp[2] - 34) * .22, this.boxed() * .9), a = Math.atan(18.6 / (98 - this.bp[2])) - Math.atan(Math.tan(this.e.stage.cam.fov * Math.PI / 360) * (.62 - 1.6 * (this.cover || 0))); const n = 98 - 18.6 / Math.tan(a); let t = n; for (let i = 0; i < 4; i++) t = n + this.lift(t); return Math.max(z, Math.min(66, t)); }
  lift(z) { return 9 * ss(12, 28, z) * ss(60, 42, z); } // so far behind the ball he points his lens
  camera(dt) {
    const cam = this.e.stage.cam, as = cam.aspect || 1.6, S = this.set, W0 = this.wide(), sp = (x, v, to, w) => { v += (w * w * (to - x) - 2 * w * v) * dt; return [x + v * dt, v]; }, fast = !!S;
    // two filters in a row: neither the speed nor the push of the pan ever jumps. The ball may not come near the edge of the picture
    const kf = 1 - Math.exp(-dt / (fast ? .07 : .13)), room = W0 * this.zoom * .33, over = this.bp[0] - this.cx, ex = S && S.aim || Math.abs(over) < room ? 0 : (over - Math.sign(over) * room) * 2; this.mx += (this.aimX() + ex - this.mx) * kf; const low = S && S.aim ? 0 : Math.max(0, -.58 - (this.v3 || (this.v3 = new THREE.Vector3())).set(this.bp[0], Math.min(this.bp[1], 1), this.bp[2]).project(cam).y) * 32; this.mz += (this.aimZ() + low - this.mz) * kf; // nor its lower edge
   
    [this.cx, this.cvx] = sp(this.cx, this.cvx, this.mx, fast ? 5 : 3.1);[this.cz, this.cvz] = sp(this.cz, this.cvz, this.mz, fast ? 4.2 : 2.4);
    // the lens: tighter in front of goal and while nothing happens, wider for a long ball
    const f = this.flt, K = this.kk, far = K && !K.A.go ? hyp(K.A.x - K.C[0], K.A.z - K.C[2]) : f && !this.car ? f.L : 0, fin = ss(24, 8, Math.min(this.bp[0], PW - this.bp[0])), r = this.car; this.calmv += ((r ? r.v : 9) - this.calmv) * (1 - Math.exp(-dt / 1.6));
    const zt = lerp(1, .87, fin) * lerp(.92, 1, ss(1.5, 4.5, this.calmv)) * (S && S.aim ? 1 : clamp((far * .8 + 6) / W0, 1, 1.24)) * (S && S.zoom || 1);[this.zoom, this.zv] = sp(this.zoom, this.zv, zt, fast ? 3.4 : 2.2);
    this.hy += (clamp((this.bp[1] - 1.8) * .62, 0, 5) - this.hy) * (1 - Math.exp(-dt / .22)); const tx = this.cx, tz = this.cz, ty = .75 + this.hy, lk = this.lift(tz), X = 52.5 + (tx - 52.5) * .62, Y = 18.6 + Math.max(0, tz - 34) * .06, Z = 98 + (tz - 34) * .12, D = hyp(tx - X, ty - Y, tz - Z), W = W0 * this.zoom;
    cam.fov = clamp(2 * Math.atan(W / (2 * D * as)) * 180 / Math.PI, 5, 60); cam.position.set(X, Y, Z); cam.up.set(0, 1, 0); cam.near = 17; cam.lookAt(tx, ty, tz - lk); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); this.tg = [tx, ty, tz]; this.W = W;
  }
  // ---- one picture
  frame(L, now, ui) {
    const E = this.e, st = E.stage, gap = now - this.seen; this.seen = now; this.L = L; for (const sd of [0, 1]) L.T2[sd].forEach((q, i) => { if (!q.off && q.p.name && q.p.name !== 'Empty' && this.names[sd][i] !== q.p.name) this.change(sd, i, q.p.name); }); if (gap > .6 || gap < 0) this.place(L);
    const real = clamp(gap, 0, .25), n = Math.ceil(real / .026) || 1; // a slow phone shows fewer pictures of the same football, not slower football
    this.real = real; for (let i = 0; i < n; i++) this.step(real / n, now);
    G.uT.value = this.t % 600; const cam = st.cam, t = this.t, tn = Math.tan(cam.fov * Math.PI / 360) * 1.04, V3 = this.v3 || (this.v3 = new THREE.Vector3()), on = new Set(this.live); this.shown = 0;
    for (const a of this.sh.A) { const r = this.find(a); if (!r || !on.has(r)) { a.per.group.visible = false; continue; } V3.set(r.x, .9, r.z).applyMatrix4(cam.matrixWorldInverse); const dz = -V3.z, vis = dz > .5 && Math.abs(V3.x) < dz * tn * cam.aspect + 2.4 && Math.abs(V3.y) < dz * tn + 2.6; a.per.group.visible = vis; if (!vis) { a.body.fresh = true; continue; } this.shown++; this.eyes(r, t); for (let i = a.acts.length - 1; i >= 0; i--) if (t > a.acts[i].t1 + a.acts[i].fo) a.acts.splice(i, 1); a.per.lod(false); a.update(t); }
    const b = st.ball, p = this.bp; b.visible = true; (this.spin = this.spin || new Spin()).step(b.quaternion, p, this.t, this.hands || this.gripped); const bs = lerp(1, 1.4, ss(9, 17, this.W)); b.scale.setScalar(bs); b.position.set(p[0], p[1] + .012 + .11 * (bs - 1), p[2]);
    { const F2 = st.floor; F2.begin(); for (const a of this.sh.A) if (a.per.group.visible) { F2.body(a.body.P, a.per.scale); st.wear.body(a.body.P, a, t); } F2.ball(p[0], p[1], p[2]); }
    { const n = this.netS; for (const i of [0, 1]) st.nets[i].pose(n && n.i === i && t < n.s.t0 + 2.6 ? n.s : null, t); } st.focus.set(this.tg[0], 0, this.tg[2]); st.aim(this.tg[0], this.tg[2] + 1, clamp(this.W * .85, 9, 30)); st.u.C.value.set(-99, 0, -99); const bl = st.bl && st.bl.visible; if (st.bl) st.bl.visible = false; for (const o of st.behind) o.visible = false; for (const g of st.nearby) g.setDrawRange(0, g.userData.far); // roofs, boards and heads on the near side would stand in the picture
    { const dg = ss(34, 10, Math.min(p[0], PW - p[0])) * .36 + .20; this.ch += (dg - this.ch) * (1 - Math.exp(-real / .7)); st.u.cheer.value = this.ch * .8; E.level(this.ch); st.u.flash.value = 0; this.moods(L, now, real, dg); }
    const X = st.fx; X.begin(t, cam); X.rt = now % 600; for (let i = this.fxs.length - 1; i >= 0; i--) { const f = this.fxs[i]; if (t > f.t1) this.fxs.splice(i, 1); else if (t >= f.t0) f.f(X, t - f.t0, t); } X.end(); st.render({ focus: 8, blur: 0, vig: .16, ao: 0, sharp: .75, grade: [.03, .12, .20] }); if (st.bl) st.bl.visible = bl; for (const o of st.behind) o.visible = true; for (const g of st.nearby) g.setDrawRange(0, Infinity); if (ui) this.captions(ui);
  }
  step(h, now) {
    this.t += h; this.live = this.on(0).concat(this.on(1), this.off); if (this.set) { let done = true; try { done = this.set.step(h, now); } catch (e) { console.warn('live moment', e); for (const r of this.all()) r.sp = 0; } if (done) { this.set = null; this.hook = null; } } else this.mind.step(h);
    if (this.think <= 0) { this.think = .12; this.mind.shape(); } this.think -= h; for (const r of this.live) r.move(h, this.bp, this.t); this.apart(h); this.ball(h); this.camera(Math.max(h, this.real ? h * .92 : h));
  }
  // the supporters follow the match: the side that attacks rises, a miss or a save hurts, after a goal one half sings and the other half suffers.
  // Once in a while, when nothing is at stake any more, a wave runs round the ground
  moods(L, now, dt, dg) {
    const u = this.e.stage.u, g = L.mp && L.mpGoals || [L.ga, L.gb], M = this.md || (this.md = [0, 0]), J = this.joy, q = this.pain, T = [0, 0], t = this.t, w = this.gl; this.gl = [g[0], g[1]]; if (w && (g[0] > w[0] || g[1] > w[1])) this.joy = { sd: g[0] > w[0] ? 0 : 1, t };
    T[this.poss ? 1 : 0] += .35 * Math.max(0, dg - .24) / .32; if (J && t - J.t < 16) { const k = 1 - (t - J.t) / 16; T[J.sd] += .8 * k; T[1 - J.sd] -= .9 * k; } if (q && t - q.t < 3) { T[q.sd] = -.75 * (1 - (t - q.t) / 3); T[1 - q.sd] += .3; }
    for (const i of [0, 1]) { M[i] += (clamp(T[i], -1, 1) - M[i]) * (1 - Math.exp(-dt / .35)); } u.mood.value.set(M[0], M[1]); u.goal.value.w = 0;
    const m = (L.now || 0) / (L.msMin || 1000), easy = Math.abs(g[0] - g[1]) >= 3 && m > 55 || m > 66 && m < 74 && (L.r && L.r.seed || 0) % 3 === 0; if (easy && !(this.ola > t - 70) && dg < .3 && !this.set) this.ola = t; const o = this.ola == null ? 9 : (t - this.ola) / 26; u.ola.value = o < 1 ? (o + .1) % 1 : -1;
  }
  // where everybody looks: the ball - but the man on it lifts his head between two touches, and others look round for space and opponents before it comes
  eyes(r, t) { const n = this.nx, mine = r === this.car && n && n.r === r, up = mine ? n.k === 'tap' && n.t - t > .24 : r === this.rc ? n && n.t - t > .55 && noise(t * 1.9, r.seed) > .05 : r.v > 2 && noise(t * .8, r.seed) > .30 || noise(t * .45, r.seed + 9) > .55, s = noise(t * .9, r.seed + 3) * 1.2; r.gz = up && !this.set ? [r.x + r.vx * 1.4 + Math.sin(r.yaw + s) * 6, 1.2, r.z + r.vz * 1.4 + Math.cos(r.yaw + s) * 6] : [this.bp[0], this.bp[1] + .1, this.bp[2]]; }
  find(a) { for (const s of this.R) for (const r of s) if (r && r.a === a) return r; for (const r of this.off) if (r.a === a) return r; return null; }
  captions(ui) { const cam = this.e.stage.cam, V3 = this.v3, T = [], r = this.car || this.rc; if (r && r.a.per.group.visible) { const P = r.a.body.P; V3.set(P[15], P[16] + .36, P[17]).project(cam); if (V3.z < 1 && Math.abs(V3.x) < 1.05 && Math.abs(V3.y) < 1.05) T.push({ x: (V3.x + 1) / 2, y: (1 - V3.y) / 2, s: r.a.name, bg: r.a.per.sp.kit.s, k: 1 }); } ui.live({ tags: T, radar: this.radar(), cover: this.cover || 0, lock: 0, w: this.W }); }
  radar() { return { p: [0, 1].map(sd => this.on(sd).map(r => [r.x, r.z, r === this.car ? 1 : 0, r.role === 'GK' ? 1 : 0])), b: [this.bp[0], this.bp[2]], v: [this.tg[0], this.tg[2], this.W] }; }
  hide() { for (const a of this.sh ? this.sh.A : []) a.per.group.visible = false; if (this.spin) this.spin.cut(); this.seen = -9; this.e.stage.ball.scale.setScalar(1); }
  close() { this.dead = true; this.hide(); this.ready = false; }
}
