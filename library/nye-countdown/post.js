// The picture is drawn in high dynamic range, then gets its glow, its lens streaks and its film look here.
import * as THREE from 'three';
import { FULL, NOISE } from './glsl.js';

export function makePost(renderer, { samples }) {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), scene = new THREE.Scene(), cam = new THREE.Camera();
  quad.frustumCulled = false;
  scene.add(quad);
  const mat = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader: FULL, fragmentShader, uniforms, depthTest: false, depthWrite: false });
  const target = (w, h, o = {}) => new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), { type: THREE.HalfFloatType, depthBuffer: false, ...o });
  const tap = /* glsl */`precision highp float; varying vec2 vUv; uniform sampler2D a; uniform vec2 px; vec3 s(float x, float y){ return texture2D(a, vUv+px*vec2(x,y)).rgb; }`;
  const down = mat(`${tap} uniform float first; void main(){
    vec3 c = s(-1.,-1.)+s(1.,-1.)+s(-1.,1.)+s(1.,1.); c = c*.125 + (s(0.,0.)*4. + (s(-2.,0.)+s(2.,0.)+s(0.,-2.)+s(0.,2.))*2. + s(-2.,-2.)+s(2.,-2.)+s(-2.,2.)+s(2.,2.))*.5/16.;
    if (first > .5) { c = min(max(c, 0.), vec3(24.)); float l = max(c.r, max(c.g, c.b)); c *= smoothstep(.55, 1.6, l); }   // only what's bright glows
    gl_FragColor = vec4(c, 1.); }`, { a: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } });
  const up = mat(`${tap} uniform sampler2D b; uniform float k; void main(){
    vec3 c = (s(0.,0.)*4. + (s(-1.,0.)+s(1.,0.)+s(0.,-1.)+s(0.,1.))*2. + s(-1.,-1.)+s(1.,-1.)+s(-1.,1.)+s(1.,1.))/16.;
    gl_FragColor = vec4(texture2D(b, vUv).rgb + c*k, 1.); }`, { a: { value: null }, b: { value: null }, px: { value: new THREE.Vector2() }, k: { value: 0.85 } });
  const streak = mat(`${tap} void main(){ vec3 c = vec3(0.); float n = 0.;
    for (int i = -12; i <= 12; i++) { float w = exp(-abs(float(i))*.2); c += s(float(i)*2.2, 0.)*w; n += w; }
    gl_FragColor = vec4(c/n, 1.); }`, { a: { value: null }, px: { value: new THREE.Vector2() } });
  const finish = mat(`${NOISE} varying vec2 vUv; uniform sampler2D a, glow, streaks; uniform float t, flash, dark, warm; uniform vec2 shake; uniform vec3 tint;
    vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14), 0., 1.); }
    void main(){
      vec2 q = vUv-.5, uv = vUv + shake;
      vec3 c = texture2D(a, uv).rgb;
      c += texture2D(glow, uv).rgb*.16 + texture2D(streaks, uv).rgb*vec3(1.,.82,.62)*.10;
      c *= mix(vec3(1.), vec3(1.16,1.,.82), warm);
      c *= 1. - dot(q,q)*.75;
      c = c*(1.-dark) + flash*tint*6.;
      c = pow(aces(c*.92), vec3(1./2.2));
      c += (h12(gl_FragCoord.xy + fract(t)*917.)-.5)*.022;
      gl_FragColor = vec4(c, 1.); }`,
    { a: { value: null }, glow: { value: null }, streaks: { value: null }, t: { value: 0 }, flash: { value: 0 }, dark: { value: 0 }, warm: { value: 0 }, shake: { value: new THREE.Vector2() }, tint: { value: new THREE.Vector3(1, 0.95, 0.84) } });
  const blend = mat('precision highp float; varying vec2 vUv; uniform sampler2D a, b; uniform float k; void main(){ gl_FragColor = vec4(mix(texture2D(a, vUv).rgb, texture2D(b, vUv).rgb, k), 1.); }', { a: { value: null }, b: { value: null }, k: { value: 0 } });
  const LEVELS = 6;
  let main, second, mixed, chain = [], ups = [], line;
  const draw = (m, to) => { quad.material = m; renderer.setRenderTarget(to); renderer.render(scene, cam); };
  return {
    u: finish.uniforms,
    get target() { return main; },
    get second() { return second; },
    size(w, h) {
      for (const r of [main, second, mixed, line, ...chain, ...ups]) r?.dispose();
      main = target(w, h, { depthBuffer: true, samples }); second = target(w, h, { depthBuffer: true, samples }); mixed = target(w, h);
      chain = Array.from({ length: LEVELS }, (_, i) => target(w / 2 ** (i + 1), h / 2 ** (i + 1)));
      ups = chain.slice(0, -1).map(r => target(r.width, r.height));
      line = target(w / 8, h / 8);
    },
    // k: how far `second` has taken over from `target`
    finish(k = 0, screen = null) {
      let whole = main;
      if (k > 0) { blend.uniforms.a.value = main.texture; blend.uniforms.b.value = second.texture; blend.uniforms.k.value = k; draw(blend, mixed); whole = mixed; }
      let from = whole;
      chain.forEach((to, i) => { down.uniforms.a.value = from.texture; down.uniforms.px.value.set(1 / from.width, 1 / from.height); down.uniforms.first.value = i ? 0 : 1; draw(down, to); from = to; });
      streak.uniforms.a.value = chain[1].texture; streak.uniforms.px.value.set(1 / chain[2].width, 1 / chain[2].height); draw(streak, line);
      for (let i = LEVELS - 2; i >= 0; i--) { up.uniforms.a.value = from.texture; up.uniforms.b.value = chain[i].texture; up.uniforms.px.value.set(1 / from.width, 1 / from.height); draw(up, ups[i]); from = ups[i]; }
      finish.uniforms.a.value = whole.texture; finish.uniforms.glow.value = from.texture; finish.uniforms.streaks.value = line.texture;
      draw(finish, screen);
    },
  };
}
