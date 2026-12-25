// The auction, held at night on the pitch: a made-up auctioneer at his desk, the player on the block in front of a big screen, the managers
// at their desks. The page says what the server decided (update); nothing in here decides anything.
import * as THREE from 'three';
import { Show } from './show.js';
import { Actor, hand } from './actor.js';
import { clip } from './anim.js';
import { B } from './body.js';
import { backdrop } from './mats.js';
import { clamp, lerp, ss, s5 } from './math.js';
const P0 = [50.1, 31], MX = 52.7, SX = 53.1, AU = [57.1, 30.3], C = B.chest || 3, F = '"Barlow Condensed",system-ui,Roboto,Arial,sans-serif', AUCT = { name: 'The auctioneer', male: true, skin: '#c98b62', role: 'mgr', side: 0 };
const box = (w, h, d, c, r = .5) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), backdrop(new THREE.MeshStandardMaterial({ color: c, roughness: r }), .4)); m.castShadow = m.receiveShadow = true; return m; };
const paint = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
const text = (g, s, x, y, z, w, col, al = 'left', max) => { g.font = `${w} ${z}px ${F}`; g.textAlign = al; g.textBaseline = 'alphabetic'; g.fillStyle = col; g.fillText(s, x, y, max); };
// the arm with the club's paddle, and the arm with the gavel
const up = (a, b, t, w) => { b.fingers(1, 'fist', .4); hand(b, 1, C, [.27, .40 + .015 * Math.sin(t * 3), .20], w, { f: [.02, 1, .08], n: [0, 0, 1], e: [.9, -.6, 0] }); };
const knock = (a, b, t, w, o) => { const k = o.hit ? s5(.0, .20, t) - s5(.20, .29, t) : 0; b.fingers(1, 'fist', .4); hand(b, 1, C, [.17, -.20 + .42 * k, .40 - .06 * k], w, { f: [-.1, .25 + .5 * k, 1], n: [-1, .1, 0], e: [.7, -.9, -.2] }); };
export class Hall extends Show {
  constructor(eng, o) { super(eng, { type: 'hall', name: '', dur: 1e9, seed: 5 }); this.o = o; this.showBall = false; this.t = 0; this.v = {}; this.shots = [{ dur: 1e6, r0: 0, r1: 1e6, s0: 0, s1: 1e6, rate: 1, hide: new Set(), cam: (u, s) => this.view(s) }]; this.T = 1e6; this.cheer = [[0, .12]]; this.cam = { k: 'wide', t: 0 }; }
  // one person, never taken for somebody else: a player can come back in the last round
  async man(d) { const sp = this.spec(d); if (d.num) sp.num = d.num; const per = await this.e.ward.get(sp, true); await this.e.ward.get(sp, false); const a = new Actor(per); a.reset(); a.d = d; a.near = true; return a; }
  dress(q) { return { name: q.n, side: 0, role: q.gk ? 'gk' : 'player', num: q.num, sp: { kit: q.kit, accent: q.kit.s, club: q.club, num: q.num } }; }
  async open() {
    const st = this.st, M = this.o.clubs, n = M.length; this.at = M.map((c, i) => { const f = i - (n - 1) / 2; return [MX + f * 1.75, 37.7 - Math.abs(f) * .28]; });
    this.au = await this.man({ ...AUCT, sp: { kit: { s: '#20232b', d: '#c9a24b', sh: '#222', so: '#111' }, accent: '#c9a24b' } }); this.A.push(this.au); this.au.tr.idle('idle', -1, AU[0], AU[1], -.22); this.au.act(knock, -1, 1e6, { fi: .01 });
    this.mg = []; for (let i = 0; i < n; i++) { const c = M[i], [x, z] = this.at[i], a = await this.man({ name: c.mgr || c.name, side: 0, role: 'mgr', sp: { accent: c.kit.s, kit: { s: ['#1b2233', '#2b2f3a', '#23262e', '#2a2438', '#1f2d2b', '#2d2622'][i % 6], d: c.kit.s, sh: '#222', so: '#111' } } }); a.tr.idle(i % 3 === 1 ? 'folded' : 'idle', -1, x, z, Math.PI, .3, { phase: i * .23 }); a.look(-1, () => this.pl ? this.pl.headAt() : this.au.headAt(), .7, .4); this.A.push(a); this.mg.push(a); }
    // desks: a dark wood top, the club's colours in front
    const keep = (m, x, y, z, r = 0) => { this.prop(m, () => { }); m.position.set(x, y, z); m.rotation.y = r; return m; };
    M.forEach((c, i) => { const [x, z] = this.at[i]; keep(box(1.15, 1.0, .42, '#12161f'), x, .5, z - .62); keep(box(1.25, .05, .52, '#4a3322', .35), x, 1.02, z - .62); const pl = new THREE.Mesh(new THREE.PlaneGeometry(1.09, .84), new THREE.MeshStandardMaterial({ roughness: .6, map: paint(512, 394, (g, w, h) => { g.fillStyle = c.kit.s; g.fillRect(0, 0, w, h); g.fillStyle = c.kit.d; g.beginPath(); g.moveTo(w * .72, 0); g.lineTo(w, 0); g.lineTo(w, h); g.lineTo(w * .55, h); g.fill(); text(g, c.short.toUpperCase(), 28, h * .60, 130, 800, c.on || '#fff', 'left', w - 60); text(g, String(c.mgr || '').toUpperCase(), 30, h * .84, 54, 700, c.on || '#fff', 'left', w - 60); }) })); keep(pl, x, .53, z - .835, Math.PI); });
    keep(box(1.15, 1.08, .5, '#2a1c12', .4), AU[0] - .12, .54, AU[1] + .62, -.22); keep(box(1.30, .06, .66, '#5a3c25', .3), AU[0] - .12, 1.10, AU[1] + .60, -.22); keep(box(.20, .03, .20, '#3a2415', .3), AU[0] - .30, 1.14, AU[1] + .52, -.22);
    { const pl = new THREE.Mesh(new THREE.PlaneGeometry(1.0, .7), new THREE.MeshStandardMaterial({ roughness: .5, map: paint(512, 358, (g, w, h) => { g.fillStyle = '#1b120b'; g.fillRect(0, 0, w, h); g.strokeStyle = '#c9a24b'; g.lineWidth = 8; g.strokeRect(16, 16, w - 32, h - 32); text(g, 'HYPO FC', w / 2, h * .52, 118, 800, '#e6c676', 'center'); text(g, 'PLAYER AUCTION', w / 2, h * .78, 58, 700, '#e6c676', 'center'); }) })); keep(pl, AU[0] - .12 - .06, .56, AU[1] + .885, -.22).position.x += -.055 + .055; pl.position.x = AU[0] - .12 - Math.sin(.22) * .262; pl.position.z = AU[1] + .62 + Math.cos(.22) * .262; }
    const wood = backdrop(new THREE.MeshStandardMaterial({ color: '#6b4527', roughness: .3 }), .4), gv = this.gv = new THREE.Group(), hd = new THREE.Mesh(new THREE.CylinderGeometry(.036, .036, .13, 14), wood), sh = new THREE.Mesh(new THREE.CylinderGeometry(.010, .013, .26, 8), wood); hd.position.y = .22; hd.rotation.x = Math.PI / 2; sh.position.y = .10; gv.add(hd, sh); this.prop(gv, g => this.hold(g, this.au, .02));
    this.pd = M.map((c, i) => { const g = new THREE.Group(), d = new THREE.Mesh(new THREE.CylinderGeometry(.15, .15, .014, 28), new THREE.MeshStandardMaterial({ color: c.kit.s, roughness: .5 })), h = new THREE.Mesh(new THREE.CylinderGeometry(.013, .013, .22, 8), wood); d.rotation.x = Math.PI / 2; d.position.y = .27; h.position.y = .05; g.add(d, h); this.prop(g, q => { if (!(this.t < (this.mg[i].up || 0))) return false; this.hold(q, this.mg[i], .02); q.quaternion.identity(); }); return g; });
    // the big screen behind the player
    this.sc = document.createElement('canvas'); this.sc.width = 1024; this.sc.height = 576; this.stx = new THREE.CanvasTexture(this.sc); this.stx.colorSpace = THREE.SRGBColorSpace; this.stx.anisotropy = 4; keep(box(5.5, 3.18, .22, '#0b0d12', .4), SX, 2.42, 27.4); for (const s of [-1, 1]) keep(box(.16, 2.2, .16, '#0b0d12'), SX + s * 2.2, .9, 27.3); const pn = new THREE.Mesh(new THREE.PlaneGeometry(5.25, 2.953), new THREE.MeshBasicMaterial({ map: this.stx, toneMapped: false, color: new THREE.Color(.85, .85, .85) })); keep(pn, SX, 2.42, 27.52); this.board();
    st.boardText(['HYPO FC', 'PLAYER AUCTION', 'HYPO LEAGUE', 'PLAYER AUCTION'], '#c9a24b', '#7a5a1e'); st.screen({ a: 'HYPO', b: 'FC', ca: '#c9a24b', cb: '#20232b', msg: 'AUCTION' }); this.ready = true; if (this.v.ph) this.update(this.v, 1);
  }
  hold(g, a, y) { const p = a.body.at(B.handR, -.012, -.075, .012, [0, 0, 0]), d = a.body.dir(B.handR, 0, 0, 1, [0, 0, 0]); g.position.set(p[0], p[1] + y, p[2]); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(d[0], Math.abs(d[1]) + .35, d[2]).normalize()); }
  // what is up on the screen: rating, name, position, the six ratings, the price
  board() { const v = this.v, m = v.man, g = this.sc.getContext('2d'), W = 1024, H = 576, k = JSON.stringify([m && m.n, v.p, v.w, v.ph, v.set]); if (k === this.bk) return; this.bk = k; g.fillStyle = '#0a0d14'; g.fillRect(0, 0, W, H); const col = m ? m.kit.s : '#c9a24b'; { const q = g.createLinearGradient(0, 0, W, H); q.addColorStop(0, col); q.addColorStop(.55, '#0a0d14'); g.globalAlpha = .55; g.fillStyle = q; g.fillRect(0, 0, W, H); g.globalAlpha = 1; }
    if (!m || v.ph === 'set' || v.ph === 'hello' || v.ph === 'done') { text(g, v.ph === 'done' ? 'THE SQUADS ARE COMPLETE' : v.ph === 'set' ? 'NEXT' : 'HYPO FC', W / 2, 220, 90, 700, '#e6c676', 'center', 940); text(g, v.ph === 'done' ? 'KICK-OFF NEXT' : v.ph === 'set' ? String(v.set || '').toUpperCase() : 'PLAYER AUCTION', W / 2, 390, 170, 800, '#fff', 'center', 940); this.stx.needsUpdate = true; return; }
    text(g, m.ovr, 48, 196, 210, 800, '#fff'); text(g, m.pos, 52, 262, 70, 700, '#e6c676'); const nx = 78 + (g.font = `800 210px ${F}`, g.measureText(m.ovr).width); text(g, m.n.toUpperCase(), nx, 150, 128, 800, '#fff', 'left', 980 - nx); text(g, m.club.toUpperCase(), nx + 4, 214, 48, 700, 'rgba(255,255,255,.75)', 'left', 960 - nx);
    m.v.forEach((x, i) => { const X = 52 + (i % 3) * 318, Y = 356 + (i / 3 | 0) * 62; text(g, x, X, Y, 58, 800, '#fff'); text(g, m.lab[i].toUpperCase(), X + 82, Y - 4, 38, 700, 'rgba(255,255,255,.72)', 'left', 220); });
    const c = v.w >= 0 && this.o.clubs[v.w]; g.fillStyle = c ? c.kit.s : 'rgba(255,255,255,.12)'; g.fillRect(0, 456, W, 120); const on = c ? c.on || '#fff' : '#fff'; text(g, v.ph === 'sold' ? 'SOLD' : v.ph === 'unsold' ? 'UNSOLD' : c ? 'BID' : 'FROM', 48, 540, 74, 800, on); text(g, v.ph === 'unsold' ? '' : v.p, 420, 548, 100, 800, on, 'center'); if (c) text(g, c.short.toUpperCase(), W - 44, 540, 74, 800, on, 'right', 440); this.stx.needsUpdate = true; }
  cut(k, i, hold) { this.cam = { k, i, t: this.t, until: this.t + (hold || 0) }; }
  // the state from the server; only what changed since the last one is played
  update(v, first) {
    const o = this.v, t = this.t; this.v = v; if (!this.ready) return; const fresh = first || v.lot !== o.lot || v.rd !== o.rd, calls = v.log || 0; this.board();
    if (v.next) this.fit(v.next); if (v.man && (fresh || !this.pl) && ['bid', 'sold', 'unsold'].includes(v.ph)) this.enter(v.man, first);
    if (v.ph !== o.ph || first) { if (v.ph === 'hello' || v.ph === 'done') this.cut('wide'); if (v.ph === 'set') { this.off(); this.cut('room'); this.au.talk(t + .2, t + 2.6, 1); }
      if (v.ph === 'sold' && !first) { const m = this.mg[v.w]; this.au.act(knock, t, t + .55, { fi: .08, hit: 1 }); this.e.play('gavel'); this.cut('gavel', 0, .95); this.then = [['mgr', v.w, 1.7], ['man', 0, 0]]; if (m) { m.up = 0; m.acts = m.acts.filter(a => a.f !== up); m.act('fists', t + .9, t + 2.6); m.face(t + .8, t + 2.8, { smile: 1, open: .4 }); } this.mg.forEach((q, i) => { if (i !== v.w) q.act('clap', t + 1.0 + i * .13, t + 3.0, { f: 2 + i * .12 }); }); this.e.play('clap'); if (this.pl) { this.pl.act('wave', t + 1.6, t + 3.4); this.pl.face(t + .6, t + 4, { smile: 1 }); } }
      if (v.ph === 'unsold' && !first) { this.au.act(knock, t, t + .5, { fi: .08, hit: 1 }); this.e.play('gavel'); this.cut('auct', 0, 0); } }
    if (v.ph === 'bid' && !first && !fresh && calls && (v.p !== o.p || v.w !== o.w) && v.w >= 0) { const m = this.mg[v.w]; m.up = t + 1.35; m.acts = m.acts.filter(a => a.f !== up); m.act(up, t, t + 1.15, { fi: .22, fo: .25 }); m.face(t, t + 1.3, { smile: .3, browUp: .3 }); this.au.talk(t + .35, t + 1.5, 1); this.au.look(t + .1, m, 1, .15); this.au.act('point', t + .15, t + .8, { left: 1, to: () => m.headAt() }); if (t - this.cam.t > 1.5) { this.cut('mgr', v.w, 1.5); this.then = [[this.turn = this.turn === 'man' ? 'auct' : 'man', 0, 0]]; } }
    if (v.ph === 'bid' && v.left < 3500 && this.warn !== v.p + '|' + v.lot && !first) { this.warn = v.p + '|' + v.lot; this.au.talk(t, t + 1.4, .9); if (t - this.cam.t > 2) this.cut('auct'); }
  }
  // the next one is dressed while the bidding goes on
  fit(q) { const k = q.n; if (this.nk === k) return; this.nk = k; this.np = this.man(this.dress(q)).catch(() => null); }
  async enter(q, still) { const k = q.n; if (this.pk === k) return; this.pk = k; const wait = this.nk === k && this.np ? this.np : this.man(this.dress(q)); this.off(); const a = await wait; if (this.closed || this.pk !== k || !a) return; const t = this.t; a.reset(); this.pl = a; if (still) a.tr.idle('idle', t - 1, P0[0], P0[1], 0); else { a.tr.move(t - .1, t + 2.5, [[P0[0] - 3.4, P0[1] - .5], [P0[0] - 1.2, P0[1] - .2], P0]); a.tr.idle(['idle', 'behind', 'akimbo'][k.length % 3], t + 2.4, P0[0], P0[1], 0, .5); } a.look(t - 1, [P0[0], 1.6, 40], .6, .3); a.face(t, t + 1e5, { smile: .25 }); this.A.push(a); this.cut('man', 0, 2.8); this.then = null; this.e.ward.trim(new Set([...this.A.map(x => x.per)])); }
  off() { if (this.pl) { this.pl.per.group.visible = false; this.A = this.A.filter(a => a !== this.pl); this.pl = null; } }
  view(s) {
    const c = this.cam, q = this.then; if (q && q.length && c.until && s >= c.until) { const [k, i, h] = q.shift(); this.cut(k, i, h); } else if (!q && c.k === 'mgr' && c.until && s > c.until) this.cut('man'); const n = this.cam, a = clamp((s - n.t) / 14), e = this.e.calm ? 0 : a * (2 - a), r = this.pl ? this.root(this.pl, s) : { x: P0[0], z: P0[1] };
    if (n.k === 'man' && !this.pl) n.k = 'auct';
    switch (n.k) {
      case 'man': return { p: [r.x * .4 + P0[0] * .6 + .85 - .3 * e, 1.52, r.z + 5.2 - .7 * e], t: [P0[0] + 1.32, 1.86, P0[1]], fov: 37, focus: this.pl, blur: .45, r: 4, hand: .5 };
      case 'auct': return { p: [AU[0] - 1.5 + .25 * e, 1.62, AU[1] + 3.5 - .4 * e], t: [AU[0] - .15, 1.42, AU[1]], fov: 34, focus: this.au, blur: .7, r: 3.4, hand: .5 };
      case 'gavel': return { p: [AU[0] - .95, 1.46, AU[1] + 2.0], t: [AU[0] - .12, 1.36, AU[1] + .2], fov: 38, focus: this.au, blur: .9, r: 2.6, hand: .8 };
      case 'mgr': { const m = this.at[n.i] || this.at[0], d = n.i % 2 ? .75 : -.75; return { p: [m[0] + d - .2 * d * e, 1.62, m[1] - 3.0], t: [m[0], 1.50, m[1]], fov: 36, focus: this.mg[n.i], blur: .8, r: 3.4, hand: .7 }; }
      case 'room': return { p: [MX - 3.4 + 1.6 * e, 2.0, 32.6], t: [MX, 1.15, 37.6], fov: 50, r: 7, hand: .4 };
      default: return { p: [MX - 5.2 + 3.4 * e, 3.3 - .5 * e, 43.6 - 1.2 * e], t: [MX + .8, 1.75, 30.5], fov: 42, r: 9, hand: .3 };
    }
  }
  run(now) { const dt = this.last == null ? 0 : Math.min(.1, Math.max(0, (now - this.last) / 1000)); this.last = now; this.t += dt; for (const a of this.A) { if (a.acts.length > 6) a.acts = a.acts.filter(x => x.t1 + x.fo > this.t); if (a.looks.length > 8) a.looks.splice(0, a.looks.length - 4); if (a.talks.length > 8) a.talks.splice(0, 4); if (a.faces.length > 10) a.faces = a.faces.filter(x => x.t1 + x.fo > this.t); } this.frame(this.t, null); }
}
