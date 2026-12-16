// Login sessions for HYPO accounts. The session token lives in an HttpOnly cookie, so the page's JavaScript never
// sees it; the API reads it here and passes it to the database as 'S:<token>', where it is checked on every request.
const NAME = 'hypo_s';
const MAX_AGE = 180 * 24 * 3600;   // a login lasts 180 days of not being used

export function sessionToken(req) {
  const m = /(?:^|;\s*)hypo_s=([A-Za-z0-9_-]{40,60})(?:;|$)/.exec((req.headers && req.headers.cookie) || '');
  return m ? m[1] : null;
}

// who is asking: the account's session (normal), or a club's access code sent by a page from before accounts
export function authOf(req, code) {
  if (typeof code === 'string' && code.length > 0 && code.length <= 60 && !code.startsWith('S:')) return code;
  const t = sessionToken(req);
  return t ? 'S:' + t : '';
}

// requests that change something must come from this site's own pages
export function sameOrigin(req) {
  const o = req.headers && req.headers.origin;
  if (!o) return true;
  try { return new URL(o).host === req.headers.host; } catch { return false; }
}

export function setSession(res, token) {
  res.setHeader('Set-Cookie', `${NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${MAX_AGE}`);
}
export function clearSession(res) {
  res.setHeader('Set-Cookie', `${NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
}
