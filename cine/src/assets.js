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
export async function raw(name) {
  let e; for (let k = 0; k < 4; k++) try { const r = await fetch(BASE + name + V); if (!r.ok) throw new Error(name + ' ' + r.status); return await unzip(await r.arrayBuffer()); } catch (x) { e = x; if (k < 3) await new Promise(f => setTimeout(f, [400, 1500, 3500][k])); } throw e;
}
function head(b) { const n = new DataView(b).getUint32(0, true); return [JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))), 4 + n]; }
export async function charset(name) {
  const b = await raw(name + '.bin'), [m, o] = head(b), A = m.a; delete m.a; m.get = k => { const a = A[k]; if (!a) return null; if (a.v) return a.v; const T = TY[a[0]]; return a.v = new T(b, o + a[1], a[2]); }; m.has = k => !!A[k]; return m;
}
export async function library() { const b = await raw('anim.bin'), [h, o] = head(b); return { h, b, o }; }
// fetch the big files into the browser's cache before they are needed
export async function ahead() { for (const n of ['m.bin', 'anim.bin', 'f.bin', 'crowd.webp', 'skin_m0.webp', 'skin_f0.webp', 'n_m_kit.webp', 'n_f_kit.webp', 'mask_m.webp', 'mask_f.webp', 'rel_m.webp', 'rel_f.webp', 'tone_m.webp', 'tone_f.webp', 'pore.webp']) try { const r = await fetch(BASE + n + V, { priority: 'low' }); await r.arrayBuffer(); } catch (e) { return; } }
const IM = new Map(), WAIT = [500, 1500, 3500];
const picture = (name, k = 0) => new Promise((ok, no) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => k < WAIT.length ? setTimeout(() => picture(name, k + 1).then(ok, no), WAIT[k]) : no(new Error('picture ' + name)); i.src = BASE + name + V + (k ? (V ? '&' : '?') + 'r=' + k : ''); }); // phones lose requests: try four times
export function image(name, srgb = true) {
  if (IM.has(name)) return IM.get(name);
  const p = picture(name).then(i => { const t = new THREE.Texture(i); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true; return t; });
  p.catch(() => IM.delete(name)); IM.set(name, p); return p;
}
