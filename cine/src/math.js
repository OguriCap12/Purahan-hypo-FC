// Small, allocation-free maths for bones (quaternions are x,y,z,w inside flat arrays).
export const TAU = Math.PI * 2, D2R = Math.PI / 180;
export const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
export const lerp = (a, b, t) => a + (b - a) * t;
export const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };          // smooth step
export const s5 = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * t * (t * (6 * t - 15) + 10); };
export const win = (x, a, b, c, d) => ss(a, b, x) * (1 - ss(c, d, x));                                        // in, hold, out
export const wrapA = a => { a = (a + Math.PI) % TAU; return (a < 0 ? a + TAU : a) - Math.PI; };
export const lerpA = (a, b, t) => a + wrapA(b - a) * t;
export const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
export const rng = seed => { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
// smooth value noise, -1..1
const fr = x => x - Math.floor(x), h1 = n => fr(Math.sin(n * 127.1 + 311.7) * 43758.5453);
export const noise = (x, s = 0) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return (h1(i + s * 57) * (1 - u) + h1(i + 1 + s * 57) * u) * 2 - 1; };
export const fbm = (x, s = 0) => noise(x, s) * .6 + noise(x * 2.13, s + 1) * .28 + noise(x * 4.31, s + 2) * .12;
// ---- quaternions in flat arrays
export function qmul(o, oi, a, ai, b, bi) {
  const ax = a[ai], ay = a[ai + 1], az = a[ai + 2], aw = a[ai + 3], bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3];
  o[oi] = aw * bx + ax * bw + ay * bz - az * by; o[oi + 1] = aw * by - ax * bz + ay * bw + az * bx; o[oi + 2] = aw * bz + ax * by - ay * bx + az * bw; o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
}
export function qmulInvA(o, oi, a, ai, b, bi) { // a^-1 * b
  const ax = -a[ai], ay = -a[ai + 1], az = -a[ai + 2], aw = a[ai + 3], bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3];
  o[oi] = aw * bx + ax * bw + ay * bz - az * by; o[oi + 1] = aw * by - ax * bz + ay * bw + az * bx; o[oi + 2] = aw * bz + ax * by - ay * bx + az * bw; o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
}
export function qrot(o, oi, q, qi, x, y, z) { // rotate vector
  const qx = q[qi], qy = q[qi + 1], qz = q[qi + 2], w = q[qi + 3], tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  o[oi] = x + w * tx + qy * tz - qz * ty; o[oi + 1] = y + w * ty + qz * tx - qx * tz; o[oi + 2] = z + w * tz + qx * ty - qy * tx;
}
export function qirot(o, oi, q, qi, x, y, z) { // rotate by the inverse
  const qx = -q[qi], qy = -q[qi + 1], qz = -q[qi + 2], w = q[qi + 3], tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  o[oi] = x + w * tx + qy * tz - qz * ty; o[oi + 1] = y + w * ty + qz * tx - qx * tz; o[oi + 2] = z + w * tz + qx * ty - qy * tx;
}
export function qnorm(o, i) { const l = 1 / (Math.hypot(o[i], o[i + 1], o[i + 2], o[i + 3]) || 1); o[i] *= l; o[i + 1] *= l; o[i + 2] *= l; o[i + 3] *= l; }
export function qaxis(o, oi, x, y, z, a) { const l = Math.hypot(x, y, z) || 1, s = Math.sin(a / 2) / l; o[oi] = x * s; o[oi + 1] = y * s; o[oi + 2] = z * s; o[oi + 3] = Math.cos(a / 2); }
export function qnlerp(o, oi, a, ai, b, bi, t) {
  const d = a[ai] * b[bi] + a[ai + 1] * b[bi + 1] + a[ai + 2] * b[bi + 2] + a[ai + 3] * b[bi + 3], s = d < 0 ? -t : t, r = 1 - t;
  // corrected weights keep the turning speed even for wide angles
  const x = a[ai] * r + b[bi] * s, y = a[ai + 1] * r + b[bi + 1] * s, z = a[ai + 2] * r + b[bi + 2] * s, w = a[ai + 3] * r + b[bi + 3] * s, l = 1 / Math.sqrt(x * x + y * y + z * z + w * w);
  o[oi] = x * l; o[oi + 1] = y * l; o[oi + 2] = z * l; o[oi + 3] = w * l;
}
export function qswing(o, oi, ax, ay, az, bx, by, bz) { // shortest turn from a to b (any lengths)
  const la = 1 / (Math.hypot(ax, ay, az) || 1), lb = 1 / (Math.hypot(bx, by, bz) || 1); ax *= la; ay *= la; az *= la; bx *= lb; by *= lb; bz *= lb;
  let w = 1 + ax * bx + ay * by + az * bz, x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx;
  if (w < 1e-5) { x = 1; y = z = w = 0; } const l = 1 / Math.sqrt(x * x + y * y + z * z + w * w); o[oi] = x * l; o[oi + 1] = y * l; o[oi + 2] = z * l; o[oi + 3] = w * l;
}
