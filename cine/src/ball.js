// The ball between two touches. Nothing but a foot, a head, a pair of hands or the ground ever changes its way,
// so where it will be is known in advance - and everybody on the pitch can run to that place.
import { clamp } from './math.js';
export const RB = .11, H = 1 / 60;
const ROLL = .7, DRAG = .22, AIR = .013, hyp = Math.hypot;
export class Path {
  // o.T: seconds to look ahead, o.curl: sideways bend (1/s), o.tap: a soft push that slides before it rolls, o.free: no boards round the pitch
  constructor(t0, p, v, o = {}) {
    const n = this.n = Math.ceil((o.T || 4.5) / H), P = this.P = new Float32Array((n + 1) * 3), h = H / 2; this.t0 = t0; this.T = n * H; let [x, y, z] = p, [a, b, c] = v, cu = o.curl || 0; this.land = 1e9; P.set(p, 0);
    for (let i = 1; i <= n; i++) {
      for (let k = 0; k < 2; k++) {
        const s = hyp(a, b, c), d = 1 - AIR * s * h, t = (i - 1 + k / 2) * H; a *= d; b *= d; c *= d; if (cu) { const q = cu * h, e = a; a -= c * q; c += e * q; cu *= 1 - .35 * h; }
        if (y <= RB + .004 && Math.abs(b) < .35 && !(o.solve && o.up)) { const q = hyp(a, c), f = q > 1e-4 ? Math.max(0, q - (ROLL + DRAG * q + (o.tap ? 3.2 * Math.max(0, 1 - t / .34) * Math.min(1, q / 3) : 0)) * h) / q : 0; a *= f; c *= f; b = 0; y = RB; } else b -= 9.81 * h;
        x += a * h; y += b * h; z += c * h; if (y < RB && !o.solve) { y = RB; if (this.land > 1e8) this.land = t; if (b < -.7) { b *= -.58; a *= .77; c *= .77; } else b = 0; cu *= .4; }
        if (!o.free) { if (x < -3.4 || x > 108.4) { x = clamp(x, -3.4, 108.4); a *= -.28; c *= .7; } if (z < -3.2 || z > 71.6) { z = clamp(z, -3.2, 71.6); c *= -.28; a *= .7; } }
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
export const apex = L => clamp((L - 12) * .22, 2.0, 9.5), flight = L => L < 27 ? .12 + L / (9.6 + L * .30) : Math.sqrt(8 * apex(L) / 9.81) * 1.10;
