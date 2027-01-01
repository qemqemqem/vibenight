// The ball's trail. Far out it's glittering dust; as it nears the Earth it's fire: a stream of flames, licks that tear off it
// and sparks, all reaching back the way the ball came. Every particle's place follows from the time alone.
import * as THREE from 'three';
import { NOISE } from './glsl.js';

const V = (...a) => new THREE.Vector3(...a);
const add = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide };
export const rngOf = s => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// Turbulence, baked once into a tile of 8 by 8 units. Hundreds of flames overlap, so working it out at every pixel is too slow.
export const TURB = `${NOISE} uniform sampler2D turb; float tur(vec2 p){ return texture2D(turb, p*.125).r; }`;
let tile;
export function turbulence() {
  if (tile) return tile;
  const N = 512, U = 8, out = new Uint16Array(N * N), r = rngOf(77), octaves = [1, 2, 4, 8, 16].map((f, i) => ({ f, n: U * f, a: 0.5 ** (i + 1), v: Float32Array.from({ length: (U * f) ** 2 }, r) })), W = 2 * Math.PI / U;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x0 = i / N * U, y0 = j / N * U, x = x0 + 0.5 * Math.sin(y0 * W * 2 + 1) + 0.16 * Math.sin(y0 * W * 7), y = y0 + 0.5 * Math.sin(x0 * W * 2 + 2) + 0.16 * Math.sin(x0 * W * 6);   // bent, so the grid doesn't show
    let s = 0;
    for (const { f, n, a, v } of octaves) {
      const X = x * f, Y = y * f, xi = Math.floor(X), yi = Math.floor(Y), u = X - xi, w = Y - yi, p = u * u * (3 - 2 * u), q = w * w * (3 - 2 * w);
      const A = (xi % n + n) % n, B = (A + 1) % n, C = (yi % n + n) % n * n, D = ((yi + 1) % n + n) % n * n;
      s += a * ((v[A + C] * (1 - p) + v[B + C] * p) * (1 - q) + (v[A + D] * (1 - p) + v[B + D] * p) * q);
    }
    out[i + j * N] = THREE.DataUtils.toHalfFloat(s);
  }
  const t = new THREE.DataTexture(out, N, N, THREE.RedFormat, THREE.HalfFloatType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return tile = t;
}

// A quad stretched from p0 to p1 (view space) and facing the camera. corner: -.5 to .5 both ways.
export const STRIP = /* glsl */`vec4 strip(vec3 p0, vec3 p1, float w, vec2 corner){ vec3 d = p1-p0, s = cross(d, p0); float l = length(s); s = l > 1e-6 ? s/l : vec3(1.,0.,0.); vec3 e = normalize(cross(normalize(p0), s));
  if (dot(e, d) < 0.) e = -e; return vec4(mix(p0, p1, corner.y+.5) + (s*corner.x + e*corner.y)*w, 1.); }`;

export function makeFire({ soft }) {
  const u = { at: { value: V() }, dir: { value: V(0, -1, 0) }, R: { value: 1 }, L: { value: 24 }, k: { value: 0 }, dust: { value: 0 }, t: { value: 0 }, pix: { value: 0.0007 }, end: { value: 0 }, turb: { value: turbulence() } };
  const group = new THREE.Group(), r = rngOf(31);
  const swarm = (n, vertexShader, fragmentShader) => {
    const g = new THREE.InstancedBufferGeometry(), s = new Float32Array(n * 4); for (let i = 0; i < s.length; i++) s[i] = r();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('s', new THREE.InstancedBufferAttribute(s, 4)); g.instanceCount = n;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...add, uniforms: u, vertexShader: `attribute vec4 s; uniform vec3 at, dir; uniform float R, L, k, dust, t, pix, end; ${STRIP}
      void frame(out vec3 a, out vec3 b){ a = normalize(cross(dir, abs(dir.y) < .9 ? vec3(0.,1.,0.) : vec3(1.,0.,0.))); b = cross(dir, a); } ${vertexShader}`, fragmentShader }));
    m.frustumCulled = false; group.add(m); return m;
  };

  // the stream: one long ribbon of flame, from the ball back into the dark
  const ribbon = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 1, 24), new THREE.ShaderMaterial({ ...add, uniforms: u,
    vertexShader: `uniform vec3 at, dir; uniform float R, L; varying vec2 q; ${STRIP} void main(){ vec3 p0 = (modelViewMatrix*vec4(at+dir*R*1.6, 1.)).xyz, p1 = (modelViewMatrix*vec4(at-dir*L, 1.)).xyz; q = position.xy+.5;
      vec3 p = mix(p0, p1, q.y), s = normalize(cross(p1-p0, p)); gl_Position = projectionMatrix*vec4(p + s*position.x*R*7., 1.); }`,
    fragmentShader: `${TURB} varying vec2 q; uniform float t, k, R, L, end; void main(){
      float x = (q.y*(L/R+1.6)-1.6), y = (q.x-.5)*7., along = clamp(x/(L/R), 0., 1.);                 // in ball radii behind the ball
      float a = tur(vec2(x*.30-t*2.6, y*.75)), b = tur(vec2(x*.85-t*5.2, y*2.1+9.)), c = tur(vec2(x*2.3-t*9.5, y*4.6+31.));
      y += ((a-.5)*2.6 + (b-.5)*.9)*smoothstep(0., 9., x);
      float wide = mix(1.18, .42, pow(along, .7))*(.72+.7*a)*smoothstep(-1.7, -.2, x);
      float d = abs(y)/max(wide, .05), body = smoothstep(1.25, .0, d + (b-.5)*1.1*smoothstep(0.,3.,x) + (c-.5)*.55);
      float h = body*(.34+.62*b+.62*c)*(1.30-1.05*along); h *= smoothstep(1., .55, along)*smoothstep(-1.5, -.3, x);
      h = min(.98, pow(max(h, 0.), 1.5)*.74); gl_FragColor = vec4(fire(h)*k*(1.-.9*end)*.62, 1.); }` }));
  ribbon.frustumCulled = false; ribbon.renderOrder = 4; group.add(ribbon);

  // tongues of flame that peel off the ball and burn out behind it
  const licks = swarm(soft ? 40 : 320, `varying vec2 q; varying float a, id, fade; void main(){ q = position.xy+.5; id = s.w*91.; float rate = mix(.55, 1.25, s.y); a = fract(t*rate + s.x);
      vec3 A, B; frame(A, B); float f = s.z*6.2832 + floor(t*rate+s.x)*2.4, ro = sqrt(s.w); vec3 side = A*cos(f) + B*sin(f);
      float back = L*.62*pow(a, 1.35)*(.35+.65*s.y); vec3 p = at + side*R*(ro*(1.02-.25*a) + .55*a*sin(a*7.+id)) + dir*R*(.75*sqrt(1.-ro*ro*.95)-.15) - dir*back;
      float len = R*(.9+3.4*a)*(.7+.6*s.x), w = R*(.50+.85*a)*(.75+.5*s.z); vec3 p0 = (modelViewMatrix*vec4(p,1.)).xyz, p1 = (modelViewMatrix*vec4(p-dir*len + side*R*.35*a, 1.)).xyz;
      fade = smoothstep(R*3., R*9., -p0.z)*smoothstep(0., .08, a)*(1.-.7*end); gl_Position = k > .01 ? projectionMatrix*strip(p0, p1, w, position.xy) : vec4(2.,2.,2.,1.); }`,
    `${TURB} varying vec2 q; varying float a, id, fade; uniform float t, k; void main(){ vec2 c = (q-.5)*2.; float taper = mix(1., .30, q.y); float m = 1.-abs(c.x)/taper; if (m <= 0.) discard;
      float n = tur(vec2(c.x*1.5+id, q.y*2.4-t*2.2+id*3.)), e = tur(vec2(c.x*3.6-id, q.y*5.-t*4.5)); float h = m*smoothstep(0.,.18,q.y)*smoothstep(1.,.35,q.y)*1.9 - (1.-n)*.95 - (1.-e)*.55 - a*.62 + .22;
      h = clamp(h, 0., 1.); gl_FragColor = vec4(fire(h*(.80-.40*a))*k*fade*.32, 1.); }`);
  licks.renderOrder = 5;

  // sparks, and far out, the glitter it sheds
  const sparks = swarm(soft ? 120 : 1500, `varying vec3 c; varying vec2 q; void main(){ q = position.xy*2.; float slow = mix(.16, .55, k), a = fract(t*slow*mix(.5,1.4,s.y) + s.x), n = floor(t*slow*mix(.5,1.4,s.y)+s.x);
      vec3 A, B; frame(A, B); float f = s.z*6.2832 + n*1.7; vec3 side = A*cos(f) + B*sin(f); float spread = R*(.95*sqrt(fract(s.w*7.)) + a*(.5+4.2*s.w*s.w)*mix(.45,1.,k));
      vec3 v = -dir*L*mix(.95,1.25,k)*(.35+.65*s.y), p = at + side*spread + v*pow(a, 1.15) + (A*sin(a*9.+s.w*40.)+B*cos(a*7.+s.y*40.))*R*.22*a;
      vec3 p0 = (modelViewMatrix*vec4(p,1.)).xyz; float one = -p0.z*pix, len = mix(0., R*(.18+.5*s.w), k), w = max(R*mix(.026,.040,s.w), one*1.5); vec3 p1 = (modelViewMatrix*vec4(p+normalize(v)*len + side*len*.25, 1.)).xyz;
      float blink = mix(pow(abs(sin(t*(1.5+4.*s.z)+s.w*60.)), 10.)*1.9+.10, .55+.45*sin(t*23.+s.w*90.), k);
      c = mix(vec3(1.,.90,.70), mix(vec3(1.,.74,.34), vec3(1.,.30,.05), a), k)*blink*pow(1.-a, 1.3)*smoothstep(0.,.05,a)*mix(3.2, 7., k)*(k+dust*step(s.z,.55))*min(1., R*.06/one+.25)*smoothstep(R*2., R*7., -p0.z)*(1.-.6*end);
      gl_Position = k+dust > .01 ? projectionMatrix*strip(p0, p1, w, position.xy) : vec4(2.,2.,2.,1.); }`,
    'precision highp float; varying vec3 c; varying vec2 q; void main(){ float d = max(0., 1.-length(q)); gl_FragColor = vec4(c*d*d*1.6, 1.); }');
  sparks.renderOrder = 6;

  // the sheath: hottest on the side that meets the air
  const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48), new THREE.ShaderMaterial({ ...add, side: THREE.FrontSide, uniforms: u,
    vertexShader: 'uniform vec3 at; uniform float R; varying vec3 n, v; void main(){ n = position; vec4 p = modelViewMatrix*vec4(at+position*R*1.09, 1.); v = -normalize((vec4(p.xyz,0.)*modelViewMatrix).xyz); gl_Position = projectionMatrix*p; }',
    fragmentShader: `${NOISE} varying vec3 n, v; uniform vec3 dir; uniform float t, k; void main(){ vec3 N = normalize(n); float lead = dot(N, dir)*.5+.5, rim = pow(clamp(1.-abs(dot(N, normalize(v))), 0., 1.), 1.7); float a = fbm(N*2.6+dir*t*2.4, 5), b = fbm(N*7.+dir*t*5., 4);
      float h = (rim*.95 + .30*pow(lead, 2.))*(.35+.65*lead)*(.45+1.1*a*b*2.); gl_FragColor = vec4(fire(h*.80)*k*.7, 1.); }` }));
  shell.frustumCulled = false; shell.renderOrder = 5; group.add(shell);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ ...add, uniforms: u,
    vertexShader: 'uniform vec3 at; uniform float R; varying vec2 q; void main(){ q = position.xy; vec4 p = modelViewMatrix*vec4(at, 1.); gl_Position = projectionMatrix*vec4(p.xy+position.xy*R*7., p.z, 1.); }',
    fragmentShader: 'precision highp float; varying vec2 q; uniform float k, t; void main(){ float d = length(q)*7.; gl_FragColor = vec4(vec3(1.,.40,.09)*(exp(-max(0.,d-.9)*1.5)*.34+exp(-max(0.,d-.9)*.5)*.05)*k*(.92+.08*sin(t*19.))*smoothstep(7.,4.,d), 1.); }' }));
  glow.frustumCulled = false; glow.renderOrder = 3; group.add(glow);
  return { group, u,
    // k: how much it burns (0 to 1). dust: how much glitter it sheds. toCam: from the ball to the camera.
    set({ at, dir, R, k, dust = 0, t, pix, toCam, long = 24 }) {
      u.at.value.copy(at); u.dir.value.copy(dir).normalize(); u.R.value = R; u.L.value = R * long * (0.35 + 0.65 * Math.max(k, dust * 0.9)); u.k.value = k; u.dust.value = dust; u.t.value = t; u.pix.value = pix;
      u.end.value = Math.abs(u.dir.value.dot(toCam.clone().normalize())) ** 6;   // looking straight along it
      group.visible = k + dust > 0.01; ribbon.visible = shell.visible = glow.visible = licks.visible = k > 0.01;
    } };
}

// A star that turns out to be the ball: a point with long thin rays, always the same size on screen.
export function makeStar() {
  const u = { k: { value: 0 }, size: { value: 1 }, t: { value: 0 }, gold: { value: 0 } };
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ ...add, uniforms: u,
    vertexShader: 'uniform float size; varying vec2 q; void main(){ q = position.xy; vec4 p = modelViewMatrix*vec4(0.,0.,0.,1.); gl_Position = projectionMatrix*vec4(p.xy+position.xy*size*-p.z, p.z, 1.); }',
    fragmentShader: `precision highp float; varying vec2 q; uniform float k, t, gold; void main(){ float d = length(q), a = t*.35; float s = exp(-d*46.)*7. + exp(-d*11.)*.16;
      for (int i = 0; i < 4; i++) { float f = a+float(i)*.7854; vec2 e = vec2(cos(f), sin(f)); s += exp(-abs(dot(q, e))*190.)*exp(-d*(i == 0 || i == 2 ? 7. : 13.))*(.55+.25*sin(t*3.+float(i)*2.)); }
      gl_FragColor = vec4(mix(vec3(1.,.97,.92), vec3(1.,.62,.24), gold)*s*k*smoothstep(1.,.6,d), 1.); }` }));
  m.frustumCulled = false; m.renderOrder = 7; m.visible = false;
  return { mesh: m, set({ at, k, t, size = 0.11, gold = 0 }) { m.visible = k > 0.005; m.position.copy(at); u.k.value = k * (0.88 + 0.12 * Math.sin(t * 5.1)); u.t.value = t; u.size.value = size; u.gold.value = gold; } };
}
