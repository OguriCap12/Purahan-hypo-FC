// HYPO MATCH online lobbies. The browser sends its club and club code with every request; the database function
// lobby_act() checks the code again and owns every change of state. This function adds what needs the match engine:
// checking a lineup against the real squad, drawing fixtures, seeding matches, checking in-match changes and
// working out final results. It runs the same engine code as the page (api/_engine.js).
import crypto from 'node:crypto';
import { engine } from './_engine.js';
import { authOf, sameOrigin } from './_auth.js';

const MS_MIN = +process.env.LOBBY_MS_MIN || 2000;     // one match minute of play lasts 2 seconds, so moves can build up and managers can react; the clock stops for every cutscene
const CUT_PCT = +process.env.LOBBY_CUT_PCT || 100;    // cutscenes at their full length (tests shorten them)
const HT_MS = +process.env.LOBBY_HT_MS || 20000;      // half-time break: time for both managers to make changes
const DELAY_MS = +process.env.LOBBY_DELAY_MS || 8000; // countdown between START MATCH and kick-off, so every device is there for the start
const PREP1_S = +process.env.LOBBY_PREP1_S || 180;    // round 1 kicks off after three minutes at the latest, ready or not
const PREP_S = +process.env.LOBBY_PREP_S || 60;       // every later round one minute after the round before it
const ACTIONS = new Set(['hold', 'addai', 'beat', 'claim', 'reclaim', 'invite', 'create', 'join', 'state', 'leave', 'remove', 'settings', 'close', 'prepare', 'prep', 'ready', 'unready', 'start', 'change', 'chat', 'rematch', 'history']);
const str = (v, n = 60) => typeof v === 'string' && v.length > 0 && v.length <= n;
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// a lineup sent by a manager, checked against their club's real squad and rebuilt from scratch (nothing else is kept)
export function cleanSetup(E, club, d) {
  const t = E.TEAMS.find(x => x.id === club);
  if (!t) return { error: 'Unknown club' };
  const n = t.players.length, isP = v => Number.isInteger(v) && v >= 0 && v < n;
  if (!d || typeof d !== 'object') return { error: 'Not a valid lineup' };
  if (!Number.isInteger(d.f) || !E.F[d.f]) return { error: 'Pick a formation' };
  if (!Number.isInteger(d.t) || !E.T[d.t]) return { error: 'Pick a tactic' };
  if (!Array.isArray(d.xi) || d.xi.length !== 11 || !d.xi.every(isP) || new Set(d.xi).size !== 11)
    return { error: 'Your starting XI needs 11 different players' };
  const rest = [...Array(n).keys()].filter(i => !d.xi.includes(i));
  const bench = Array.isArray(d.bench) ? d.bench.filter(v => v !== null) : [];
  if (bench.length !== rest.length || !bench.every(isP) || !rest.every(i => bench.includes(i)))
    return { error: 'Every player who is not starting must be a substitute' };
  // the goal must be kept by a goalkeeper, and a goalkeeper cannot start outfield
  const isGK = i => t.players[i][2] === 'GK' || ((t.alt || {})[t.players[i][0]] || '').split(' ').includes('GK');
  const gi = E.F[d.f].slots.findIndex(x => x.p === 'GK');
  if (gi >= 0 && !isGK(d.xi[gi])) return { error: 'Put your goalkeeper in goal before pressing READY' };
  if (d.xi.some((pid, i) => i !== gi && isGK(pid))) return { error: 'A goalkeeper cannot start in an outfield position' };
  const s = { e: 2, t: d.t, f: d.f, xi: d.xi.slice(), bench: bench.slice() };   // e: the match engine's version these line-ups play with
  if (d.tx && typeof d.tx === 'object') { s.tx = E.txFix(d.tx); if (d.txc) s.txc = 1; }
  for (const k of ['cap', 'pk', 'fk', 'ck']) if (d[k] != null) { if (!isP(d[k])) return { error: 'Choose a player from your squad' }; s[k] = d[k]; }
  if (d.pi && typeof d.pi === 'object') {
    const pi = {};
    for (const [k, v] of Object.entries(d.pi)) {
      const i = +k;
      if (!isP(i) || !Array.isArray(v) || (v.length !== 3 && v.length !== 4) || !v.slice(0, 3).every(x => x === -1 || x === 0 || x === 1) || (v.length === 4 && !(Number.isInteger(v[3]) && v[3] >= 0 && v[3] <= 9))) return { error: 'Not a valid player instruction' };
      if (v.some(x => x)) pi[i] = v.slice();
    }
    if (Object.keys(pi).length) s.pi = pi;
  }
  return { setup: s };
}

// fixtures: one match for two clubs; a mini league (everyone plays everyone once, a bye each round when the number is odd);
// or a knockout (winners go through; with an odd number one club gets a bye)
export function drawFixtures(format, clubs) {
  const c = shuffle(clubs.slice());
  if (format === 'single') return [{ r: 1, a: c[0], b: c[1], st: 'pending' }];
  if (format === 'knockout') return pairRound(1, c);
  const list = c.length % 2 ? [...c, null] : c, n = list.length, out = [];
  let rot = list.slice(1);
  for (let r = 1; r < n; r++) {
    const ring = [list[0], ...rot];
    for (let i = 0; i < n / 2; i++) {
      let a = ring[i], b = ring[n - 1 - i];
      if ((r + i) % 2) [a, b] = [b, a];
      if (a === null || b === null) out.push({ r, a: a ?? b, b: null, st: 'bye' });
      else out.push({ r, a, b, st: 'pending' });
    }
    rot = [rot[rot.length - 1], ...rot.slice(0, -1)];
  }
  return out;
}
export function pairRound(r, clubs) {
  const out = [];
  for (let i = 0; i + 1 < clubs.length; i += 2) out.push({ r, a: clubs[i], b: clubs[i + 1], st: 'pending' });
  if (clubs.length % 2) out.push({ r, a: clubs[clubs.length - 1], b: null, st: 'bye' });
  return out;
}

const tlOf = (PA, PB, mt) => [[[0, PA.tx], ...(mt.tl[0] || [])], [[0, PB.tx], ...(mt.tl[1] || [])]];
export function runMatch(E, mt, subs = mt.subs, tl = mt.tl) {
  const A = E.TEAMS.find(t => t.id === mt.home), B = E.TEAMS.find(t => t.id === mt.away);
  const PA = E.profileOf(A, mt.home_setup), PB = E.profileOf(B, mt.away_setup);
  const r = E.playMatch(PA, PB, { seed: Number(mt.seed), tl: tlOf(PA, PB, { tl }), subs });
  return { PA, PB, r };
}
// the match clock, with its stops for cutscenes (the same schedule every device uses)
export const planOf = (E, mt, r) => E.cutPlan(r || runMatch(E, mt).r, { msMin: mt.ms_min, htMs: mt.ht_ms, pct: mt.cut_pct || 100 });
export const wallEnd = (E, mt) => mt.start_at + E.cutEnd(planOf(E, mt));
export function resultOf(E, mt, format) {
  const { r } = runMatch(E, mt);
  const res = { ga: r.ga, gb: r.gb, pa: null, pb: null, w: r.ga > r.gb ? mt.home : r.gb > r.ga ? mt.away : null };
  if (res.w === null && format === 'knockout') { const [pa, pb] = E.shootout(Number(mt.seed), r); /* takers and keepers on the pitch at full time */ res.pa = pa; res.pb = pb; res.w = pa > pb ? mt.home : mt.away; }
  return res;
}
// what comes after a finished round: the next knockout round from the winners (league rounds were drawn at the start)
export function nextRound(lobby) {
  const fx = lobby.fixtures, r = lobby.round;
  if (lobby.format !== 'knockout') return [];
  const win = fx.filter(f => f.r === r).map(f => f.st === 'bye' ? f.a : (f.st === 'done' || f.st === 'wo') ? f.w : null).filter(Boolean);
  return win.length > 1 ? pairRound(r + 1, win) : [];
}

// tell every device in the lobby that something changed (Supabase Realtime broadcast). It carries no data:
// devices then ask /api/lobby, which checks their club code. If it fails, the devices still poll every 2 seconds.
async function notify(id) {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SECRET_KEY;
  if (!id || !/^https:/.test(url || '')) return;
  try {
    await fetch(`${url}/realtime/v1/api/broadcast`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ topic: 'hypo-' + id, event: 'changed', payload: {} }] }), signal: AbortSignal.timeout(1500) });
  } catch { /* polling covers it */ }
}

async function rpc(p, fn = 'lobby_act') {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SECRET_KEY;
  const r = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ p }) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) { console.error('lobby rpc', p.action, r.status, j); throw new Error('db'); }
  return j;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  // GET /api/lobby?health=1: checks the match engine, the database function and the realtime channel (no secrets returned)
  if (req.method === 'GET' && req.query && req.query.health) {
    const h = { engine: false, db: false, realtime: null };
    try { const E = engine(), t = E.TEAMS.filter(x => x.players.length >= 11); const r = E.playMatch(E.profileOf(t[0], null), E.profileOf(t[1], null), { seed: 1 }); h.engine = t.length >= 2 && r.end >= 91; } catch (e) { h.engineError = String(e.message || e); }
    try { const j = await rpc({ club: 'purahan', code: 'HEALTH-CHECK', ip: 'health', action: 'state' }); h.db = j && j.ok === false && /not right/.test(j.error || ''); } catch { h.db = false; }
    try { const r = await fetch(`${process.env.SUPABASE_URL}/realtime/v1/api/broadcast`, { method: 'POST', headers: { apikey: process.env.SUPABASE_SECRET_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [{ topic: 'hypo-health', event: 'changed', payload: {} }] }), signal: AbortSignal.timeout(2000) }); h.realtime = r.status; } catch (e) { h.realtime = 'error'; }
    return res.status(200).json(h);
  }
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SECRET_KEY) return res.status(503).json({ ok: false, error: 'Online play is not configured' });
  let b = req.body; if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
  b = b || {};
  const { action, club } = b;
  if (!ACTIONS.has(action) || !str(club, 24) || !/^[a-z0-9-]{2,24}$/.test(club)) return res.status(400).json({ ok: false, error: 'Bad request' });
  if (!sameOrigin(req)) return res.status(403).json({ ok: false, error: 'Not allowed' });
  // who is asking: the HYPO account logged in on this device (cookie), or a club code from a page made before accounts
  const code = authOf(req, b.code);
  if (!code) return res.status(200).json({ ok: false, relogin: true, error: 'Log in on the Manager page first' });
  if (JSON.stringify(b).length > 30000) return res.status(413).json({ ok: false, error: 'Too large' });
  const ip = String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || '?').split(',')[0].trim().slice(0, 64);
  // sid: this browser tab, so only one device at a time is in charge of a club
  const base = { club, code, ip, ...(typeof b.sid === 'string' && /^[a-z0-9]{8,40}$/.test(b.sid) ? { sid: b.sid } : {}) };
  const send = async j => { if (j && j.ok && action !== 'state') await notify((j.lobby && j.lobby.id) || j.left); return res.status(200).json(j); };
  try {
    // "still here" signal from the page's background thread: only records that this club's manager is connected
    if (action === 'beat') return res.status(200).json(await rpc(base, 'lobby_beat'));
    const E = engine();
    if (action === 'state') {
      let s = await rpc({ ...base, action: 'state', lobby: str(b.lobby, 40) ? b.lobby : undefined });
      if (s.ok && s.lobby) s = await upkeep(E, base, s);
      return res.status(200).json({ ...s, engine: E.id });
    }
    // finished matches of this lobby (all rounds), for the league's player stats; only for a club in the lobby
    if (action === 'history') {
      const s = await rpc({ ...base, action: 'state', lobby: str(b.lobby, 40) ? b.lobby : undefined });
      if (!s.ok || !s.lobby) return res.status(200).json({ ok: false, error: s.error || 'Not in a lobby' });
      return res.status(200).json({ ok: true, lobby: s.lobby.id, matches: await rpc({ lobby: s.lobby.id }, 'lobby_history') });
    }
    if (action === 'hold' || action === 'create' || action === 'leave' || action === 'unready' || action === 'close' || action === 'rematch')
      return send(await rpc({ ...base, action, lobby: str(b.lobby, 40) ? b.lobby : undefined }));
    if (action === 'join') {
      if (!str(b.lobby_code, 12)) return send({ ok: false, error: 'Type the lobby code' });
      return send(await rpc({ ...base, action, lobby_code: b.lobby_code }));
    }
    if (action === 'claim' || action === 'reclaim') return send(await rpc({ ...base, action, match: str(b.match, 40) ? b.match : undefined }));
    if (action === 'addai') {
      // an AI-managed opponent: the club's lineup saved online (checked like any manager's), or its default lineup
      const target = String(b.target || ''), t = E.TEAMS.find(x => x.id === target);
      if (!t || t.players.length < 11) return send({ ok: false, error: 'Pick a club for the AI' });
      const setup = await savedSetup(E, target);
      if (!setup) return send({ ok: false, error: 'That club cannot play right now' });
      return send(await rpc({ ...base, action, target, data: setup }));
    }
    if (action === 'invite') return send(await rpc({ ...base, action, target: /^[a-z0-9-]{2,24}$/.test(String(b.target || '')) ? b.target : '' }));
    if (action === 'chat') {
      if (!str(b.text, 300)) return send({ ok: false, error: 'Messages are 1 to 300 characters' });
      return send(await rpc({ ...base, action, text: b.text }));
    }
    if (action === 'remove') return send(await rpc({ ...base, action, target: String(b.target || '') }));
    if (action === 'settings') return send(await rpc({ ...base, action, max: Number.isInteger(b.max) ? b.max : undefined, format: ['single', 'knockout', 'league'].includes(b.format) ? b.format : undefined }));
    if (action === 'prep' || action === 'ready') {
      const c = cleanSetup(E, club, b.data);
      if (c.error) return send({ ok: false, error: c.error });
      return send(await rpc({ ...base, action, data: c.setup }));
    }
    if (action === 'prepare') {
      const s = await rpc({ ...base, action: 'state' });
      if (!s.ok) return send(s);
      if (!s.lobby) return send({ ok: false, error: 'You are not in a lobby' });
      return send(await prepare(E, base, s));
    }
    if (action === 'start') {
      const s = await rpc({ ...base, action: 'state' });
      if (!s.ok) return send(s);
      if (!s.lobby) return send({ ok: false, error: 'You are not in a lobby' });
      return send(await start(E, base, s, Number.isInteger(b.round) ? b.round : s.lobby.round));
    }
    if (action === 'change') {
      const s = await rpc({ ...base, action: 'state' });
      if (!s.ok) return send(s);
      if (!s.lobby) return send({ ok: false, error: 'You are not in a lobby' });
      const mt = s.matches.find(m => m.id === b.match);
      if (!mt || mt.status !== 'LIVE') return send({ ok: false, error: 'That match is over' });
      const side = mt.home === club ? 0 : mt.away === club ? 1 : -1;
      if (side < 0) return send({ ok: false, error: 'You can only change your own club' });
      const P = planOf(E, mt), at = E.cutAt(P, Math.max(0, s.now - mt.start_at)), cur = at.now / mt.ms_min;
      if (s.now - mt.start_at >= E.cutEnd(P)) return send({ ok: false, error: 'That match is over' });
      // a change starts a little after it is made, so every device hears about it before that minute is shown;
      // during the half-time break it starts with the second half
      const atHT = at.pi >= 0 && P[at.pi].items.some(x => x.type === 'break');
      const minute = Math.max(2, atHT ? 46 : Math.floor(cur) + 3);
      if (minute >= mt.end_min) return send({ ok: false, error: 'Too late for that change' });
      if (b.kind === 'tx') {
        if (!b.entry || typeof b.entry !== 'object') return send({ ok: false, error: 'Not a valid change' });
        const entry = E.txFix(b.entry);
        // a new formation: the same players in the same order move to its positions (slot 0 is the goal in every formation)
        if (b.f !== undefined) {
          if (!Number.isInteger(b.f) || !E.F[b.f] || E.F[b.f].slots[0].p !== 'GK') return send({ ok: false, error: 'Not a valid formation' });
          entry.f = b.f;
        }
        // new individual instructions for players of this club: [role, shooting, tackling, instruction]
        if (b.pi !== undefined) {
          const t = E.TEAMS.find(x => x.id === club), n = t ? t.players.length : 0, pi = {};
          if (!b.pi || typeof b.pi !== 'object' || Array.isArray(b.pi) || Object.keys(b.pi).length > 11) return send({ ok: false, error: 'Not valid player instructions' });
          for (const [k, v] of Object.entries(b.pi)) {
            const pid = Number(k);
            if (!Number.isInteger(pid) || pid < 0 || pid >= n || !Array.isArray(v) || v.length !== 4 || !v.every(x => Number.isInteger(x))) return send({ ok: false, error: 'Not valid player instructions' });
            if (v.slice(0, 3).some(x => x < -1 || x > 1) || v[3] < 0 || v[3] > 9) return send({ ok: false, error: 'Not valid player instructions' });
            pi[pid] = v;
          }
          entry.pi = pi;
        }
        // two outfield players change places: pairs of positions (0 is the goal)
        if (b.sw !== undefined) {
          const ok = v => Array.isArray(v) && v.length === 2 && v.every(x => Number.isInteger(x) && x > 0 && x < 11) && v[0] !== v[1];
          if (!Array.isArray(b.sw) || !b.sw.length || b.sw.length > 6 || !b.sw.every(ok)) return send({ ok: false, error: 'Not a valid change of positions' });
          entry.sw = b.sw;
        }
        return send(await rpc({ ...base, action, match: mt.id, kind: 'tx', entry, minute }));
      }
      if (b.kind === 'sub') {
        const e = b.entry;
        if (!Array.isArray(e) || e.length !== 2 || !e.every(Number.isInteger)) return send({ ok: false, error: 'Not a valid substitution' });
        // allowed only if the engine really makes this substitution (player still on, sub still on the bench, subs left)
        const subs = JSON.parse(JSON.stringify(mt.subs)); subs[side].push([minute, e[0], e[1]]);
        const count = r => r.ev.filter(x => x.k === 'sub' && x.side === side && x.m === minute && x.pi === e[0] && x.sub && x.sub.pid === e[1]).length;
        if (count(runMatch(E, mt, subs).r) !== count(runMatch(E, mt).r) + 1)
          return send({ ok: false, error: 'That substitution is not possible (player off, already used, or no subs left)' });
        return send(await rpc({ ...base, action, match: mt.id, kind: 'sub', entry: e, minute }));
      }
      return send({ ok: false, error: 'Not a valid change' });
    }
    return send({ ok: false, error: 'Unknown action' });
  } catch (e) {
    console.error('lobby api', action, e);
    return res.status(502).json({ ok: false, error: 'The server could not be reached. Try again' });
  }
}

// a club's lineup saved online, checked like any manager's; without a usable one the club's default lineup
async function savedSetup(E, club) {
  const t = E.TEAMS.find(x => x.id === club);
  if (!t || t.players.length < 11) return null;
  let saved = null;
  try { const r = await fetch(`${process.env.SUPABASE_URL}/rest/v1/club_setups?select=club_id,data&club_id=eq.${club}`, { headers: { apikey: process.env.SUPABASE_SECRET_KEY } });
    const rows = await r.json(); const row = Array.isArray(rows) && rows.find(x => x.club_id === club); saved = row && row.data; } catch { saved = null; }
  let c = saved ? cleanSetup(E, club, saved) : { error: 'none' };
  if (c.error) { const n = t.players.length, f = t.fm || 0; c = cleanSetup(E, club, { f, t: 0, xi: E.fitXI(t.players.map(p => p[2]), 11, f), bench: [...Array(n - 11).keys()].map(i => i + 11) }); }
  return c.error ? null : c.setup;
}

// The preparation and the kick-off, for a manager who presses the button and for the countdown alike. Who may do it, and
// whether it is time, is decided by the database alone (lobby_act): this only adds what needs the match engine.
async function prepare(E, base, s) {
  const L = s.lobby;
  if (L.status !== 'OPEN') return s;
  const clubs = s.members.filter(m => m.active && !m.watch).map(m => m.club);
  if (clubs.length < 2) return { ok: false, error: 'You need at least one more club to play' };
  return rpc({ ...base, action: 'prepare', clubs, prep_s: PREP1_S, fixtures: drawFixtures(L.format === 'single' && clubs.length > 2 ? 'league' : L.format, clubs) });
}
async function start(E, base, s, round) {
  const L = s.lobby;
  if (!['PREPARING', 'READY_CHECK'].includes(L.status) || round !== L.round) return s;   // somebody was quicker
  const due = L.fixtures.filter(f => f.r === L.round && f.st === 'pending');
  const matches = due.map(f => {
    const seed = crypto.randomInt(0, 2 ** 32);
    return { a: f.a, b: f.b, seed, end_min: 91 + Math.floor(E.mulberry32(seed)() * 5) };   // the engine's first draw is the added time
  });
  // a manager who never opened the tactical room has no lineup in this lobby yet: their club's own saved one plays
  const fill = {};
  for (const c of due.flatMap(f => [f.a, f.b])) if (!(s.members.find(m => m.club === c) || {}).prepared) fill[c] = await savedSetup(E, c);
  return rpc({ ...base, action: 'start', round, matches, fill, ms_min: MS_MIN, ht_ms: HT_MS, delay_ms: DELAY_MS, cut_pct: CUT_PCT });
}

// results once the final whistle has gone, then the next round (or the end); and whatever a countdown that has run out starts
async function upkeep(E, base, s) {
  const L = s.lobby;
  const due = s.matches.filter(m => m.status === 'LIVE' && s.now >= wallEnd(E, m));
  if (due.length) { s = await rpc({ ...base, action: 'finish', lobby: L.id, results: due.map(m => ({ match: m.id, result: resultOf(E, m, L.format) })) }); await notify(L.id); }
  const l2 = s.lobby;
  if (l2 && ['PREPARING', 'READY_CHECK', 'STARTING', 'IN_MATCH'].includes(l2.status) && l2.round > 0
      && !l2.fixtures.some(f => f.r === l2.round && (f.st === 'pending' || f.st === 'live')))
    { s = await rpc({ ...base, action: 'advance', lobby: l2.id, round: l2.round, prep_s: PREP_S, next: nextRound(l2) }); await notify(l2.id); }
  if (s.ok && s.lobby && s.flow && s.flow.at && s.now >= s.flow.at && ['OPEN', 'PREPARING', 'READY_CHECK'].includes(s.lobby.status)) {
    const j = await (s.lobby.status === 'OPEN' ? prepare(E, base, s) : start(E, base, s, s.lobby.round));
    if (j.ok && j.lobby) { s = j; await notify(s.lobby.id); } else console.error('lobby countdown', j.error);
  }
  if (s.ok && s.lobby && s.lobby.status === 'IN_MATCH') s = await aiUpkeep(E, base, s);
  return s;
}

// A manager who has been gone for 30 seconds (or who left) hands the club to the AI. The database checks the 30 seconds
// itself. The AI then makes a few sensible decisions at fixed points (half time, 60', 70', 80'), recorded in the match
// timeline exactly like a manager's own changes, so every device and the server's result see the same match.
export const AIKEYS = [['m20', 20], ['ht', 45], ['m60', 60], ['m70', 70], ['m80', 80]];
export async function aiUpkeep(E, base, s) {
  for (const mt of s.matches) {
    if (mt.status !== 'LIVE') continue;
    const P = planOf(E, mt), w = s.now - mt.start_at;
    if (w < 0 || w >= E.cutEnd(P)) continue;
    const at = E.cutAt(P, w), cur = at.now / mt.ms_min, atHT = at.pi >= 0 && P[at.pi].items.some(x => x.type === 'break');
    const ctrl = mt.ctrl || [null, null];
    for (const side of [0, 1]) {
      const club = side ? mt.away : mt.home;
      if (!ctrl[side]) {
        const m = s.members.find(x => x.club === club);
        if (!m || !m.active || m.seen >= 30) { const j = await rpc({ ...base, action: 'aitake', match: mt.id, side }); if (j.ok && j.lobby) { s = j; await notify(s.lobby.id); } }
        continue;
      }
      const done = ctrl[side].done || [];
      const key = (AIKEYS.find(([k, m]) => !done.includes(k) && (k === 'ht' ? atHT || cur >= 46 : cur >= m && !atHT)) || [])[0];
      if (!key) continue;
      const minute = Math.max(2, atHT ? 46 : Math.floor(cur) + 3);
      if (minute >= mt.end_min) continue;
      const dec = aiDecide(E, mt, side, key, cur, minute) || { kind: 'none' };
      const j = await rpc({ ...base, action: 'aichange', match: mt.id, side, key, minute, kind: dec.kind, entry: dec.entry });
      if (j.ok && j.lobby) { s = j; await notify(s.lobby.id); }
    }
  }
  return s;
}
// The AI weighs its choices with the match engine's own rates, against the way the other manager plays right now:
// behind it looks for chances of its own, in front late on for few against it. Returns {tx, xi} => how good that is.
export function aiWeigh(E, mt, r, PA, PB, side, diff, minute) {
  const V = PA.ev >= 2 && PB.ev >= 2 ? 2 : 1, P = [PA, PB], now = k => { const x = (mt.tl[k] || []).filter(c => c[0] <= minute).pop(); return E.txFix(x ? x[1] : P[k].tx); };
  const o = 1 - side, m = Math.min(90, minute + 8), foe = E.teamM(E.stateAt(PA === P[o] ? PA : PB, r, o, minute).xi, m), theirs = now(o), late = minute > 58, wa = diff < 0 ? 1.25 : diff > 0 && late ? .6 : 1, wd = diff < 0 ? late ? .45 : .8 : diff > 0 && late ? 1.3 : 1;
  const mine = now(side), S = E.stateAt(P[side], r, side, minute);
  return { mine, S, worth: ({ tx = mine, xi = S.xi }) => { const M = E.teamM(xi, m), p = E.possOf(M, foe, tx, theirs); return wa * E.rateOf(M, foe, tx, theirs, m, p, V) - wd * E.rateOf(foe, M, theirs, tx, m, 1 - p, V); } };
}
// what the AI does: answer the other side's plan with the score in mind, or, when its own plan still fits,
// use its substitutions on the weakest player still on the pitch (only if the engine can really make that change)
export function aiDecide(E, mt, side, key, cur, minute) {
  const { r, PA, PB } = runMatch(E, mt), g = [0, 0];
  for (const e of r.ev) if (e.g && e.m <= cur) g[e.side]++;
  const { mine, S, worth } = aiWeigh(E, mt, r, PA, PB, side, g[side] - g[1 - side], minute), w0 = worth({});
  const plan = Object.values(E.TXP).map(t => E.txFix(t)).map(tx => ({ tx, w: worth({ tx }) })).sort((a, b) => b.w - a.w)[0];
  if (plan.w > w0 + .012 && JSON.stringify(plan.tx) !== JSON.stringify(mine)) return { kind: 'tx', entry: plan.tx };
  if (key === 'm20' || key === 'ht' || S.subs >= 3 || (mt.subs[side] || []).length >= 3) return null;
  const cands = [];
  S.xi.forEach((p, i) => {
    if (p.off || p.role === 'GK' || p.name === 'Empty') return;
    for (const b of S.bench) if (!b.gk) { const xi = S.xi.slice(); xi[i] = { ...b.mk(p.pos), since: minute }; cands.push([worth({ xi }), i, b.pid]); }
  });
  cands.sort((a, b) => b[0] - a[0]);
  const count = rr => rr.ev.filter(x => x.k === 'sub' && x.side === side && x.m === minute).length, base0 = count(r);
  for (const [w, i, pid] of cands.slice(0, 8)) {
    if (w < w0 + .0005) break;   // fresh legs must be worth more than what the tired man still gives
    const subs = JSON.parse(JSON.stringify(mt.subs)); subs[side].push([minute, i, pid]);
    if (count(runMatch(E, mt, subs).r) === base0 + 1) return { kind: 'sub', entry: [i, pid] };
  }
  return null;
}
