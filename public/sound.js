// HYPO FC sound: a stadium that reacts, hits you can feel, and two commentators who follow the match.
// Recordings and voices are packed: a small first file for the walk-out and kick-off, the rest follows; every clip is decoded only when it is first needed.
const store = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v } catch (e) { return d } };
const put = (k, v) => { try { localStorage.setItem(k, v) } catch (e) {} };
const rnd = Math.random, cl = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const spoken = n => String(n || '').replace(/\s*\(.*?\)/g, '').replace(/\s+[A-Z]\.$/, '').trim();

const grab = url => fetch(url + new URL(import.meta.url).search, { priority: 'low' }).then(r => { if (!r.ok) throw new Error('sound ' + r.status); return r.arrayBuffer() });
const decode = (ctx, b) => new Promise((ok, no) => { const q = ctx.decodeAudioData(b, ok, no); if (q && q.catch) q.catch(no) });
class Pack {
  constructor(urls, keep) { this.urls = urls; this.keep = keep; this.ix = null; this.buf = new Map(); this.p = []; }
  load(i = 0) {
    if (!this.urls[i]) return Promise.resolve(this);
    return this.p[i] || (this.p[i] = grab(this.urls[i]).then(b => {
      const v = new DataView(b); if (v.getUint32(0, true) !== 0x48595031) throw new Error('sound file'); const n = v.getUint32(4, true), x = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 8, n))); for (const k in x) x[k] = [8 + n + x[k][0], x[k][1], b]; this.ix = Object.assign(this.ix || {}, x); return this;
    }).catch(e => { this.p[i] = null; throw e }));
  }
  has(id) { return !!(this.ix && this.ix[id]) }
  // a clip as sound data; the oldest ones are forgotten again when there is a limit
  get(ctx, id) {
    const h = this.buf.get(id); if (h) { this.buf.delete(id); this.buf.set(id, h); return h } const e = this.ix && this.ix[id]; if (!e) return Promise.reject(new Error('no ' + id));
    const p = decode(ctx, e[2].slice(e[0], e[0] + e[1])); this.buf.set(id, p); p.catch(() => this.buf.delete(id)); if (this.keep) while (this.buf.size > this.keep) this.buf.delete(this.buf.keys().next().value); return p;
  }
}

export function create(ctx, base = 'audio/') {
  const now = () => ctx.currentTime, g = (v, to) => { const n = ctx.createGain(); n.gain.value = v; n.connect(to); return n }, comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = .004; comp.release.value = .22; comp.connect(ctx.destination);
  const out = g(.9, comp), bus = { crowd: g(1, out), fx: g(1, out), voice: g(1, out) }, fx = new Pack([base + 'sfx.bin', base + 'sfx2.bin']), vo = new Pack([base + 'voice.bin', base + 'voice2.bin'], 28), vol = k => cl(parseFloat(store('snd-' + k, k === 'voice' ? '1' : '.85'))), S = { fx, bus, ctx };
  const slide = (p, v, t = .12) => { p.cancelScheduledValues(now()); p.setTargetAtTime(v, now(), t) }; let duck = 1;
  S.volume = (k, v) => { if (v != null) { put('snd-' + k, String(v)); mix() } return vol(k) }; const mix = () => { slide(bus.crowd.gain, vol('crowd') * duck); slide(bus.fx.gain, vol('fx') * (duck < 1 ? .82 : 1)); slide(bus.voice.gain, vol('voice') * 1.25) }; mix();
  S.ready = () => !!fx.ix; S.load = () => fx.load().then(() => { for (const k of ['kick0', 'whistle', 'cheer0', 'rise']) fx.get(ctx, k).catch(() => 0) }); S.loadVoice = () => vo.load();
  // everything that is not needed before kick-off
  S.rest = () => Promise.all([fx.load(1), S.voiceOn() ? vo.load(1) : 0]).catch(() => 0);
  // the same sound once more as a stream, for a clip that is being recorded
  S.tap = () => { const d = ctx.createMediaStreamDestination(); comp.connect(d); d.stream.untap = () => { try { comp.disconnect(d) } catch (e) { } }; return d.stream };
  // ---- the auctioneer: his own small file, words put together (name, 'from', number). A new call cuts the old one short
  const DK = new Pack([base + 'auc.bin']); let desk = [], dn = 0;
  S.desk = (parts, o = {}) => { const my = ++dn; for (const s of desk) try { s.stop() } catch (e) { } desk = []; if (!parts.length || ctx.state !== 'running') return; DK.load().then(() => Promise.all(parts.filter(k => DK.has(k)).map(k => DK.get(ctx, k)))).then(B => { if (my !== dn) return; let t = now() + (o.at || .02); for (const b of B) { const s = ctx.createBufferSource(); s.buffer = b; s.connect(bus.voice); s.start(t); t += b.duration + .02; desk.push(s) } }).catch(() => 0) };
  // ---- one-shots. info.left: seconds until the picture's own hit, so a build-up always ends exactly on it
  const N = { cheer: 3, ooh: 2, boo: 2, clap: 2, firework: 3, kick: 3, thud: 2, net: 2, swell: 2, groan: 2 }, last = {}, GAIN = { kick: .8, thud: .75, whistle: .7, longwhistle: .7, firework: .7, cheer: .95, clap: .8, ooh: .9, boo: .8, swell: .8, groan: .85, jeer: .6 }, CROWD = /^(cheer|ooh|boo|clap|swell|groan|jeer)/;
  const vary = k => { let n = N[k]; if (!n) return k; while (n > 1 && !fx.has(k + (n - 1))) n--; let i = Math.floor(rnd() * n); if (i === last[k]) i = (i + 1) % n; last[k] = i; return k + i };
  S.play = (k, info = {}) => { if (!fx.ix) return false; if (k === 'rise') { k = 'swell'; if (!fx.has('swell0')) return true } const id = vary(k); if (!fx.has(id)) return false; const t0 = now(); fx.get(ctx, id).then(b => { const late = now() - t0; if (late > .25 && !CROWD.test(k)) return; const s = ctx.createBufferSource(), v = ctx.createGain(); s.buffer = b; let r = CROWD.test(k) ? .97 + rnd() * .06 : .96 + rnd() * .08; if (k === 'whistle' || k === 'longwhistle') r = 1; const G = (GAIN[k] || 1) * (info.gain || 1), left = k === 'swell' ? cl((info.left || 2.5) - late, .4, b.duration) : 0; s.playbackRate.value = left ? 1 : r; v.gain.value = G; s.connect(v); v.connect(CROWD.test(k) ? bus.crowd : bus.fx); if (left) { v.gain.setValueAtTime(0, now()); v.gain.linearRampToValueAtTime(G, now() + .35); s.start(0, b.duration - left) } else s.start(); }).catch(() => 0); return true };
  // ---- the stands: a calm bed and a hot one, mixed by how exciting the picture is
  let bed = null, lv = .2, lvT = -9;
  S.crowd = (on, base0 = .55) => { if (on) { if (bed) { bed.base = base0; S.level(lv, 1); return } const B = bed = { base: base0, g: [g(0, bus.crowd), g(0, bus.crowd)], s: [] }; fx.load().then(() => Promise.all(['bed0', 'bed1'].map(k => fx.get(ctx, k)))).then(L => { if (bed !== B) return; L.forEach((b, i) => { const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; s.loopStart = .15; s.loopEnd = b.duration - .25; s.loopEnd = .15 + [16, 14][i]; s.connect(B.g[i]); s.start(0, rnd() * 8); B.s.push(s) }); S.level(lv, 1) }).catch(() => 0) } else if (bed) { const B = bed; bed = null; for (const x of B.g) slide(x.gain, 0, .25); setTimeout(() => { for (const s of B.s) try { s.stop() } catch (e) {} for (const x of B.g) x.disconnect() }, 1200) } };
  S.level = (x, f) => { lv = x; if (!bed || (!f && now() - lvT < .12)) return; lvT = now(); const h = cl((x - .3) / .6); slide(bed.g[0].gain, bed.base * (.55 + .45 * cl(x * 1.6)) * (1 - .35 * h), .35); slide(bed.g[1].gain, bed.base * 1.15 * h * h, .30) };
  // ---- songs: the fans of a club shout its name, clap and drum. One at a time, from their side of the ground, and quiet again when it matters
  const SONG = new Map(); let song = null;
  S.sing = (k, o = {}) => {
    if (song || !fx.ix || !k) return false; S.song = k; const me = song = { g: g(0, bus.crowd) }; if (!SONG.has(k)) { const p = k === 'drums' ? fx.get(ctx, 'drums') : grab(base + 'ch-' + k + '.mp3').then(b => decode(ctx, b)); SONG.set(k, p); p.catch(() => SONG.delete(k)) }
    SONG.get(k).then(b => { if (song !== me) return; const s = me.s = ctx.createBufferSource(), f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.far ? 1900 : 5200; s.buffer = b; s.connect(f); if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = o.pan || 0; f.connect(p); p.connect(me.g) } else f.connect(me.g); me.g.gain.setValueAtTime(0, now()); me.g.gain.linearRampToValueAtTime(o.gain || .4, now() + 1.2); s.onended = () => { if (song === me) song = null }; s.start() }).catch(() => { if (song === me) song = null }); return true;
  };
  S.singing = () => !!song; S.quiet = (t = .5) => { const m = song; if (!m) return; song = null; slide(m.g.gain, 0, t / 3); setTimeout(() => { try { m.s && m.s.stop() } catch (e) {} m.g.disconnect() }, t * 1000 + 300) };
  // ---- voices: a queue of one. A more important sentence may cut in, a less important one waits a moment or is dropped
  let cur = null; const hist = [];
  const pick = k => { const A = []; for (let i = 0; vo.has(k + '.' + i); i++) A.push(k + '.' + i); if (!A.length) return null; const F = A.filter(a => !hist.includes(a)), L = F.length ? F : A, r = L[Math.floor(rnd() * L.length)]; hist.push(r); if (hist.length > 46) hist.shift(); return r };
  S.voiceOn = () => store('cine-voice', 'on') !== 'off'; S.setVoice = v => { put('cine-voice', v); S.hush(); if (v !== 'off') vo.load().then(() => vo.load(1)).catch(() => 0) };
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
  D.reset = () => { M = null; clear(); sc = null; goals = {}; score = [0, 0]; quiet = 0; half = 0 }; D.stop = () => { clear(); sc = null; S.hush(.2) };
  // a cutscene begins (t0 > 0 when somebody joins in the middle)
  D.scene = (c, t0 = 0) => {
    clear(); sc = c; done = {}; const at = (t, f) => { if (t >= t0 - .25) later(Math.max(0, t - t0), f) }, k = c.type; if (c.sc) score = [c.sc.ga, c.sc.gb];
    if (k === 'ceremony') { if (M && M.final) at(8.0, () => S.say('final', { pr: 2, wait: 2 })); else if (p(.4)) at(17.5, () => S.say('rivals', { pr: 1, wait: 1 })); if (M && M.wet) at(21.5, () => S.say('rain', { pr: 1, wait: 1 })); at(.5, () => S.say('welcome', { pr: 2 })); at(5.0, () => S.say('walkout', { pr: 2, wait: 2 })); at(9.6, () => S.say('welcome2', { pr: 1, wait: 2 })); at(13.7, () => S.say('lineup', { pr: 1, wait: 1 })); const C = (c.teams || []).map(t => (t.players || []).find(q => q.cap)); at(26.9, () => S.say(C[0] ? [nm(C[0].name, 1)] : 'captains', { pr: 2 })); at(28.5, () => S.say(C[1] ? [nm(C[1].name, 1)] : [], { pr: 2 })); at(29.9, () => S.say('captains', { pr: 2 })) }
    else if (k === 'shot') at(.15, () => S.say(p(.55) ? [nm(c.name), 'chance'] : ['chance'], { pr: 2 }));
    else if (k === 'pen') { at(.2, () => S.say('pen', { pr: 3 })); at(2.6, () => S.say([nm(c.name)], { pr: 2, wait: 1 })); at(3.4, () => S.say('penwait', { pr: 1, wait: 1 })) }
    else if (k === 'fk') at(.3, () => S.say(['fk', nm(c.name)], { pr: 2 })); else if (k === 'corner') at(.2, () => S.say('corner', { pr: 2 }));
    else if (k === 'brawl') { at(.3, () => S.say('brawl', { pr: 3 })); at(3.4, () => S.say('brawl2', { pr: 1, wait: 1 })) } else if (k === 'stretcher') at(.4, () => S.say(['=hurt.1'], { pr: 2 })); else if (k === 'knock') at(.4, () => S.say(['=hurt.0'], { pr: 2 }));
    else if (k === 'sub') { at(.4, () => S.say(['=sub.0', nm(c.sub || '')], { pr: 1 })); at(3.4, () => p(.5) && S.say('sub2', { pr: 1, wait: .6 })) }
    else if (k === 'whistle') { at(c.ft ? .9 : 1.5, () => S.say([c.ft ? 'full' : 'half', scoreClip() || ''], { pr: 3, gap: .18 })); if (!c.ft) at(4.0, () => S.say('half2', { pr: 1, wait: .8 })) }
    else if (k === 'ftcel') { at(.6, () => S.say(c.win == null ? 'draw' : ['winner'], { pr: 2, wait: 1.5 })); if (c.win != null) at(5.6, () => S.say('sad', { pr: 1, wait: 1 })) }
    else if (k === 'drama') { const late = c.kind === 'late'; at(.5, () => S.say(late ? 'joy' : 'angry', { pr: 2, wait: 1 })); if (!late) at(4.8, () => S.say('smug', { pr: 1, wait: .7 })) }
    else if (k === 'celebrate') celebrate(c, at);
  };
  const celebrate = (c, at) => { const n = (goals[c.name] = (goals[c.name] || 0) + 1), [a, b] = score || [0, 0], me = c.side ? b : a, op = c.side ? a : b, min = (c.sc && c.sc.min) || 0, ctx = min >= 86 && me - op < 2 && me >= op ? 'late' : n === 3 ? 'hattrick' : me === op ? 'level' : me - op === 1 ? (op || p(.6) ? 'lead' : null) : me - op === 2 ? 'double' : me - op >= 4 ? 'rout' : me < op ? 'back' : n === 2 ? 'brace' : null;
    at(.15, () => S.say([nm(c.name, 1)], { pr: 4, wait: 2.2 })); at(1.9, () => S.say(c.taunt ? 'taunt' : ctx ? [ctx] : 'celeb', { pr: 3, wait: 1.6 })); at(4.5, () => { const s = scoreClip(); S.say(s && p(.7) ? [s] : c.taunt ? 'taunt2' : 'goal2', { pr: 2, wait: 1.2 }) }) };
  // the cutscene engine reports a sound at the very frame it belongs to
  const result = () => { if (done.r || !sc) return; done.r = 1; const c = sc, r = c.res; if (r === 'goal') { if (c.sc) { const q = [c.sc.ga, c.sc.gb]; score = q } scored(c.side); const v = { bike: 'bikegoal', header: 'goalhead', counter: 'goalbreak', through: 'goalthru', long: 'goalfar' }[c.ct]; S.say(c.type === 'pen' ? (p(.5) ? 'goalpen' : 'goal') : c.type === 'fk' ? (p(.7) ? 'goalfk' : 'goal') : c.type === 'corner' ? (p(.7) ? 'goalhead' : 'goal') : v && p(c.ct === 'bike' ? 1 : .55) ? v : 'goal', { pr: 5 }) } else if (r === 'save') { S.say(['save'], { pr: 5 }); later(1.7, () => p(.5) ? S.say('save2', { pr: 1, wait: .8 }) : S.say([nm((c.gk && c.gk.n) || '')], { pr: 1, wait: .5 })) } else if (r === 'post') S.say('post', { pr: 5 }); else if (r === 'wall') S.say('blocked', { pr: 4 }); else if (r === 'clear') S.say('clear2', { pr: 4 }); else { S.play('groan', { gain: c.side ? .7 : 1 }); S.say(c.type === 'pen' ? 'penmiss' : c.ct === 'header' ? 'headwide' : 'wide', { pr: 5 }); if (c.type !== 'pen') later(1.6, () => c.ct === 'bike' ? S.say('bikemiss', { pr: 1, wait: .8 }) : p(.4) && S.say('miss2', { pr: 1, wait: .6 })) } };
  D.cue = k => { if (!sc) return; const t = sc.type;
    if (/^(shot|pen|fk|corner)$/.test(t)) { if (t === 'corner') { if (k === 'kick' && !done.f) { done.f = 1; S.say('cross', { pr: 2 }) } else if (k === 'thud' && sc.res === 'clear') later(.05, result) } else if (k === 'kick' && !done.b) { done.b = 1; if (t !== 'pen') S.say(sc.ct === 'bike' ? 'bike' : sc.ct === 'header' ? 'header' : 'shoot', { pr: 3 }) } if (k === 'rise' && t === 'corner' && sc.res !== 'clear') S.say('header', { pr: 3 }); if (k === 'net' || k === 'clang' || k === 'ooh' || k === 'clap' && sc.res === 'save') result() }
    if (t === 'foul' && k === 'thud' && !done.b) { done.b = 1; if (p(sc.side ? .8 : .35)) S.play('jeer', { gain: sc.side ? 1 : .6 }); S.say('foul', { pr: 3 }); later(2.6, () => p(.55) && S.say('foul2', { pr: 1, wait: 1 })) }
    if (t === 'card' && k === 'card' && !done.b) { done.b = 1; S.say([sc.red ? sc.two ? 'two' : 'red' : 'yellow', nm(sc.name)], { pr: 4, gap: .1 }); if (sc.red) later(2.9, () => S.say('red2', { pr: 1, wait: 1 })) }
    if (t === 'trophy' && k === 'cheer' && !done.b) { done.b = 1; S.say('trophy', { pr: 5 }); later(3.1, () => S.say('trophy2', { pr: 1, wait: 1 })) } if (t === 'knock' && k === 'clap') S.say('okay', { pr: 2 }); };
  // open play on the board: names as the ball moves, a word here and there
  // ---- the evening as the stands live it: who plays, the clock, the score and what the benches do
  let M = null, next = 0, told = {}, joy = -1; const T0 = () => S.ctx.currentTime, scored = sd => { joy = sd; next = T0() + 3 };
  D.match = (home, away, o = {}) => { M = { c: [home, away], min: 0, ...o }; next = T0() + 12; told = {}; joy = -1; S.quiet(.2) };
  // songs in the calm spells: the winning fans sing more, the far end sounds duller, and everybody holds their breath when it gets hot
  D.tick = x => { if (!M) return; const t = T0(); if (sc && sc.type !== 'ceremony' || x > .5) { if (S.singing()) S.quiet(x > .5 ? 1.4 : .4); next = Math.max(next, t + 4); return } if (t < next || S.singing()) return;
    const [a, b] = score || [0, 0], lead = a > b ? 0 : b > a ? 1 : -1, sd = joy >= 0 ? joy : lead >= 0 && p(.6) ? lead : p(.68) ? 0 : 1, r = rnd(), k = joy >= 0 || r < .56 ? M.c[sd] : r < .84 ? 'drums' : 'hypo'; S.sing(k, { gain: (joy >= 0 ? .62 : k === 'drums' ? .36 : .44) * (sd ? .72 : 1), pan: k === 'hypo' ? 0 : sd ? .5 : -.4, far: sd === 1 }); joy = -1; next = t + (M.min > 75 && lead >= 0 ? 20 : 30) + rnd() * 26 };
  // the clock: each thought once, and only when nobody is speaking
  D.clock = m => { if (!M) return; M.min = m; if (S.busy()) return; const [a, b] = score || [0, 0], d = Math.abs(a - b), once = (k, from, to, ok, x, o) => { if (!told[k] && ok && m >= from && m < to) { told[k] = 1; S.say(x, o || { pr: 1 }) } };
    once('e', 5, 12, a + b === 0 && p(.8), 'early'); once('v', 28, 38, d === 0, p(.5) ? 'even' : 'need'); once('w', 28, 44, d > 1, 'oneway'); once('h', 59, 66, 1, 'hour'); once('n', 69, 77, a + b === 0, 'need'); once('t', 79, 84, 1, 'last10', { pr: 2 }); once('d', 86, 90, d < 2, d ? 'hold' : 'dying', { pr: 2 }) };
  // orders from a bench. a: attacking orders minus the ones before, h: the same for pressing
  D.order = (a, h) => S.say(a > 0 ? 'forward' : a < 0 ? 'deep' : h > 0 ? 'hunt' : 'tweak', { pr: 2, wait: 1.5 });
  D.potm = n => { if (n) S.say(['potm', nm(n, 1)], { pr: 3, wait: 3, gap: .12 }) };
  D.ev = (kind, a) => { const t = performance.now(); if (S.busy() || t < quiet) return; const say = (x, o, q) => { if (S.say(x, o)) quiet = t + q * 1000 };
    const live = { thru: ['through', .75, 2, 2.2], long: ['longball', .5, 1, 2.6], cross: ['whip', .8, 2, 2.4], slide: ['slide', .8, 2, 2.4], back0: ['again0', .4, 1, 4], off: ['offside', 1, 3, 2.6], throwin: ['throwin', .3, 1, 3], goalkick: ['goalkick', .3, 1, 3], break: ['counter', .8, 2, 2.6] }[kind]; if (live) { if (kind === 'back0' && M && M.min > 70 && p(.4)) S.play('jeer', { gain: .8 }); if (p(live[1])) say(live[0], { pr: live[2] }, live[3]); return }
    if (kind === 'take') { if (p(.65)) say(p(.5) ? 'skill' : a && p(.5) ? [nm(a), 'drive'] : 'drive', { pr: 1 }, 2.4); return } if (kind === 'pass') { if (p(.42) && a) say([nm(a)], { pr: 1 }, .7); else if (p(.16)) say('build', { pr: 1 }, 3.2) } else if (kind === 'drib') { if (p(.5)) say(p(.5) && a ? [nm(a), 'drive'] : ['drive'], { pr: 1 }, 2.6) } else if (kind === 'win') { if (p(.5)) say(p(.4) && a ? ['win', nm(a)] : ['win'], { pr: 1 }, 2.4) } else if (kind === 'clear') { if (p(.5)) say('clear', { pr: 1 }, 3) } else if (kind === 'shape') { if (p(.35)) say('shape', { pr: 1 }, 6) } else if (kind === 'wide') say('wide', { pr: 3 }, 2.5); else if (kind === 'blocked') say('blocked', { pr: 3 }, 2.2) };
  D.go = k => { if (k === 'kickoff') S.say('kickoff', { pr: 3, wait: 1.5 }); else if (k === 'second') { if (!half) { half = 1; S.say('second', { pr: 2, wait: 1.5 }) } } else if (k === 'restart') p(.5) && S.say('restart', { pr: 1 }) };
  // results without a cutscene (it was switched off, or could not be shown)
  D.plain = (res, name, g) => { if (g) score = g; if (res === 'goal') { scored(g && g[2] != null ? g[2] : -1); S.say('goal', { pr: 5 }); setTimeout(() => S.say([nm(name, 1), scoreClip() || ''], { pr: 4, wait: 2 }), 1500) } else if (res === 'save') S.say('save', { pr: 4 }); else if (res === 'post') S.say('post', { pr: 4 }) };
  return D;
}
