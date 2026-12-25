// Downloads and unpacks the character sets, the movement library and pictures.
import * as THREE from 'three';
import { gunzipSync } from 'fflate';
export const BASE = new URL('./', import.meta.url).href, V = typeof __CINE_V__ === 'string' ? '?v=' + __CINE_V__ : ''; // the version lets browsers keep the files for good
const TY = { i2: Int16Array, u2: Uint16Array, i1: Int8Array, u1: Uint8Array, f4: Float32Array, u4: Uint32Array };
async function unzip(buf) {
  const u = new Uint8Array(buf); if (u[0] !== 31 || u[1] !== 139) return u.buffer;           // a server may already have unpacked it
  if (typeof DecompressionStream === 'function') try { return await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); } catch (e) { }
  const r = gunzipSync(u); return r.buffer.slice(r.byteOffset, r.byteOffset + r.byteLength);
}
const FLY = new Map(); // a file that ahead() is already fetching is not asked for twice
export async function raw(name) {
  const f = FLY.get(name); FLY.delete(name); if (f) try { return await unzip(await f); } catch (x) { }
  let e; for (let k = 0; k < 4; k++) try { const r = await fetch(BASE + name + V); if (!r.ok) throw new Error(name + ' ' + r.status); return await unzip(await r.arrayBuffer()); } catch (x) { e = x; if (k < 3) await new Promise(f => setTimeout(f, [400, 1500, 3500][k])); } throw e;
}
function head(b) { const n = new DataView(b).getUint32(0, true); return [JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))), 4 + n]; }
// undo cine/squeeze.mjs: every number is stored as its difference from the one s places before, low bytes first
const thaw = (b, o, n, w, s) => { const z = new Uint8Array(b, o, n * w), x = w === 2 ? new Uint16Array(n) : new Uint8Array(n); for (let i = 0; i < n; i++) { const q = w === 2 ? z[i] | z[n + i] << 8 : z[i]; x[i] = (i < s ? 0 : x[i - s]) + ((q >>> 1) ^ -(q & 1)); } return x.buffer; };
export async function charset(name) {
  const b = await raw(name + '.bin'), [m, o] = head(b), A = m.a; delete m.a; m.get = k => { const a = A[k]; if (!a) return null; if (a.v) return a.v; const T = TY[a[0]]; return a.v = a[3] ? new T(thaw(b, o + a[1], a[2], T.BYTES_PER_ELEMENT, a[3])) : new T(b, o + a[1], a[2]); }; m.has = k => !!A[k]; return m;
}
export async function library(name) { const b = await raw(name), [h, o] = head(b); for (const n in h) { h[n].o += o; h[n].b = b; } return h; }
// fetch the big files into the browser's cache before they are needed
export async function ahead() { for (const n of ['m.bin', 'anim.bin', 'f.bin', 'crowd.webp', 'skin_m0.webp', 'skin_f0.webp', 'n_m_kit.webp', 'n_f_kit.webp', 'mask_m.webp', 'mask_f.webp', 'rel_m.webp', 'rel_f.webp', 'tone_m.webp', 'tone_f.webp', 'pore.webp']) try { const p = fetch(BASE + n + V, { priority: 'low' }).then(r => { if (!r.ok) throw new Error(n + ' ' + r.status); return r.arrayBuffer(); }); if (n.endsWith('.bin')) FLY.set(n, p); await p; } catch (e) { FLY.delete(n); return; } }
const IM = new Map(), WAIT = [500, 1500, 3500];
const picture = (name, k = 0) => new Promise((ok, no) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => k < WAIT.length ? setTimeout(() => picture(name, k + 1).then(ok, no), WAIT[k]) : no(new Error('picture ' + name)); i.src = BASE + name + V + (k ? (V ? '&' : '?') + 'r=' + k : ''); }); // phones lose requests: try four times
// low quality: the largest pictures at half size need a quarter of the graphics memory
export const lean = { on: false };
const half = i => { const c = document.createElement('canvas'); c.width = i.width >> 1; c.height = i.height >> 1; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(i, 0, 0, c.width, c.height); return c; };
export function image(name, srgb = true) {
  const small = lean.on && /^(skin|rel|n)_/.test(name), key = small ? name + '/2' : name; if (IM.has(key)) return IM.get(key);
  const p = picture(name).then(i => { const t = new THREE.Texture(small ? half(i) : i); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true; return t; });
  p.catch(() => IM.delete(key)); IM.set(key, p); return p;
}
