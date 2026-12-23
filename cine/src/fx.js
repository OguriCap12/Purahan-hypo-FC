// The effects layer: brush-stroke sprites, ribbons, lava, spirits and light, all drawn from code-made pictures.
// Everything is a function of time, so slow motion, replays and two phones show exactly the same thing.
import * as THREE from 'three';
import { image } from './assets.js';
import { G } from './mats.js';
import { geo } from './people.js';
import { clamp, lerp, TAU } from './math.js';
// pictures in the sheet (8 x 4 cells)
export const K = { petal: 0, petalN: 1, petalW: 2, needle: 3, cres: 4, cresN: 5, star: 6, flare: 7, puff: 8, puff2: 9, puff3: 10, shard: 11, shards: 12, ring: 13, glow: 14, crack: 15, flame: 16, flame2: 17, streak: 18, turf: 19, splat: 20, star2: 21, petalS: 22, cresW: 23, rays: 24, shield: 25, wisp: 26, splash: 27, claws: 28, skirt: 29, leaf: 30, bokeh: 31 };
// colour ramps: ink, deep, body, hot, core
const PAL = {
  crimson: ['#12060a', '#5e1b33', '#c93a5e', '#e88aa0', '#f7dce2'], ember: ['#120805', '#6a2716', '#d3603a', '#eda676', '#f9e3cc'], void: ['#0a0714', '#33256e', '#6f56c4', '#ad9ae6', '#e6dffa'], azure: ['#060a16', '#1f3b86', '#4479d2', '#92bcee', '#e0edfb'], gale: ['#06120e', '#17604a', '#3bae86', '#98dac0', '#e1f5ec'], volt: ['#141005', '#7a5a18', '#dab545', '#efda94', '#fbf5df'], frost: ['#070f15', '#28607f', '#66afd0', '#b1daeb', '#eaf6fb'], solar: ['#140c05', '#80481c', '#dd9a4c', '#f1cb93', '#fbefdc'],
  white: ['#0c0e14', '#444c60', '#94a0b8', '#ccd4e2', '#f0f3f8'], smoke: ['#0a0b10', '#262a36', '#5b6274', '#a3abbd', '#dfe5f0'], dust: ['#17150f', '#575040', '#958b74', '#cbc2ad', '#efe9da'], turf: ['#040a02', '#143a0b', '#2f7a1c', '#6cb53e', '#c9ee8e'], ink: ['#000002', '#020207', '#05050c', '#0a0a14', '#11111e'], rage: ['#120608', '#4e1720', '#ae3c46', '#dc857c', '#f4d9d2'], shadow: ['#06060c', '#1a162e', '#322a56', '#5a4f8e', '#a89ddc'], gold: ['#120d05', '#6e5220', '#cda24a', '#e8cf97', '#f9f1df']
};
export const P = Object.fromEntries(Object.keys(PAL).map((k, i) => [k, i])); const NP = Object.keys(PAL).length, HDR = [1, 1, 1.08, 1.22, 1.4];
// how strongly each brush mark is allowed to speak: broad soft shapes carry the picture, needles, splinters and stars stay out of it
const SAY = { petal: .50, petalN: .38, petalW: .52, needle: 0, cres: .30, cresN: .26, star: 0, flare: 0, shard: 0, shards: 0, ring: .42, glow: .50, crack: .30, flame: .50, flame2: .50, streak: .14, splat: 0, star2: 0, petalS: .30, cresW: .30, rays: .16, shield: .40, wisp: .55, splash: .45, claws: .25, skirt: .30, leaf: .38 }, SAYK = []; for (const k in K) SAYK[K[k]] = SAY[k] == null ? 1 : SAY[k];
// the same for what the whole picture may do
const MOOD = { dim: .60, edge: .30, line: .16, blur: .45, split: 0, wave: .40, flash: .22, fire: .75 };
export const colour = (pal, i = 2) => new THREE.Color(PAL[pal][i]);
function ramps() {
  const W = 64, d = new Uint16Array(W * NP * 4), h = THREE.DataUtils.toHalfFloat, at = [0, .22, .50, .78, 1], a = new THREE.Color(), b = new THREE.Color(); Object.values(PAL).forEach((p, r) => { const flat = r === P.ink || r === P.smoke || r === P.dust || r === P.turf; for (let x = 0; x < W; x++) { const t = x / (W - 1); let i = 0; while (i < 3 && t > at[i + 1]) i++; const f = clamp((t - at[i]) / (at[i + 1] - at[i])), u = f * f * (3 - 2 * f); a.set(p[i]); b.set(p[i + 1]); const m = flat ? 1 : lerp(HDR[i], HDR[i + 1], u), o = (r * W + x) * 4; d[o] = h(lerp(a.r, b.r, u) * m); d[o + 1] = h(lerp(a.g, b.g, u) * m); d[o + 2] = h(lerp(a.b, b.b, u) * m); d[o + 3] = h(1); } });
  const t = new THREE.DataTexture(d, W, NP, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}
const HEAD = `uniform sampler2D tA,tF,tP,tD;uniform vec2 nf,px;uniform float uT,uHD;
float sz(vec2 u){float q=texture2D(tD,u).r*2.-1.;return 2.*nf.x*nf.y/(nf.y+nf.x-q*(nf.y-nf.x));}
vec3 ramp(float h,float p){return texture2D(tP,vec2(clamp(h,0.,1.)*.984+.008,(p+.5)/${NP}.)).rgb;}
float hide(float z,float bias,float soft){if(uHD<.5)return 1.;float d=sz(gl_FragCoord.xy*px)-(z-bias);return soft>0.?smoothstep(0.,soft,d):step(0.,d);}
vec4 done(vec3 c,float a,float add){${''}
#ifdef DIRECT
return vec4(pow(1.-exp(-c*1.1),vec3(.4545))*a,a*(1.-add));
#else
return vec4(c*a,a*(1.-add));
#endif
}`;
const SV = `attribute vec4 a0,a1,a2,a3,a4;varying vec2 vU;varying vec4 vA,vB;varying float vZ;varying vec2 vC;uniform vec3 uCam;
void main(){vec2 q=position.xy;vec3 w;float L=length(a1.xyz),thin=1.;if(a4.w>.5){vec3 n=a1.xyz/L;vec3 t1=normalize(abs(n.y)>.9?cross(n,vec3(0.,0.,1.)):cross(n,vec3(0.,1.,0.)));vec3 t2=cross(t1,n);float c=cos(a0.w),s=sin(a0.w);vec2 p=vec2(q.x*a2.x,(q.y-a1.w)*a2.y);w=a0.xyz+t1*(p.x*c-p.y*s)+t2*(p.x*s+p.y*c);}
else if(L>.001){vec3 d=a1.xyz/L,v=uCam-a0.xyz,s=cross(d,v);float l=length(s);s=l>1e-4?s/l:vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]);thin=smoothstep(.10,.34,l/max(length(v),.001));w=a0.xyz+d*(q.y-a1.w)*a2.y+s*q.x*a2.x;}
else{float c=cos(a0.w),s=sin(a0.w);vec2 p=vec2(q.x*a2.x,(q.y-a1.w)*a2.y);p=vec2(p.x*c-p.y*s,p.x*s+p.y*c);w=a0.xyz+vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0])*p.x+vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1])*p.y;}
vec4 m=viewMatrix*vec4(w,1.);
#ifdef DIRECT
m.xyz*=max(.05,1.-a4.x/max(.1,length(m.xyz)));
#endif
vZ=-m.z;gl_Position=projectionMatrix*m;vU=vec2(q.x+.5,q.y);vC=vec2(a2.z,a2.w);vA=a3;vA.z*=thin;vB=a4;}`;
const SF = `varying vec2 vU;varying vec4 vA,vB;varying float vZ;varying vec2 vC;
void main(){float ci=floor(vC.x+.5);vec2 c=vec2(mod(ci+.01,8.)-.01,floor((ci+.01)/8.)),u=clamp(vU,vec2(.004),vec2(.996));vec2 a=vec2((c.x+u.x)/16.,1.-(c.y+1.-u.y)/4.);vec2 gx=dFdx(a),gy=dFdy(a);float gm=min(1.,22./max(max(length(gx*vec2(4096.,1024.)),length(gy*vec2(4096.,1024.))),.001));gx*=gm;gy*=gm;{float bl=1.+min(vB.z,1.5)*5.;float md=max(length(gx*vec2(4096.,1024.)),length(gy*vec2(4096.,1024.)));float want=min(20.,max(md,1.)*bl);gx*=want/max(md,.001);gy*=want/max(md,.001);}float f=textureGrad(tA,a,gx,gy).r;if(f<.004)discard;float v=textureGrad(tA,a+vec2(.5,0.),gx,gy).r;float n=texture2D(tF,vec2(u.y*.22+vC.y*.37,.52+u.x*.11+fract(vC.y*.71)*.34)).r;
float e=vA.x,k=f*(.82+.34*n*step(.001,e)+.18*step(e,.0009))-e,soft=vB.z;float al=smoothstep(0.,fwidth(k)*1.1+.006+soft*.5,k)*step(.002,k);al*=al*(3.-2.*al)*.4+.6;float h=v*vA.y+(vA.y-1.)*.28*clamp(k*3.,0.,1.)-e*.22;if(soft>1.5){al=f*f*f*(1.-e);h=vA.y*(.55+.45*f);}if(al<.004)discard;
float A=al*vA.z*hide(vZ,vB.x,vB.y);gl_FragColor=done(ramp(h,floor(vA.w)),A,(fract(vA.w)-.02)*2.222);}`;
const RV = `attribute vec4 r0,r1;varying vec4 vR,vS;varying float vZ;varying vec2 vV;void main(){vec4 m=viewMatrix*vec4(position,1.);
#ifdef DIRECT
m.xyz*=max(.05,1.-r1.y/max(.1,length(m.xyz)));
#endif
vZ=-m.z;gl_Position=projectionMatrix*m;vV=uv;vR=r0;vS=r1;}`;
// r0: ramp+add/2, heat, alpha, wear    r1: style, bias, seed, tiling
const RF = `varying vec4 vR,vS;varying float vZ;varying vec2 vV;
float fl(vec2 p){return texture2D(tF,vec2(p.x,clamp(fract(p.y),.012,.988)*.5+.5),2.6).r;}float lv(vec2 p){return texture2D(tF,vec2(p.x,clamp(fract(p.y),.012,.988)*.5)).r;}
void main(){float y=abs(vV.y),e=vR.w,k,h,al;if(vS.x<.5){float n=fl(vec2(vV.x*vS.w+vS.z,vV.y*.42+.5+vS.z*.31)),n2=fl(vec2(vV.x*vS.w*.4+vS.z*1.7,vV.y*.16+.3+vS.z));float b=1.-pow(y,2.4);k=b*(.42+.62*n+.25*n2)-e*1.15-.14;al=smoothstep(0.,fwidth(k)*1.2+.42,k);h=vR.y*(.30+.55*n+.45*(1.-y))+(vR.y-1.)*.2-e*.2;}
else if(vS.x<1.5){float j=lv(vec2(vV.x*vS.w*.7+vS.z,vV.y*.10+.3))*.34+lv(vec2(vV.x*vS.w*2.3-uT*.05,vV.y*.2+.6))*.16;float b=1.-y-j*.55;k=b-e;float n=lv(vec2(vV.x*vS.w-uT*.10+vS.z,vV.y*.30+.5+.03*sin(uT*2.))),n2=lv(vec2(vV.x*vS.w*.5+uT*.06,vV.y*.17+.21+vS.z));float rim=exp(-max(k,0.)*13.);al=smoothstep(0.,fwidth(k)*1.2+.20,k);h=max(rim*.60,.10+.62*n*n2*1.5+.10*n)*vR.y;}
else if(vS.x<2.5){k=1.-y-e;al=smoothstep(0.,.75,k);h=vR.y*(.35+.75*smoothstep(.2,.85,k));}
else if(vS.x>3.5){k=1.-y;al=k*k*k*(1.-e);h=vR.y*(.55+.45*k);}
else{float n=fl(vec2(vV.x*vS.w-uT*1.6+vS.z,vV.y*.3+.5));k=(1.-y*y)*(.45+.75*n)-e;al=smoothstep(0.,.5,k);h=vR.y*k*1.1;}
if(al<.004)discard;float A=al*vR.z*hide(vZ,vS.y,.10);gl_FragColor=done(ramp(h,floor(vR.x)),A,(fract(vR.x)-.02)*2.222);}`;
// the giant double behind a player: his own body again, larger, made of light
const GV = `#include <common>
#include <skinning_pars_vertex>
uniform vec4 uO,uS;uniform float uY;varying vec3 vN,vV2,vW;varying float vZ;void main(){vec3 transformed=position;vec3 objectNormal=normal;#include <skinbase_vertex>
#include <skinnormal_vertex>
#include <skinning_vertex>
vec3 w=(transformed-uO.xyz);w*=uS.w;w.xz=mat2(cos(uY),-sin(uY),sin(uY),cos(uY))*w.xz;w+=uO.xyz+uS.xyz;vW=w;vN=normalize(objectNormal);vN.xz=mat2(cos(uY),-sin(uY),sin(uY),cos(uY))*vN.xz;vec4 m=viewMatrix*vec4(w,1.);vV2=normalize(cameraPosition-w);vZ=-m.z;gl_Position=projectionMatrix*m;}`.replaceAll('#include', '\n#include');
const GF = `varying vec3 vN,vV2,vW;varying float vZ;uniform vec4 uG,uO;uniform float uK;
void main(){vec3 n=normalize(vN);float f=1.-abs(dot(n,normalize(vV2)));float r=pow(f,2.2);float a=atan(vW.x-uO.x,vW.z-uO.z);float t=texture2D(tF,vec2(vW.y*.10*uK-uT*.55+uG.w,fract(a*.55+vW.x*.13)*.48+.51)).r,q=texture2D(tF,vec2(vW.y*.05*uK-uT*.23,fract(a*.3+.4+vW.z*.07)*.48+.51)).r;float h=.24+.34*t*q*1.7+.34*r+.10*smoothstep(.70,.95,t);float up=smoothstep(uO.w,uO.w+1.4,vW.y);float A=uG.z*(.34+.30*r)*up*hide(vZ,0.,.25);gl_FragColor=done(ramp(h*uG.y,uG.x),A,.12);}`;
const N0 = 420, N1 = 1500, RV_MAX = 9000;
export class Fx {
  constructor(stage) {
    this.st = stage; this.sc = new THREE.Scene(); this.low = !stage.Q.post; const B = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor, transparent: true, depthWrite: false, depthTest: this.low, side: THREE.DoubleSide, defines: this.low ? { DIRECT: 1 } : {}, toneMapped: false };
    this.B = B; this.u = { tA: { value: null }, tF: { value: null }, tP: { value: ramps() }, tD: { value: null }, nf: { value: new THREE.Vector2(.08, 420) }, px: { value: new THREE.Vector2(1, 1) }, uT: { value: 0 }, uHD: { value: this.low ? 0 : 1 }, uCam: { value: new THREE.Vector3() } };
    const spr = (n, order) => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-.5, 0, 0, .5, 0, 0, -.5, 1, 0, .5, 1, 0]), 3)); g.setIndex([0, 1, 2, 1, 3, 2]); const d = new Float32Array(n * 20), b = new THREE.InstancedInterleavedBuffer(d, 20); b.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < 5; i++) g.setAttribute('a' + i, new THREE.InterleavedBufferAttribute(b, 4, i * 4)); g.instanceCount = 0; const m = new THREE.Mesh(g, this.mS || (this.mS = new THREE.ShaderMaterial({ ...B, uniforms: this.u, vertexShader: SV, fragmentShader: HEAD + SF }))); m.frustumCulled = false; m.renderOrder = order; this.sc.add(m); return { m, g, b, d, n: 0, max: n }; };
    this.s = [spr(N0, 1), spr(N1, 4)]; // behind the ribbons, in front of them
    { const g = this.rg = new THREE.BufferGeometry(), a = (n, k) => { const x = new THREE.BufferAttribute(new Float32Array(RV_MAX * k), k); x.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, x); return x; }; this.ra = [a('position', 3), a('uv', 2), a('r0', 4), a('r1', 4)]; const ix = new Uint16Array(RV_MAX * 3); this.ri = new THREE.BufferAttribute(ix, 1); this.ri.setUsage(THREE.DynamicDrawUsage); g.setIndex(this.ri); this.rm = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...B, uniforms: this.u, vertexShader: RV, fragmentShader: HEAD + RF })); this.rm.frustumCulled = false; this.rm.renderOrder = 2; this.sc.add(this.rm); this.rn = 0; this.rin = 0; }
    this.gh = []; this.light0 = [G.fx0, G.fx1]; this.post = {}; this.begin(0, stage.cam); this.ready = Promise.all([image('fx.webp', false), image('flow.webp', false)]).then(([a, f]) => { a.wrapS = a.wrapT = THREE.ClampToEdgeWrapping; a.anisotropy = 4; f.wrapS = f.wrapT = THREE.RepeatWrapping; f.anisotropy = 4; f.needsUpdate = true; this.u.tA.value = a; this.u.tF.value = f; this.flow = f; }).catch(() => { this.off = true; });
  }
  // ---- one frame: begin, effects add their pieces, end
  begin(t, cam) {
    this.t = t; this.cam = cam; this.s[0].n = this.s[1].n = this.rn = this.rin = 0; this.gu = 0; const e = cam.matrixWorld.elements; this.R = [e[0], e[1], e[2]]; this.U = [e[4], e[5], e[6]]; this.F = [-e[8], -e[9], -e[10]]; this.C = [e[12], e[13], e[14]]; this.any = false;
    Object.assign(this.post, { ink: 0, inkPal: 0, inkStyle: 0, cx: .5, cy: .5, dim: 0, tint: 0, tintC: null, blur: 0, split: 0, wave: 0, wx: .5, wy: .5, wr: 0, line: 0, lineC: null, edge: 0, edgeC: null, flash: 0, flashC: null, expo: 1, fire: 0, firePal: 0, fireSeed: 0 }); for (const l of this.light0) l.k = 0;
  }
  // sprite: layer 0 behind / 1 front. o: x y z, roll | ax ay az (stretched along) , flat, w h, cell, pal, add, e (wear), heat, a, piv, bias, soft, seed
  spr(o) {
    const say = o.cell === K.splat && o.pal === P.dust ? 1 : SAYK[o.cell]; if (!say) return; const L = this.s[o.back ? 0 : 1]; if (L.n >= L.max || !(o.a == null || o.a > .004)) return; const d = L.d, i = L.n++ * 20; this.any = true; d[i] = o.x; d[i + 1] = o.y; d[i + 2] = o.z; d[i + 3] = o.roll || 0; d[i + 4] = o.ax || 0; d[i + 5] = o.ay || 0; d[i + 6] = o.az || 0; d[i + 7] = o.piv == null ? .5 : o.piv; d[i + 8] = o.w; d[i + 9] = o.h == null ? o.w : o.h; d[i + 10] = o.cell; d[i + 11] = o.seed || 0; d[i + 12] = o.e || 0; d[i + 13] = Math.min(.86, (o.heat == null ? 1 : o.heat) * .80); d[i + 14] = (o.a == null ? 1 : o.a) * say; d[i + 15] = (o.pal || 0) + .02 + (o.add || 0) * .45; d[i + 16] = o.bias || 0; d[i + 17] = o.fade == null ? .12 : o.fade; d[i + 18] = o.soft == null ? (o.cell === K.glow || o.cell === K.flare ? 2 : o.cell === K.turf ? .1 : .95) : o.soft; d[i + 19] = o.flat ? 1 : 0;
  }
  // ribbon between two edges. f(i,t) fills [ax,ay,az,bx,by,bz], o may use functions of t for heat, a, e
  strip(n, f, o) {
    if (this.rn + n * 2 > RV_MAX || this.rin + n * 6 > this.ri.array.length) return; this.any = true; const [P, U, A, B] = this.ra.map(x => x.array), v0 = this.rn, I = this.ri.array, q = TMP, val = (x, t, d) => x == null ? d : typeof x === 'function' ? x(t) : x, rp = (o.pal || 0) + .02 + (o.add || 0) * .45, len = o.len || 1;
    for (let i = 0; i < n; i++) { const t = i / (n - 1); f(i, t, q); const h = Math.min(.84, val(o.heat, t, 1) * .78), a = val(o.a, t, 1) * .52, e = val(o.e, t, 0); for (let s = 0; s < 2; s++) { const v = v0 + i * 2 + s, c = s * 3; P[v * 3] = q[c]; P[v * 3 + 1] = q[c + 1]; P[v * 3 + 2] = q[c + 2]; U[v * 2] = t * len + (o.shift || 0); U[v * 2 + 1] = s * 2 - 1; A[v * 4] = rp; A[v * 4 + 1] = h; A[v * 4 + 2] = a; A[v * 4 + 3] = e; B[v * 4] = o.style || 0; B[v * 4 + 1] = o.bias || 0; B[v * 4 + 2] = o.seed || 0; B[v * 4 + 3] = o.tile == null ? .35 : o.tile; } if (i) { const a0 = v0 + i * 2 - 2; I[this.rin++] = a0; I[this.rin++] = a0 + 1; I[this.rin++] = a0 + 2; I[this.rin++] = a0 + 1; I[this.rin++] = a0 + 3; I[this.rin++] = a0 + 2; } } this.rn += n * 2;
  }
  // ribbon that always turns its broad side to the camera. pts(i,t,out) gives the centre line, w(t) the width
  line(n, pts, w, o) {
    const c = LINE; for (let i = 0; i < n; i++) { pts(i, i / (n - 1), PT); c[i * 3] = PT[0]; c[i * 3 + 1] = PT[1]; c[i * 3 + 2] = PT[2]; } const C = this.C;
    this.strip(n, (i, t, q) => { const a = Math.max(0, i - 1) * 3, b = Math.min(n - 1, i + 1) * 3, j = i * 3; const tx = c[b] - c[a], ty = c[b + 1] - c[a + 1], tz = c[b + 2] - c[a + 2], vx = C[0] - c[j], vy = C[1] - c[j + 1], vz = C[2] - c[j + 2]; let sx = ty * vz - tz * vy, sy = tz * vx - tx * vz, sz = tx * vy - ty * vx; const l = Math.hypot(sx, sy, sz); if (l < 1e-7) { sx = LS[0]; sy = LS[1]; sz = LS[2]; } else { sx /= l; sy /= l; sz /= l; if (i && sx * LS[0] + sy * LS[1] + sz * LS[2] < 0) { sx = -sx; sy = -sy; sz = -sz; } LS[0] = sx; LS[1] = sy; LS[2] = sz; } const k = (typeof w === 'function' ? w(t) : w) * .5; q[0] = c[j] - sx * k; q[1] = c[j + 1] - sy * k; q[2] = c[j + 2] - sz * k; q[3] = c[j] + sx * k; q[4] = c[j + 1] + sy * k; q[5] = c[j + 2] + sz * k; }, o);
  }
  // brush circle: centre, radius, width, plane normal (or the camera's plane)
  hoop(c, R0, w, o) { let A = this.R, B = this.U; if (o.n) { const [x, y, z] = o.n, l = Math.hypot(x, y, z) || 1, n = [x / l, y / l, z / l], q = Math.abs(n[1]) > .9 ? [0, 0, 1] : [0, 1, 0]; A = [n[1] * q[2] - n[2] * q[1], n[2] * q[0] - n[0] * q[2], n[0] * q[1] - n[1] * q[0]]; const m = Math.hypot(...A) || 1; A = A.map(v => v / m); B = [A[1] * n[2] - A[2] * n[1], A[2] * n[0] - A[0] * n[2], A[0] * n[1] - A[1] * n[0]]; } const a0 = o.from || 0, sp = o.arc || TAU; this.strip(o.seg || 64, (i, t, q) => { const a = a0 + t * sp, x = Math.cos(a), y = Math.sin(a), k = typeof w === 'function' ? w(t) : w, r0 = R0 - k * .5, r1 = R0 + k * .5; for (let j = 0; j < 3; j++) { const d = A[j] * x + B[j] * y; q[j] = c[j] + d * r0; q[j + 3] = c[j] + d * r1; } }, { len: R0 * sp * .5, ...o }); }
  // the larger double: at = anchor on the ground (body space), scale, shift, extra turn
  ghost(per, o) {
    if (this.off || !per.sk) return; let g = this.gh[this.gu++]; if (!g) { const u = { ...this.u, uO: { value: new THREE.Vector4() }, uS: { value: new THREE.Vector4() }, uY: { value: 0 }, uG: { value: new THREE.Vector4() }, uK: { value: 1 } }, m = new THREE.ShaderMaterial({ ...this.B, side: THREE.FrontSide, depthTest: true, depthWrite: true, uniforms: u, vertexShader: GV, fragmentShader: HEAD + GF }), pre = m.clone(); pre.uniforms = u; pre.colorWrite = false; g = { u, m, pre, G: new THREE.Group(), per: null }; g.G.renderOrder = 0; this.sc.add(g.G); this.gh.push(g); }
    if (g.per !== per) { g.G.clear(); const S = per.S, of = per.sp.outfit, st = S.m.has('lh_' + per.sp.hair.style + '.p') ? 'lh_' + per.sp.hair.style : null; for (const mt of [g.pre, g.m]) for (const n of [{ kit: 'skK', gk: 'skG', track: 'skT', suit: 'skT' }[of], 'l_' + of, st]) if (n) { const o2 = per.mesh(geo(S, n), mt, false); o2.receiveShadow = false; o2.renderOrder = mt === g.pre ? -2 : -1; g.G.add(o2); } g.per = per; }
    g.G.visible = true; g.u.uO.value.set(o.x, o.y || 0, o.z, o.cut == null ? -1 : o.cut); g.u.uS.value.set(o.sx || 0, o.sy || 0, o.sz || 0, o.k || 3); g.u.uY.value = o.yaw || 0; g.u.uG.value.set(o.pal || 0, o.heat == null ? 1 : o.heat, o.a == null ? 1 : o.a, o.seed || 0); g.u.uK.value = 3 / (o.k || 3); this.any = true;
  }
  // coloured light thrown on players and grass. Keeps the two strongest
  light(x, y, z, pal, k, r = 5, i = 2) { if (k <= .001) return; k = Math.min(k, 4.5); const L = this.light0, s = L[0].k <= L[1].k ? L[0] : L[1]; if (k <= s.k) return; s.k = k; s.w.set(x, y, z); s.c.value.set(PAL[pal][i]).multiplyScalar(k * .7); s.r = r; }
  onScreen(x, y, z) { V3.set(x, y, z).project(this.cam); return [(V3.x + 1) / 2, (V3.y + 1) / 2, V3.z < 1]; }
  max(k, v, more) { v *= MOOD[k] == null ? 1 : MOOD[k]; if (v > this.post[k]) { this.post[k] = v; if (more) Object.assign(this.post, more); } }
  end() {
    for (const L of this.s) { L.g.instanceCount = L.n; L.m.visible = L.n > 0; if (L.n) { L.b.clearUpdateRanges(); L.b.addUpdateRange(0, L.n * 20); L.b.needsUpdate = true; } } this.rm.visible = this.rin > 0; if (this.rin) { this.ra.forEach((x, i) => { x.clearUpdateRanges(); x.addUpdateRange(0, this.rn * [3, 2, 4, 4][i]); x.needsUpdate = true; }); this.ri.clearUpdateRanges(); this.ri.addUpdateRange(0, this.rin); this.ri.needsUpdate = true; this.rg.setDrawRange(0, this.rin); } for (let i = this.gu; i < this.gh.length; i++) { this.gh[i].G.visible = false; }
    this.u.uT.value = this.t; this.u.uCam.value.set(...this.C); for (const l of this.light0) { l.v.value.set(l.w.x, l.w.y, l.w.z, 0); V3.copy(l.w).applyMatrix4(this.cam.matrixWorldInverse); l.v.value.set(V3.x, V3.y, V3.z, l.k > 0 ? l.r : 0); if (l.k <= 0) l.c.value.setRGB(0, 0, 0); }
  }
  dispose() { this.sc.traverse(o => { if (o.isMesh && !o.isSkinnedMesh) o.geometry.dispose(); if (o.material) o.material.dispose(); }); this.u.tP.value.dispose(); }
}
const TMP = [0, 0, 0, 0, 0, 0], PT = [0, 0, 0], LS = [0, 0, 0], LINE = new Float32Array(600), V3 = new THREE.Vector3();
