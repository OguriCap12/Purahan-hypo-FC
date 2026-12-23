// Television graphics for HYPO FC, painted on the 2D canvas that lies over the 3D picture.
// Two voices: a quiet, slanted broadcast package for ordinary play, and loud manga lettering for the moments somebody locks in.
// Everything is measured in units of 1/68 of the picture's height, so the same drawing fits a phone page and a full landscape screen.
window.TVG = (() => {
  const INK = '#0b0b14', PAPER = '#f7f5ef', GOLD = '#ffd23f', H = 68, SK = .20, D = '"Dela Gothic One","Arial Black",sans-serif', C = '"Barlow Condensed","Arial Narrow",sans-serif', T = '"Zen Kaku Gothic New",Barlow,sans-serif';
  // [deep, mid, bright, light] of the ten flames, the same as in the cutscenes
  const PAL = { crimson: ['#6d0230', '#ff1550', '#ff86ae', '#fff1f5'], ember: ['#7a0b00', '#ff3600', '#ffb022', '#fff4c4'], void: ['#2a0a92', '#7326ff', '#d59cff', '#ffffff'], azure: ['#0a22c8', '#1f6dff', '#7fdcff', '#f1fcff'], gale: ['#006b49', '#0df098', '#9dffd2', '#f3fff9'], volt: ['#a45f00', '#ffcf12', '#fff06a', '#fffff0'], frost: ['#0f5f96', '#4fd2ff', '#c2f3ff', '#ffffff'], solar: ['#ad3f00', '#ff9512', '#ffdd80', '#fffbe8'], white: ['#39415a', '#a9b7d6', '#eef4ff', '#ffffff'], gold: ['#7a4a00', '#e6a51c', '#ffe08a', '#fffdf0'], rage: ['#3d0014', '#b00022', '#ff3b30', '#ffd9c9'] };
  const cl = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x, mix = (a, b, t) => a + (b - a) * t, out = k => 1 - (1 - cl(k)) ** 3, back = k => { k = cl(k) - 1; return 1 + 2.7 * k * k * k + 1.7 * k * k; };
  const rgb = c => { let h = String(c || '#000').replace('#', ''); if (h.length === 3) h = [...h].map(x => x + x).join(''); const n = parseInt(h, 16) || 0; return [n >> 16 & 255, n >> 8 & 255, n & 255]; }, light = c => { const q = rgb(c); return q[0] * .299 + q[1] * .587 + q[2] * .114 > 150; }, on = c => light(c) ? INK : '#fff';
  const code = n => String(n || '').replace(/[^\p{L} ]/gu, '').trim().slice(0, 3).toUpperCase();
  return function make({ cx, width, kit, calm }) {
    const W = () => width(); let dots = null, clock = 0;
    const font = (f, s) => { cx.font = f.replace('#', s.toFixed(2)); }, fit = (t, f, s, m) => { font(f, s); const w = cx.measureText(t).width; if (w <= m) return [s, w]; const q = s * m / w; font(f, q); return [q, m]; };
    // a leaning panel: the top edge is pushed to the right
    const slab = (x, y, w, h, c) => { const s = h * SK; cx.beginPath(); cx.moveTo(x + s, y); cx.lineTo(x + w + s, y); cx.lineTo(x + w, y + h); cx.lineTo(x, y + h); cx.closePath(); if (c) { cx.fillStyle = c; cx.fill(); } };
    // printed dots, as in a manga page
    const tone = (c, a) => { if (!dots) { dots = document.createElement('canvas'); dots.width = dots.height = 12; const d = dots.getContext('2d'); d.fillStyle = '#fff'; for (const [x, y] of [[3, 3], [9, 9]]) { d.beginPath(); d.arc(x, y, 2.2, 0, 7); d.fill(); } } const p = cx.createPattern(dots, 'repeat'), m = cx.getTransform(); try { p.setTransform(new DOMMatrix([.11, 0, 0, .11, 0, 0])); } catch (e) { return; } cx.save(); cx.globalAlpha *= a; cx.globalCompositeOperation = 'overlay'; cx.fillStyle = p; cx.fill(); cx.restore(); void m; void c; };
    const words = (t, x, y, f, s, c, al = 'left', max = 99) => { const [q, w] = fit(t, f, s, max); cx.textAlign = al; cx.fillStyle = c; cx.fillText(t, x, y); return [q, w]; };
    const F = { num: `800 #px ${C}`, lab: `700 #px ${C}`, it: `italic 800 #px ${C}`, big: `400 #px ${D}`, txt: `700 #px ${T}`, small: `500 #px ${T}` };
    const TV = {
      begin() { cx.clearRect(-1, -1, W() + 2, H + 2); clock = performance.now(); }, end() { TV.skip(); },
      skip() { cx.save(); words('Tap to skip', W() - 3, H - 2.2, F.small, 2.3, 'rgba(255,255,255,.72)', 'right'); cx.restore(); },
      // ---- the score, small and always in the same corner
      score(S) {
        const s = S.sc; if (!s) return; const x = 3, y = 2.8, h = 5.7, t = typeof s.min === 'string' ? s.min : s.min + "'"; cx.textBaseline = 'alphabetic'; font(F.num, 3.6); const wt = Math.max(7.6, cx.measureText(t).width + 3), a = code(s.a), b = code(s.b); slab(x, y, wt, h, GOLD); words(t, x + wt / 2 + h * SK / 2, y + 4.15, F.num, 3.6, INK, 'center'); let q = x + wt + .5;
        const team = (n, c) => { slab(q, y, 11, h, INK); slab(q, y, 1.2, h, c); words(n, q + 6.3 + h * SK / 2, y + 4.15, F.num, 3.7, '#fff', 'center'); q += 11 + .5; }; team(a, kit(0)); slab(q, y, 10.4, h, PAPER); words(s.ga + ' – ' + s.gb, q + 5.2 + h * SK / 2, y + 4.3, F.num, 4.3, INK, 'center'); q += 10.9; team(b, kit(1));
      },
      // ---- lower third
      lower(k, title, a, b, col) {
        if (k <= 0) return; const e = out(k), m = Math.min(W() - 8, 78), [s1, w1] = fit(a || '', F.big, 5.2, m - 9), [s2, w2] = fit(b || '', F.txt, 2.7, m - 9), [, w0] = fit(title || '', F.it, 3, m - 10), w = Math.max(34, w1 + 8, w2 + 8, w0 + 9), x = mix(-w - 6, 3, e), y = H - 18.6, h = 12.6, sh = h * SK; cx.save(); cx.globalAlpha = cl(k * 1.4); slab(x + 1.1, y + 1.1, w, h, 'rgba(0,0,0,.35)'); slab(x, y, w, h, INK); slab(x, y, 1.6, h, col); slab(x + 2.4, y, .5, h, col);
        slab(x + 3.2, y - 2.3, w0 + 3.4, 4.3, col); words(title || '', x + 5.2, y + .92, F.it, 3, on(col), 'left', m - 10); font(F.big, s1); cx.textAlign = 'left'; cx.fillStyle = '#fff'; cx.fillText(a || '', x + 4.6 + sh * .4, y + 7.5); font(F.txt, s2); cx.fillStyle = 'rgba(255,255,255,.78)'; cx.fillText(b || '', x + 4.4 + sh * .15, y + 11); cx.restore();
      },
      // ---- one shouted word
      big(t, col, k, pal) {
        if (k <= 0) return; const w = W(), p = PAL[pal], c1 = p ? p[1] : col, c2 = p ? p[2] : col, e = calm() ? cl(k * 3) : back(k * 1.15), y = H * .5; cx.save(); cx.globalAlpha = cl(k * 4); cx.translate(w / 2, y); if (!calm()) cx.rotate(-.055); const [s, tw] = fit(t, F.big, 15.5, w * .86), hh = s * 1.16;
        slab(-w * .7 - (1 - e) * w * .4, -hh * .56, w * 1.4, hh, 'rgba(8,8,16,.80)'); tone(c1, .35); slab(-w * .7 + (1 - e) * w * .5, -hh * .56 - 1.0, w * 1.4, .8, c1); slab(-w * .7 - (1 - e) * w * .5, hh * .60 + .1, w * 1.4, .8, c2); cx.scale(mix(1.5, 1, e), mix(1.5, 1, e)); cx.textAlign = 'center'; font(F.big, s); cx.lineJoin = 'round'; cx.lineWidth = s * .16; cx.strokeStyle = INK; cx.strokeText(t, 0, s * .36); cx.fillStyle = c1; cx.fillText(t, s * .05, s * .36 + s * .06); cx.fillStyle = '#fff'; cx.fillText(t, 0, s * .36); void tw; cx.restore();
      },
      // ---- the name of a signature move, thrown across the picture. a: coming in 0..1, b: going out 1..0
      move(name, who, pal, a, b) {
        if (a <= 0 || b <= 0) return; const w = W(), p = PAL[pal] || PAL.white, e = calm() ? 1 : out(a), g = calm() ? 0 : (1 - cl(b)), [s] = fit(name, F.big, 10.5, w * .80), y = H - 10.5; cx.save(); cx.globalAlpha = calm() ? Math.min(a, b) : 1; cx.translate(mix(-w * 1.1, 0, e) + g * w * 1.2, 0); const h = s * 1.12; slab(-8, y - h * .80 + 1.6, w * .93 + 8, h, p[0]); slab(-8, y - h * .80, w * .90 + 8, h, INK); tone(p[1], .30); slab(w * .90, y - h * .80, 1.4, h, p[1]); slab(w * .90 + 2.2, y - h * .80, .7, h, p[2]);
        font(F.big, s); cx.textAlign = 'left'; cx.lineJoin = 'round'; cx.fillStyle = p[1]; cx.fillText(name, 5 + s * .05, y + s * .06); cx.fillStyle = '#fff'; cx.fillText(name, 5, y); const [, wn] = fit(who || '', F.it, 4.2, w * .5); slab(4, y - h * .80 - 4.6, wn + 4, 5.2, p[1]); words(who || '', 6.6, y - h * .80 - .75, F.it, 4.2, on(p[1]), 'left', w * .5); cx.restore();
      },
      slow(replay) { const w = W(); cx.fillStyle = 'rgba(6,6,12,.94)'; cx.fillRect(-1, -1, w + 2, 3.2); cx.fillRect(-1, H - 2.2, w + 2, 3.3); const t = replay ? 'REPLAY' : 'SLOW MOTION', [, tw] = fit(t, F.it, 3.2, 40), x = 3, y = H - 9; slab(x, y, tw + 5.4, 4.6, replay ? '#e5172f' : PAPER); words(t, x + 3.1, y + 3.4, F.it, 3.2, replay ? '#fff' : INK); },
      // ---- event strip: cards, substitutions, fouls
      banner(t, c, sub, k) {
        if (k <= 0) return; const e = out(k), W0 = W(), [st, tw] = fit(t, F.big, 5.4, Math.min(66, W0 - 14)), [ss, sw] = sub ? fit(sub, F.txt, 3, W0 - 15) : [0, 0], y = H - (sub ? 18 : 12.5), x = mix(-30, 3, e); cx.save(); cx.globalAlpha = cl(k * 1.5); slab(x + .9, y + .9, tw + 7, 7.4, 'rgba(0,0,0,.35)'); if (sub) slab(x - 1.2, y + 6.6, sw + 7, 6, INK); slab(x, y, tw + 6.4, 7.4, c); font(F.big, st); cx.textAlign = 'left'; cx.fillStyle = on(c); cx.fillText(t, x + 3.6, y + 5.65); if (sub) { font(F.txt, ss); cx.fillStyle = '#fff'; cx.fillText(sub, x + 2.2, y + 10.9); } cx.restore();
      },
      // ---- names over heads
      tags(L) {
        const w = W(), g = L.slice(0, 3).map(o => { font(F.txt, 2.5); return { x: o.x * w, y: o.y * H, s: o.s, bg: o.bg, w: cx.measureText(o.s).width + 2.6 }; }).sort((a, b) => b.y - a.y); for (let i = 0; i < g.length; i++) for (let j = 0; j < i; j++) { const a = g[i], b = g[j]; if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 + .4 && Math.abs(a.y - b.y) < 4.2) { a.y = b.y - 4.3; j = -1; } }
        for (const o of g) { const y = Math.max(17, o.y), x = cl(o.x, o.w / 2 + 1, w - o.w / 2 - 1); slab(x - o.w / 2 - .3, y - 3.5, o.w, 3.7, 'rgba(11,11,20,.88)'); slab(x - o.w / 2 - .3, y - 3.5, .55, 3.7, o.bg); words(o.s, x + .25, y - .85, F.txt, 2.5, '#fff', 'center'); }
      },
      // ---- ordinary play: a pointer over the man on the ball, and the little map
      live(d) {
        const w = W(), m = d.tags[0]; if (m) { const x = m.x * w, y = m.y * H, a = 1 - .6 * (d.lock || 0); cx.save(); cx.globalAlpha = a; cx.fillStyle = INK; cx.beginPath(); cx.moveTo(x - 1.55, y - 1.75); cx.lineTo(x + 1.55, y - 1.75); cx.lineTo(x, y + .5); cx.fill(); cx.fillStyle = m.bg; cx.beginPath(); cx.moveTo(x - 1.1, y - 1.5); cx.lineTo(x + 1.1, y - 1.5); cx.lineTo(x, y + .05); cx.fill(); font(F.txt, 2.45); const tw = cx.measureText(m.s).width; cx.lineWidth = .55; cx.lineJoin = 'round'; cx.strokeStyle = 'rgba(8,8,16,.85)'; cx.textAlign = 'center'; cx.strokeText(m.s, cl(x, tw / 2 + 1, w - tw / 2 - 1), y - 2.6); cx.fillStyle = '#fff'; cx.fillText(m.s, cl(x, tw / 2 + 1, w - tw / 2 - 1), y - 2.6); cx.restore(); }
        if (d.radar) TV.radar(d.radar, 1 - (d.lock || 0));
      },
      radar(r, a = 1) {
        if (a < .02) return; const w = W(), rw = w > 125 ? 32 : 25, rh = rw * 68 / 105, x = w / 2 - rw / 2, y = H - rh - 1.8, X = v => x + v / 105 * rw, Y = v => y + v / 68 * rh; cx.save(); cx.globalAlpha = a; cx.fillStyle = 'rgba(10,26,18,.50)'; cx.fillRect(x - .6, y - .6, rw + 1.2, rh + 1.2); cx.strokeStyle = 'rgba(255,255,255,.55)'; cx.lineWidth = .16; cx.strokeRect(x, y, rw, rh); cx.beginPath(); cx.moveTo(X(52.5), y); cx.lineTo(X(52.5), y + rh); cx.moveTo(X(61.65), Y(34)); cx.arc(X(52.5), Y(34), 9.15 / 105 * rw, 0, 7); for (const s of [0, 1]) { const u = s ? 88.5 : 0; cx.rect(X(u), Y(13.84), 16.5 / 105 * rw, 40.32 / 68 * rh); } cx.stroke();
        for (const s of [0, 1]) for (const p of r.p[s]) { cx.beginPath(); cx.arc(X(p[0]), Y(p[1]), p[2] ? .82 : .60, 0, 7); cx.fillStyle = kit(s); cx.fill(); cx.lineWidth = p[2] ? .26 : .13; cx.strokeStyle = p[2] ? '#fff' : 'rgba(255,255,255,.75)'; cx.stroke(); } cx.beginPath(); cx.arc(X(r.b[0]), Y(r.b[1]), .42, 0, 7); cx.fillStyle = '#fff'; cx.fill(); cx.lineWidth = .14; cx.strokeStyle = '#111'; cx.stroke(); cx.restore();
      },
      // a pause in play: half time, full time, the teams are walking out
      card(t, c, sub) { const w = W(), [s1, w1] = fit(t, F.big, 8.6, w * .8), [s2, w2] = sub ? fit(sub, F.txt, 3.3, w * .82) : [0, 0], m = Math.max(w1, w2) + 12, y = H * .5 - 9, h = sub ? 18.5 : 12.5; cx.save(); slab(w / 2 - m / 2 - 1.8, y, m, h, 'rgba(11,11,20,.90)'); tone('', .18); slab(w / 2 - m / 2 - 1.8, y, m, 1, c); font(F.big, s1); cx.textAlign = 'center'; cx.fillStyle = c; cx.fillText(t, w / 2, y + 9.6); if (sub) { font(F.txt, s2); cx.fillStyle = '#fff'; cx.fillText(sub, w / 2, y + 15.2); } cx.restore(); },
      // what the commentary says, for the full screen where the page's own text cannot be seen
      sub(t) { if (!t) return; const w = W(), [s, tw] = fit(t, F.txt, 2.7, w * .62), y = H - (w > 125 ? 25.5 : 21); cx.save(); font(F.txt, s); cx.textAlign = 'center'; cx.fillStyle = 'rgba(11,11,20,.62)'; slab(w / 2 - tw / 2 - 1.8, y - 3.2, tw + 3, 4.4, 'rgba(11,11,20,.62)'); cx.fillStyle = '#fff'; cx.fillText(t, w / 2, y); cx.restore(); },
      // ---- the match-up
      versus(tt, a) {
        if (a <= 0) return; const w = W(), e = calm() ? 1 : out(a), y = 17, h = 32, m = w / 2, half = m - 5; cx.save(); cx.globalAlpha = cl(a * 1.6); slab(-14 - (1 - e) * m, y, m + 11, h, INK); tone('', .22); slab(m + 1 + (1 - e) * m, y, m + 12, h, INK); tone('', .22); slab(-14 - (1 - e) * m, y, m + 11, 2, kit(0)); slab(m + 3.6 + (1 - e) * m + (h - 2) * SK - 2.6, y + h - 2, m + 12, 2, kit(1)); const side = (t, x, al) => { const n = t.name.replace(/ (Hypothesis|Hypo) FC$/, ''), rest = t.name.slice(n.length).trim(); const [s] = fit(n, F.big, 9.2, half - 8); font(F.big, s); cx.textAlign = al; cx.fillStyle = '#fff'; cx.fillText(n, x, y + 15.6); if (rest) words(rest, x, y + 20.4, F.it, 4, 'rgba(255,255,255,.82)', al, half - 8); words(t.form + '  ' + t.tac, x, y + 25.6, F.txt, 2.8, GOLD, al, half - 8); }; side(tt[0], m - 6.2 - (1 - e) * m, 'right'); side(tt[1], m + 7.6 + (1 - e) * m, 'left');
        cx.translate(m + .8, y + h / 2); cx.rotate(-.1); const s = calm() ? 1 : back(a * 1.2); cx.scale(s, s); font(F.big, 11.5); cx.textAlign = 'center'; cx.lineWidth = 2.6; cx.lineJoin = 'round'; cx.strokeStyle = INK; cx.strokeText('VS', 0, 4); cx.fillStyle = GOLD; cx.fillText('VS', 0, 4); cx.restore();
      },
      // ---- one player presented during the walk-out: name, place and the six values as a hexagon
      intro(p, tm, col) {
        TV.lower(1, tm.name, p.name, [p.pos, p.cap ? 'Captain' : ''].filter(Boolean).join(', '), col); const w = W(); cx.save(); const bx = w - 33, by = 13.5; slab(bx, by, 28, 35, INK); tone('', .18); slab(bx, by, 28, 1.3, col); words(String(p.ovr), bx + 7.2 + 5, by + 9.4, F.big, 8, p.ovr >= 90 ? GOLD : '#fff', 'center', 13); words('OVR', bx + 20, by + 8.9, F.it, 3.4, 'rgba(255,255,255,.75)', 'center');
        if (p.v && p.v.length === 6) TV.hex(bx + 15.4, by + 22.6, 8.4, p.v, p.gk ? ['DIV', 'HAN', 'KIC', 'REF', 'SPD', 'POS'] : ['PAC', 'SHO', 'PAS', 'DRI', 'DEF', 'PHY'], col); cx.restore();
      },
      hex(x, y, R, v, lb, col) { const P = (i, r) => { const a = -Math.PI / 2 + i * Math.PI / 3; return [x + Math.cos(a) * r, y + Math.sin(a) * r]; }, path = f => { cx.beginPath(); for (let i = 0; i < 6; i++) { const q = P(i, f(i)); if (i) cx.lineTo(q[0], q[1]); else cx.moveTo(q[0], q[1]); } cx.closePath(); }; for (const k of [1, .66, .33]) { path(() => R * k); cx.lineWidth = .14; cx.strokeStyle = 'rgba(255,255,255,.35)'; cx.stroke(); } path(i => R * cl((v[i] - 30) / 70, .06)); cx.globalAlpha = .55; cx.fillStyle = col; cx.fill(); cx.globalAlpha = 1; cx.lineWidth = .4; cx.strokeStyle = light(col) ? col : '#fff'; cx.stroke(); lb.forEach((l, i) => { const q = P(i, R + 2.6); words(l + ' ' + Math.round(v[i]), q[0], q[1] + .8, F.lab, 2.1, '#fff', 'center'); }); },
      // ---- both team sheets
      sheets(tt, LN, a) {
        const w = W(), pw = Math.min(46, w / 2 - 6); cx.save(); cx.globalAlpha = a; for (const ti of [0, 1]) { const x = w / 2 + (ti ? 2 : -pw - 3), L = LN[ti], h = 9 + L.length * 3.55; slab(x, 9.5, pw, h, INK); tone('', .14); slab(x, 9.5, pw, 1.1, kit(ti)); const s = h * SK, X = y => x + s * (1 - (y - 9.5) / h); words(tt[ti].name, X(14.5) + 2, 14.9, F.txt, 3.1, '#fff', 'left', pw - 13); words(tt[ti].form, X(14.5) + pw - 1.6, 14.9, F.it, 3.2, GOLD, 'right'); L.forEach((p, i) => { const y = 19.8 + i * 3.55, q = X(y); words(p.pos, q + 2, y, F.lab, 2.5, GOLD); words(p.name + (p.cap ? ' (C)' : ''), q + 8.4, y, F.txt, 2.6, '#fff', 'left', pw - 17); words(String(p.ovr), q + pw - 1.6, y, F.num, 2.9, p.ovr >= 90 ? GOLD : 'rgba(255,255,255,.8)', 'right'); }); } cx.restore(); TV.score({ sc: { a: tt[0].name, b: tt[1].name, ga: 0, gb: 0, min: 0 } });
      },
      // ---- from one picture to the next. k: 0 open .. 1 closed, way: 0 closing, 1 opening
      wipe(k, way) {
        k = cl(k); if (k <= 0) return; const w = W(); cx.save(); if (calm()) { cx.globalAlpha = k; cx.fillStyle = INK; cx.fillRect(-1, -1, w + 2, H + 2); cx.restore(); return; } const e = k * k * (3 - 2 * k), full = w + H * SK + 26, x0 = way ? mix(full, 0, e) : 0, L = full * (way ? 1 : e), s = H * SK; const band = (a, b, c) => { cx.beginPath(); cx.moveTo(a, -1); cx.lineTo(b, -1); cx.lineTo(b - s, H + 1); cx.lineTo(a - s, H + 1); cx.closePath(); cx.fillStyle = c; cx.fill(); };
        if (way) { band(x0 - 0, full + s, INK); tone('', .16); band(x0 - 9, x0 - 5, kit(0)); band(x0 - 5, x0, kit(1)); } else { band(-s, L - 9, INK); tone('', .16); band(L - 9, L - 5, kit(0)); band(L - 5, L, kit(1)); }
        cx.beginPath(); if (way) { cx.moveTo(x0, -1); cx.lineTo(w + 50, -1); cx.lineTo(w + 50, H + 1); cx.lineTo(x0 - s, H + 1); } else { cx.moveTo(-50, -1); cx.lineTo(L - 9, -1); cx.lineTo(L - 9 - s, H + 1); cx.lineTo(-50, H + 1); } cx.clip(); words('HYPO FC', w / 2, H / 2 + 5, F.big, 14, '#fff', 'center', w * .8); cx.restore();
      },
      // the same, when somebody has locked in: ink lines close on the middle of the picture until everything is his colour
      rush(k, way, pal, px = .5, py = .5) {
        k = cl(k); if (k <= 0) return; const w = W(), p = PAL[pal] || PAL.white; cx.save(); if (calm()) { cx.globalAlpha = k; cx.fillStyle = INK; cx.fillRect(-1, -1, w + 2, H + 2); cx.restore(); return; } const X = px * w, Y = py * H, R = Math.hypot(w, H), q = Math.floor(clock / 42), n = 74, hole = R * .62 * (1 - k) ** 1.25, rn = i => { const v = Math.sin((i * 12.9898 + q * 78.233)) * 43758.5453; return v - Math.floor(v); }; for (const [c, wd, o] of [[p[1], 1.0, 0], [INK, .72, 40]]) { cx.fillStyle = c; cx.beginPath(); for (let i = 0; i < n; i++) { const a = (i + rn(i + o)) / n * 6.283, h = hole * (.55 + 1.1 * rn(i + 9 + o)), b = (.012 + .05 * rn(i + 21 + o)) * wd * (.5 + 1.9 * k); cx.moveTo(X + Math.cos(a) * h, Y + Math.sin(a) * h); cx.lineTo(X + Math.cos(a - b) * R, Y + Math.sin(a - b) * R); cx.lineTo(X + Math.cos(a + b) * R, Y + Math.sin(a + b) * R); cx.closePath(); } cx.fill(); } if (k > .82) { cx.globalAlpha = (k - .82) / .18; cx.fillStyle = INK; cx.fillRect(-1, -1, w + 2, H + 2); } cx.restore();
      },
      note(t) { cx.clearRect(-1, -1, W() + 2, H + 2); cx.fillStyle = INK; cx.fillRect(-1, -1, W() + 2, H + 2); if (t) words(t, W() / 2, H / 2 + 1, F.txt, 3, 'rgba(255,255,255,.8)', 'center'); }
    };
    return TV;
  };
})();
