// Saving a club's lineup online. The secret key stays on the server; the database checks on every call that the
// HYPO account logged in on this device (cookie) manages the club (pages from before accounts send the club code).
import { authOf, sameOrigin } from './_auth.js';
const ok = v => typeof v === 'string' && v.length > 0 && v.length <= 60;
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return res.status(503).json({ ok: false, error: 'Online saving is not configured' });
  let b = req.body; if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
  const { action, club, data } = b || {};
  if (!['login', 'save'].includes(action) || !ok(club) || !/^[a-z0-9-]{2,24}$/.test(club))
    return res.status(400).json({ ok: false, error: 'Bad request' });
  if (!sameOrigin(req)) return res.status(403).json({ ok: false, error: 'Not allowed' });
  const code = authOf(req, (b || {}).code);
  if (!code) return res.status(200).json({ ok: false, relogin: true, error: 'Log in on the Manager page first' });
  if (action === 'save' && (!data || typeof data !== 'object' || JSON.stringify(data).length > 20000))
    return res.status(400).json({ ok: false, error: 'Lineup too large or missing' });
  const ip = String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || '?').split(',')[0].trim().slice(0, 64);
  const fn = action === 'save' ? 'code_save' : 'code_check';
  const body = { p_club: club, p_code: code, p_ip: ip, ...(action === 'save' ? { p_data: data } : {}) };
  try {
    const r = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j) { console.error('club api', fn, r.status, j); return res.status(502).json({ ok: false, error: 'The server could not save right now' }); }
    return res.status(200).json(j);
  } catch (e) { console.error('club api', e); return res.status(502).json({ ok: false, error: 'The server could not be reached' }); }
}
