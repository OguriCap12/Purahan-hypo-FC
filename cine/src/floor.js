// Four lamp banks light the pitch, so everybody stands in the middle of four soft shadows. All four are drawn here, from the
// bones, as soft capsules lying on the grass: one draw for everybody, seen through the camera itself, so a shadow is as sharp
// as the picture everywhere, from a boot in close-up to the far corner. An edge is crisp where the limb touches the grass and
// melts with its height. The grass reads the result once: no gaps at the boots, no noise, no edge of a shadow map.
import * as THREE from 'three';
import { clamp } from './math.js';
// x, z, height of the banks: far out and high up, so the shadows turn a little from one end of the pitch to the other.
// The first one is the main lamp: its shadows on people and things are real (stage.js).
export const LAMP = [[172, 146, 180], [-70, 150, 172], [176, -80, 166], [-74, -72, 176]];
const POW = [.30, .235, .22, .245]; // how much of the lamp light on the grass comes from each
const IL = { value: LAMP.map(l => new THREE.Vector3(l[0], l[1], 1 / l[2])) };
export const FL = { m: { value: null }, v: { value: new THREE.Matrix4() }, d: { value: new THREE.Matrix4() }, c: { value: new THREE.Color() }, a: { value: new THREE.Color() } };
export const FLU = { uFl: FL.m, uFv: FL.v, uLm: FL.d, uLc: FL.c, uAm: FL.a };
export const toLamp = (i, x, z, o) => o.set(LAMP[i][0] - x, LAMP[i][2], LAMP[i][1] - z).normalize();
const MAX = 27 * 20 + 120, SOFT = .078, MARGIN = 1.05;
export class Floor {
  constructor(tier) {
    this.q = tier === 'low' ? .6 : tier === 'balanced' ? .8 : 1; this.rt = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false }); FL.m.value = this.rt.texture;
    // one record is one limb: a = x, height, z, radius at one end, b = the same at the other end; the graphics chip draws each four times, once per lamp
    const g = this.g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3)); g.setIndex([0, 1, 2, 2, 1, 3]); this.A = new Float32Array(MAX * 4); this.B = new Float32Array(MAX * 4); this.ia = new THREE.InstancedBufferAttribute(this.A, 4, false, 4); this.ib = new THREE.InstancedBufferAttribute(this.B, 4, false, 4); this.ia.setUsage(THREE.DynamicDrawUsage); this.ib.setUsage(THREE.DynamicDrawUsage); g.setAttribute('a', this.ia); g.setAttribute('b', this.ib); g.instanceCount = 0;
    // a radius below zero marks the dark right under a sole: it counts for all lamps at once, and its heights are strengths instead
    const m = this.m = new THREE.ShaderMaterial({ uniforms: { v: FL.v, l: IL, px: { value: 0 }, far: { value: 0 } }, vertexShader: `attribute vec4 a,b;uniform mat4 v;uniform vec3 l[4];uniform float px,far;varying vec2 p;varying vec3 q;varying vec4 w;flat varying vec4 ch;
void main(){int i=gl_InstanceID&3;bool dk=b.w<0.;if(dk&&i>0){gl_Position=vec4(2.,2.,2.,1.);return;}vec2 s=dk?vec2(0.):(l[i].xy-a.xz)*l[i].z,A=a.xz-s*a.y,B=b.xz-s*b.y,d=B-A;float ln=length(d);d=ln>1e-4?d/ln:vec2(1.,0.);vec2 n=vec2(-d.y,d.x);float e=px*max((v*vec4(A.x,0.,A.y,1.)).w,.1),ra=max(a.w,e*1.1),rb=max(abs(b.w),e*1.1);
w=dk?vec4(vec2(.014)+.62*ra+e,a.y,b.y):vec4(.007+${SOFT}*vec2(a.y,b.y)+e,1.,1.);float R=max(ra+w.x,rb+w.y);p=vec2(position.x*(ln*.5+R)+ln*.5,position.y*R);q=vec3(ln,ra,rb);vec2 c=(A+B)*.5+d*position.x*(ln*.5+R)+n*p.y;ch=dk?vec4(1.+.5*far):.75*(1.+.18*far)*vec4(i==0,i==1,i==2,i==3);gl_Position=v*vec4(c.x,0.,c.y,1.);}`, fragmentShader: `varying vec2 p;varying vec3 q;varying vec4 w;flat varying vec4 ch;float S(float u){u=clamp(u*.5+.5,0.,1.);return u*u*(3.-2.*u);}
void main(){float t=clamp(p.x/max(q.x,1e-4),0.,1.),d=length(vec2(p.x-t*q.x,p.y)),r=mix(q.y,q.z,t),e=mix(w.x,w.y,t);gl_FragColor=ch*max(0.,S((r-d)/e)+S((r+d)/e)-1.)*mix(w.z,w.w,t);}`, side: THREE.DoubleSide, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });
    this.sc = new THREE.Scene(); this.sc.background = null; const o = new THREE.Mesh(g, m); o.frustumCulled = false; this.sc.add(o); this.k = 0; this.cc = new THREE.Color(); this.mg = new THREE.Matrix4().makeScale(1 / MARGIN, 1 / MARGIN, 1);
  }
  size(w, h) { this.rt.setSize(Math.max(2, Math.ceil(w * this.q)), Math.max(2, Math.ceil(h * this.q))); }
  begin() { this.k = 0; }
  // a limb between two points; whatever lies on the grass also gets its dark line there
  limb(ax, ay, az, ar, bx, by, bz, br, on = 1) {
    if (this.k >= MAX) return; const i = this.k++ * 4, A = this.A, B = this.B; A[i] = ax; A[i + 1] = Math.max(0, ay); A[i + 2] = az; A[i + 3] = ar; B[i] = bx; B[i + 1] = Math.max(0, by); B[i + 2] = bz; B[i + 3] = br;
    if (on) { const u = clamp(1 - (ay - ar) * 11), w = clamp(1 - (by - br) * 11); if (u + w > .04) this.dark(ax, az, bx, bz, Math.max(ar, br) * .80, u * on, w * on); }
  }
  dark(ax, az, bx, bz, r, u, w) { if (this.k >= MAX) return; const i = this.k++ * 4, A = this.A, B = this.B; A[i] = ax; A[i + 1] = u; A[i + 2] = az; A[i + 3] = r; B[i] = bx; B[i + 1] = w; B[i + 2] = bz; B[i + 3] = -r; }
  // P: joint positions of one body (see B in body.js)
  body(P, k = 1) {
    this.limb(P[42], P[43], P[44], .122 * k, P[54], P[55], P[56], .122 * k);
    for (const s of [0, 1]) {
      const h = s ? 54 : 42, a = s ? 33 : 21, c = a + 3, w = a + 6, n = h + 3, f = h + 6, t = h + 9, q = .32; // hip, shoulder, elbow, wrist, knee, ankle, ball of the foot
      this.limb((P[9] + P[12]) * .2 + P[a] * .6, (P[10] + P[13]) * .2 + P[a + 1] * .6, (P[11] + P[14]) * .2 + P[a + 2] * .6, .112 * k, P[h] * .8 + P[0] * .2, P[h + 1] * .8 + P[1] * .2, P[h + 2] * .8 + P[2] * .2, .118 * k);
      this.limb(P[a], P[a + 1], P[a + 2], .070 * k, P[c], P[c + 1], P[c + 2], .054 * k); this.limb(P[c], P[c + 1], P[c + 2], .046 * k, P[w] + (P[w] - P[c]) * q, P[w + 1] + (P[w + 1] - P[c + 1]) * q, P[w + 2] + (P[w + 2] - P[c + 2]) * q, .036 * k);
      this.limb(P[h], P[h + 1], P[h + 2], .112 * k, P[n], P[n + 1], P[n + 2], .070 * k); this.limb(P[n], P[n + 1], P[n + 2], .062 * k, P[f], P[f + 1], P[f + 2], .042 * k, 0);
      // the boot: from the heel to the toecap, close to the grass
      const dx = P[t] - P[f], dz = P[t + 2] - P[f + 2]; this.limb(P[f] - dx * .36, P[f + 1] - .058 * k, P[f + 2] - dz * .36, .040 * k, P[t] + dx * .42, P[t + 1] + .008 * k, P[t + 2] + dz * .42, .036 * k);
    }
    { const x = P[15] - P[12], y = P[16] - P[13], z = P[17] - P[14], q = .115 * k / (Math.hypot(x, y, z) || 1); this.limb(P[12], P[13], P[14], .060 * k, P[15] + x * q, P[16] + y * q, P[17] + z * q, .104 * k); }
    // close to where somebody stands the sky is hidden too
    { const w = .36 * clamp(1.6 - P[1] * .7) * clamp(1 - Math.min(P[49], P[61]) * 1.2); if (w > .01) this.dark(P[48], P[50], P[60], P[62], .20 * k, w, w); }
  }
  // a little larger while it flies, so that its way can be read on the grass
  ball(x, y, z, r = .11) { const q = r * (.96 + .55 * clamp((y - r) * .8)); this.limb(x, y - r * .30, z, q, x, y + r * .30, z, q, 0); const w = clamp(1 - (y - r) * 7); if (w > .02) this.dark(x, z, x, z, r * .52, w, w); }
  // things on the pitch that never move: goals and corner flags
  still() { for (const X of [0, 105]) { const d = X ? 2.05 : -2.05; for (const z of [30.28, 37.72]) { this.limb(X, 0, z, .06, X, 2.5, z, .06); this.limb(X + d, 0, z, .028, X + d, 2.44, z, .028); this.limb(X, .03, z, .028, X + d, .03, z, .028); } this.limb(X, 2.5, 30.28, .06, X, 2.5, 37.72, .06, 0); this.limb(X + d, .03, 30.28, .028, X + d, .03, 37.72, .028); for (const z of [0, 68]) this.limb(X, 0, z, .018, X, 1.55, z, .018); } }
  // things brought into a scene (trophy, stretcher, podium): their box, laid out as a few capsules side by side
  thing(o) {
    let b = o.userData.fb; if (!b) { b = o.userData.fb = new THREE.Box3(); const inv = o.matrixWorld.clone().invert(), M = new THREE.Matrix4(), q = new THREE.Box3(); o.traverse(m => { if (m.isMesh && m.castShadow && m.geometry) { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); b.union(q.copy(m.geometry.boundingBox).applyMatrix4(M.multiplyMatrices(inv, m.matrixWorld))); } }); } if (b.isEmpty()) return;
    const e = o.matrixWorld.elements, g = (v, i) => v.getComponent(i), c = [0, 1, 2].map(i => (g(b.min, i) + g(b.max, i)) / 2), [L, W, T] = [0, 1, 2].map(i => { const h = (g(b.max, i) - g(b.min, i)) / 2; return [e[i * 4] * h, e[i * 4 + 1] * h, e[i * 4 + 2] * h, Math.hypot(e[i * 4], e[i * 4 + 1], e[i * 4 + 2]) * h]; }).sort((p, q) => q[3] - p[3]), C = [0, 1, 2].map(i => e[i] * c[0] + e[4 + i] * c[1] + e[8 + i] * c[2] + e[12 + i]);
    const n = Math.max(1, Math.min(7, Math.round(W[3] / Math.max(T[3], .10)))), r = Math.max(W[3] / n, .012), f = Math.max(0, 1 - r / (L[3] || 1)); for (let i = 0; i < n; i++) { const u = (i + .5) / n * 2 - 1; this.limb(C[0] + W[0] * u - L[0] * f, C[1] + W[1] * u - L[1] * f, C[2] + W[2] * u - L[2] * f, r, C[0] + W[0] * u + L[0] * f, C[1] + W[1] * u + L[1] * f, C[2] + W[2] * u + L[2] * f, r); }
  }
  draw(R, cam) {
    this.still(); this.g.instanceCount = this.k * 4; for (const x of [this.ia, this.ib]) { x.needsUpdate = true; if (x.clearUpdateRanges) { x.clearUpdateRanges(); x.addUpdateRange(0, this.k * 4); } } FL.v.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).premultiply(this.mg); this.m.uniforms.px.value = 1.3 * Math.tan(cam.fov * Math.PI / 360) / this.rt.height;
    const sh = R.shadowMap.autoUpdate, nu = R.shadowMap.needsUpdate, ac = R.getClearAlpha(); R.getClearColor(this.cc); R.shadowMap.autoUpdate = false; R.shadowMap.needsUpdate = false; R.setClearColor(0x000000, 0); R.setRenderTarget(this.rt); R.clear(true, false, false); R.render(this.sc, cam); R.setClearColor(this.cc, ac); R.shadowMap.autoUpdate = sh; R.shadowMap.needsUpdate = nu;
  }
  dispose() { this.rt.dispose(); this.g.dispose(); this.m.dispose(); }
}
// The light on the grass: every lamp counts on its own and is taken away by its own shadow only. The banks throw soft pools,
// a little brighter in the middle than in the corners.
export const FLP = `uniform sampler2D uFl;uniform mat4 uFv,uLm;uniform vec3 uLc,uAm;vec4 gOc=vec4(0.);float gCo=0.;
void floorAt(vec2 p){vec4 q=uFv*vec4(p.x,0.,p.y,1.);vec4 s=texture2D(uFl,q.xy/q.w*.5+.5);gOc=min(s*1.3333,1.);gCo=max(0.,min(min(s.r,s.g),min(s.b,s.a))*4.-3.);}
float pool(vec2 p){vec2 q=(p-vec2(52.5,34.))/vec2(52.5,34.);q*=q;return 1.07-.15*q.x-.13*q.y+.030*cos(p.x*.2094-.8)*cos(p.y*.231+.4);}
vec3 lampLit(vec3 n,vec2 p){vec4 k=max(vec4(n,0.)*uLm,0.)*vec4(${POW.join(',')});float a=dot(k,vec4(1.)),s=dot(k,1.-gOc)/max(a,1e-3);return uLc*(pool(p)*a*s*sqrt(s))+uAm*(.6+.4*n.y)*(.45+.55*s)*(1.-.6*gCo);}`;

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
