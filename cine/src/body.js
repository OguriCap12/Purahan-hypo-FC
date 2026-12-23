// Turns a blended pose into a living body: planted feet, arms that reach, eyes that look, fingers, cloth and hair that swing.
import { qmul, qmulInvA, qrot, qirot, qnorm, qaxis, qnlerp, qswing, clamp, lerp, fbm, D2R, ss } from './math.js';
export const PAR = [-1, 0, 1, 2, 3, 4, 3, 6, 7, 8, 3, 10, 11, 12, 0, 14, 15, 16, 0, 18, 19, 20];
export const B = { pelvis: 0, spine1: 1, spine2: 2, chest: 3, neck: 4, head: 5, clavL: 6, armL: 7, foreL: 8, handL: 9, clavR: 10, armR: 11, foreR: 12, handR: 13, thighL: 14, calfL: 15, footL: 16, toeL: 17, thighR: 18, calfR: 19, footR: 20, toeR: 21 };
const KID = PAR.map((_, b) => { const o = []; for (let i = b; i < 22; i++) { let p = i; while (p > b) p = PAR[p]; if (p === b) o.push(i); } return o; });
export const SOLE = .021;                                                                   // boots lift the player this much
// finger shapes: [thumb,index,middle,ring,pinky] x [knuckle,middle,tip] in degrees, then sideways spread
export const FING = { rest: [[8, 8, 8], [14, 20, 12], [18, 24, 14], [22, 28, 16], [26, 30, 18], 0], open: [[-6, 0, 0], [2, 4, 2], [2, 4, 2], [3, 5, 3], [5, 6, 4], 5], spread: [[-18, -4, 0], [-4, 2, 2], [-4, 2, 2], [-3, 3, 2], [-2, 4, 3], 11], fist: [[34, 34, 30], [74, 88, 52], [78, 92, 54], [80, 94, 54], [80, 92, 52], 0], point: [[30, 40, 30], [2, 4, 2], [74, 90, 50], [78, 92, 52], [78, 90, 50], 0], flat: [[4, 6, 4], [3, 3, 2], [3, 3, 2], [3, 3, 2], [4, 4, 2], 0], cup: [[10, 14, 10], [24, 26, 16], [26, 28, 16], [28, 30, 18], [30, 32, 18], 1], grip: [[26, 24, 20], [46, 52, 30], [48, 54, 30], [50, 56, 30], [52, 56, 30], 2], pinch: [[24, 30, 22], [48, 52, 26], [40, 60, 40], [52, 70, 44], [60, 72, 44], 0], ball: [[-4, 10, 8], [12, 22, 14], [12, 24, 14], [14, 24, 16], [18, 26, 16], 9], w3: [[36, 46, 30], [4, 6, 4], [4, 6, 4], [6, 8, 4], [70, 84, 48], 4], four: [[34, 48, 34], [2, 4, 2], [2, 4, 2], [2, 4, 2], [3, 5, 2], 6] };
const v = new Float32Array(12), q = new Float32Array(16);
export class Body {
  constructor(per) {
    const S = this.S = per.S, H = S.head, s = this.k = per.scale; this.per = per; this.Q = new Float32Array(88); this.G = new Float32Array(63 * 4); this.P = new Float32Array(63 * 3); this.L = new Float32Array(22);
    this.off = new Float32Array(63 * 3); for (let i = 1; i < 63; i++) { const p = S.par[i]; for (let c = 0; c < 3; c++) this.off[i * 3 + c] = (H[i * 3 + c] - H[p * 3 + c]) * s; if (i < 22) this.L[i] = Math.hypot(this.off[i * 3], this.off[i * 3 + 1], this.off[i * 3 + 2]); }
    const leg = this.L[15] + this.L[16]; this.legK = leg / .9626; this.ank = H[16 * 3 + 1] * s; this.toe = H[17 * 3 + 1] * s; this.arm = this.L[8] + this.L[9];
    this.foot = [0, 1].map(() => ({ on: false, w: 0, x: 0, z: 0, dx: 0, dz: 0 })); this.look = { y: 0, p: 0, ey: 0, ep: 0, w: 0 }; this.last = -9; this.seed = (per.sp.seed || 1) % 97; this.springs = null; this.curl = [new Float32Array(16), new Float32Array(16)]; this.fresh = true;
  }
  // height in the library is stored for the men's skeleton
  hip(y) { return (y - .078) * this.legK + this.ank + SOLE; }
  fk(from = 0) { const { Q, P, off, G, S } = this, T = S.T; for (let b = from; b < 22; b++) { qmul(G, b * 4, Q, b * 4, T, b * 4); if (b) { const p = PAR[b]; qrot(v, 0, G, p * 4, off[b * 3], off[b * 3 + 1], off[b * 3 + 2]); P[b * 3] = P[p * 3] + v[0]; P[b * 3 + 1] = P[p * 3 + 1] + v[1]; P[b * 3 + 2] = P[p * 3 + 2] + v[2]; } } }
  sub(b) { for (const i of KID[b]) { qmul(this.G, i * 4, this.Q, i * 4, this.S.T, i * 4); if (i !== b) { const p = PAR[i], P = this.P; qrot(v, 0, this.G, p * 4, this.off[i * 3], this.off[i * 3 + 1], this.off[i * 3 + 2]); P[i * 3] = P[p * 3] + v[0]; P[i * 3 + 1] = P[p * 3 + 1] + v[1]; P[i * 3 + 2] = P[p * 3 + 2] + v[2]; } } }
  turn(b, x, y, z, a) { qaxis(q, 0, x, y, z, a); for (const i of KID[b]) { qmul(q, 4, q, 0, this.Q, i * 4); this.Q.set(q.subarray(4, 8), i * 4); } this.sub(b); }        // world-space turn of a bone and all below
  turnLocal(b, x, y, z, a) { qrot(v, 3, this.Q, b * 4, x, y, z); this.turn(b, v[3], v[4], v[5], a); }
  at(b, x = 0, y = 0, z = 0, o = [0, 0, 0]) { qrot(v, 6, this.Q, b * 4, x * this.k, y * this.k, z * this.k); o[0] = this.P[b * 3] + v[6]; o[1] = this.P[b * 3 + 1] + v[7]; o[2] = this.P[b * 3 + 2] + v[8]; return o; }   // point fixed to a bone (T-pose axes)
  dir(b, x, y, z, o = [0, 0, 0]) { qrot(v, 6, this.Q, b * 4, x, y, z); o[0] = v[6]; o[1] = v[7]; o[2] = v[8]; return o; }
  // ---- arm: put a wrist at a point. fingers/palm: world directions of the hand (optional)
  reach(side, x, y, z, w, pole, fdir, palm) {
    if (w <= .001) return; const l = side === 0, sg = l ? 1 : -1, c = l ? 6 : 10, u = c + 1, f = c + 2, h = c + 3, { P, Q } = this, part = w < .999, sv = this.sv || (this.sv = new Float32Array(16)); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) sv[i * 4 + j] = Q[(c + i) * 4 + j];
    const wx = P[h * 3], wy = P[h * 3 + 1], wz = P[h * 3 + 2], ex = P[f * 3], ey = P[f * 3 + 1], ez = P[f * 3 + 2], ux = P[u * 3], uy = P[u * 3 + 1], uz = P[u * 3 + 2]; // where the arm is now
    // shoulder helps when reaching high, far or across
    qirot(v, 0, Q, 12, x - P[c * 3], y - P[c * 3 + 1], z - P[c * 3 + 2]); const dl = Math.hypot(v[0], v[1], v[2]) || 1, el = Math.asin(clamp(v[1] / dl, -1, 1)) / D2R, fw = v[2] / dl, up = el < 0 ? lerp(-12, 0, (el + 85) / 85) : lerp(0, 26, clamp(el / 80)), ft = clamp(dl / (this.arm + .16) - .62, 0, .4) * 45 * fw;
    qaxis(q, 0, 0, 0, 1, up * D2R * sg); qaxis(q, 4, 0, 1, 0, -ft * D2R * sg); qmul(q, 8, q, 0, q, 4); qmul(Q, c * 4, Q, 12, q, 8); if (part) qnlerp(Q, c * 4, sv, 0, Q, c * 4, w); this.sub(c);
    const ox = P[u * 3], oy = P[u * 3 + 1], oz = P[u * 3 + 2], a = this.L[f], b = this.L[h]; let vx = x - ox, vy = y - oy, vz = z - oz, d = Math.hypot(vx, vy, vz) || 1e-4; vx /= d; vy /= d; vz /= d;
    let px, py, pz; if (pole) { px = pole[0]; py = pole[1]; pz = pole[2]; } else { this.dir(3, sg * .45, -1, -.35, v2); px = v2[0]; py = v2[1]; pz = v2[2]; } let t = px * vx + py * vy + pz * vz; px -= vx * t; py -= vy * t; pz -= vz * t; let pl = Math.hypot(px, py, pz) || 1; px /= pl; py /= pl; pz /= pl;
    if (part) { // on the way: the hand swings round the shoulder in an arc, never through the body, and the elbow goes with it
      let ax = wx - ux, ay = wy - uy, az = wz - uz; const L0 = Math.hypot(ax, ay, az) || 1e-4; ax /= L0; ay /= L0; az /= L0; const dt = ax * vx + ay * vy + az * vz, k = clamp((.25 - dt) / 1.25) * 1.5; this.dir(3, sg * .75, .05, .66, v2); const wa = (1 - w) * (1 - w * (1 - k)), wb = w * (1 - (1 - w) * k * .5), m = 2 * w * (1 - w) * k;
      let nx = ax * wa + v2[0] * m + vx * wb, ny = ay * wa + v2[1] * m + vy * wb, nz = az * wa + v2[2] * m + vz * wb; const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
      let gx = ex - ux, gy = ey - uy, gz = ez - uz, gt = gx * ax + gy * ay + gz * az; gx -= ax * gt; gy -= ay * gt; gz -= az * gt; const gl = Math.hypot(gx, gy, gz); if (gl > .012) { gx /= gl; gy /= gl; gz /= gl; } else { gx = px; gy = py; gz = pz; } px = gx * (1 - w) + px * w; py = gy * (1 - w) + py * w; pz = gz * (1 - w) + pz * w; const pn = Math.hypot(px, py, pz); if (pn < .25) { this.dir(3, sg * .8, -.6, 0, v2); px += v2[0] * (.25 - pn) * 4; py += v2[1] * (.25 - pn) * 4; pz += v2[2] * (.25 - pn) * 4; }
      vx = nx; vy = ny; vz = nz; d = lerp(L0, d, w); t = px * vx + py * vy + pz * vz; px -= vx * t; py -= vy * t; pz -= vz * t; pl = Math.hypot(px, py, pz) || 1; px /= pl; py /= pl; pz /= pl; }
    const dm = clamp(d, Math.abs(a - b) + .02, (a + b) * .997), ca = clamp((a * a + dm * dm - b * b) / (2 * a * dm), -1, 1), sa = Math.sqrt(1 - ca * ca), kx = vx * a * ca + px * a * sa, ky = vy * a * ca + py * a * sa, kz = vz * a * ca + pz * a * sa, fx = vx * dm - kx, fy = vy * dm - ky, fz = vz * dm - kz;
    let hx = ky * fz - kz * fy, hy = kz * fx - kx * fz, hz = kx * fy - ky * fx, hl = Math.hypot(hx, hy, hz); if (hl < 1e-5) { this.dir(3, 0, -sg, 0, v2); hx = v2[0]; hy = v2[1]; hz = v2[2]; hl = 1; }
    frame(Q, u * 4, kx * sg, ky * sg, kz * sg, -hx / hl * sg, -hy / hl * sg, -hz / hl * sg); frame(Q, f * 4, fx * sg, fy * sg, fz * sg, -hx / hl * sg, -hy / hl * sg, -hz / hl * sg);
    if (part) for (const [bn, si, X, Y, Z] of [[u, 4, kx, ky, kz], [f, 8, fx, fy, fz]]) { qrot(v, 6, sv, si, sg, 0, 0); qswing(q, 0, v[6], v[7], v[8], X, Y, Z); qmul(q, 4, q, 0, sv, si); qnlerp(Q, bn * 4, q, 4, Q, bn * 4, w); } // same direction, only the roll is mixed
    if (fdir && palm) { const o = part ? 12 : h * 4, T = part ? q : Q; frame(T, o, fdir[0] * sg, fdir[1] * sg, fdir[2] * sg, -palm[0], -palm[1], -palm[2]); if (part) { qmulInvA(q, 0, sv, 8, sv, 12); qmulInvA(q, 4, Q, f * 4, q, 12); qnlerp(q, 0, q, 0, q, 4, w); qmul(Q, h * 4, Q, f * 4, q, 0); } // forearm takes half of the wrist's twist
      qmulInvA(q, 0, Q, f * 4, Q, h * 4); let tw = 2 * Math.atan2(q[0], q[3]); if (tw > Math.PI) tw -= Math.PI * 2; if (tw < -Math.PI) tw += Math.PI * 2; const fl = 1 / Math.hypot(fx, fy, fz); qaxis(q, 0, fx * fl * sg, fy * fl * sg, fz * fl * sg, clamp(tw, -1.9, 1.9) * .55 * w); qmul(q, 4, q, 0, Q, f * 4); Q.set(q.subarray(4, 8), f * 4); }
    else { qmulInvA(q, 0, sv, 8, sv, 12); qmul(Q, h * 4, Q, f * 4, q, 0); }
    this.sub(c);
  }
  leg(side, x, y, z) { // move an ankle, keep the knee's direction and the foot's angle
    const t = side ? 18 : 14, c = t + 1, f = t + 2, { P, Q } = this, a = this.L[c], b = this.L[f], ox = P[t * 3], oy = P[t * 3 + 1], oz = P[t * 3 + 2]; let vx = x - ox, vy = y - oy, vz = z - oz; const d = Math.hypot(vx, vy, vz) || 1e-4, dm = Math.min(d, (a + b) * .9992); vx /= d; vy /= d; vz /= d;
    qrot(v, 0, Q, t * 4, 0, 0, 1); qrot(v, 3, Q, c * 4, 0, 0, 1); let px = v[0] + v[3], py = v[1] + v[4], pz = v[2] + v[5], k = px * vx + py * vy + pz * vz; px -= vx * k; py -= vy * k; pz -= vz * k; k = 1 / (Math.hypot(px, py, pz) || 1); px *= k; py *= k; pz *= k;
    const ca = clamp((a * a + dm * dm - b * b) / (2 * a * dm), -1, 1), sa = Math.sqrt(1 - ca * ca), kx = vx * a * ca + px * a * sa, ky = vy * a * ca + py * a * sa, kz = vz * a * ca + pz * a * sa, sx = vx * dm - kx, sy = vy * dm - ky, sz = vz * dm - kz;
    qrot(v, 6, Q, t * 4, 0, -1, 0); qswing(q, 0, v[6], v[7], v[8], kx, ky, kz); qmul(q, 4, q, 0, Q, t * 4); Q.set(q.subarray(4, 8), t * 4); qrot(v, 6, Q, t * 4, 1, 0, 0); frameY(Q, c * 4, -sx, -sy, -sz, v[6], v[7], v[8]); this.sub(t);
  }
  // ---- everything for one frame. pose: {x,y,z,q,c:[left,right],plant}
  pose(p, t, A) {
    const { Q, P } = this, dt = clamp(t - this.last, 0, .1), jump = this.fresh || t < this.last - 1e-4 || t - this.last > .25; this.last = t; this.dt = dt; this.jump = jump; this.fresh = false;
    Q.set(p.q.subarray(0, 4), 0); for (let b = 1; b < 22; b++) qmul(Q, b * 4, Q, PAR[b] * 4, p.q, b * 4); P[0] = p.x; P[1] = p.y; P[2] = p.z; this.fk();
    if (A && A.before) A.before(this, t);
    this.breathe(t, A ? A.breath || .5 : .5); this.gaze(t, dt, jump, A); this.feet(p, dt, jump);
    if (A && A.hands) A.hands(this, t, dt); if (A && A.after) A.after(this, t);
  }
  breathe(t, w) { const a = Math.sin(t * (1.5 + w * 1.9) + this.seed) * (.006 + .016 * w); this.turnLocal(2, 1, 0, 0, -a); this.turnLocal(4, 1, 0, 0, a * .8); const s = a * .5; this.turnLocal(6, 0, 0, 1, s); this.turnLocal(10, 0, 0, 1, -s); }
  gaze(t, dt, jump, A) {
    const L = this.look, tg = A && A.look, w = tg ? A.lookW == null ? 1 : A.lookW : 0; let y = 0, p = 0; const { Q, P } = this;
    if (tg) { const hx = P[15], hy = P[16] + .09 * this.k, hz = P[17]; qirot(v, 0, Q, 12, tg[0] - hx, tg[1] - hy, tg[2] - hz); y = Math.atan2(v[0], v[2]); p = Math.atan2(v[1], Math.hypot(v[0], v[2])); if (Math.abs(y) > 2.2) y = Math.sign(L.y || y) * 1.2; }
    const kf = jump ? 1 : 1 - Math.exp(-dt / (A && A.lookT || .13)), ke = jump ? 1 : 1 - Math.exp(-dt / .035); L.w += (w - L.w) * (jump ? 1 : 1 - Math.exp(-dt / .18)); L.y += (y - L.y) * kf; L.p += (p - L.p) * kf; L.ty = y; L.tp = p;
    if (L.w > .004) {
      const hy = clamp(L.y, -1.35, 1.35) * .84, hp = clamp(L.p, -.95, .8) * .82, over = Math.max(0, Math.abs(L.y) - .6) * Math.sign(L.y) * .42 * L.w; if (Math.abs(over) > .002) { this.turnLocal(2, 0, 1, 0, clamp(over, -.5, .5) * .5); this.turnLocal(3, 0, 1, 0, clamp(over, -.5, .5) * .5); }
      // neck takes 40 %, head the rest; keep a little of the recorded tilt so it never looks mechanical
      const yy = hy - clamp(over, -.5, .5); qaxis(q, 0, 0, 1, 0, yy); qaxis(q, 4, 1, 0, 0, -hp); qmul(q, 8, q, 0, q, 4); const o = this.o4 || (this.o4 = new Float32Array(8)); qmul(o, 0, Q, 12, q, 8); qmulInvA(q, 0, Q, 20, o, 0); q[8] = q[9] = q[10] = 0; q[11] = 1; qnlerp(q, 12, q, 8, q, 0, L.w * .92); const hq = this.hq || (this.hq = new Float32Array(4)); qmul(hq, 0, Q, 20, q, 12); qnlerp(q, 0, Q, 16, hq, 0, L.w * .42); Q.set(q.subarray(0, 4), 16); Q.set(hq, 20); this.sub(4); Q.set(hq, 20); this.sub(5); }
    // eyes jump ahead of the head and make small darting moves
    const sac = Math.floor(t * 1.7 + this.seed * .37), sx = (fbm(sac * 7.7, this.seed) * .055), sy = fbm(sac * 5.1, this.seed + 9) * .03; let ey = sx, ep = sy; if (tg) { qirot(v, 0, Q, 20, tg[0] - P[15], tg[1] - P[16] - .09 * this.k, tg[2] - P[17]); ey += clamp(Math.atan2(v[0], v[2]), -.52, .52); ep += clamp(Math.atan2(v[1], Math.hypot(v[0], v[2])), -.34, .34); } else ep += .02; L.ey += (ey - L.ey) * ke; L.ep += (ep - L.ep) * ke;
  }
  // feet that grip: the part of the sole that touches the grass (heel, then ball of the foot) stays exactly where it landed until it lifts off.
  // If a standing player has turned too far over a planted foot, he takes a small step. The hips sink a little when a leg would have to stretch.
  feet(p, dt, jump) {
    const { P, Q } = this, G0 = SOLE, ground = p.plant == null ? 1 : p.plant, k = this.k, vr = dt > 0 && !jump ? Math.hypot(P[0] - this.rx, P[2] - this.rz) / dt : 0; this.rx = P[0]; this.rz = P[2]; let drop = 0; const T = this.tg || (this.tg = [[0, 0, 0], [0, 0, 0]]);
    for (let s = 0; s < 2; s++) {
      const f = s ? 20 : 16, F = this.foot[s], h = this.at(f, 0, -this.ank * .96 / k, -.045, HL), b = this.at(f + 1, 0, -this.toe / k, .015, BL), yh = h[1] - G0, yb = b[1] - G0, low = Math.min(yh, yb); let w = 0;
      if (jump) { F.dx = F.dz = F.w = 0; F.st = 0; F.up = 0; } else if (dt > 0) {
        const eh = Math.exp(-Math.max(0, yh - low) / .008), eb = Math.exp(-Math.max(0, yb - low) / .008), n = 1 / (eh + eb), mx = ((h[0] - F.hx) * eh + (b[0] - F.bx) * eb) * n, mz = ((h[2] - F.hz) * eh + (b[2] - F.bz) * eb) * n, v = Math.hypot(mx, mz) / dt;
        w = ground * ss(.085, .03, low) * ss(.95 * vr + 1.0, .62 * vr + .55, v) * (p.c[s] > .25 ? 1 : ss(.05, .015, low)); if (F.st > 0) { F.st = Math.max(0, F.st - dt / .26); const u = 1 - F.st, e = u * u * (3 - 2 * u); F.dx = F.sx * (1 - e); F.dz = F.sz * (1 - e); F.up = Math.sin(u * Math.PI) * .055; w = 0; } else { F.up = 0; const kd = Math.exp(-dt * (1 - w) / .085); F.dx = F.dx * kd - mx * w; F.dz = F.dz * kd - mz * w; const c = Math.hypot(F.dx, F.dz), o = this.foot[1 - s]; if (vr < .7 && w > .7 && c > .13 && !(o.st > 0)) { F.st = 1; F.sx = F.dx; F.sz = F.dz; } else if (c > .34) { F.dx *= .34 / c; F.dz *= .34 / c; } }
      } F.w = w; F.hx = h[0]; F.hz = h[2]; F.bx = b[0]; F.bz = b[2];
      let ty = P[f * 3 + 1] + F.up; if (low < 0) ty -= low; else if (w > .05 && low < .06) ty -= low * w * .9; const t = T[s]; t[0] = P[f * 3] + F.dx; t[1] = ty; t[2] = P[f * 3 + 2] + F.dz;
      const q0 = s ? 18 : 14, L = (this.L[q0 + 1] + this.L[q0 + 2]) * .9985, dh = Math.hypot(t[0] - P[q0 * 3], t[2] - P[q0 * 3 + 2]), mxh = t[1] + Math.sqrt(Math.max(.01, L * L - dh * dh)); if (w > .3) drop = Math.max(drop, (P[q0 * 3 + 1] - mxh) * w);
    }
    this.sink = jump ? 0 : (this.sink || 0) + (clamp(drop, 0, .11) - (this.sink || 0)) * (1 - Math.exp(-dt / .035)); if (this.sink > .0008) for (let b = 0; b < 22; b++) P[b * 3 + 1] -= this.sink;
    for (let s = 0; s < 2; s++) { const f = s ? 20 : 16, t = T[s]; if (Math.abs(t[0] - P[f * 3]) + Math.abs(t[1] - P[f * 3 + 1]) + Math.abs(t[2] - P[f * 3 + 2]) > 1e-4) { q.set(Q.subarray(f * 4, f * 4 + 8), 8); this.leg(s, t[0], t[1], t[2]); Q.set(q.subarray(8, 16), f * 4); this.sub(f); Q.set(q.subarray(12, 16), (f + 1) * 4); this.sub(f + 1); } }
  }
  fingers(side, name, w = 1) { const s = typeof name === 'string' ? FING[name] : name, c = this.curl[side]; for (let f = 0; f < 5; f++) for (let k = 0; k < 3; k++) { const i = f * 3 + k; c[i] += (s[f][k] - c[i]) * w; } c[15] += (s[5] - c[15]) * w; }
  // ---- last step: small bones, cloth, hair, then the numbers the graphics chip needs
  finish(t) {
    const { G, P, S, off } = this, bi = S.bi, L = this.look, k = this.k; 
    for (const f of S.fing) { const p = S.par[f.b], c = this.curl[f.s], a = c[f.f * 3 + f.k - 1] * D2R; qaxis(q, 0, f.ax[0], f.ax[1], f.ax[2], a); if (f.k === 1 && c[15]) { qaxis(q, 4, f.sp[0], f.sp[1], f.sp[2], (f.f - 2) * -c[15] * D2R * (f.s ? -1 : 1) * (f.f ? 1 : 0)); qmul(q, 8, q, 4, q, 0); q.set(q.subarray(8, 12), 0); } qmul(G, f.b * 4, G, p * 4, q, 0); qrot(v, 0, G, p * 4, off[f.b * 3], off[f.b * 3 + 1], off[f.b * 3 + 2]); for (let c2 = 0; c2 < 3; c2++) P[f.b * 3 + c2] = P[p * 3 + c2] + v[c2]; }
    for (const e of [bi.eye_l, bi.eye_r]) { const ec = this.per.eyeC && this.per.eyeC[e === bi.eye_l ? 0 : 1], h = S.head; qaxis(q, 0, 0, 1, 0, L.ey); qaxis(q, 4, 1, 0, 0, -L.ep); qmul(q, 8, q, 0, q, 4); qmul(G, e * 4, G, 20, q, 8); const ox = ec ? ec[0] - h[15] : h[e * 3] - h[15], oy = ec ? ec[1] - h[16] : h[e * 3 + 1] - h[16], oz = ec ? ec[2] - h[17] : h[e * 3 + 2] - h[17]; qrot(v, 0, G, 20, ox * k, oy * k, oz * k); for (let c = 0; c < 3; c++) P[e * 3 + c] = P[15 + c] + v[c]; }
    this.swing(); const M = this.per.sk.boneMatrices, H = S.head, eC = this.per.eyeC; 
    for (let b = 0; b < 63; b++) { const x = G[b * 4], y = G[b * 4 + 1], z = G[b * 4 + 2], w = G[b * 4 + 3], x2 = x + x, y2 = y + y, z2 = z + z, xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2, o = b * 16; let hx = H[b * 3], hy = H[b * 3 + 1], hz = H[b * 3 + 2]; if (eC && (b === bi.eye_l || b === bi.eye_r)) { const e = eC[b === bi.eye_l ? 0 : 1]; hx = e[0]; hy = e[1]; hz = e[2]; }
      const a = (1 - yy - zz) * k, d = (xy + wz) * k, g = (xz - wy) * k, b1 = (xy - wz) * k, e = (1 - xx - zz) * k, h = (yz + wx) * k, c = (xz + wy) * k, f = (yz - wx) * k, i = (1 - xx - yy) * k;
      M[o] = a; M[o + 1] = d; M[o + 2] = g; M[o + 3] = 0; M[o + 4] = b1; M[o + 5] = e; M[o + 6] = h; M[o + 7] = 0; M[o + 8] = c; M[o + 9] = f; M[o + 10] = i; M[o + 11] = 0; M[o + 12] = P[b * 3] - (a * hx + b1 * hy + c * hz); M[o + 13] = P[b * 3 + 1] - (d * hx + e * hy + f * hz); M[o + 14] = P[b * 3 + 2] - (g * hx + h * hy + i * hz); M[o + 15] = 1; }
  }
  swing() { // shirt hem, shorts and long hair: weights on springs, stepped at a fixed small rate
    const { G, P, S, off } = this, bi = S.bi, k = this.k; if (!this.springs) { const st = this.per.sp.hair.style; this.longHair = /^(pony|brai|long)/.test(st); this.hairMax = /^pony/.test(st) ? [.85, .7, .6] : /^brai/.test(st) ? [.75, .6, .5] : st === 'long' ? [.36, .3, .3] : [.24, .2, .2]; } if (!this.springs) this.springs = [['jf', 1, .20, 95, 9, .5, 0, -1, 0], ['jb', 1, .20, 95, 9, .5, 0, -1, 0], ['jl', 1, .20, 95, 9, .45, 0, -1, 0], ['jr', 1, .20, 95, 9, .45, 0, -1, 0], ['sl', 14, .26, 130, 11, .42, 0, 0, 0], ['sr', 18, .26, 130, 11, .42, 0, 0, 0], ['h1', 5, .10, 60, 7, .9, 0, 0, 0], ['h2', 'h1', .10, 34, 5, 1.1, 0, 0, 0], ['h3', 'h2', .12, 22, 4, 1.2, 0, 0, 0]].map(a => { const b = bi[a[0]], p = typeof a[1] === 'string' ? bi[a[1]] : a[1]; let d = [0, -1, 0]; if (a[0] === 'sl' || a[0] === 'sr') { const c = p + 1; d = [off[c * 3], off[c * 3 + 1], off[c * 3 + 2]]; const l = Math.hypot(...d); d = d.map(x => x / l); } if (a[0][0] === 'h') d = [0, -.95, -.31]; return { b, p, len: a[2] * k, k: a[3], c: a[4], max: a[0][0] === 'h' ? this.hairMax[+a[0][1] - 1] : a[5], d, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, hair: a[0][0] === 'h' }; });
    const n = this.jump ? 0 : clamp(Math.ceil(this.dt / .0085), 0, 12), h = n ? this.dt / n : 0;
    qrot(v, 0, G, 20, 0, 0, 1); const hl = Math.hypot(v[0], v[2]) || 1, hx = v[0] / hl, hz = v[2] / hl, H = S.head; // where the head faces
    for (const s of this.springs) {
      qrot(v, 0, G, s.p * 4, off[s.b * 3], off[s.b * 3 + 1], off[s.b * 3 + 2]); const jx = P[s.b * 3] = P[s.p * 3] + v[0], jy = P[s.b * 3 + 1] = P[s.p * 3 + 1] + v[1], jz = P[s.b * 3 + 2] = P[s.p * 3 + 2] + v[2]; qrot(v, 0, G, s.p * 4, s.d[0], s.d[1], s.d[2]); let dx = v[0], dy = v[1], dz = v[2]; if (s.hair) { dx = dx * .5 + hx * s.d[2] * .5; dy = dy * .5 + s.d[1] * .5; dz = dz * .5 + hz * s.d[2] * .5; const l = 1 / Math.hypot(dx, dy, dz); dx *= l; dy *= l; dz *= l; } // hair mostly hangs, standing off the neck
      const tx = jx + dx * s.len, ty = jy + dy * s.len, tz = jz + dz * s.len; if (this.jump || !s.init) { s.x = tx; s.y = ty; s.z = tz; s.vx = s.vy = s.vz = 0; s.init = 1; s.jx = jx; s.jy = jy; s.jz = jz; }
      // air drags on the cloth only a little; most of the damping is against the body that carries it
      const iv = this.dt > 0 ? .90 / this.dt : 0, wx = (jx - s.jx) * iv, wy = (jy - s.jy) * iv, wz = (jz - s.jz) * iv; s.jx = jx; s.jy = jy; s.jz = jz;
      for (let i = 0; i < n; i++) { s.vx += ((tx - s.x) * s.k - (s.vx - wx) * s.c) * h; s.vy += ((ty - s.y) * s.k - (s.vy - wy) * s.c) * h; s.vz += ((tz - s.z) * s.k - (s.vz - wz) * s.c) * h; s.x += s.vx * h; s.y += s.vy * h; s.z += s.vz * h; }
      if (s.hair && this.longHair) { // long hair stays behind the head and neck; only far out to the side it may come forward ...
        q[4] = -G[20]; q[5] = -G[21]; q[6] = -G[22]; q[7] = G[23]; qrot(v2, 0, q, 4, (s.x - P[15]) / k, (s.y - P[16]) / k, (s.z - P[17]) / k); const zm = -.074 - H[17] + 1.5 * Math.max(0, Math.abs(v2[0]) - .095);
        if (v2[2] > zm) { qrot(v2, 0, G, 20, v2[0], v2[1], zm); s.x = P[15] + v2[0] * k; s.y = P[16] + v2[1] * k; s.z = P[17] + v2[2] * k; qrot(v2, 0, G, 20, 0, 0, 1); const w = (s.vx - wx) * v2[0] + (s.vy - wy) * v2[1] + (s.vz - wz) * v2[2]; if (w > 0) { s.vx -= v2[0] * w; s.vy -= v2[1] * w; s.vz -= v2[2] * w; } }
        // ... and lies on the back of the shirt, never inside it
        q[4] = -G[12]; q[5] = -G[13]; q[6] = -G[14]; q[7] = G[15]; qrot(v2, 0, q, 4, (s.x - P[9]) / k, (s.y - P[10]) / k, (s.z - P[11]) / k); const by = v2[1] + H[10], bz = v2[2] + H[11], zb = -.066 - .030 * clamp((1.60 - by) / .10);
        if (by < 1.62 && by > .95 && bz > zb && bz < .06 && Math.abs(v2[0]) < .15) { qrot(v2, 0, G, 12, v2[0], v2[1], zb - H[11]); s.x = P[9] + v2[0] * k; s.y = P[10] + v2[1] * k; s.z = P[11] + v2[2] * k; }
      }
      let ux = s.x - jx, uy = s.y - jy, uz = s.z - jz, l = Math.hypot(ux, uy, uz) || 1; if (l > s.len * 1.25 || l < s.len * .7) { const m = clamp(l, s.len * .7, s.len * 1.25) / l; s.x = jx + ux * m; s.y = jy + uy * m; s.z = jz + uz * m; } qswing(q, 0, v[0], v[1], v[2], ux, uy, uz); const an = 2 * Math.acos(clamp(q[3], -1, 1)); if (an > s.max) { const m = s.max / an, sn = Math.sin(an / 2) || 1; qaxis(q, 0, q[0] / sn, q[1] / sn, q[2] / sn, an * m); } qmul(G, s.b * 4, q, 0, G, s.p * 4); }
  }
}
const v2 = [0, 0, 0], HL = [0, 0, 0], BL = [0, 0, 0];
function toQ(o, i, xx, xy, xz, yx, yy, yz, zx, zy, zz) { // columns X,Y,Z -> quaternion
  const t = xx + yy + zz; let x, y, z, w; if (t > 0) { const s = Math.sqrt(t + 1) * 2; w = s / 4; x = (yz - zy) / s; y = (zx - xz) / s; z = (xy - yx) / s; } else if (xx > yy && xx > zz) { const s = Math.sqrt(1 + xx - yy - zz) * 2; w = (yz - zy) / s; x = s / 4; y = (yx + xy) / s; z = (zx + xz) / s; } else if (yy > zz) { const s = Math.sqrt(1 + yy - xx - zz) * 2; w = (zx - xz) / s; x = (yx + xy) / s; y = s / 4; z = (zy + yz) / s; } else { const s = Math.sqrt(1 + zz - xx - yy) * 2; w = (xy - yx) / s; x = (zx + xz) / s; y = (zy + yz) / s; z = s / 4; } o[i] = x; o[i + 1] = y; o[i + 2] = z; o[i + 3] = w; qnorm(o, i);
}
function frame(o, i, ax, ay, az, bx, by, bz) { let l = 1 / (Math.hypot(ax, ay, az) || 1); ax *= l; ay *= l; az *= l; const d = ax * bx + ay * by + az * bz; bx -= ax * d; by -= ay * d; bz -= az * d; l = 1 / (Math.hypot(bx, by, bz) || 1); bx *= l; by *= l; bz *= l; toQ(o, i, ax, ay, az, bx, by, bz, ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx); }
function frameY(o, i, yx, yy, yz, xx, xy, xz) { let l = 1 / (Math.hypot(yx, yy, yz) || 1); yx *= l; yy *= l; yz *= l; const d = yx * xx + yy * xy + yz * xz; xx -= yx * d; xy -= yy * d; xz -= yz * d; l = 1 / (Math.hypot(xx, xy, xz) || 1); xx *= l; xy *= l; xz *= l; toQ(o, i, xx, xy, xz, yx, yy, yz, xy * yz - xz * yy, xz * yx - xx * yz, xx * yy - xy * yx); }
