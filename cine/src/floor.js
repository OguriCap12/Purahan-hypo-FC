// Floodlights stand on all sides of a stadium, so every player has several soft shadows. The main one is real; the three
// weaker ones and the dark contact under the feet are drawn here: bones as soft capsules into one small top-down picture,
// one draw for everybody, and the grass reads it.
import * as THREE from 'three';
import { clamp } from './math.js';
export const FL = { m: { value: null }, a: { value: new THREE.Vector4(0, 0, 1, 0) } };
// where the three other lamp banks stand (direction to the lamp); the real shadow belongs to the fourth
const LAMP = [[-.80, .74, .56], [.62, .70, -.80], [-.66, .78, -.74]].map(v => [v[0] / v[1], v[2] / v[1]]);
// [bone a, bone b, radius at a, at b]
const LIMB = [[0, 4, .155, .115], [5, -1, .115, .105], [14, 15, .092, .066], [15, 16, .062, .046], [18, 19, .092, .066], [19, 20, .062, .046], [7, 8, .056, .046], [8, 9, .046, .040], [11, 12, .056, .046], [12, 13, .046, .040]];
const MAX = 27 * (LIMB.length * 3 + 5);
export class Floor {
  constructor(tier) {
    const n = tier === 'low' ? 384 : tier === 'balanced' ? 512 : tier === 'high' ? 768 : 1024; this.rt = new THREE.WebGLRenderTarget(n, n, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false }); FL.m.value = this.rt.texture; this.n = n; this.list = [];
    const g = this.g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3)); g.setIndex([0, 1, 2, 2, 1, 3]); this.A = new Float32Array(MAX * 4); this.B = new Float32Array(MAX * 4); this.ia = new THREE.InstancedBufferAttribute(this.A, 4); this.ib = new THREE.InstancedBufferAttribute(this.B, 4); this.ia.setUsage(THREE.DynamicDrawUsage); this.ib.setUsage(THREE.DynamicDrawUsage); g.setAttribute('a', this.ia); g.setAttribute('b', this.ib); g.instanceCount = 0;
    // a capsule between two points on the grass; the edge gets softer the higher the limb is above the ground
    const m = new THREE.ShaderMaterial({ uniforms: { v: FL.a }, vertexShader: 'attribute vec4 a,b;uniform vec4 v;varying vec2 p;varying vec4 q;varying vec3 w;flat varying int ch;void main(){vec2 d=b.xy-a.xy;float l=length(d);d=l>1e-4?d/l:vec2(1.,0.);vec2 n=vec2(-d.y,d.x);float r=max(a.z,b.z),e=fract(b.w)*1.0,R=r+e*2.+.01;vec2 c=(a.xy+b.xy)*.5+d*position.x*(l*.5+R)+n*position.y*R;p=vec2(position.x*(l*.5+R)+l*.5,position.y*R);q=vec4(l,a.z,b.z,e);ch=int(floor(b.w));w=vec3(a.w,0.,0.);gl_Position=vec4((c-v.xy)/v.z,0.,1.);}', fragmentShader: 'varying vec2 p;varying vec4 q;varying vec3 w;flat varying int ch;void main(){float t=clamp(p.x/max(q.x,1e-4),0.,1.);float d=length(p-vec2(t*q.x,0.))-mix(q.y,q.z,t);float k=(1.-smoothstep(-q.w*.9,q.w*1.6+.004,d))*w.x;gl_FragColor=ch==0?vec4(k,0.,0.,0.):ch==1?vec4(0.,k,0.,0.):ch==2?vec4(0.,0.,k,0.):vec4(0.,0.,0.,k);}', depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });
    this.sc = new THREE.Scene(); this.sc.background = null; const o = new THREE.Mesh(g, m); o.frustumCulled = false; this.sc.add(o); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.k = 0; this.cc = new THREE.Color();
  }
  begin() { this.k = 0; this.list.length = 0; }
  put(ax, az, ra, bx, bz, rb, ch, soft, w) { const i = this.k * 4; if (this.k >= MAX) return; this.k++; const A = this.A, B = this.B; A[i] = ax; A[i + 1] = az; A[i + 2] = ra; A[i + 3] = w; B[i] = bx; B[i + 1] = bz; B[i + 2] = rb; B[i + 3] = ch + clamp(soft, .004, .98); }
  // P: joint positions of one body
  body(P, k = 1) {
    for (let l = 0; l < 3; l++) { const [sx, sz] = LAMP[l]; for (const [a, b, ra, rb] of LIMB) { const ax = P[a * 3], ay = Math.max(0, P[a * 3 + 1] + (a === 5 ? .06 : 0)), az = P[a * 3 + 2]; let bx, by, bz; if (b < 0) { bx = ax; by = ay + .09; bz = az; } else { bx = P[b * 3]; by = Math.max(0, P[b * 3 + 1]); bz = P[b * 3 + 2]; } this.put(ax - sx * ay, az - sz * ay, ra * k, bx - sx * by, bz - sz * by, rb * k, l, .012 + .045 * (ay + by) * .5, 1); } }
    for (const [f, t] of [[16, 17], [20, 21]]) { const h = Math.max(0, P[f * 3 + 1] - .10), w = clamp(1 - h * 3.2); if (w > .02) this.put(P[f * 3], P[f * 3 + 2], .055 * k, P[t * 3], P[t * 3 + 2], .050 * k, 3, .05 + h * .3, .95 * w); }
    { const h = P[1], w = clamp(1.35 - h * .75); this.put(P[0], P[2], .16 * k, (P[48] + P[60]) / 2, (P[50] + P[62]) / 2, .15 * k, 3, .22 + .10 * h, .42 * w); if (h < .55) this.put(P[0], P[2], .14 * k, P[12], P[14], .13 * k, 3, .09, .9); }
  }
  ball(x, y, z, r = .11) { for (let l = 0; l < 3; l++) this.put(x - LAMP[l][0] * y, z - LAMP[l][1] * y, r * .95, x - LAMP[l][0] * y, z - LAMP[l][1] * y, r * .95, l, .010 + .04 * y, 1); const w = clamp(1 - (y - r) * 2.6); if (w > .02) this.put(x, z, r * .55, x, z, r * .55, 3, .05 + y * .2, w); }
  draw(R, x, z, r) { const a = FL.a.value, q = r * 2 / this.n; a.set(Math.round(x / q) * q, Math.round(z / q) * q, r, 1); this.g.instanceCount = this.k; const upd = this.ia.updateRanges || null; this.ia.needsUpdate = this.ib.needsUpdate = true; if (upd) { this.ia.clearUpdateRanges(); this.ib.clearUpdateRanges(); this.ia.addUpdateRange(0, this.k * 4); this.ib.addUpdateRange(0, this.k * 4); } const sh = R.shadowMap.autoUpdate, nu = R.shadowMap.needsUpdate, ac = R.getClearAlpha(); R.getClearColor(this.cc); R.shadowMap.autoUpdate = false; R.shadowMap.needsUpdate = false; R.setClearColor(0x000000, 0); R.setRenderTarget(this.rt); R.clear(true, false, false); if (this.k) R.render(this.sc, this.cam); R.setClearColor(this.cc, ac); R.shadowMap.autoUpdate = sh; R.shadowMap.needsUpdate = nu; }
  dispose() { this.rt.dispose(); this.g.dispose(); }
}
// read by the pitch and the blades of grass: x = how much light is left, y = contact dark
export const FLP = `uniform sampler2D uFl;uniform vec4 uFa;vec2 floorSh(vec2 p){vec2 u=(p-uFa.xy)/uFa.z*.5+.5;vec2 e=smoothstep(vec2(0.),vec2(.04),u)*smoothstep(vec2(1.),vec2(.96),u);vec4 s=texture2D(uFl,u)*e.x*e.y*uFa.w;return vec2(1.-dot(s.rgb,vec3(.155,.145,.135)),1.-.62*s.a);}`;

// What a match does to the ground: slides, divots and stud marks stay where they happened until the final whistle.
// r: grass torn open, g: grass pressed flat (it shines)
export const WR = { value: null };
export class Wear {
  constructor() {
    this.rt = new THREE.WebGLRenderTarget(1024, 512, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false }); WR.value = this.rt.texture; this.q = []; this.clean = true;
    const m = this.m = new THREE.ShaderMaterial({ uniforms: { a: { value: new THREE.Vector4() }, b: { value: new THREE.Vector4() } }, vertexShader: 'uniform vec4 a,b;varying vec2 v;void main(){vec2 d=normalize(a.zw-a.xy+vec2(1e-5,0.)),n=vec2(-d.y,d.x);float l=distance(a.xy,a.zw)*.5+b.x*1.5;vec2 c=(a.xy+a.zw)*.5+d*position.x*l+n*position.y*b.x*1.5;v=vec2(position.x*l,position.y*b.x*1.5);gl_Position=vec4((c+vec2(3.5,4.))/vec2(112.,76.)*2.-1.,0.,1.);}', fragmentShader: 'uniform vec4 a,b;varying vec2 v;float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5);}float n(vec2 x){vec2 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}void main(){float l=distance(a.xy,a.zw)*.5,t=clamp(v.x,-l,l),d=length(v-vec2(t,0.))/b.x,u=(t+l)/(2.*l+.001),g=n(v*vec2(3.,9.)+a.xy*7.)*.7+n(v*vec2(9.,22.)+a.zw*3.)*.4,k=(1.-smoothstep(.35,1.25,d+(.5-g)*.7))*mix(.65,1.,u);gl_FragColor=vec4(k*b.y*smoothstep(.25,.7,g+.15),k*b.z,0.,1.);}', depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
    this.sc = new THREE.Scene(); const o = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); o.frustumCulled = false; this.sc.add(o); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.cc = new THREE.Color();
  }
  // from (x,z) to (x2,z2), width w, torn open t, pressed p
  mark(x, z, x2, z2, w = .2, t = .6, p = .3) { if (this.q.length < 24) this.q.push([x, z, x2, z2, w, t, p]); }
  reset() { this.clean = true; this.q.length = 0; }
  // whoever slides over the grass on his knees, hip or chest leaves a track. P: joints of one body, key: whose, t: seconds
  body(P, key, t) {
    const M = this.M || (this.M = new WeakMap()); let o = M.get(key); if (!o) M.set(key, o = { t: -9, p: [0, 0, 0, 0, 0, 0] }); const dt = t - o.t, J = [[15, .17, .085, .55], [19, .17, .085, .55], [0, .34, .26, .42]]; if (dt < 0 || dt > .25) { o.t = t; J.forEach(([b], i) => { o.p[i * 2] = P[b * 3]; o.p[i * 2 + 1] = P[b * 3 + 2]; }); return; } if (dt < .045) return; o.t = t;
    J.forEach(([b, h, w, k], i) => { const x = P[b * 3], y = P[b * 3 + 1], z = P[b * 3 + 2], dx = x - o.p[i * 2], dz = z - o.p[i * 2 + 1], v = Math.hypot(dx, dz) / dt; if (y < h && v > 1.1 && v < 12) this.mark(o.p[i * 2], o.p[i * 2 + 1], x, z, w, k * clamp(v / 4), .5); o.p[i * 2] = x; o.p[i * 2 + 1] = z; });
  }
  draw(R) { if (!this.clean && !this.q.length) return; const sh = R.shadowMap.autoUpdate, nu = R.shadowMap.needsUpdate, ac = R.autoClear, al = R.getClearAlpha(); R.getClearColor(this.cc); R.shadowMap.autoUpdate = false; R.shadowMap.needsUpdate = false; R.setRenderTarget(this.rt); R.setClearColor(0x000000, 0); if (this.clean) { R.clear(true, false, false); this.clean = false; } R.autoClear = false; for (const q of this.q) { this.m.uniforms.a.value.set(q[0], q[1], q[2], q[3]); this.m.uniforms.b.value.set(q[4], q[5], q[6], 0); R.render(this.sc, this.cam); } this.q.length = 0; R.autoClear = ac; R.setClearColor(this.cc, al); R.shadowMap.autoUpdate = sh; R.shadowMap.needsUpdate = nu; }
  dispose() { this.rt.dispose(); }
}
