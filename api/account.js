// HYPO accounts: create an account or log in with a username and password, verify a club once with its Manager
// Access Code, log out, and (administrator only) remove or restore an account's access to a club.
// The login is an HttpOnly cookie set here. The access code is only ever checked by the database: it is not stored
// in the browser and no response contains it.
import { sessionToken, sameOrigin, setSession, clearSession } from './_auth.js';

const ACTIONS = new Set(['me', 'signup', 'login', 'verify', 'logout', 'admin', 'data']);
const str = (v, n) => typeof v === 'string' && v.length > 0 && v.length <= n;

async function rpc(fn, p) {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SECRET_KEY;
  const r = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ p }) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) { console.error('account rpc', fn, r.status, j); throw new Error('db'); }
  return j;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SECRET_KEY) return res.status(503).json({ ok: false, error: 'Accounts are not available right now' });
  if (!sameOrigin(req)) return res.status(403).json({ ok: false, error: 'Not allowed' });
  let b = req.body; if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
  b = b || {};
  if (!ACTIONS.has(b.action)) return res.status(400).json({ ok: false, error: 'Bad request' });
  const token = sessionToken(req);
  const ip = String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || '?').split(',')[0].trim().slice(0, 64);
  const agent = String(req.headers['user-agent'] || '').slice(0, 200);
  // the token never goes back to the page: it is moved into the cookie and removed from the answer
  const reply = (j, status = 200) => {
    if (j && j.token) { setSession(res, j.token); delete j.token; }
    else if (j && j.relogin && token) clearSession(res);
    return res.status(status).json(j);
  };
  try {
    switch (b.action) {
      case 'me':
        if (!token) return res.status(200).json({ ok: false, error: 'Not logged in' });
        return reply(await rpc('acct_me', { token }));
      case 'signup':
      case 'login':
        if (!str(b.username, 40) || !str(b.password, 200)) return res.status(200).json({ ok: false, error: 'Type your username and password' });
        return reply(await rpc(b.action === 'signup' ? 'acct_signup' : 'acct_login', { username: b.username, password: b.password, token, ip, agent }));
      case 'verify':
        if (!str(b.club, 24) || !/^[a-z0-9-]{2,24}$/.test(b.club) || !str(b.code, 60)) return res.status(200).json({ ok: false, error: 'Pick your club and type its code' });
        return reply(await rpc('acct_verify', { club: b.club, code: b.code, token, ip, agent }));
      case 'logout':
        if (token) await rpc('acct_logout', { token });
        clearSession(res);
        return res.status(200).json({ ok: true });
      case 'data':   // the account's Hypo League (tournament stats, fixtures, results) or its saved matches: read, or save a new copy
        if (!token) return res.status(200).json({ ok: false, error: 'Log in first' });
        if (b.key !== 'tour' && b.key !== 'fav') return res.status(400).json({ ok: false, error: 'Bad request' });
        if (b.data !== undefined && (!b.data || typeof b.data !== 'object' || Array.isArray(b.data) || JSON.stringify(b.data).length > 240000))
          return res.status(200).json({ ok: false, error: 'Too large' });
        return reply(await rpc('acct_data', { token, key: b.key, ...(b.data !== undefined ? { data: b.data } : {}) }));
      case 'admin':
        if (!token) return res.status(200).json({ ok: false, error: 'Log in first' });
        return reply(await rpc('acct_admin', { token, op: b.op, account: typeof b.account === 'string' ? b.account : undefined, club: typeof b.club === 'string' ? b.club : undefined }));
    }
  } catch (e) {
    console.error('account api', e);
    return res.status(502).json({ ok: false, error: 'The server could not be reached. Try again' });
  }
}
