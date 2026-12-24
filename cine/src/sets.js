// Moments of ordinary play that need no cut: a strike with a diving keeper or the woodwork, a corner, a foul.
// The match engine has already decided how they end; here they are only played out.
import { clip } from './anim.js';
import { strike, rootOf } from './show.js';
import { B } from './body.js';
import { styleOf, V } from './ego.js';
import { P as PALS } from './fx.js';
import { bow } from './scenes.js';
import { clamp, lerp, ss, s5, rng, hash } from './math.js';
const PW = 105, hyp = Math.hypot, GZ = 34;
// hands stretched towards a point while the body is in the air
const reachBall = (a, b, _, w, o) => { const p = o.at(), l = o.m ? 1 : 0; b.reach(l, p[0], p[1] - .02, p[2], w); b.reach(1 - l, p[0], p[1] + .07, p[2], w * .85); };
// a keeper goes for a ball that arrives at p = [x,y,z] at time tB; struck at tH
function dive(v, g, p, tB, tH, short) {
  const d = g.sd ? 1 : -1, W = d > 0 ? Math.PI / 2 : -Math.PI / 2, D = p[2] - g.z, A = Math.abs(D), hi = p[1] > .85; // d: the way he faces
  if (A < .8 && !short) { const c = p[1] > 1.5 ? 'catch' : 'low', tc = c === 'catch' ? 1.15 : 1.55, from = c === 'catch' ? .55 : .85, rate = Math.max(1.2, (tc - from) / Math.max(.2, tB - tH - .08)); return { t: tB - (tc - from) / rate, go: () => { g.tz = p[2]; g.play(c, { yaw: W, from, to: Math.min(clip(c).dur, tc + 1.5), rate: Math.min(2.4, rate), fi: .12, fo: .4 }); }, hold: 1 }; }
  const n = hi ? 'diveHi' : 'diveLo', tc = hi ? .80 : .66, full = (hi ? 2.36 : 2.02) * g.k, from = .16, need = tB - tH - .07, rate = clamp((tc - from) / Math.max(.2, need), 1.42, 2.3), m = d < 0 ? D < 0 : D > 0;
  return { t: tB - (tc - from) / rate, go: () => { g.play(n, { yaw: W, from, to: clip(n).dur - .25, rate, mirror: m, sx: clamp((A - (short ? .75 : .12)) / full, .40, 1.32), dy: T => (hi ? clamp(p[1] - 1.55, -.35, .55) : 0) * ss(from + .1, tc, T) * ss(tc + .5, tc + .05, T), fi: .10, fo: .75 }); g.a.acts.push({ f: reachBall, t0: tB - .24, t1: tB + .05, fi: .20, fo: .30, o: { m, at: () => short ? [p[0], p[1], p[2] - Math.sign(D) * .35] : v.bp } }); g.a.fingers(v.t, 'ball', 'ball', .05); }, hold: 0 };
}
// boot meets ball exactly: where he must stand, and where the ball must be, for a recorded kick that starts from here
function swingAt(r, tx, tz, lead) { const h = r.v > 1 ? Math.atan2(r.vx, r.vz) : r.yaw, C = [r.x + Math.sin(h) * 1.25, .11, r.z + Math.cos(h) * 1.25], dir = Math.atan2(tx - C[0], tz - C[2]), A = strike('kick', [C[0], C[2]], dir, r.k), from = Math.max(.05, A.t - lead), q = rootOf('kick', from, A, r.k), sx = r.x - q.x, sz = r.z - q.z; return { C: [C[0] + sx, .11, C[2] + sz], from, at: { x: A.x + sx, z: A.z + sz, yaw: A.yaw }, t: A.t, dir }; }
const rollTo = (v, C, t0, t1) => { const p = v.bp.slice(), w = v.bv.slice(), D = t1 - t0; v.b = { m: 'run', t0, f: t => { const u = clamp((t - t0) / D), h = u * u * (3 - 2 * u), g = u * (1 - u) * (1 - u) * D; return [p[0] + (C[0] - p[0]) * h + w[0] * g, lerp(p[1], .11, Math.min(1, u * 2)), p[2] + (C[2] - p[2]) * h + w[2] * g]; } }; }; // keeps the speed it has and comes to rest where the boot will be
const flyTo = (v, a, c, T, h, k, curve = 0) => { v.b = { m: 'fly', t0: v.t, T, a: a.slice(), c, h, curve, k, bounce: 0 }; };
// everything a strike throws up, in the striker's own colours
function blaze(v, C, st, dir, k = 1) { const seed = (v.t * 31 | 0) % 97; v.fx(v.t, v.t + 2.2, (X, a) => { V.burst(X, a, { x: C[0], y: .22, z: C[2], pal: st.pal, acc: st.acc, k, up: 1, seed, dir: [Math.sin(dir), .25, Math.cos(dir)], cone: .25 }); V.ground(X, a, { x: C[0], z: C[2], k: .9 * k, pal: st.pal, seed: seed + 3 }); }); }
const spark = (v, p, pal, acc, k = .8) => { const seed = (v.t * 17 | 0) % 89, q = p.slice(); v.fx(v.t, v.t + 1.6, (X, a) => V.burst(X, a, { x: q[0], y: q[1], z: q[2], pal, acc, k, up: 0, seed })); };

export const SETS = {
  // ---- a strike from where he is. res: save | post
  shot(v, o) {
    const r = v.R[o.side][o.by], g = v.on(1 - o.side).find(q => q.role === 'GK'); if (!r || !g || r.role === 'GK' || r.one && !r.one.out) return null; if (v.car !== r) v.jump(r); v.calm();
    const d = o.side ? -1 : 1, gx = o.side ? 0 : PW, R = rng(hash(r.a.name + (v.t * 97 | 0))), st = styleOf(r.a.name), gs = styleOf(g.a.name, { gk: 1 }), save = o.res === 'save', sg = (r.z > GZ ? -1 : 1) * (R() < .72 ? 1 : -1), bar = !save && R() < .32, tz = save ? GZ + sg * (.25 + 2.55 * R()) : bar ? GZ + sg * 2.4 * R() : GZ + sg * 3.74, ty = save ? .22 + 1.75 * R() : bar ? 2.5 : .3 + 1.8 * R();
    const K = swingAt(r, gx, tz, .54), t0 = v.t, tH = t0 + .54; r.play('kick', { from: K.from, to: K.t + .95, at: K.at, fi: .22, fo: .4, ex: .3 }); r.a.act(bow(tH, 1.1, 1), tH - .45, tH + .85, { fi: .01, fo: .01 }); r.sp = g.sp = 1; rollTo(v, K.C, t0, tH - .05); v.lock = { r, t0, st, k: 'shot', set: 1 }; v.cue2('rise', { left: .95 }); v.cue2('focus');
    const p = [save ? g.x + (gx - g.x) * .1 - d * .28 : gx - d * .03, ty, tz], T = hyp(p[0] - K.C[0], p[2] - K.C[2]) / 25.5 + .03, tB = tH + T; let hit = 0, div = 0, end = 0, real = 0; const D = dive(v, g, p, tB, tH, !save); v.word = { t: st.move, who: r.a.name, pal: st.pal, t0, t1: tH + .05 };
    const S = { t0, name: 'shot', step(h, now) {
      const t = v.t; if (!hit) S.slow = lerp(1, .36, ss(t0, t0 + .15, t)); g.tz = clamp(GZ + sg * .35, 31.5, 36.5); g.tx = gx - d * 1.25; g.vm = 3; g.go = Math.abs(g.tz - g.z) > .3;
      if (!hit && t >= tH) { hit = 1; real = now; flyTo(v, K.C, p, T, .10 + T * .30, 'shot', sg * .45 * R()); blaze(v, K.C, st, K.dir, 1.0); v.ink = { t: now, pal: st.pal, p: K.C.slice() }; const c = v.b; v.fx(tH, tB + .03, X => V.trail(X, v.t, { at: q => v.flyAt(c, clamp(q, tH, tB), [0, 0, 0]), t0: tH, t1: tB, pal: st.pal, acc: st.acc, k: 1.1, span: .26 })); for (const n of ['kick', 'boom']) v.cue2(n); v.cue2('fly'); }
      if (hit && !end) { const q = now - real; S.slow = q < .075 ? .02 : lerp(.42, 1, ss(.075, .42, q)); if (q > .16 && v.lock) v.lock = null; } if (!div && t >= D.t) { div = 1; D.go(); }
      if (hit && !end && t >= tB) { end = tB + (save && D.hold ? 1.0 : 1.35); S.end = end; S.aim = [gx - d * 10.5, clamp(GZ + (tz - GZ) * .4, 24, 44)]; const s2 = Math.sign(tz - GZ) || 1; if (save) { v.fx(v.t, v.t + 1.1, (X, a) => V.shield(X, a, { x: p[0] - d * .12, y: p[1], z: p[2], dir: [-d, .05, -s2 * .1], pal: gs.pal, k: .8 })); spark(v, p, gs.pal, st.pal, .8); v.cue2('thud'); v.cue2('guard'); v.cue2('clap'); if (D.hold) v.b = { m: 'hands', r: g }; else { v.bv = [d * (1.5 + 2 * R()), 2.6 + 2 * R(), s2 * (6 + 3 * R())]; v.b = { m: 'roll', t0: v.t, k: 'shot' }; } } else { spark(v, p, 'white', st.pal, .7); v.cue2('thud'); v.cue2('clang'); v.cue2('ooh'); v.bv = bar ? [-d * (3 + 4 * R()), 5 * R() - 1, (R() - .5) * 5] : [-d * (5 + 5 * R()), 1 + 2.4 * R(), -s2 * (1 + 3.5 * R())]; v.b = { m: 'roll', t0: v.t, k: 'loose' }; } }
      if (end) S.slow = 1; if (end && t >= end) { r.sp = g.sp = 0; if (save && D.hold) v.carry(g, .45); else if (!save) v.rc = v.R[1 - o.side][v.nearest(1 - o.side)]; return true; } return false;
    } }; return S;
  },
  // ---- an ordinary attempt, at full speed: past the post, or into a defender. res: wide | block
  miss(v, o) {
    const r = v.R[o.side][o.by], g = v.on(1 - o.side).find(q => q.role === 'GK'); if (!r || !g || r.role === 'GK' || r.one && !r.one.out || v.car !== r) return null; v.calm();
    const d = o.side ? -1 : 1, gx = o.side ? 0 : PW, R = rng(hash(r.a.name + (v.t * 83 | 0))), sg = (r.z > GZ ? -1 : 1) * (R() < .55 ? 1 : -1), tz = GZ + sg * (4.5 + 2.4 * R()), ty = .5 + 2.6 * R(), K = swingAt(r, gx, tz, .50), t0 = v.t, tH = t0 + .50, ux = Math.sin(K.dir), uz = Math.cos(K.dir), S = { t0, name: 'miss' }; let bl = null, D = 0;
    // the defender who can get into the line of the shot in time, and where
    if (o.res === 'block') { let best = 9; for (const q of v.on(1 - o.side)) if (q.role !== 'GK' && !(q.one && !q.one.out)) for (let l = 1.7; l < 13; l += .4) { const T = .50 + l / 24, need = Math.max(0, hyp(K.C[0] + ux * l - q.x, K.C[2] + uz * l - q.z) - .3) / T; if (need < best - .02) { best = need; bl = q; D = l; } } if (!bl) return null; }
    const c = bl ? [K.C[0] + ux * D, .35 + .5 * R(), K.C[2] + uz * D] : [gx + d * .4, ty, tz], T = hyp(c[0] - K.C[0], c[2] - K.C[2]) / 24.5 + .02, tB = tH + T, st = styleOf(r.a.name); let hit = 0, end = 0, dv = null, div = 0; r.sp = g.sp = 1; if (bl) { bl.sp = 1; bl.lead = 1; }
    r.play('kick', { from: K.from, to: K.t + .8, at: K.at, fi: .20, fo: .36, ex: .15 }); rollTo(v, K.C, t0, tH - .05); if (!bl && R() < .75) dv = dive(v, g, [gx - d * .9, Math.min(ty, 1.9), GZ + sg * 3.2], tB, tH, true);
    S.step = () => {
      const t = v.t; if (!hit) { g.tx = gx - d * 1.3; g.tz = clamp(GZ + sg * .4, 31.5, 36.5); g.vm = 3; } if (bl && !end) { bl.tx = c[0] + ux * .35; bl.tz = c[2] + uz * .35; bl.vm = 8.4; bl.go = true; }
      if (!hit && t >= tH) { hit = 1; flyTo(v, K.C, c, T, bl ? .05 : .10 + T * .28, 'shot', bl ? 0 : sg * .7 * R()); v.cue2('kick'); v.cue2('fly'); const b = v.b; v.fx(tH, tB + .02, X => V.trail(X, v.t, { at: q => v.flyAt(b, clamp(q, tH, tB), [0, 0, 0]), t0: tH, t1: tB, pal: st.pal, acc: st.acc, k: .42, span: .16 })); if (bl) bl.a.acts.push({ f: (a2, b2, _, w) => { b2.leg(ux * Math.cos(bl.yaw) - uz * Math.sin(bl.yaw) > 0 ? 1 : 0, c[0], c[1] * .8, c[2], w * .9); }, t0: tB - .16, t1: tB + .08, fi: .14, fo: .25, o: {} }); }
      if (dv && !div && t >= dv.t) { div = 1; dv.go(); }
      if (hit && !end && t >= tB) { if (bl) { end = tB + .85; v.cue2('thud'); const s2 = R() < .5 ? 1 : -1; v.bv = [-ux * (2 + 3 * R()) - uz * s2 * 3.4, 2.4 + 2.4 * R(), -uz * (2 + 3 * R()) + ux * s2 * 3.4]; v.b = { m: 'roll', t0: t, k: 'loose' }; const q = c.slice(); v.fx(t, t + .8, (X, a) => V.turf(X, a, { x: q[0], y: q[1], z: q[2], n: 7, k: .5, seed: 9 })); } else { end = tB + 1.15; v.cue2('ooh'); v.bv = [d * 11, 1.2, sg * 1.6]; v.b = { m: 'roll', t0: t, k: 'shot' }; S.aim = [gx - d * 11.5, clamp(GZ + sg * 3, 26, 42)]; r.a.act('spread', t + .2, t + 1.1); } }
      if (end && t >= end) { r.sp = g.sp = 0; if (bl) { bl.sp = 0; v.rc = v.R[1 - o.side][v.nearest(1 - o.side)]; } return true; } return t - t0 > 6; }; return S;
  },
  // ---- the pass in behind comes a moment too late: flag up, whistle
  offside(v, o) {
    const r = v.R[o.side][o.by], m = v.R[o.side][o.to]; if (!r || !m || m === r || v.car !== r || r.role === 'GK' || m.role === 'GK' || r.one || m.one) return null; const d = o.side ? -1 : 1, foe = v.on(1 - o.side).filter(q => q.role !== 'GK').map(q => q.x * d).sort((a, b) => b - a), line = foe[0] * d, D = hyp(m.x - r.x, m.z - r.z), lag = (line - m.x) * d; if (D < 7 || D > 34 || lag > 9 || (o.side ? line < 16 : line > 89)) return null;
    v.calm(); const S = { t0: v.t, name: 'offside' }, side = o.side ? 'lb' : 'la', fl = v.off.find(q => q.role === side); m.sp = 1; m.tx = line + d * 9; m.tz = clamp(m.z + (34 - m.z) * .2, 5, 63); m.vm = 8; m.go = true; m.lead = 1; m.through = 1; let ph = 0, K = null, tH = 0, tB = 0, w = 0;
    S.step = () => { const t = v.t;
      if (!ph && ((m.x - line) * d > .7 || t - S.t0 > 2.0)) { ph = 1; const T = Live_time(hyp(m.x - r.x, m.z - r.z) + 5); K = swingAt(r, clamp(m.x + m.vx * T * .9, 3, 102), m.z + m.vz * T * .9, .42); K.to = [clamp(m.x + m.vx * (T + .42) * .85, 3, 102), .11, clamp(m.z + m.vz * (T + .42) * .85, 3, 65)]; K.T = T; tH = t + .42; r.sp = 1; r.play('kick', { from: K.from, to: K.t + .6, at: K.at, fi: .18, fo: .3, ex: .12 }); rollTo(v, K.C, t, tH - .04); }
      else if (ph === 1 && t >= tH) { ph = 2; flyTo(v, K.C, K.to, K.T, 1.3, 'pass', 0); v.cue2('kick'); tB = tH + K.T; }
      else if (ph === 2) { if (!w && t > tH + Math.min(.55, K.T * .6)) { w = 1; if (fl) fl.a.act('point', t, t + 2.6, { to: () => [fl.x + .1, 4.2, fl.z + (side === 'la' ? -.35 : .35)] }); } if (w === 1 && t > tH + K.T * .75 + .25) { w = 2; v.cue2('whistle'); v.cue2('boo'); const rf = v.off.find(q => q.role === 'ref'); if (rf) rf.a.act('whistle', t, t + .6); m.a.act('spread', t + .25, t + 1.5); m.tx = m.x + d * 1.5; m.vm = 2; } if (t >= tB && v.b.k !== 'dead') { v.bv = [d * 5, 1, 0]; v.b = { m: 'roll', t0: t, k: 'dead' }; } if (w === 2 && t > tB + 1.25) { r.sp = m.sp = 0; return true; } }
      return t - S.t0 > 7; }; return S;
  },
  // ---- a corner after a cut: everybody is already in the box
  corner(v, o) {
    const sd = o.side, d = sd ? -1 : 1, gx = sd ? 0 : PW, R = rng(hash((o.name || 'c') + (v.t * 89 | 0))), sg = R() < .5 ? 1 : -1, mine = v.on(sd).filter(r => r.role !== 'GK'), his = v.on(1 - sd).filter(r => r.role !== 'GK'), g = v.on(1 - sd).find(r => r.role === 'GK'), hd = v.R[sd][o.head], X = x => gx - d * x, t0 = v.t; if (!hd || !g || mine.length < 6 || his.length < 6) return null; const tk = v.R[sd][o.taker] && o.taker !== o.head ? v.R[sd][o.taker] : mine.find(r => r !== hd); v.calm();
    for (const r of v.all()) { r.sp = 1; r.slack = .6; r.vm = 2.6; } const F = Math.PI / 2 * d, spot = [X(.45), .11, GZ + sg * 33.6], Cp = [X(6.4 + R() * 1.4), 2.36, GZ - sg * (.2 + 1.2 * R())], clr = o.res === 'clear', at = (r, x, z, yaw) => { r.set(x, z, yaw == null ? Math.atan2(spot[0] - x, spot[2] - z) : yaw); };
    // the taker stands so that the recorded kick meets the ball on its spot
    const dir = Math.atan2(Cp[0] - spot[0], Cp[2] - spot[2]), A = strike('kick', [spot[0], spot[2]], dir, tk.k), from = .12, q0 = rootOf('kick', from, A, tk.k), tS = t0 + 1.15 + A.t - from, Tf = 1.28, tC = tS + Tf; at(tk, q0.x, q0.z, q0.yaw);
    const att = [[8.6, -3.6], [5.0, 3.4], [6.6, -5.2], [11.5, 4.5], [15.5, -1.0]], rest = [[24, 12], [31, -9], [44, 0]]; let i = 0; const pairs = []; for (const r of mine) { if (r === tk || r === hd) continue; const q = i < att.length ? att[i] : rest[(i - att.length) % 3], x = X(q[0]), z = GZ + sg * q[1]; at(r, x + (R() - .5), z + (R() - .5)); if (i < att.length) pairs.push([x, z]); i++; }
    const jd = clr ? null : hd, face = Math.atan2(gx - Cp[0], GZ - Cp[2]), tj = tC - 1.02, run = (r, ang) => { const y = ang, bx = Cp[0] - Math.sin(y) * .52, bz = Cp[2] - Math.cos(y) * .52; return { x: bx, z: bz, y }; };
    let c = 0; const mk = pairs.concat([[X(7.2), GZ - sg * 1.2], [X(.8), GZ + sg * 3.5], [X(9.0), GZ + sg * .5], [X(14), GZ + sg * 6], [X(24), GZ]]); const order = his.slice().sort((a, b) => (a.role === 'DEF' ? 0 : 1) - (b.role === 'DEF' ? 0 : 1)); for (const r of order) { const q = mk[Math.min(c, mk.length - 1)]; at(r, q[0] + d * .75 + (R() - .5) * .3, q[1] - Math.sign(q[1] - GZ) * .35); c++; }
    at(g, X(.9), GZ - sg * .3); const J = jd || order[pairs.length] || order[0], Q = clr ? run(J, wrapPi(face + Math.PI + .35 * sg)) : run(J, face), other = clr ? hd : order[pairs.length] || order[1], start = (r, q, back) => { r.set(q.x - Math.sin(q.y) * back, q.z - Math.cos(q.y) * back, q.y); }; start(J, Q, 5.2); const O = { x: Q.x + .55 * d, z: Q.z + .75, y: Q.y }; start(other, O, 4.6); v.bp = spot.slice(); v.bv = [0, 0, 0]; v.b = { m: 'run', t0, f: () => spot }; v.car = null; v.rc = null; v.poss = sd; v.cut2 = [gx - d * 12.5, GZ + sg * 10.5]; v.snap(); const st = styleOf(J.a.name, { gk: 0 }), gs = styleOf(g.a.name, { gk: 1 });
    const sv = o.res === 'save', wide = o.res === 'wide', s2 = R() < .5 ? 1 : -1, end = clr ? [X(27 + 8 * R()), .11, GZ - sg * (8 + 10 * R())] : wide ? [X(-1.6), 1.5 + R(), GZ + s2 * (4.6 + 2 * R())] : [g.x + (gx - g.x) * .1 - d * .28, .4 + 1.5 * R(), GZ + s2 * (.4 + 1.7 * R())], T2 = clr ? 1.5 : hyp(end[0] - Cp[0], end[2] - Cp[2]) / 13 + .04; let kick = 0, jump = 0, hit = 0, D = null, div = 0, fin = 0, tB = 9e9;
    const S = { t0, name: 'corner', own: 1, aim: [gx - d * 12.5, GZ + sg * 10.5], step(h, now) {
      const t = v.t; if (!kick && t >= t0 + 1.15) { kick = 1; tk.play('kick', { from, to: A.t + .9, at: A, fi: .15, fo: .4 }); v.cue2('focus'); } if (t > tS - .5 && !jump) for (const r of [J, other]) { const q = r === J ? Q : O; r.tx = q.x; r.tz = q.z; r.go = true; r.lead = 1; r.vm = clamp(hyp(q.x - r.x, q.z - r.z) / Math.max(.25, tj - t) * 1.15, 1.4, 6.5); }
      if (kick === 1 && t >= tS) { kick = 2; S.aim = [gx - d * 11, GZ + sg * 1.5]; flyTo(v, spot, Cp, Tf, 3.4, 'cross', -sg * d * 1.6); v.cue2('kick'); v.cue2('fly'); }
      if (!jump && t >= tj) { jump = 1; for (const r of [J, other]) { r.play('jump', { yaw: r === J ? Q.y : O.y, from: .28, to: 1.95, rate: .92, fi: .24, fo: .3, dy: T => (r === J ? .30 : .10) * ss(.75, 1.15, T) * ss(1.6, 1.28, T), shift: T => .75 * clamp((T - .28) / 1.0) }); } J.a.act('snap', tC - .32, tC + .4, { fi: .01 }); }
      if (!hit && t >= tC) { hit = 1; S.r0 = now; flyTo(v, Cp, end, T2, clr ? 3.0 : wide ? .5 : .15, 'head'); spark(v, Cp, st.pal, st.acc, .85); v.cue2('thud'); v.ink = { t: now, pal: st.pal, p: Cp.slice() }; tB = t + T2; if (sv) D = dive(v, g, end, tB, t, false); else if (!clr) D = dive(v, g, [g.x - d * .2, 1.2, end[2]], tB, t, true); }
      if (D && !div && t >= D.t) { div = 1; D.go(); } if (hit && !fin) { const q = now - S.r0; S.slow = q < .06 ? .03 : lerp(.55, 1, ss(.06, .35, q)); }
      if (hit && !fin && t >= tB) { fin = 1; S.slow = 1; S.end = tB + (clr ? .1 : 1.15); if (!clr) S.aim = [gx - d * 10.5, GZ]; if (sv) { spark(v, end, gs.pal, st.pal, .75); v.cue2('guard'); v.cue2('clap'); if (D.hold) v.b = { m: 'hands', r: g }; else { v.bv = [d * 2, 2.5, s2 * 6]; v.b = { m: 'roll', t0: t, k: 'shot' }; } } else if (wide) { v.cue2('ooh'); v.bv = [d * 9, -.5, s2 * 1.5]; v.b = { m: 'roll', t0: t, k: 'shot' }; } else { v.cue2('clap'); v.bv = [(end[0] - Cp[0]) / T2 * .4, 1, (end[2] - Cp[2]) / T2 * .4]; v.b = { m: 'roll', t0: t, k: 'loose' }; } }
      if (S.end && t >= S.end) { for (const r of v.all()) r.sp = 0; if (sv && D.hold) v.carry(g, .4); else if (clr) v.rc = v.R[1 - sd][v.nearest(1 - sd)]; return true; } return false;
    } }; return S;
  },
  // ---- a foul: the tackle comes too late, the whistle goes, the referee is on his way
  foul(v, o) {
    const f = v.R[o.side][o.by], q = v.R[1 - o.side][o.victim]; if (!f || !q || f.role === 'GK' || q.role === 'GK' || f.one || q.one) return null; const db = hyp(q.x - v.bp[0], q.z - v.bp[2]); if (v.car !== q && db > 9 || hyp(f.x - q.x, f.z - q.z) > 9.5) return null; v.calm(); if (v.car !== q) { v.bp = [q.x + q.vx * .1 + Math.sin(q.yaw) * .6, .11, q.z + q.vz * .1 + Math.cos(q.yaw) * .6]; v.carry(q, .25); }
    f.sp = q.sp = 1; const t0 = v.t, d = q.sd ? -1 : 1, rf = v.off.find(r => r.role === 'ref'), S = { t0, name: 'foul' }; let hit = 0, tH = 0; q.tx = q.x + d * 14; q.tz = clamp(q.z + (34 - q.z) * .15, 3, 65); q.vm = 3.9; q.go = true; q.lead = 1; q.through = 1; let sl = 0;
    S.step = (h, now) => {
      const t = v.t; if (!hit) { const ax = q.x + q.vx * .35 - f.x, az = q.z + q.vz * .35 - f.z, D = hyp(ax, az); f.tx = q.x + q.vx * .35; f.tz = q.z + q.vz * .35; f.vm = 8.3; f.go = true; f.lead = 1; f.through = 1; if (!sl && D < 2.7 && f.v > 3) { sl = 1; f.play('slide', { yaw: Math.atan2(ax, az), from: .06, to: 1.85, rate: 1.1, fi: .12, fo: .45 }); }
        if (hyp(q.x - f.x, q.z - f.z) < 1.15 || t - t0 > 2.6) { hit = 1; tH = t; S.r = now; q.play('tripF', { from: .02, to: 2.38, rate: 1.05, fi: .10, fo: .9 }); v.car = null; v.bv = [d * 5 + q.vx * .3, .8, (f.vz || 1) * .6]; v.b = { m: 'roll', t0: t, k: 'dead' }; v.rc = null; v.cue2('thud'); v.cue2('blast'); const p = [q.x, .1, q.z]; v.fx(t, t + 1.2, (X, a) => { V.dust(X, a, { x: p[0], z: p[2], k: .8, seed: 4 }); V.turf(X, a, { x: p[0], y: .05, z: p[2], n: 16, k: .8, seed: 6 }); }); } }
      else { if (t > tH + .32 && !S.w) { S.w = 1; v.cue2('whistle'); v.cue2('boo'); if (rf) { rf.a.act('whistle', t, t + .7); rf.a.act('point', t + 1.3, t + 2.8, { to: () => [q.x + d * 9, 1.2, q.z] }); } for (const r of v.on(q.sd)) if (r !== q && r.role !== 'GK' && hyp(r.x - q.x, r.z - q.z) < 14 && S.w++ < 4) r.a.act(S.w % 2 ? 'spread' : 'wide', t + .1 * S.w, t + 1.6); } if (rf) { rf.tx = q.x + 2.4; rf.tz = q.z + 1.6; rf.vm = 5.6; rf.go = true; } if (t > tH + 3.1) { f.sp = q.sp = 0; return true; } } return false; };
    return S;
  }
};
const Live_time = L => L < 25 ? .10 + L / (10.5 + L * .30) : Math.sqrt(8 * clamp((L - 14) * .22, 1.6, 9) / 9.81) * 1.10; // as in live.js
const wrapPi = a => Math.atan2(Math.sin(a), Math.cos(a)); void PALS; void B;
