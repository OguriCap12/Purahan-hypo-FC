// Speed reports of the 3D matches: phones send how smoothly a match ran, the page #speed lists them.
// Everything is rebuilt from known fields here; no name, club, account or address is stored.
import { sameOrigin } from './_auth.js';

async function rpc(fn, p) {
  const r = await fetch(`${process.env.SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: process.env.SUPABASE_SECRET_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ p }) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) { console.error('speed rpc', fn, r.status, j); throw new Error('db'); }
  return j;
}
const text = (v, n) => String(v == null ? '' : v).replace(/[^\x20-\x7E]/g, '').trim().slice(0, n);
const NUM = { s: 7200, fps: 250, low: 250, jam: 9999, cap: 1, down: 99, up: 99, pace: 9, res: 2, calls: 9999, tris: 2e7, load: 600, mb: 200, mem: 64, cores: 64, dpr: 9, w: 9999, h: 9999 };
export function cleanSpeed(b) {
  const tier = text(b.tier, 10), phone = text(b.phone, 60), d = {};
  if (!phone || !['low', 'balanced', 'high', 'ultra'].includes(tier)) return null;
  for (const k in NUM) if (Number.isFinite(b[k]) && b[k] >= 0) d[k] = Math.min(NUM[k], Math.round(b[k] * 100) / 100);
  if (!(d.s >= 10) || !(d.fps > 0)) return null;
  d.min = (Array.isArray(b.min) ? b.min : []).slice(0, 30).map(v => Number.isFinite(v) ? Math.max(0, Math.min(250, Math.round(v))) : 0);
  for (const k of ['os', 'app', 'net']) { const v = text(b[k], 24); if (v) d[k] = v; }
  return { phone, gpu: text(b.gpu, 80), tier, d };
}

export default async function handler(req, res) {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SECRET_KEY) return res.status(503).json({ ok: false, error: 'Speed reports are not available right now' });
  try {
    if (req.method === 'GET') { res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=20'); return res.status(200).json({ ok: true, list: await rpc('speed_list', {}) }); }
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST' || !sameOrigin(req)) return res.status(405).json({ ok: false });
    let b = req.body; if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = null; } }
    const r = b && typeof b === 'object' ? cleanSpeed(b) : null;
    if (!r) return res.status(400).json({ ok: false });
    return res.status(200).json(await rpc('speed_add', r));
  } catch (e) { return res.status(500).json({ ok: false, error: 'Speed reports are not available right now' }); }
}
