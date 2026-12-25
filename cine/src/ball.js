// The ball between two touches. Nothing but a foot, a head, a pair of hands or the ground ever changes its way,
// so where it will be is known in advance - and everybody on the pitch can run to that place.
import * as THREE from 'three';
import { clamp } from './math.js';
export const RB = .11, H = 1 / 60;
// a wet pitch: the ball runs on, comes off the grass lower and skids. Only the picture: the match engine never asks
export const PITCH = { wet: 0 };
const ROLL = .7, DRAG = .22, AIR = .013, hyp = Math.hypot;
export class Path {
  // a high ball comes with back spin and holds up at its first bounce. o.T: seconds to look ahead, o.curl: sideways bend (1/s), o.tap: a soft push that slides before it rolls, o.free: no boards round the pitch. From the boards behind the goal it never comes back through the net
  constructor(t0, p, v, o = {}) {
    const n = this.n = Math.ceil((o.T || 4.5) / H), P = this.P = new Float32Array((n + 1) * 3), h = H / 2; this.t0 = t0; this.T = n * H; const W = PITCH.wet, ro = ROLL - .2 * W, dr = DRAG - .05 * W, up = .58 - .07 * W; let bk = v[1] > 6 ? .13 : 0; let [x, y, z] = p, [a, b, c] = v, cu = o.curl || 0; this.land = 1e9; P.set(p, 0);
    for (let i = 1; i <= n; i++) {
      for (let k = 0; k < 2; k++) {
        const s = hyp(a, b, c), d = 1 - AIR * s * h, t = (i - 1 + k / 2) * H; a *= d; b *= d; c *= d; if (cu) { const q = cu * h, e = a; a -= c * q; c += e * q; cu *= 1 - .35 * h; }
        if (y <= RB + .004 && Math.abs(b) < .35 && !(o.solve && o.up)) { const q = hyp(a, c), f = q > 1e-4 ? Math.max(0, q - (ro + dr * q + (o.tap ? 3.2 * Math.max(0, 1 - t / .34) * Math.min(1, q / 3) : 0)) * h) / q : 0; a *= f; c *= f; b = 0; y = RB; } else b -= 9.81 * h;
        x += a * h; y += b * h; z += c * h; if (y < RB && !o.solve) { y = RB; if (this.land > 1e8) this.land = t; if (b < -.7) { const f = .77 + .07 * W - bk; bk = 0; b *= -up; a *= f; c *= f; } else b = 0; cu *= .4; }
        if (!o.free) { if (x < -3.4 || x > 108.4) { const g = Math.abs(z - 34) < 6.5; x = clamp(x, -3.4, 108.4); a *= g ? -.04 : -.28; c = g ? (z < 34 ? -.6 : .6) * Math.abs(c) : c * .7; } if (z < -3.2 || z > 71.6) { z = clamp(z, -3.2, 71.6); c *= -.28; a *= .7; } }
      }
      P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
    }
  }
  at(t, o = [0, 0, 0]) { const u = clamp((t - this.t0) / H, 0, this.n), i = Math.min(this.n - 1, u | 0), f = u - i, P = this.P; for (let k = 0; k < 3; k++) o[k] = P[i * 3 + k] + (P[i * 3 + 3 + k] - P[i * 3 + k]) * f; return o; }
  vel(t, o = [0, 0, 0]) { const i = clamp(Math.floor((t - this.t0) / H), 0, this.n - 1), P = this.P; if (t > this.t0 + this.T) { o[0] = o[1] = o[2] = 0; return o; } for (let k = 0; k < 3; k++) o[k] = (P[i * 3 + 3 + k] - P[i * 3 + k]) / H; return o; }
  // the moment it crosses a line of the pitch, or never. A throw-in starts outside: that does not count
  out() { if (this.o == null) { this.o = 1e9; const P = this.P, off = i => P[i * 3] < -RB || P[i * 3] > 105 + RB || P[i * 3 + 2] < -RB || P[i * 3 + 2] > 68 + RB; let inn = !off(0); for (let i = 1; i <= this.n; i++) if (!off(i)) inn = true; else if (inn) { this.o = this.t0 + i * H; break; } } return this.o; }
}
// kicked at p so that it is at c after T seconds. Along the grass when both are low and o.up is not set
export function send(t0, p, c, T, o = {}) {
  const up = o.up || c[1] > RB + .15 || p[1] > RB + .3, v = [(c[0] - p[0]) / T, up ? (c[1] - p[1]) / T + 4.905 * T : 0, (c[2] - p[2]) / T], q = [0, 0, 0]; let w = null; o = { ...o, T: Math.max(o.T || 0, T + 2.6) };
  for (let k = 0; k < 6; k++) { w = new Path(t0, p, v, { ...o, T: k < 5 ? T + .05 : o.T, free: k < 5 || o.free, solve: k < 5, up }); if (k === 5) break; w.at(t0 + T, q); const ex = c[0] - q[0], ey = up ? c[1] - q[1] : 0, ez = c[2] - q[2]; if (hyp(ex, ey, ez) < .006) { k = 4; continue; } v[0] += ex / T * 1.05; v[1] += ey / T; v[2] += ez / T * 1.05; }
  w.v0 = v; return w;
}
// how long a pass of L metres takes, and how high a long one goes
export const apex = L => clamp((L - 12) * .22, 2.0, 13), flight = L => L < 27 ? .12 + L / (9.6 + L * .30) : Math.sqrt(8 * apex(L) / 9.81) * 1.10;

// How the ball turns. Only the picture: its way is already decided, this reads that way and gives the ball the spin that belongs to it -
// it skids and then rolls, a lifted ball spins backwards, a bent one sideways, and the grass takes half of the spin at a bounce.
const AX = new THREE.Vector3(), TQ = new THREE.Quaternion(), IVY = 60, TOP = .55; // IVY: side spin (rad/s) for each rad/s its way bends. TOP: most it may turn between two pictures, more would look like turning back
export class Spin {
  constructor() { this.w = [0, 0, 0]; this.cut(); }
  cut() { this.p = this.v = null; }
  // p: where it is, t: the clock of the picture, held: in somebody's hands
  step(q, p, t, held) {
    const o = this.p, v0 = this.v, dt = t - this.t, w = this.w; this.p = p.slice(); this.t = t; if (!o || !(dt > 0) || dt > .2) { this.v = null; return; }
    const v = [(p[0] - o[0]) / dt, (p[1] - o[1]) / dt, (p[2] - o[2]) / dt], h = hyp(v[0], v[2]); if (hyp(h, v[1]) > 60) { this.v = null; return; } this.v = v;
    const to = (a, b, c, k) => { w[0] += (a - w[0]) * k; w[1] += (b - w[1]) * k; w[2] += (c - w[2]) * k; }, rx = v[2] / RB, rz = -v[0] / RB, low = p[1] < RB + .05 && Math.abs(v[1]) < .8, dh = v0 ? hyp(v[0] - v0[0], v[2] - v0[2]) : 0;
    if (held) to(0, 0, 0, 1 - Math.exp(-dt / .05));
    else if (low) to(rx, 0, rz, v0 ? 1 - Math.exp(-dt / .09) : 1);
    else if (v0 && (v0[1] < -.7 || t < this.bn) && v[1] - v0[1] > .9 && p[1] < .6 && dh < 1 + .45 * hyp(v0[0], v0[2])) { if (!(t < this.bn)) to(rx, w[1] * .5, rz, .5); this.bn = t + .07; }
    else if (!v0 || !(t < this.bn) && (dh > 2.5 || Math.abs(v[1] - v0[1]) > 3)) { const b = p[1] > .75 ? -4 : -(5 + 22 * clamp(Math.atan2(v[1], h) / .6)), n = b / (h || 1); to(v[2] * n, 0, -v[0] * n, 1); }
    else { const h0 = hyp(v0[0], v0[2]), bend = h > 2 && h0 > 2 ? (v0[2] * v[0] - v0[0] * v[2]) / (h * h0) / dt : 0, k = Math.exp(-dt * .15); w[0] *= k; w[2] *= k; w[1] += (clamp(bend * IVY, -26, 26) - w[1]) * (1 - Math.exp(-dt / .08)); }
    const s = hyp(w[0], w[1], w[2]); if (s > .01) q.premultiply(TQ.setFromAxisAngle(AX.set(w[0] / s, w[1] / s, w[2] / s), Math.min(TOP, s * dt)));
  }
}
