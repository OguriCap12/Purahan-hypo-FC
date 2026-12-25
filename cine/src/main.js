// HYPO FC cutscene engine. The page gives it a canvas, the clubs' colours and a caption painter; it returns render(S,t).
import { Stage, TIER } from './stage.js';
import { loadLib, loadRest } from './anim.js';
import { loadSet } from './people.js';
import { image, ahead, lean } from './assets.js';
import { clearPaint } from './paint.js';
import { rng } from './math.js';
import { Show, Wardrobe, looks } from './show.js';
import { Live } from './live.js';
import { DIRECT } from './scenes.js';
import './scenes2.js';
import './scenes3.js';
export { DIRECT, Show, looks, Live };
export const fetchAhead = ahead;
export async function create({ canvas, tier = 'balanced', cfg, play, level, calm }) {
  lean.on = tier === 'low'; const stage = new Stage(canvas, tier), e = { stage, cfg, tier, tick: 0, play: play || (() => { }), level: level || (() => { }), calm: !!calm, shows: new Map(), cur: null, scale: 1 }; e.ward = new Wardrobe(e);
  stage.calm = !!calm; await Promise.all([loadLib(), loadSet('m'), loadSet('f'), stage.fx.ready]);
  e.colors = () => { const K = cfg.KIT; stage.u.home.value.set(K[0].s); stage.u.away.value.set(K[1].s); const n = [cfg.club(0), cfg.club(1)]; const key = K[0].s + K[1].s + n.join(); if (e.ck !== key) { e.ck = key; stage.screen({ a: String(n[0] || 'HOME'), b: String(n[1] || 'AWAY'), ca: K[0].s, cb: K[1].s }); stage.boardText(['HYPO FC', String(n[0] || 'HYPO').toUpperCase(), 'HYPO LEAGUE', String(n[1] || 'HYPO').toUpperCase()], K[0].s, K[1].s); stage.bannerText(String(n[0] || 'HYPO').toUpperCase(), String(n[1] || 'HYPO').toUpperCase(), K[0].s, K[1].s); } }; e.colors();
  const rest = () => e.rest || (e.rest = loadRest().catch(() => { e.rest = null; })); // the picture runs: now fetch what the cutscenes need
  // build a scene ahead of time; drawing starts as soon as its people are dressed
  e.open = S => { let q = e.shows.get(S); if (q) return q; const sh = new Show(e, S), f = DIRECT[S.type]; e.colors(); q = sh; e.shows.set(S, sh); sh.key = new Set([S.name, S.victim, S.taker, S.sub].filter(Boolean)); sh.boot = (async () => { if (S.type !== 'ceremony') await loadRest(); await f(sh, S); if (sh.closed) return; if (!sh.shots[0] || sh.shots[0].r1 == null) sh.lay(); sh.ready = true; })().catch(x => { sh.err = x; console.warn('scene ' + S.type, x); }); return q; };
  e.render = (S, t, ui, w, h) => { const sh = e.open(S); if (sh.err) throw sh.err; stage.size(w, h); stage.cam.near = .08; if (e.cur !== sh) { if (e.cur) { e.cur.close(); e.shows.delete(e.cur.S); e.ward.trim(new Set(sh.A.concat(e.lv && e.lv.sh ? e.lv.sh.A : []).map(a => a.per))); } e.cur = sh; P.warm = 24; } if (!sh.ready) return false; rest(); if (e.lv) e.lv.hide(); if (e.auto !== false) beat(); for (const [k, v] of e.shows) if (v !== sh && v.A) for (const a of v.A) if (!sh.A.some(b => b.per === a.per)) a.per.group.visible = false; { const q = S.sc, in_ = S.res === 'goal' && sh.goalAt != null && sh.lastS > sh.goalAt ? 1 : 0; if (q) stage.screen({ ga: (q.ga | 0) + (in_ && !S.side ? 1 : 0), gb: (q.gb | 0) + (in_ && S.side ? 1 : 0), min: q.min | 0, msg: S.type === 'celebrate' && t < 4.6 || in_ ? 'GOAL!' : S.type === 'trophy' ? 'CHAMPIONS' : '' }); } sh.frame(t, ui); return true; };
  // ordinary play between the scenes: the same people, one long television picture
  // every match has its own evening: about one in three is wet. The match seed decides, so everybody who watches sees the same sky
  e.evening = seed => { const w = cfg.weather ? cfg.weather() : 'auto', r = rng((seed ^ 0x3ad5f1) >>> 0), q = r(), k = w === 'dry' ? 0 : w === 'rain' ? .75 : q < .34 ? .35 + .6 * r() : 0; stage.wear.reset(); if (k !== (stage.wetK || 0)) stage.weather(k); return k; };
  e.openLive = (L, o) => { if (e.lv) e.lv.close(); const v = e.lv = new Live(e); e.evening(L && L.r && L.r.seed || 1); e.colors(); v.L = L; v.boot = v.open(L, o || {}).catch(x => { v.err = x; console.warn('live view', x); }); return v; };
  e.weather = k => stage.weather(k);
  e.closeLive = () => { if (e.lv) { e.lv.close(); e.lv = null; } };
  e.live = (L, now, ui, w, h) => { const v = e.lv; if (!v || v.L !== L && !v.ready) return false; if (v.err) throw v.err; if (!v.ready || !stage.fx.u.tA.value && !stage.fx.off) return false; rest(); stage.size(w, h); if (e.cur) e.stop(); if (e.auto !== false) beat(); for (const s of e.shows.values()) if (s.A) for (const a of s.A) a.per.group.visible = false; { const g = L.mp && L.mpGoals || [L.ga, L.gb], m = Math.max(0, Math.floor((L.now - (L.lag || 0)) / (L.msMin || 1000))), Q = stage.scQ || {}; if (g[0] !== Q.ga || g[1] !== Q.gb || Q.msg || Math.abs(m - (Q.min || 0)) >= 5) stage.screen({ ga: g[0] | 0, gb: g[1] | 0, min: m, msg: '' }); } v.frame(L, now, ui); return true; };
  // keep it fluid: when frames take too long, draw fewer pixels first, then leave out finishing touches; try again later
  const LV = [{ k: 1, d: 1, s: 0, b: 1, n: 1, c: 1 }, { k: .84, d: 1, s: 0, b: 1, n: 1, c: 1 }, { k: .74, d: 1, s: 1, b: 1, n: .8, c: .8 }, { k: .64, d: 0, s: 1, b: 1, n: .6, c: .65 }, { k: .54, d: 0, s: 1, b: 0, n: .45, c: .5 }], P = { jam: 0, ema: 0, slow: 0, ok: 0, warm: 24, last: 0, down: -1e9, up: 0 };
  e.setPace = n => { const l = LV[e.pace = Math.max(0, Math.min(LV.length - 1, n | 0))]; stage.sharp(l.k); e.dof = !!l.d; stage.halfSh = !!l.s; if (stage.bl) stage.bl.visible = !!l.b; stage.near = Math.max(2, Math.round(stage.Q.near * l.n)); if (stage.beams) stage.beams.visible = l.c > .7; P.slow = P.ok = 0; P.ema = 0; P.warm = 10; if (e.onPace) e.onPace(e.pace); };
  const beat = () => { const now = performance.now(), dt = (now - P.last) / 1000; P.last = now; if (dt <= 0 || dt > .25) { if (dt > .25 && dt < 2.5 && P.warm <= 6 && ++P.jam > 5 && e.pace < LV.length - 1) { P.jam = 0; P.down = now; e.setPace(e.pace + 1); } P.warm = Math.max(P.warm, 6); return; } P.jam = 0; if (P.warm > 0) { P.warm--; return; } P.ema = P.ema ? P.ema * .92 + dt * .08 : dt; e.fps = Math.round(1 / P.ema); if (P.ema > .0232) { P.slow++; P.ok = 0; } else { P.slow = Math.max(0, P.slow - 1); if (P.ema < .0182) P.ok++; } if (P.slow > 22 && e.pace < LV.length - 1) { P.down = now; e.setPace(e.pace + 1); } else if (P.ok > 300 && e.pace > 0 && P.up < 3 && now - P.down > 12000) { P.up++; e.setPace(e.pace - 1); } };
  e.pace = 0; e.dof = true;
  e.stop = () => { if (e.cur) { e.cur.close(); e.shows.delete(e.cur.S); e.cur = null; } };
  // dress the players of a match one by one while nothing else is happening, then compile the surfaces
  e.warm = async (list, nos) => { const s = new Show(e, { type: 'warm', name: '', side: 0, dur: 1000, teams: cfg.teams ? cfg.teams() : [], nos }); for (const d of list) { if (e.dead) return; try { const sp = s.spec(d); if (sp.outfit === 'kit' && !sp.plain) sp.num = s.num(d.name, d.side || 0); if (sp.outfit === 'gk') sp.num = 1; await e.ward.get(sp, true); await e.ward.get(sp, false); } catch (x) { } await new Promise(r => setTimeout(r, 24)); } };
  e.compile = async () => { const s = new Show(e, { type: 'warm', name: 'a', side: 0, dur: 1000 }); const A = await s.cast([{ name: 'warm-a', male: true, skin: '#dfb491', side: 0, hero: 1, both: 1 }, { name: 'warm-b', male: false, skin: '#e8c3a0', side: 1, role: 'gk', hero: 1, both: 1 }, { name: 'warm-c', male: true, skin: '#c98b62', role: 'mgr', side: 0, hero: 1, both: 1 }, { name: 'warm-d', male: true, skin: '#c98b62', role: 'med', side: 0, hero: 1, both: 1 }]); A.forEach((a, i) => { a.tr.idle('idle', -1, 52 + i * .6, 34, 0, 0); a.per.group.visible = true; a.update(0); if (a.per.far) a.per.far.visible = true; }); stage.cam.position.set(52.5, 1.5, 38); stage.cam.lookAt(52.5, 1.2, 34); stage.aim(52.5, 34, 4); stage.size(64, 40); if (stage.R.compileAsync) await stage.R.compileAsync(stage.sc, stage.cam); if (e.dead) return null; stage.render({ focus: 4, blur: .5 }); const r = stage.probe(); s.close(); return r; };
  e.dispose = () => { e.dead = true; e.stop(); e.closeLive(); e.ward.clear(); clearPaint(); stage.dispose(); };
  return e;
}
