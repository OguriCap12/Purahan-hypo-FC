// Makes the model and movement files smaller without losing anything:  node cine/squeeze.mjs   (safe to run again)
// Numbers are stored as differences from their neighbours, low bytes first, which packs about a quarter (models) to a half (movements)
// smaller; assets.js and anim.js undo it. Movements that ordinary play and the walk-out do not need go to anim2.bin, loaded after kick-off.
import fs from 'fs'; import path from 'path'; import zlib from 'zlib'; import { fileURLToPath } from 'url';
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/cine/'), T = { i2: 2, u2: 2, i1: 1, u1: 1 };
const FIRST = 'walk stroll brisk jog run sprint back backrun sideR idle folded akimbo behind ready kick pass penA jump catch low poke pokeB diveHi diveLo slide tripF stumble stop start brake scis throw thigh sole jock bike limp sad angry proud strut roll turn turnQ cut head headR throwR fallT fallS fallD stumR'.split(' ');
const read = n => { const u = zlib.gunzipSync(fs.readFileSync(dir + n)), k = u.readUInt32LE(0); return [JSON.parse(u.subarray(4, 4 + k)), u.subarray(4 + k)]; };
const save = (n, h, d) => { let j = JSON.stringify(h); while ((Buffer.byteLength(j) + 4) % 4) j += ' '; const k = Buffer.alloc(4); k.writeUInt32LE(Buffer.byteLength(j)); const z = zlib.gzipSync(Buffer.concat([k, Buffer.from(j), d]), { level: 9 }); fs.writeFileSync(dir + n, z); console.log(n, z.length); };
const size = b => zlib.deflateSync(b, { level: 9 }).length, zig = (d, w) => { const s = 32 - w * 8; d = d << s >> s; return (d << 1) ^ (d >> 31); };
// differences from the number s places before
const near = (b, w, s) => { const n = b.length / w, o = Buffer.alloc(b.length), g = i => i < 0 ? 0 : w === 2 ? b.readUInt16LE(i * 2) : b[i]; for (let i = 0; i < n; i++) { const z = zig(g(i) - g(i - s), w); o[i] = z; if (w === 2) o[n + i] = z >> 8; } return o; };
// one column after the other through time; k 2: differences of the differences
const tall = (b, N, C, k) => { const n = N * C, o = Buffer.alloc(n * 2), g = (f, c) => b.readUInt16LE((f * C + c) * 2); for (let c = 0; c < C; c++) for (let f = 0; f < N; f++) { const d = !f ? g(0, c) : k === 2 && f > 1 ? g(f, c) - 2 * g(f - 1, c) + g(f - 2, c) : g(f, c) - g(f - 1, c), z = zig(d, 2), i = c * N + f; o[i] = z; o[n + i] = z >> 8; } return o; };
for (const n of ['m.bin', 'f.bin']) {
  const [h, d] = read(n); for (const a of Object.values(h.a)) { const w = T[a[0]]; if (!w || a[3] != null) continue; const b = Buffer.from(d.subarray(a[1], a[1] + a[2] * w)); let best = size(b), s = 0, x = b; for (const q of [1, 2, 3, 4]) if (a[2] > q * 8) { const y = near(b, w, q), l = size(y); if (l < best) { best = l; s = q; x = y; } } x.copy(d, a[1]); a[3] = s; }
  save(n, h, d);
}
const all = {}, files = ['anim.bin', 'anim2.bin'].filter(n => fs.existsSync(dir + n)); for (const n of files) { const [h, d] = read(n); for (const k in h) { const q = h[k], N = q.n, b = Buffer.from(d.subarray(q.o, q.o + N * 139)); if (!q.z) { let z = 0; for (const [o, C, i] of [[0, 66, 0], [N * 132, 3, 2]]) { const p = Buffer.from(b.subarray(o, o + N * C * 2)), A = tall(p, N, C, 1), B = tall(p, N, C, 2), t = size(B) < size(A) ? 2 : 1; (t === 2 ? B : A).copy(b, o); z |= t << i; } q.z = z; } all[k] = [q, b]; } }
for (const [n, on] of [['anim.bin', true], ['anim2.bin', false]]) { const h = {}, L = []; let o = 0; for (const k in all) if (FIRST.includes(k) === on) { const [q, b] = all[k], p = Buffer.concat([b, Buffer.alloc((4 - b.length % 4) % 4)]); h[k] = { ...q, o }; o += p.length; L.push(p); } save(n, h, Buffer.concat(L)); }
