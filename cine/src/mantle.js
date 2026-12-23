// The aura a player wears. It grows out of his own outline: his shape is drawn once into a small mask, softened, and every point
// around him looks back along the way the air is moving to see whether it comes from him. So it hugs arms, hair and boots in any
// pose, rises from head and shoulders and streams off behind when he runs. Three tones of one colour, painted like diluted ink.
import * as THREE from 'three';
import { geo } from './people.js';
import { clamp, lerp } from './math.js';
// how the air of each temper moves: speed, strands across, strands along, softness of the edge
export const AIR = { flame: [1.0, 2.1, .62, .42], mist: [.55, 1.1, .50, .80], silk: [.85, 2.9, .34, .48], frost: [.45, 2.5, .80, .36], halo: [.55, 1.5, .50, .70], quick: [1.45, 3.0, .60, .40] };
const inc = s => s.replaceAll('#include', '\n#include'), N = 3;
const VS = inc(`#include <common>
#include <skinning_pars_vertex>
void main(){vec3 transformed=position;vec3 objectNormal=normal;#include <skinbase_vertex>
#include <skinning_vertex>
gl_Position=projectionMatrix*viewMatrix*vec4(transformed,1.);}`), QV = 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}';
export class Mantle {
  constructor(st) {
    this.st = st; const o = { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }, rt = () => new THREE.WebGLRenderTarget(4, 4, o); this.m = rt(); this.a = rt(); this.b = rt(); this.c = rt(); this.d = rt(); this.o = rt(); this.sc = new THREE.Scene(); this.own = []; this.gu = []; this.cc = new THREE.Color(); this.v3 = new THREE.Vector3();
    if (!st.Q.post) this.plain();
    const sp = this.ball = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), new THREE.ShaderMaterial({ vertexShader: 'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'void main(){gl_FragColor=vec4(0.,0.,0.,1.);}', depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true })); sp.frustumCulled = false; sp.visible = false; this.sc.add(sp);
    const M = (u, f) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: QV, fragmentShader: 'varying vec2 v;' + f, depthTest: false, depthWrite: false }), T = () => ({ value: null }), arr = f => ({ value: Array.from({ length: N + 1 }, f) });
    this.mB = M({ a: T(), d: { value: new THREE.Vector2() } }, 'uniform sampler2D a;uniform vec2 d;void main(){vec4 s=texture2D(a,v)*.1964;s+=(texture2D(a,v+d)+texture2D(a,v-d))*.1746;s+=(texture2D(a,v+d*2.)+texture2D(a,v-d*2.))*.1218;s+=(texture2D(a,v+d*3.)+texture2D(a,v-d*3.))*.0667;s+=(texture2D(a,v+d*4.)+texture2D(a,v-d*4.))*.0287;gl_FragColor=s/.98;}');
    // O: middle x,y (picture heights), size of the body, distance from the camera | D: way of the air x,y, length of the tongues, strength | E: how far down it has lit up, wear, brightness, seed | S: speed, strands across, strands along, softness
    this.mA = M({ m: T(), b: T(), w: T(), n: T(), dp: T(), hd: { value: 1 }, nf: { value: new THREE.Vector2() }, asp: { value: 1 }, t: { value: 0 }, O: arr(() => new THREE.Vector4()), D: arr(() => new THREE.Vector4()), E: arr(() => new THREE.Vector4()), S: arr(() => new THREE.Vector4()), C0: arr(() => new THREE.Color()), C1: arr(() => new THREE.Color()), C2: arr(() => new THREE.Color()) }, `uniform sampler2D m,b,w,n,dp;uniform float asp,t,hd;uniform vec2 nf;uniform vec4 O[${N + 1}],D[${N + 1}],E[${N + 1}],S[${N + 1}];uniform vec3 C0[${N + 1}],C1[${N + 1}],C2[${N + 1}];
float z(vec2 u){float q=texture2D(dp,u).r*2.-1.;return 2.*nf.x*nf.y/(nf.y+nf.x-q*(nf.y-nf.x));}
float pick(vec4 s,int i){return i==0?s.r:i==1?s.g:i==2?s.b:s.a;}
void main(){vec4 body=texture2D(m,v),soft=texture2D(b,v),wide=texture2D(w,v);float sz=hd>.5?z(v):1e4;vec4 o=vec4(0.);
for(int i=0;i<${N + 1};i++){float k=D[i].w;if(k<.004)continue;float H=O[i].z;vec2 p=vec2(v.x*asp,v.y),a=(p-O[i].xy)/H;bool ball=i==${N};float ar=ball?1.7:1.;if(abs(a.x)>ar||abs(a.y)>ar)continue;
 vec2 dir=D[i].xy;vec4 sh=S[i];float sd=E[i].w,hh=ball?1.:smoothstep(-.50,.44,a.y),L=D[i].z*mix(.38,1.18,hh),tt=t*sh.x,me=pick(body,i),sf=pick(soft,i),wd=pick(wide,i);if(me<.004&&wd<.002&&!ball&&a.y<-.6)continue;
 // the air drifts sideways while it rises, so no strand is straight
 vec2 al=vec2(a.x*dir.y-a.y*dir.x,dot(a,dir));vec4 n1=texture2D(n,vec2(al.x*.62+sd,al.y*.40-tt*.16+sd*.6));vec2 wp=(n1.rg-.5)*vec2(.20,.08);
 // how far back along the air is the body? T: 1 right at the outline, 0 at the end of the longest tongue
 float T=0.,J=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.0058))));for(int j=0;j<${st.tier === 'low' ? 8 : st.tier === 'balanced' ? 11 : 13};j++){float s=(float(j)+J)/${st.tier === 'low' ? 8 : st.tier === 'balanced' ? 11 : 13}.;vec2 q=a-dir*s*L-(vec2(dir.y,-dir.x)*wp.x+dir*wp.y)*s;vec2 u=q*H+O[i].xy;u.x/=asp;float g=mix(pick(texture2D(b,u),i),pick(texture2D(w,u),i)*1.45,smoothstep(.12,.75,s));T=max(T,smoothstep(.10,.62,g)*(1.-s));}
 // two layers of strands: long pale ones behind, short clear ones close to him
 vec2 su=vec2((al.x+wp.x*.55)*sh.y,al.y*sh.z);float n2=texture2D(n,vec2(su.x+sd,su.y-tt*.62*sh.z)).r,n3=texture2D(n,vec2(su.x*1.6-sd*1.3,su.y*1.35-tt*1.0*sh.z)).g,n4=texture2D(n,vec2(su.x*3.1+sd,su.y*1.9-tt*1.25*sh.z)).r,wr=1.-E[i].y;
 float r1=mix(.24,1.,smoothstep(.26,.76,n2*.68+n4*.32))*wr,r2=mix(.10,.62,smoothstep(.28,.74,n3*.70+n4*.30))*wr,ig=ball?1.:smoothstep(-.14,.14,a.y-mix(.72,-.80,E[i].x));
 float d1=r1<.03?0.:1.-(1.-T)/r1,d2=r2<.03?0.:1.-(1.-T)/r2,core=smoothstep(.07,.44,sf)*wr;
 // three tones of one colour: lightest where it touches him, thin and deep at the tips
 vec3 col=mix(C0[i],C1[i],smoothstep(.05,.75,d1+(n4-.5)*.5));float A=smoothstep(0.,sh.w*1.25,d1)*mix(.38,.62,d1);col*=A;
 {float b2=smoothstep(0.,sh.w,d2)*mix(.42,.72,d2);vec3 c2=mix(C1[i],C2[i],smoothstep(.10,.95,d2+(n4-.5)*.4)*.62*E[i].z);col=mix(col,c2*1.,b2);A=mix(A,1.,b2);}
 {float b3=core*.80;col=mix(col,mix(C1[i],C2[i],.72*E[i].z),b3);A=mix(A,1.,b3);}
 {float hz=wd*wr*.26*(1.-A);col+=mix(C0[i],C1[i],.6)*hz;A+=hz;}
 // on the body itself: light along the edge, and thin strands that pass in front of him below the face
 float rim=smoothstep(1.,.58,sf),veil=ball?0.:smoothstep(.55,.82,n3*.65+n4*.35)*smoothstep(.36,.22,a.y)*.30;float ra=max(rim*(.30+.26*n4),veil)*E[i].z*wr;col=mix(col,mix(C1[i],C2[i],.35+.5*rim)*ra,me);A=mix(A,ra*.9,me);
 // hidden by whoever stands in front
 float vis=ball?1.:smoothstep(-.75,-.30,sz-O[i].w);if(me>.5)vis=1.;vis*=ig*k;col*=vis;A*=vis;o=vec4(o.rgb+col*(1.-o.a),o.a+A*(1.-o.a));}
gl_FragColor=o;}`);
  }
  size(W, H) { const d = this.qs ? 3 : 2, h = [Math.max(2, W / d | 0), Math.max(2, H / d | 0)], q = [Math.max(2, W / d >> 1), Math.max(2, H / d >> 1)]; this.m.setSize(...h); this.a.setSize(...h); this.b.setSize(...h); this.o.setSize(...h); this.c.setSize(...q); this.d.setSize(...q); this.h = h[1]; this.q = q[1]; }
  // phones that draw straight to the screen: the finished aura is laid over the picture at his own distance, so whoever stands in front still hides it
  plain() { this.qs = new THREE.Scene(); this.qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.qm = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.qm.frustumCulled = false; this.qs.add(this.qm); this.mC = new THREE.ShaderMaterial({ uniforms: { a: { value: null }, zc: { value: 0 } }, vertexShader: 'varying vec2 v;uniform float zc;void main(){v=uv;gl_Position=vec4(position.xy,zc,1.);}', fragmentShader: 'varying vec2 v;uniform sampler2D a;void main(){vec2 e=vec2(1.)/vec2(textureSize(a,0));vec4 w=(texture2D(a,v+e*vec2(.5,1.))+texture2D(a,v+e*vec2(-1.,.5))+texture2D(a,v+e*vec2(1.,-.5))+texture2D(a,v-e*vec2(.5,1.)))*.25;if(w.a<.004)discard;gl_FragColor=vec4(pow(1.-exp(-w.rgb/w.a*1.25),vec3(.4545))*w.a,w.a);}', transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, toneMapped: false }); }
  pass(m, t) { this.qm.material = m; this.st.R.setRenderTarget(t); this.st.R.render(this.qs, this.qc); }
  over(cam) { const R = this.st.R, e = cam.projectionMatrix.elements, z = Math.max(.2, this.z - .35), a = R.autoClear; this.mC.uniforms.a.value = this.o.texture; this.mC.uniforms.zc.value = (-e[10] * z + e[14]) / z; R.autoClear = false; this.pass(this.mC, null); R.autoClear = a; }
  // p: deep, body, hot, core of a palette, softened towards each other so nothing shouts
  tones(i, p) { const u = this.mA.uniforms, c = this.cc2 || (this.cc2 = new THREE.Color()); u.C0.value[i].set(p[0]).lerp(c.set(p[1]), .50); u.C1.value[i].set(p[1]).lerp(c.set(p[2]), .42); u.C2.value[i].set(p[2]).lerp(c.set(p[3]), .50); }
  begin() { this.own.length = 0; this.bl = null; }
  // per: whose body, c: his middle, v: how he moves (m/s), k: 0..1, o: tones [dark, mid, light], len: tongues in body heights, glow, seed
  wear(per, o) { if (!per || !per.sk || o.k < .004) return; const q = this.own.find(x => x.per === per); if (q) { if (o.k > q.k) Object.assign(q, o); return; } this.own.push({ per, ...o }); }
  wrapBall(o) { if (o.k > .004 && (!this.bl || o.k > this.bl.k)) this.bl = o; }
  get any() { return this.own.length > 0 || !!this.bl; }
  put(per, i) {
    let g = this.gu[i]; if (!g) { const ch = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]][i]; g = this.gu[i] = { G: new THREE.Group(), per: null, m: new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: `void main(){gl_FragColor=vec4(${ch.map(x => x + '.').join(',')});}`, depthTest: false, depthWrite: false, side: THREE.DoubleSide, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }) }; this.sc.add(g.G); }
    if (g.per !== per) { g.G.clear(); const S = per.S, of = per.sp.outfit, st = S.m.has('lh_' + per.sp.hair.style + '.p') ? 'lh_' + per.sp.hair.style : null; for (const n of [{ kit: 'skK', gk: 'skG', track: 'skT', suit: 'skT' }[of], 'l_' + of, st]) if (n) { const o2 = per.mesh(geo(S, n), g.m, false); o2.receiveShadow = o2.castShadow = false; g.G.add(o2); } g.per = per; } g.G.visible = true;
  }
  draw(R, cam, pass, X, depth, nf, t, noise) {
    const A = this.own, V = this.v3, tn = Math.tan(cam.fov * Math.PI / 360), as = cam.aspect; for (const o of A) { V.set(o.c[0], o.c[1], o.c[2]).applyMatrix4(cam.matrixWorldInverse); o.z = -V.z; o.sx = V.x / (o.z * tn * 2) + as / 2; o.sy = V.y / (o.z * tn * 2) + .5; o.H = 1.82 / (2 * tn * Math.max(.3, o.z)); } const S = A.filter(o => o.z > .35 && o.sx > -.9 * o.H && o.sx < as + .9 * o.H).sort((p, q) => q.k * q.H - p.k * p.H).slice(0, N); for (const g of this.gu) if (g) g.G.visible = false; const u = this.mA.uniforms, W = cam.matrixWorldInverse.elements; let big = 0;
    const flow = (o, i, v, L, up) => { // where the air goes on the screen: up, and away from the movement
      const vx = (W[0] * v[0] + W[4] * v[1] + W[8] * v[2]) / 1.82, vy = (W[1] * v[0] + W[5] * v[1] + W[9] * v[2]) / 1.82; let x = -vx * .42, y = up - vy * .42; const l = Math.hypot(x, y) || 1; u.D.value[i].set(x / l, y / l, L * (1 + Math.min(.5, Math.max(0, l - 1) * .16)), o.k); };
    for (let i = 0; i < N; i++) { const o = S[i]; if (!o) { u.D.value[i].w = 0; continue; } this.put(o.per, i); big = Math.max(big, o.H); u.O.value[i].set(o.sx, o.sy, o.H, o.z); flow(o, i, o.v || [0, 0, 0], o.len || .17, 1); u.E.value[i].set(o.lit == null ? 1 : o.lit, clamp(o.wear || 0), o.glow == null ? 1 : o.glow, (o.seed || 0) % 97 * .137); u.S.value[i].fromArray(o.sh || AIR.flame); this.tones(i, o.o); u.D.value[i].z *= lerp(1, .55, clamp((o.H - .9) / 1.6)); u.D.value[i].w = clamp(o.k * 1.4); }
    { const o = this.bl; this.ball.visible = !!o; if (o) { V.set(o.p[0], o.p[1], o.p[2]).applyMatrix4(cam.matrixWorldInverse); const z = -V.z; if (z < .2) { u.D.value[N].w = 0; this.ball.visible = false; } else { const H = .62 / (2 * tn * z); this.ball.position.set(o.p[0], o.p[1], o.p[2]); this.ball.scale.setScalar(.128); this.ball.updateMatrixWorld(); u.O.value[N].set(V.x / (z * tn * 2) + as / 2, V.y / (z * tn * 2) + .5, H, z); const v = o.v || [0, 0, 0], sp = Math.hypot(...v), q = Math.min(1, sp / 12); flow(o, N, v.map(x => x * 2.6), .22 + .55 * q, Math.max(.05, 1 - q)); u.D.value[N].z = .22 + .55 * q; u.D.value[N].w = clamp(o.k); u.E.value[N].set(1, 0, 1.1, .4); u.S.value[N].set(1.6, 1.3, .30, .45); this.tones(N, o.o); big = Math.max(big, H * .8); } } else u.D.value[N].w = 0; }
    if (!big) return false; this.z = S.length ? Math.min(...S.map(o => o.z)) : u.O.value[N].w; R.getClearColor(this.cc); const al = R.getClearAlpha(), sh = R.shadowMap.autoUpdate; R.shadowMap.autoUpdate = false; R.setClearColor(0, 0); R.setRenderTarget(this.m); R.clear(true, false, false); R.render(this.sc, cam); R.shadowMap.autoUpdate = sh; const B = (src, dst, x, y) => { this.mB.uniforms.a.value = src.texture; this.mB.uniforms.d.value.set(x, y); pass(this.mB, dst); }, s1 = Math.max(.75 / this.h, .0072 * Math.min(big, 1.7)), s2 = Math.max(1 / this.q, .030 * Math.min(big, 1.5)); B(this.m, this.a, s1 / as, 0); B(this.a, this.b, 0, s1); B(this.b, this.c, s2 / as, 0); B(this.c, this.d, 0, s2);
    u.m.value = this.m.texture; u.b.value = this.b.texture; u.w.value = this.d.texture; u.n.value = noise; u.dp.value = depth; u.hd.value = depth ? 1 : 0; u.nf.value.set(nf[0], nf[1]); u.asp.value = as; u.t.value = t; pass(this.mA, this.o); R.setClearColor(this.cc, al); return true;
  }
  dispose() { if (this.mC) { this.mC.dispose(); this.qm.geometry.dispose(); } for (const r of [this.m, this.a, this.b, this.c, this.d, this.o]) r.dispose(); for (const g of this.gu) if (g) g.m.dispose(); this.ball.geometry.dispose(); this.ball.material.dispose(); }
}
