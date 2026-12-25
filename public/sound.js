// HYPO FC sound: a stadium that reacts, hits you can feel, and two commentators who follow the match.
// Recordings and voices come in two packed files; every clip is decoded only when it is first needed.
const store = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v } catch (e) { return d } };
const put = (k, v) => { try { localStorage.setItem(k, v) } catch (e) {} };
const rnd = Math.random, cl = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const spoken = n => String(n || '').replace(/\s*\(.*?\)/g, '').replace(/\s+[A-Z]\.$/, '').trim();

class Pack {
  constructor(url, keep) { this.url = url; this.keep = keep; this.ix = null; this.buf = new Map(); this.p = null; }
  load() {
    return this.p || (this.p = fetch(this.url + new URL(import.meta.url).search, { priority: 'low' }).then(r => { if (!r.ok) throw new Error('sound ' + r.status); return r.arrayBuffer() }).then(b => {
      const v = new DataView(b); if (v.getUint32(0) !== 0x48595031) throw new Error('sound file'); const n = v.getUint32(4); this.ix = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 8, n))); this.b = b; this.o = 8 + n; return this;
    }).catch(e => { this.p = null; throw e }));
  }
  has(id) { return !!(this.ix && this.ix[id]) }
  // a clip as sound data; the oldest ones are forgotten again when there is a limit
  get(ctx, id) {
    const h = this.buf.get(id); if (h) { this.buf.delete(id); this.buf.set(id, h); return h } const e = this.ix && this.ix[id]; if (!e) return Promise.reject(new Error('no ' + id));
    const p = new Promise((ok, no) => { const q = ctx.decodeAudioData(this.b.slice(this.o + e[0], this.o + e[0] + e[1]), ok, no); if (q && q.catch) q.catch(no) }); this.buf.set(id, p); p.catch(() => this.buf.delete(id)); if (this.keep) while (this.buf.size > this.keep) this.buf.delete(this.buf.keys().next().value); return p;
  }
}

export function create(ctx, base = 'audio/') {
  const now = () => ctx.currentTime, g = (v, to) => { const n = ctx.createGain(); n.gain.value = v; n.connect(to); return n }, comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = .004; comp.release.value = .22; comp.connect(ctx.destination);
  const out = g(.9, comp), bus = { crowd: g(1, out), fx: g(1, out), voice: g(1, out) }, fx = new Pack(base + 'sfx.bin'), vo = new Pack(base + 'voice.bin', 28), vol = k => cl(parseFloat(store('snd-' + k, k === 'voice' ? '1' : '.85'))), S = { fx, vo, bus, ctx };
  const slide = (p, v, t = .12) => { p.cancelScheduledValues(now()); p.setTargetAtTime(v, now(), t) }; let duck = 1;
  S.volume = (k, v) => { if (v != null) { put('snd-' + k, String(v)); mix() } return vol(k) }; const mix = () => { slide(bus.crowd.gain, vol('crowd') * duck); slide(bus.fx.gain, vol('fx') * (duck < 1 ? .82 : 1)); slide(bus.voice.gain, vol('voice') * 1.25) }; mix();
  S.ready = () => !!fx.ix; S.load = () => fx.load().then(() => { for (const k of ['kick0', 'whistle', 'cheer0', 'rise']) fx.get(ctx, k).catch(() => 0) }); S.loadVoice = () => vo.load();
  // ---- one-shots. info.left: seconds until the picture's own hit, so a build-up always ends exactly on it
  const N = { cheer: 3, ooh: 2, boo: 2, clap: 2, firework: 3, kick: 3, thud: 2, net: 2, boom: 2, blast: 2 }, last = {}, GAIN = { kick: .8, thud: .75, glint: .7, ignite: .8, whistle: .7, longwhistle: .7, heart: 1, firework: .7, cheer: .95, clap: .8, ooh: .9, boo: .8 }, CROWD = /^(cheer|ooh|boo|clap)/;
  const vary = k => { const n = N[k]; if (!n) return k; let i = Math.floor(rnd() * n); if (i === last[k]) i = (i + 1) % n; last[k] = i; return k + i };
  S.play = (k, info = {}) => { if (!fx.ix) return false; const id = vary(k); if (!fx.has(id)) return false; const t0 = now(); fx.get(ctx, id).then(b => { const late = now() - t0; if (late > .25 && !CROWD.test(k)) return; const s = ctx.createBufferSource(), v = ctx.createGain(); s.buffer = b; let r = CROWD.test(k) ? .97 + rnd() * .06 : .96 + rnd() * .08; if (k === 'rise' && info.left > .3) r = cl(b.duration / Math.max(.3, info.left - late), .7, 1.6); if (k === 'whistle' || k === 'longwhistle') r = 1; s.playbackRate.value = r; v.gain.value = (GAIN[k] || 1) * (info.gain || 1); s.connect(v); v.connect(CROWD.test(k) ? bus.crowd : bus.fx); s.start(); }).catch(() => 0); return true };
  // ---- the stands: a calm bed and a hot one, mixed by how exciting the picture is
  let bed = null, lv = .2, lvT = -9;
  S.crowd = (on, base0 = .55) => { if (on) { if (bed) { bed.base = base0; S.level(lv, 1); return } const B = bed = { base: base0, g: [g(0, bus.crowd), g(0, bus.crowd)], s: [] }; fx.load().then(() => Promise.all(['bed0', 'bed1'].map(k => fx.get(ctx, k)))).then(L => { if (bed !== B) return; L.forEach((b, i) => { const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; s.loopStart = .15; s.loopEnd = b.duration - .25; s.loopEnd = .15 + [16, 14][i]; s.connect(B.g[i]); s.start(0, rnd() * 8); B.s.push(s) }); S.level(lv, 1) }).catch(() => 0) } else if (bed) { const B = bed; bed = null; for (const x of B.g) slide(x.gain, 0, .25); setTimeout(() => { for (const s of B.s) try { s.stop() } catch (e) {} for (const x of B.g) x.disconnect() }, 1200) } };
  S.level = (x, f) => { lv = x; if (!bed || (!f && now() - lvT < .12)) return; lvT = now(); const h = cl((x - .3) / .6); slide(bed.g[0].gain, bed.base * (.55 + .45 * cl(x * 1.6)) * (1 - .35 * h), .35); slide(bed.g[1].gain, bed.base * 1.15 * h * h, .30) };
  // ---- voices: a queue of one. A more important sentence may cut in, a less important one waits a moment or is dropped
  let cur = null; const hist = [];
  const pick = k => { const A = []; for (let i = 0; vo.has(k + '.' + i); i++) A.push(k + '.' + i); if (!A.length) return null; const F = A.filter(a => !hist.includes(a)), L = F.length ? F : A, r = L[Math.floor(rnd() * L.length)]; hist.push(r); if (hist.length > 46) hist.shift(); return r };
  S.voiceOn = () => store('cine-voice', 'on') !== 'off'; S.setVoice = v => { put('cine-voice', v ? 'on' : 'off'); if (!v) S.hush() };
  S.hush = (t = .08) => { if (!cur) return; const c = cur; cur = null; clearTimeout(c.end); try { c.g.gain.setTargetAtTime(0, now(), t / 2); for (const s of c.s) s.stop(now() + t * 3) } catch (e) {} duck = 1; mix() };
  S.busy = () => !!cur && now() < cur.until; S.left = () => cur ? Math.max(0, cur.until - now()) : 0;
  // parts: groups ('goal'), exact clips ('=score21') or names ('n3:Haaland'); missing ones are simply left out
  const find = p => p[0] === '=' ? (vo.has(p.slice(1) + '.0') ? p.slice(1) + '.0' : vo.has(p.slice(1)) ? p.slice(1) : null) : /^n[03]:/.test(p) ? (q => vo.has(q) ? q : vo.has(q.replace('n3.', 'n0.')) ? q.replace('n3.', 'n0.') : null)(p.slice(0, 2) + '.' + spoken(p.slice(3))) : pick(p);
  S.say = (parts, o = {}) => {
    if (!vo.ix || !S.voiceOn() || ctx.state !== 'running') return false; const pr = o.pr || 1; if (S.busy()) { if (pr <= cur.pr) { if (o.wait && S.left() < o.wait) { const c = cur; setTimeout(() => { if (cur === c || !S.busy()) S.say(parts, { ...o, wait: 0, late: 1 }) }, S.left() * 1000 + 90); return true } return false } S.hush() }
    const ids = [].concat(parts).map(find).filter(Boolean); if (!ids.length) return false; const c = cur = { pr, s: [], g: g(o.gain || 1, bus.voice), until: now() + 1.2 }; const t0 = now();
    Promise.all(ids.map(i => vo.get(ctx, i))).then(B => { if (cur !== c || now() - t0 > 1) { if (cur === c) cur = null; return } let t = now() + .02; B.forEach((b, i) => { const s = ctx.createBufferSource(); s.buffer = b; s.connect(c.g); s.start(t); c.s.push(s); t += b.duration - .05 + (i < B.length - 1 ? (o.gap == null ? .04 : o.gap) : 0) }); c.until = t; duck = pr > 2 ? .72 : .58; mix(); c.end = setTimeout(() => { if (cur === c) { cur = null; duck = 1; mix() } }, (t - now()) * 1000 + 60) }).catch(() => { if (cur === c) cur = null }); return true;
  };
  return S;
}

// ================================================================ what is said, and when
// The picture decides the timing: the cutscene engine reports its own hits, so "Goal!" always falls on the ball in the net.
export function director(S) {
  let sc = null, done = {}, T = [], score = null, goals = {}, quiet = 0, half = 0; const D = {}, p = x => rnd() < x, later = (s, f) => { const q = sc; T.push(setTimeout(() => { if (sc === q) f() }, s * 1000)) }, clear = () => { T.forEach(clearTimeout); T = [] }, nm = (n, x) => (x ? 'n3:' : 'n0:') + n;
  const scoreClip = () => { if (!score) return null; const [a, b] = score, hi = Math.max(a, b), lo = Math.min(a, b); return hi > 6 || (hi === lo && hi > 4) ? null : `=score${hi}${lo}` };
  D.reset = () => { clear(); sc = null; goals = {}; score = [0, 0]; quiet = 0; half = 0 }; D.stop = () => { clear(); sc = null; S.hush(.2) };
  // a cutscene begins (t0 > 0 when somebody joins in the middle)
  D.scene = (c, t0 = 0) => {
    clear(); sc = c; done = {}; const at = (t, f) => { if (t >= t0 - .25) later(Math.max(0, t - t0), f) }, k = c.type; if (c.sc) score = [c.sc.ga, c.sc.gb];
    if (k === 'ceremony') { at(.5, () => S.say('welcome', { pr: 2 })); at(5.0, () => S.say('walkout', { pr: 2, wait: 2 })); at(9.6, () => S.say('welcome2', { pr: 1, wait: 2 })); at(13.7, () => S.say('lineup', { pr: 1, wait: 1 })); const C = (c.teams || []).map(t => (t.players || []).find(q => q.cap)); at(26.9, () => S.say(C[0] ? [nm(C[0].name, 1)] : 'captains', { pr: 2 })); at(28.5, () => S.say(C[1] ? [nm(C[1].name, 1)] : [], { pr: 2 })); at(29.9, () => S.say('captains', { pr: 2 })) }
    else if (k === 'shot') at(.15, () => S.say(p(.55) ? [nm(c.name), 'chance'] : ['chance'], { pr: 2 }));
    else if (k === 'pen') { at(.2, () => S.say('pen', { pr: 3 })); at(2.6, () => S.say([nm(c.name)], { pr: 2, wait: 1 })); at(3.4, () => S.say('penwait', { pr: 1, wait: 1 })) }
    else if (k === 'fk') at(.3, () => S.say(['fk', nm(c.name)], { pr: 2 })); else if (k === 'corner') at(.2, () => S.say('corner', { pr: 2 }));
    else if (k === 'brawl') { at(.3, () => S.say('brawl', { pr: 3 })); at(3.4, () => S.say('brawl2', { pr: 1, wait: 1 })) } else if (k === 'stretcher') at(.4, () => S.say(['=hurt.1'], { pr: 2 })); else if (k === 'knock') at(.4, () => S.say(['=hurt.0'], { pr: 2 }));
    else if (k === 'sub') { at(.4, () => S.say(['sub', nm(c.sub || '')], { pr: 1 })); at(3.4, () => p(.5) && S.say('sub2', { pr: 1, wait: .6 })) }
    else if (k === 'whistle') { at(c.ft ? .9 : 1.5, () => S.say([c.ft ? 'full' : 'half', scoreClip() || ''], { pr: 3, gap: .18 })); if (!c.ft) at(4.0, () => S.say('half2', { pr: 1, wait: .8 })) }
    else if (k === 'ftcel') { at(.6, () => S.say(c.win == null ? 'draw' : ['winner'], { pr: 2, wait: 1.5 })); if (c.win != null) at(5.6, () => S.say('sad', { pr: 1, wait: 1 })) }
    else if (k === 'drama') { const late = c.kind === 'late'; at(.5, () => S.say(late ? 'joy' : 'angry', { pr: 2, wait: 1 })); if (!late) at(4.8, () => S.say('smug', { pr: 1, wait: .7 })) }
    else if (k === 'celebrate') celebrate(c, at);
  };
  const celebrate = (c, at) => { const n = (goals[c.name] = (goals[c.name] || 0) + 1), [a, b] = score || [0, 0], me = c.side ? b : a, op = c.side ? a : b, min = (c.sc && c.sc.min) || 0, ctx = min >= 86 && me - op < 2 && me >= op ? 'late' : n === 3 ? 'hattrick' : me === op ? 'level' : me - op === 1 ? (op || p(.6) ? 'lead' : null) : me - op === 2 ? 'double' : me - op >= 4 ? 'rout' : me < op ? 'back' : n === 2 ? 'brace' : null;
    at(.15, () => S.say([nm(c.name, 1)], { pr: 4, wait: 2.2 })); at(1.9, () => S.say(c.taunt ? 'taunt' : ctx ? [ctx] : 'celeb', { pr: 3, wait: 1.6 })); at(4.5, () => { const s = scoreClip(); S.say(s && p(.7) ? [s] : c.taunt ? 'taunt2' : 'goal2', { pr: 2, wait: 1.2 }) }) };
  // the cutscene engine reports a sound at the very frame it belongs to
  const result = () => { if (done.r || !sc) return; done.r = 1; const c = sc, r = c.res; if (r === 'goal') { if (c.sc) { const q = [c.sc.ga, c.sc.gb]; score = q } S.say(c.type === 'pen' ? (p(.5) ? 'goalpen' : 'goal') : c.type === 'fk' ? (p(.7) ? 'goalfk' : 'goal') : c.type === 'corner' ? (p(.7) ? 'goalhead' : 'goal') : 'goal', { pr: 5 }) } else if (r === 'save') { S.say(['save'], { pr: 5 }); later(1.7, () => p(.5) ? S.say('save2', { pr: 1, wait: .8 }) : S.say([nm((c.gk && c.gk.n) || '')], { pr: 1, wait: .5 })) } else if (r === 'post') S.say('post', { pr: 5 }); else if (r === 'wall') S.say('blocked', { pr: 4 }); else if (r === 'clear') S.say('clear2', { pr: 4 }); else { S.say(c.type === 'pen' ? 'penmiss' : 'wide', { pr: 5 }); if (c.type !== 'pen') later(1.6, () => p(.4) && S.say('miss2', { pr: 1, wait: .6 })) } };
  D.cue = k => { if (!sc) return; const t = sc.type;
    if (/^(shot|pen|fk|corner)$/.test(t)) { if (t === 'corner') { if (k === 'kick' && !done.f) { done.f = 1; S.say('cross', { pr: 2 }) } else if (k === 'thud' && sc.res === 'clear') later(.05, result) } else if (k === 'kick' && !done.b) { done.b = 1; if (t !== 'pen') S.say('shoot', { pr: 3 }) } if (k === 'rise' && t === 'corner' && sc.res !== 'clear') S.say('header', { pr: 3 }); if (k === 'net' || k === 'clang' || k === 'ooh' || k === 'clap' && sc.res === 'save') result() }
    if (t === 'foul' && k === 'thud' && !done.b) { done.b = 1; S.say('foul', { pr: 3 }); later(2.6, () => p(.55) && S.say('foul2', { pr: 1, wait: 1 })) }
    if (t === 'card' && k === 'card' && !done.b) { done.b = 1; S.say([sc.red ? sc.two ? 'two' : 'red' : 'yellow', nm(sc.name)], { pr: 4, gap: .1 }); if (sc.red) later(2.9, () => S.say('red2', { pr: 1, wait: 1 })) }
    if (t === 'trophy' && k === 'cheer' && !done.b) { done.b = 1; S.say('trophy', { pr: 5 }); later(3.1, () => S.say('trophy2', { pr: 1, wait: 1 })) } if (t === 'knock' && k === 'clap') S.say('okay', { pr: 2 }); };
  // open play on the board: names as the ball moves, a word here and there
  D.ev = (kind, a) => { const t = performance.now(); if (S.busy() || t < quiet) return; const say = (x, o, q) => { if (S.say(x, o)) quiet = t + q * 1000 }; if (kind === 'pass') { if (p(.42) && a) say([nm(a)], { pr: 1 }, .7); else if (p(.16)) say('build', { pr: 1 }, 3.2) } else if (kind === 'drib') { if (p(.5)) say(p(.5) && a ? [nm(a), 'drive'] : ['drive'], { pr: 1 }, 2.6) } else if (kind === 'win') { if (p(.5)) say(p(.4) && a ? ['win', nm(a)] : ['win'], { pr: 1 }, 2.4) } else if (kind === 'clear') { if (p(.5)) say('clear', { pr: 1 }, 3) } else if (kind === 'shape') { if (p(.35)) say('shape', { pr: 1 }, 6) } else if (kind === 'wide') say('wide', { pr: 3 }, 2.5); else if (kind === 'blocked') say('blocked', { pr: 3 }, 2.2) };
  D.go = k => { if (k === 'kickoff') S.say('kickoff', { pr: 3, wait: 1.5 }); else if (k === 'second') { if (!half) { half = 1; S.say('second', { pr: 2, wait: 1.5 }) } } else if (k === 'restart') p(.5) && S.say('restart', { pr: 1 }) };
  // results without a cutscene (it was switched off, or could not be shown)
  D.plain = (res, name, g) => { if (g) score = g; if (res === 'goal') { S.say('goal', { pr: 5 }); setTimeout(() => S.say([nm(name, 1), scoreClip() || ''], { pr: 4, wait: 2 }), 1500) } else if (res === 'save') S.say('save', { pr: 4 }); else if (res === 'post') S.say('post', { pr: 4 }) };
  return D;
}
