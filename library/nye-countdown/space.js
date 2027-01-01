// Deep space: the sky, the mirror ball, the planets that drift past, and the Earth. The camera sits at the origin and
// everything is placed around it. Axes are the Earth's: y is north, and longitude 0 is along x.
import * as THREE from 'three';
import { NOISE, FULL } from './glsl.js';
import { STRIP, TURB, turbulence } from './fire.js';

export const dirOf = (lat, lon) => { const a = lat * Math.PI / 180, o = lon * Math.PI / 180; return new THREE.Vector3(Math.cos(a) * Math.cos(o), Math.sin(a), -Math.cos(a) * Math.sin(o)); };
const V = (...a) => new THREE.Vector3(...a);
const add = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };
const rngOf = s => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// The far sky: the Milky Way and nebulas, painted once into a cube the ball can reflect, and crisp stars drawn on top.
export function makeSky(renderer, { soft }) {
  const cube = new THREE.WebGLCubeRenderTarget(soft ? 256 : 1024, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const paint = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `${NOISE} varying vec3 d;
      float stars(vec3 p, float n, float k){ vec3 q = p*n, i = floor(q); vec3 r = h33(i); float s = length(q-i-.2-.6*r); return step(k, h13(i+3.))*smoothstep(.2,.0,s)*pow(r.x,3.); }
      void main(){
        vec3 p = normalize(d);
        vec3 axis = normalize(vec3(.35,.72,-.6)); float h = dot(p, axis);
        vec3 w = p*2.2 + 1.2*vec3(fbm(p*1.7+3.,5), fbm(p*1.7+11.,5), fbm(p*1.7+23.,5));
        float cloud = fbm(w*1.5, 7), fine = fbm(w*4.+5., 6);
        float core = pow(max(0., dot(p, normalize(cross(axis, vec3(0.,1.,.2))))), 3.);
        float band = exp(-pow((h + .10*(fbm(p*2.,4)-.5))/(.13+.13*core), 2.));
        float lane = smoothstep(.42,.66, fbm(w*2.6+31., 7))*exp(-pow(h/.07, 2.));
        vec3 c = band*(.25+1.1*pow(cloud,1.5))*mix(vec3(.10,.15,.30), vec3(.62,.40,.20), .25+.75*core)*.42;
        c *= 1.-.86*lane;
        float neb = smoothstep(.44,.80, cloud)*smoothstep(.1,.75, fbm(p*1.25+40., 4)*1.45);
        c += neb*mix(vec3(.05,.12,.34), vec3(.40,.16,.22), smoothstep(.35,.7,fine))*.55;
        c += pow(smoothstep(.52,.86, fine*cloud*2.2), 2.)*vec3(.55,.36,.16)*.35*neb;
        c += vec3(.0022,.003,.006);
        c += (stars(p, 130., .80)*.5 + stars(p, 240., .72)*.3*(.3+2.5*band))*vec3(.85,.92,1.);
        c = c*.36 + pow(c, vec3(1.6))*.5;
        gl_FragColor = vec4(c, 1.);
      }`,
  }));
  const scene = new THREE.Scene();
  scene.add(paint);
  new THREE.CubeCamera(0.1, 100, cube).update(renderer, scene);

  const group = new THREE.Group();
  const back = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { sky: { value: cube.texture }, rot: { value: new THREE.Matrix3() }, fov: { value: new THREE.Vector2() }, gain: { value: 1 } },
    vertexShader: 'uniform mat3 rot; uniform vec2 fov; varying vec3 d; void main(){ d = rot*vec3(position.xy*fov, -1.); gl_Position = vec4(position.xy, .99999, 1.); }',
    fragmentShader: 'precision highp float; varying vec3 d; uniform samplerCube sky; uniform float gain; void main(){ vec3 p = normalize(d); gl_FragColor = vec4(textureCube(sky, p).rgb*gain, 1.); }',
    depthWrite: false,
  }));
  back.frustumCulled = false; back.renderOrder = -10;
  const r = rngOf(7), n = 5200, pos = new Float32Array(n * 3), look = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const z = 2 * r() - 1, a = 2 * Math.PI * r(), q = Math.sqrt(1 - z * z), heat = r(), c = new THREE.Color().setHSL(heat < 0.35 ? 0.09 : 0.6, heat < 0.35 ? 0.75 : 0.55, 0.82);
    pos.set([q * Math.cos(a), z, q * Math.sin(a)], i * 3);
    look.set([c.r, c.g, c.b, 0.12 + 2.6 * r() ** 9], i * 4);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('look', new THREE.BufferAttribute(look, 4));
  const stars = new THREE.Points(geo, new THREE.ShaderMaterial({ ...add,
    uniforms: { t: { value: 0 }, px: { value: 1 }, gain: { value: 1 } },
    vertexShader: `attribute vec4 look; uniform float t, px, gain; varying vec3 c; void main(){
      gl_Position = (projectionMatrix*vec4(mat3(viewMatrix)*position, 1.)).xyww; gl_Position.z = gl_Position.w*.99998;
      float b = look.w*(.82+.18*sin(t*(1.+look.x*3.)+position.x*900.)); c = look.rgb*b*4.6*gain; gl_PointSize = px*(1.5+2.2*min(1.6, look.w)); }`,
    fragmentShader: 'precision highp float; varying vec3 c; void main(){ float d = length(gl_PointCoord-.5)*2.; gl_FragColor = vec4(c*pow(max(0.,1.-d),1.6), 1.); }',
  }));
  stars.frustumCulled = false; stars.renderOrder = -9;
  group.add(back, stars);
  return { group, back: back.material.uniforms, stars: stars.material.uniforms, cube: cube.texture };
}

// How the ball has turned by time T. It spins smoothly at first. Then something catches it, now and then, later all the time, and
// each catch throws it into a new tumble. Worked out once from a fixed seed, so every screen shows the same fall.
export const chaos = T => Math.min(1, Math.max(0, (T + 1560) / 1560)) ** 1.7;
const SPIN = 0.62, START = -1800, STEPS = 30;
let turns;
function fall() {
  const r = rngOf(2027), n = -START * STEPS, out = new Float32Array((n + 2) * 4), axis = V(0, 1, 0).applyEuler(new THREE.Euler(0.35, 0, 0));
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.35, START * SPIN, 0.18)), step = new THREE.Quaternion(), w = axis.clone().multiplyScalar(SPIN), want = w.clone(), way = V(), dt = 1 / STEPS;
  let next = START + 260, caught = false;
  for (let i = 0; i < n + 2; i++) {
    const T = START + i * dt, c = chaos(T);
    q.toArray(out, i * 4);
    if (T >= next) {
      const z = 2 * r() - 1, a = 6.2832 * r(), s = Math.sqrt(1 - z * z), hold = !caught && r() < 0.28;   // sometimes it nearly stops, and the next kick is a hard one
      const rate = hold ? 0.06 : (caught ? 1.5 : 0.6) + 1.5 * r(); caught = hold;
      want.copy(axis).multiplyScalar(SPIN * (1 - c)).addScaledVector(way.set(s * Math.cos(a), s * Math.sin(a), z), rate * Math.min(1, c * 1.35));
      next = T + (18 + (1.2 - 18) * c ** 0.7) * (0.5 + r()) * (hold ? 0.5 : 1);
    }
    w.lerp(want, 1 - Math.exp(-dt / (2.6 - 2.3 * c)));
    const l = w.length(); q.premultiply(step.setFromAxisAngle(way.copy(w).divideScalar(l || 1), l * dt)).normalize();
  }
  return out;
}
const later = new THREE.Quaternion();
export function tumble(T, q) {
  turns ??= fall();
  if (T <= START) return q.setFromEuler(new THREE.Euler(0.35, T * SPIN, 0.18));
  const at = (Math.min(T, 0) - START) * STEPS, i = Math.floor(at);
  return q.fromArray(turns, i * 4).slerp(later.fromArray(turns, i * 4 + 4), at - i);
}

// The mirror ball. Each little mirror reflects the sky, the Earth, the sun and a ring of warm lights.
const ROWS = 38;
const LIGHTS = [[0.3, 0.85, 0.4, 1, 0.78, 0.42, 1.5], [-0.8, 0.3, 0.5, 1, 0.9, 0.72, 1.1], [0.7, -0.25, -0.65, 1, 0.66, 0.3, 1.2], [-0.35, -0.75, -0.5, 0.55, 0.72, 1, 0.8], [0.95, 0.35, 0.05, 1, 0.95, 0.85, 1], [-0.5, 0.15, -0.85, 1, 0.74, 0.36, 1.1], [0.1, -0.2, 0.97, 0.9, 0.9, 1, 0.9]];
const MIRROR = /* glsl */`
  uniform vec3 sun; uniform vec4 lights[7]; uniform vec3 tints[7]; uniform float fireAmt;
  vec3 glare(vec3 r, float tight){ vec3 c = vec3(1.,.95,.86)*pow(max(0., dot(r, sun)), tight*1.5)*26.;
    for (int i = 0; i < 7; i++) { float k = max(0., dot(r, lights[i].xyz)); c += tints[i]*lights[i].w*(pow(k, tight)*13. + pow(k, 9.)*.20); } return c; }`;
export function makeBall(sky) {
  const shared = {
    sun: { value: V(0, 0, 1) }, t: { value: 0 }, sky: { value: sky.cube }, fireAmt: { value: 0 }, heading: { value: V(0, -1, 0) }, earth: { value: new THREE.Vector4(0, 0, 1, -2) }, px: { value: 1 }, gain: { value: 1 }, flash: { value: 0 },
    lights: { value: LIGHTS.map(l => { const v = V(l[0], l[1], l[2]).normalize(); return new THREE.Vector4(v.x, v.y, v.z, l[6]); }) }, tints: { value: LIGHTS.map(l => V(l[3], l[4], l[5])) },
  };
  const group = new THREE.Group();
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 96), new THREE.ShaderMaterial({ uniforms: shared,
    vertexShader: 'varying vec3 o, w; void main(){ o = position; vec4 p = modelMatrix*vec4(position,1.); w = p.xyz; gl_Position = projectionMatrix*viewMatrix*p; }',
    fragmentShader: `${NOISE} ${MIRROR} varying vec3 o, w; uniform mat4 modelMatrix; uniform samplerCube sky; uniform float t, gain; uniform vec3 heading; uniform vec4 earth;
      void main(){
        vec3 p = normalize(o); const float ROWS = ${ROWS}.;
        float v = (asin(clamp(p.y,-1.,1.))/PI+.5)*ROWS, vi = clamp(floor(v), 0., ROWS-1.), la = ((vi+.5)/ROWS-.5)*PI;
        float cols = max(3., floor(cos(la)*ROWS*2.+.5)), u = (atan(p.z, p.x)/(2.*PI)+.5)*cols, ui = min(floor(u), cols-1.), lo = ((ui+.5)/cols-.5)*2.*PI;
        vec3 r3 = h33(vec3(ui, vi, 4.));
        vec3 flat_ = normalize(vec3(cos(la)*cos(lo), sin(la), cos(la)*sin(lo)) + (r3-.5)*.055);
        vec2 f = vec2(u-ui, v-vi), e = min(f, 1.-f)*vec2(cos(la)*2.*ROWS/cols, 1.);
        float near = min(e.x, e.y), aa = clamp(length(fwidth(p))*ROWS*.5, .004, .5);
        float tile = smoothstep(.045-aa, .045+aa, near), bevel = 1.-smoothstep(.05, .13, near);
        mat3 m = mat3(modelMatrix); vec3 n = normalize(m*flat_), smooth_ = normalize(m*p), view = normalize(w - cameraPosition);
        n = normalize(n + bevel*.10*normalize(m*(p-flat_)+1e-4));
        vec3 r = reflect(view, n);
        vec3 c = textureLod(sky, r, 1.5).rgb*11.;
        c += glare(r, 420.);
        float q = dot(r, earth.xyz);                                   // the Earth, in the mirrors
        c += smoothstep(earth.w-.02, earth.w+.02, q)*vec3(.10,.24,.52)*(.4+.9*max(0., dot(sun, normalize(r-q*earth.xyz+earth.xyz*.2))));
        c += vec3(.05,.045,.04)*(1.+r.y);
        float hot = clamp(dot(r, heading)*.5+.5, 0., 1.);              // and the fire, once it burns
        float lick = fbm(r*3.+vec3(0., t*3., 0.), 3);
        c = c*(1.-.72*min(1.,fireAmt)) + fireAmt*fire(pow(hot,1.2)*(.30+1.15*lick)+.16)*1.25;
        vec3 silver = mix(vec3(.96,.95,.93), vec3(1.,.80,.50), .25+.45*r3.y)*(.72+.45*r3.z);
        float rim = pow(1.-max(0., -dot(view, smooth_)), 3.);
        c = c*silver*(1.+rim*.8)*tile + (1.-tile)*vec3(.010,.009,.008)*(1.+6.*fireAmt);
        gl_FragColor = vec4(c*gain, 1.);
      }` }));
  // a star of light on each mirror that catches the sun or a lamp
  const tiles = [];
  for (let i = 0; i < ROWS; i++) {
    const la = ((i + 0.5) / ROWS - 0.5) * Math.PI, cols = Math.max(3, Math.floor(Math.cos(la) * ROWS * 2 + 0.5));
    for (let j = 0; j < cols; j++) { const lo = ((j + 0.5) / cols - 0.5) * 2 * Math.PI; tiles.push(Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo)); }
  }
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.Float32BufferAttribute(tiles, 3));
  const glints = new THREE.Points(tg, new THREE.ShaderMaterial({ ...add, uniforms: shared,
    vertexShader: `precision highp float; ${MIRROR} uniform float px, gain; varying vec3 c; void main(){
      vec3 n = normalize(mat3(modelMatrix)*position); vec4 p = modelMatrix*vec4(position*1.012, 1.); vec3 view = normalize(p.xyz-cameraPosition);
      float face = -dot(view, n); c = glare(reflect(view, n), 900.)*smoothstep(.02,.2,face); float b = max(c.r, max(c.g, c.b));
      gl_Position = projectionMatrix*viewMatrix*p; float s = length(mat3(modelMatrix)*vec3(1.,0.,0.));
      gl_PointSize = b > .8 ? min(220., px*s*clamp(pow(b, .45)*210., 0., 900.)/gl_Position.w) : 0.; if (b <= .8) gl_Position = vec4(2.,2.,2.,1.); c *= .06*gain; }`,
    fragmentShader: `precision highp float; varying vec3 c; void main(){ vec2 q = (gl_PointCoord-.5)*2.; float d = length(q);
      float s = exp(-abs(q.x)*26.)*exp(-abs(q.y)*4.5) + exp(-abs(q.y)*26.)*exp(-abs(q.x)*4.5) + exp(-d*d*55.)*1.5; vec2 k = vec2(q.x+q.y, q.x-q.y)*.7071; s += .35*(exp(-abs(k.x)*34.)*exp(-abs(k.y)*9.)+exp(-abs(k.y)*34.)*exp(-abs(k.x)*9.));
      gl_FragColor = vec4(c*s*smoothstep(1.,.6,d), 1.); }` }));
  glints.frustumCulled = false; glints.renderOrder = 6;
  const spinner = new THREE.Group();
  spinner.add(ball, glints);
  // rays of light: each one leaves a mirror and turns with the ball
  const RAYS = 110, rg = new THREE.InstancedBufferGeometry(), rr = rngOf(77), rd = [], rl = [];
  rg.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); rg.setIndex([0, 1, 2, 0, 2, 3]);
  for (let i = 0; i < RAYS; i++) { const y = 1 - 2 * (i + 0.5) / RAYS + (rr() - 0.5) * 0.06, a = i * 2.39996 + rr() * 0.7, q = Math.sqrt(Math.max(0, 1 - y * y)); rd.push(q * Math.cos(a), y, q * Math.sin(a)); rl.push(rr(), rr(), rr(), rr()); }
  rg.setAttribute('way', new THREE.InstancedBufferAttribute(new Float32Array(rd), 3)); rg.setAttribute('look', new THREE.InstancedBufferAttribute(new Float32Array(rl), 4)); rg.instanceCount = RAYS;
  const rays = new THREE.Mesh(rg, new THREE.ShaderMaterial({ ...add, side: THREE.DoubleSide, uniforms: { t: shared.t, k: { value: 1 } },
    vertexShader: `attribute vec3 way; attribute vec4 look; uniform float t; varying vec2 q; varying vec3 c; ${STRIP} void main(){ q = position.xy+.5; vec3 o = (modelViewMatrix*vec4(0.,0.,0.,1.)).xyz, d = (modelViewMatrix*vec4(way,0.)).xyz; float R = length(d); d /= R;
      float len = R*(9.+13.*look.x); vec3 p = o + d*mix(R*.97, len, q.y); vec3 s = cross(d, normalize(p)); s /= max(length(s), 1e-4); float w = R*(.045+.030*look.y)*(1.+q.y*(4.+6.*look.z));
      gl_Position = projectionMatrix*vec4(p + s*position.x*w, 1.); float toUs = max(0., dot(d, -normalize(o)));
      c = mix(mix(vec3(1.,.74,.38), vec3(1.,.95,.86), smoothstep(.2,.7,look.w)), vec3(.66,.80,1.), step(.86, look.w))*(.45+1.1*pow(toUs, 3.))*(.55+.65*look.y)*(.85+.15*sin(t*(.6+look.z)+look.x*60.)); }`,
    fragmentShader: `${NOISE} varying vec2 q; varying vec3 c; uniform float k, t; void main(){ float x = max(0., 1.-abs(q.x-.5)*2.), y = clamp(q.y, 0., 1.); float dust = .72+.56*noise(vec2(q.x*2.5, q.y*9.-t*.25)+c.xy*40.); gl_FragColor = vec4(c*k*dust*pow(x,1.5)*pow(1.-y, 1.7)*.30, 1.); }` }));
  rays.frustumCulled = false; rays.renderOrder = 2; spinner.add(rays);
  const haze = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ ...add, uniforms: { k: rays.material.uniforms.k },
    vertexShader: 'varying vec2 q; void main(){ q = position.xy; vec4 p = modelViewMatrix*vec4(0.,0.,0.,1.); gl_Position = projectionMatrix*vec4(p.xy+position.xy*5., p.z, 1.); }',
    fragmentShader: 'precision highp float; varying vec2 q; uniform float k; void main(){ float d = length(q)*5.; gl_FragColor = vec4(vec3(1.,.80,.52)*exp(-max(0.,d-1.)*1.5)*.10*k*smoothstep(5.,3.,d), 1.); }' }));
  haze.frustumCulled = false; haze.renderOrder = -2; group.add(spinner, haze);
  return { group, spinner, u: shared, rays: rays.material.uniforms };
}

// Planets, moons and suns. Each one's surface is painted once, when it first comes into view; then drawing it is cheap.
const KINDS = ['gas', 'moon', 'ocean', 'lava', 'sun', 'rock', 'ice'];
export function makePlanets(renderer, { soft }) {
  const size = soft ? [256, 128] : [2048, 1024], scene = new THREE.Scene(), cam = new THREE.Camera();
  const painter = new THREE.ShaderMaterial({ vertexShader: FULL, depthTest: false, uniforms: { kind: { value: 0 }, seed: { value: 0 } },
    fragmentShader: `${NOISE} varying vec2 vUv; uniform float kind, seed;
      float craters(vec3 p){ float h = 0., a = 1.; for (int o = 0; o < 5; o++) { vec3 i = floor(p), f = p-i; 
          for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) { vec3 g = vec3(x,y,z), r = h33(i+g+seed); if (r.x < .45) continue;
            float d = length(g+.5+(r-.5)*.7-f)/(.16+.30*r.y*r.y); h += a*(smoothstep(.75,1.,d)*smoothstep(1.35,1.,d)*.55 - smoothstep(1.,.55,d)*.75); }
          p = TURN*p*2.05+3.; a *= .56; } return h; }
      void main(){
        float lo = (vUv.x-.5)*2.*PI, la = (vUv.y-.5)*PI; vec3 p = vec3(cos(la)*cos(lo), sin(la), -cos(la)*sin(lo));
        float s1 = h11(seed+1.), s2 = h11(seed+2.), s3 = h11(seed+3.); vec3 c; float h = 0.; vec3 o = vec3(seed*3.1);
        if (kind < .5) {   // gas giant: bands that curl into each other, and a storm
          vec3 q = p*vec3(1.6,1.,1.6); float w = fbm(q*3.+o, 5)-.5; vec3 k = vec3(p.x*1.2, p.y*(8.+6.*s1)+w*1.5, p.z*1.2);
          float b = fbm(k+o+.9*fbm(k*vec3(3.,1.,3.)+o, 4), 6), b2 = noise(vec3(0., p.y*(5.+3.*s2)+w*.5+seed, 0.));
          vec3 A = mix(vec3(.93,.80,.58), vec3(.60,.72,.88), step(.62,s3)), B = mix(vec3(.55,.28,.13), vec3(.12,.24,.50), step(.62,s3)), D = vec3(1.,.96,.88);
          c = mix(B, A, smoothstep(.25,.72,b*.7+b2*.35)); c = mix(c, D, smoothstep(.60,.85,b)*.7);
          vec2 st = vec2(mod(lo-s2*6.+PI, 2.*PI)-PI, la+.35)*vec2(1.,2.1); float e = length(st); float sw = fbm(vec3(st*9., atan(st.y,st.x)+e*16.)+o, 4);
          c = mix(c, mix(vec3(.80,.36,.18), D, sw*.6), smoothstep(.34,.24,e)); h = b*.10;
        } else if (kind < 1.5 || (kind > 4.5 && kind < 5.5)) {   // moon, or a red rock
          float n = fbm(p*2.2+o, 6), cr = craters(p*2.6+o); h = .45+.20*cr+.22*n;
          c = mix(vec3(.26,.25,.25), vec3(.66,.64,.60), smoothstep(.30,.68,n))*(1.+.25*cr);
          if (kind > 2.) c = mix(vec3(.36,.15,.07), vec3(.86,.52,.28), smoothstep(.25,.7,n+.1*cr))*(1.+.2*cr);
        } else if (kind < 2.5) {   // a world with seas and clouds
          float n = fbm(p*1.9+o+.5*fbm(p*4.+o, 4), 7), land = smoothstep(.50,.515,n); h = land*(n-.5)*1.6;
          c = mix(mix(vec3(.006,.035,.10), vec3(.02,.17,.25), smoothstep(.38,.50,n)), mix(vec3(.10,.17,.06), vec3(.45,.34,.20), smoothstep(.52,.66,n+.1*s1)), land);
          c = mix(c, vec3(.92), smoothstep(.72,.9,abs(p.y)+.25*(n-.5)));
          float cl = fbm(p*vec3(2.6,4.,2.6)+o+1.3*fbm(p*3.2+o*2., 5), 6); c = mix(c, vec3(1.), smoothstep(.50,.78,cl)*.92);
        } else if (kind < 3.5) {   // cracked crust over lava
          float n = fbm(p*3.+o, 6), v = abs(noise(p*5.+o+1.6*n)-.5)*2., v2 = abs(noise(p*12.+o+n*2.)-.5)*2.; h = .5+.3*n;
          c = mix(vec3(.05,.035,.03), vec3(.20,.12,.09), n); float cracks = max(smoothstep(.16,.0,v), .7*smoothstep(.12,.0,v2)*smoothstep(.5,.2,v)); h -= cracks*.3; c = mix(c, vec3(1.,.28,.03), cracks);
        } else if (kind < 4.5) {   // a sun
          float n = fbm(p*9.+o+fbm(p*20.+o,4)*1.4, 6), sp = smoothstep(.66,.76, fbm(p*2.6+o*2., 5)); c = mix(vec3(1.,.42,.08), vec3(1.,.90,.58), smoothstep(.28,.72,n))*(1.-.75*sp); h = n;
        } else {   // ice
          float n = fbm(p*2.+o, 6), v = abs(noise(p*3.5+o+1.2*n)-.5)*2., v2 = abs(noise(p*9.+o+n)-.5)*2.; c = mix(vec3(.55,.72,.86), vec3(.95,.97,1.), n); c = mix(c, vec3(.26,.40,.58), max(smoothstep(.07,.0,v), .5*smoothstep(.06,.0,v2))); h = .5-.15*smoothstep(.1,.0,v)+.1*n;
        }
        gl_FragColor = vec4(c, h);
      }` });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), painter); quad.frustumCulled = false; scene.add(quad);
  const group = new THREE.Group();
  const bodies = [0, 1, 2, 3].map(() => {
    const map = new THREE.WebGLRenderTarget(...size, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping });
    map.texture.anisotropy = 8;
    const u = { map: { value: map.texture }, kind: { value: 0 }, sun: { value: V(1, 0, 0) }, t: { value: 0 }, air: { value: V(0, 0, 0) }, ball: { value: new THREE.Vector4() }, tx: { value: new THREE.Vector2(1 / size[0], 1 / size[1]) }, seed: { value: 0 } };
    const body = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), new THREE.ShaderMaterial({ uniforms: u,
      vertexShader: 'varying vec2 vUv; varying vec3 n, tg, w; void main(){ vUv = uv; n = normalize(mat3(modelMatrix)*normal); tg = normalize(mat3(modelMatrix)*vec3(-position.z, 0., position.x)*-1.+1e-5); vec4 p = modelMatrix*vec4(position,1.); w = p.xyz; gl_Position = projectionMatrix*viewMatrix*p; }',
      fragmentShader: `${NOISE} varying vec2 vUv; varying vec3 n, tg, w; uniform sampler2D map; uniform float kind, t, seed; uniform vec3 sun, air; uniform vec4 ball; uniform vec2 tx;
        float spot(float d, float r){ return smoothstep(.34,.20,d)*smoothstep(.45,.75,r); }
        void main(){
          vec3 N = normalize(n), T = normalize(tg), B = cross(N, T), view = normalize(w-cameraPosition); vec4 m = texture2D(map, vUv);
          float dx = texture2D(map, vUv+vec2(tx.x,0.)).a - texture2D(map, vUv-vec2(tx.x,0.)).a, dy = texture2D(map, vUv+vec2(0.,tx.y)).a - texture2D(map, vUv-vec2(0.,tx.y)).a;
          float bump = kind < .5 ? .4 : 7.; vec3 k = normalize(N - bump*(T*dx + B*dy));
          float day = max(0., dot(k, sun))*smoothstep(-.06,.12,dot(N,sun)), face = max(0., -dot(N, view)), rim = pow(1.-face, 3.);
          vec3 a = m.rgb*m.rgb*.6+m.rgb*.4, c = a*(day*(kind < .5 ? 1.05 : 2.1)+.012);
          if (kind > 1.5 && kind < 2.5) c += pow(max(0., dot(reflect(view, N), sun)), 50.)*smoothstep(.2,.05,m.r)*vec3(1.,.8,.5)*1.4;
          if (kind > 2.5 && kind < 3.5) c += fire(smoothstep(.35,.9,m.r)*(.72+.25*sin(t*.7+vUv.x*40.)))*.9;
          c += air*rim*(1.6*smoothstep(-.25,.5,dot(N,sun))+.03)*1.3;
          // the ball throws its spots of light over whatever passes close to it
          vec3 L = ball.xyz-w; float far = length(L); L /= far; vec3 g = floor(L*13.+vec3(t*.55,0.,t*.3)), f = fract(L*13.+vec3(t*.55,0.,t*.3))-.5;
          c += a*max(0., dot(N, L))*spot(length(f), h13(g))*ball.w/(1.+far*far*.012)*vec3(1.,.84,.58);
          if (kind > 3.5 && kind < 4.5) c = m.rgb*m.rgb*m.rgb*(.7+2.1*face*face)*vec3(1.,.55,.24)*1.5;
          gl_FragColor = vec4(c, 1.);
        }` }));
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ ...add, uniforms: { c: { value: V(1, 1, 1) }, kind: u.kind, t: u.t, r: { value: 1.2 }, sunAt: { value: new THREE.Vector2(1, 0) } },
      vertexShader: 'varying vec2 q; void main(){ q = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `${NOISE} varying vec2 q; uniform vec3 c; uniform float kind, t, r; uniform vec2 sunAt; void main(){ float d = length(q)*r; if (d < .97) discard; float o = d-1.; vec2 a = q/length(q); vec3 k;
        if (kind > 3.5 && kind < 4.5) { float f = fbm(vec3(a*3.2, d*1.6-t*.12), 5); k = c*(exp(-o*2.8)*(.15+1.1*f)*.62+exp(-o*11.)*1.3)*smoothstep(r,r*.6,d); }
        else k = c*exp(-o*38.)*.9*smoothstep(-.5,.7,dot(a, sunAt)+.15);
        gl_FragColor = vec4(k, 1.); }` }));
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.35, 2.5, 160, 1), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { sun: u.sun, seed: u.seed, at: { value: new THREE.Vector4() } },
      vertexShader: 'varying vec3 w; varying float r; void main(){ r = length(position.xy); vec4 p = modelMatrix*vec4(position,1.); w = p.xyz; gl_Position = projectionMatrix*viewMatrix*p; }',
      fragmentShader: `${NOISE} varying vec3 w; varying float r; uniform vec3 sun; uniform vec4 at; uniform float seed; void main(){
        float b = noise(vec2(r*26.,seed))*.5+noise(vec2(r*90.,seed+3.))*.3+noise(vec2(r*240.,seed+5.))*.2; float a = smoothstep(.22,.62,b)*smoothstep(1.35,1.45,r)*smoothstep(2.5,2.3,r)*(1.-.85*smoothstep(.03,.0,abs(r-2.02)));
        vec3 o = w-at.xyz; float k = dot(o, sun); float shade = k < 0. ? smoothstep(at.w*.96, at.w*1.02, length(o-k*sun)) : 1.;
        gl_FragColor = vec4(mix(vec3(.60,.46,.30), vec3(1.,.93,.80), b)*.62*(shade+.02), a*.9); }` }));
    ring.renderOrder = 2; halo.renderOrder = 1;
    const g = new THREE.Group(); g.add(body, halo, ring); g.visible = false; group.add(g);
    return { g, body, halo, ring, map, u, id: null };
  });

  // Who drifts past, and when. Visit k starts at k × EVERY seconds.
  const EVERY = 44, UP = V(0, 1, 0), sight = V(), held = new Map();
  function visit(k) {
    const r = rngOf(k * 7919 + 11), close = r() < 0.34, kind = KINDS[(((k * 3 + 1) % 7) + 7) % 7];
    const z = close ? 2.6 + r() * 0.8 : 11 + 26 * r() ** 1.5;
    const big = { gas: 0.19, sun: 0.14, moon: 0.11, ocean: 0.16, lava: 0.13, rock: 0.10, ice: 0.12 }[kind];
    const size = (close ? 0.12 + 0.1 * r() : big * (0.75 + 0.65 * r())) * z;
    return { kind, seed: 1 + r() * 90, z, size, y: (close ? (r() < 0.5 ? -0.24 : 0.2) : (r() - 0.42) * 0.42) * z, slope: (r() - 0.5) * 0.25, close, lasts: 46, sx: (r() - 0.5) * 0.5, sy: (r() < 0.5 ? -1 : 1) * (0.22 + 0.4 * r()), ring: kind === 'gas' && r() < 0.75, tilt: (r() - 0.5) * 1.1, lean: 0.35 + r() * 0.5, spin: 0.01 + 0.03 * r(), air: { gas: [0.5, 0.36, 0.2], ocean: [0.2, 0.5, 1], ice: [0.35, 0.55, 0.8], lava: [0.7, 0.2, 0.05], sun: [1, 0.55, 0.18] }[kind] ?? [0, 0, 0] };
  }
  const MOON = { kind: 'moon', seed: 4.2, ring: false, tilt: 0.2, lean: 0, spin: 0.004, air: [0, 0, 0] };
  const at = V(), q = new THREE.Quaternion();
  return { group,
    // T: seconds to midnight (negative before). view(T): the camera's rotation then, and how far it has turned. until: no new visits after it.
    update(T, { rot, tanX, tanY, sun, ballAt, view, until, moon }) {
      const now = [], k0 = Math.floor(T / EVERY), turned = view(T).yaw;
      // where something far off appears: it was straight ahead (or nearly) at time tm
      const hang = (v, tm, id) => {
        const was = held.get(id) ?? held.set(id, { rot: view(tm).rot.clone(), yaw: view(tm).yaw }).get(id), dy = turned - was.yaw;
        if (Math.abs(dy) > 150) return;
        const way = V(v.sx * tanX, v.sy * tanY, -1).normalize().applyQuaternion(was.rot).applyAxisAngle(UP, -(0.15 * dy - 0.10 * (T - tm)) * Math.PI / 180);
        sight.set(0, 0, -1).applyQuaternion(rot);
        const off = Math.acos(Math.min(1, sight.dot(way))), edge = Math.atan(Math.hypot(tanX, tanY)) + Math.atan(v.size * (v.ring ? 2.6 : v.kind === 'sun' ? 3.4 : 1.3) / v.z) + 0.03;
        if (off < edge) now.push({ ...v, id, way, frame: was.rot, sunny: V(v.seed % 2 < 1 ? 0.75 : -0.75, 0.35, 0.5).normalize().applyQuaternion(was.rot) });
      };
      for (let k = k0 - 5; k <= k0 + 5; k++) { const v = visit(k), tm = k * EVERY; if (tm > until || tm < -1830) continue; if (v.close) { const s = (T - tm) / v.lasts; if (s > 0 && s < 1) now.push({ ...v, id: k, s }); } else hang(v, tm, k); }
      if (moon) hang({ ...MOON, z: 30, size: 3.4, sx: 0.45, sy: 0.30 }, moon, 'moon');   // on the way in, the real Moon goes by
      for (const b of bodies) if (!now.some(v => v.id === b.id)) { b.id = null; b.g.visible = false; }
      for (const v of now) {
        let b = bodies.find(x => x.id === v.id);
        if (!b) {
          b = bodies.find(x => x.id === null);
          if (!b) continue;
          b.id = v.id; b.u.kind.value = painter.uniforms.kind.value = KINDS.indexOf(v.kind); b.u.seed.value = painter.uniforms.seed.value = v.seed;
          renderer.setRenderTarget(b.map); renderer.render(scene, cam); renderer.setRenderTarget(null);
          b.u.air.value.set(...v.air); b.ring.visible = v.ring; b.halo.visible = v.air[0] + v.air[2] > 0; b.halo.material.uniforms.c.value.set(...v.air).multiplyScalar(v.kind === 'sun' ? 1.5 : 0.8);
          b.halo.material.uniforms.r.value = v.kind === 'sun' ? 3.4 : 1.25;
        }
        const reach = tanX * v.z + v.size * (v.ring ? 2.5 : 1.3);
        const frame = v.frame ?? rot;
        if (v.way) at.copy(v.way).multiplyScalar(v.z); else at.set(reach * (2 * v.s - 1), v.y + v.slope * v.z * 0.4 * (v.s - 0.5), -v.z);
        b.g.visible = true; b.g.position.copy(at); if (!v.way) b.g.position.applyQuaternion(rot); b.g.scale.setScalar(v.size);
        b.body.quaternion.copy(frame).multiply(q.setFromEuler(new THREE.Euler(v.lean, 0, v.tilt))).multiply(q.setFromAxisAngle(V(0, 1, 0), v.seed + T * v.spin));
        b.ring.quaternion.copy(frame).multiply(q.setFromEuler(new THREE.Euler(v.lean, 0, v.tilt))).multiply(q.setFromAxisAngle(V(1, 0, 0), Math.PI / 2));
        b.ring.material.uniforms.at.value.set(b.g.position.x, b.g.position.y, b.g.position.z, v.size);
        b.halo.quaternion.copy(rot); b.halo.scale.setScalar(b.halo.material.uniforms.r.value);
        const light = v.sunny ?? sun;   // the far ones are lit from our side, so there's something to see
        const s = light.clone().applyQuaternion(q.copy(rot).invert()); b.halo.material.uniforms.sunAt.value.set(s.x, s.y).normalize();
        b.u.sun.value.copy(light); b.u.t.value = T; b.u.ball.value.set(ballAt.x, ballAt.y, ballAt.z, 1.1);
      }
    } };
}

// The Earth: every pixel finds where its line of sight meets the globe, so it holds up from the far side of the Moon to a low pass
// over the bay. Closer maps take over where they cover: the world, California, the Bay Area, the city.
// Where it's heading. Near it, places are measured from here instead of from the Earth's centre, to keep every digit that counts.
export const GOAL = { lat: 37.837, lon: -122.271 };
const BOXES = { na: [10, -145, 65, -55], ca: [29, -130, 45, -112], nor: [36.5, -124.2, 39, -120.8], bay: [37.25, -123.1, 38.25, -121.83], sf: [37.69, -122.54, 37.84, -122.35], oak: [37.762, -122.366, 37.912, -122.176], spot: [37.8205, -122.292, 37.8535, -122.25] };
export function makeEarth(renderer, { soft }) {
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); black.needsUpdate = true;
  const blue = new THREE.DataTexture(new Uint8Array([24, 44, 74, 255]), 1, 1); blue.needsUpdate = true;
  const clouds = new THREE.WebGLRenderTarget(...(soft ? [256, 128] : [2048, 1024]), { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping });
  const s = new THREE.Scene(), pm = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ vertexShader: FULL, depthTest: false, fragmentShader: `${NOISE} varying vec2 vUv; void main(){
    float lo = (vUv.x-.5)*2.*PI, la = (vUv.y-.5)*PI; vec3 p = vec3(cos(la)*cos(lo), sin(la), -cos(la)*sin(lo));
    vec3 q = p*vec3(3.4,5.6,3.4); vec3 w = vec3(fbm(q+1.,5), fbm(q+9.,5), fbm(q+17.,5))-.5; float a = fbm(q*1.2+w*2.6, 7), b = fbm(p*9.+w*5., 6);
    float c_ = fbm(p*26.+w*9., 5), belt = .07*cos(la*6.)-.03; float m = a*.62+b*.30+c_*.16+belt; gl_FragColor = vec4(vec3(smoothstep(.50,.74, m)*(.35+.65*smoothstep(.30,.62,b*.6+c_*.4))), 1.); }` }));
  pm.frustumCulled = false; s.add(pm); renderer.setRenderTarget(clouds); renderer.render(s, new THREE.Camera()); renderer.setRenderTarget(null);
  const box = n => ({ value: new THREE.Vector4(...BOXES[n]) }), near = n => ({ value: new THREE.Vector4(...BOXES[n].map((x, i) => x - (i % 2 ? GOAL.lon : GOAL.lat))) });
  const g0 = dirOf(GOAL.lat, GOAL.lon), gE = V(0, 1, 0).cross(g0).normalize(), gN = g0.clone().cross(gE);
  const u = { rot: { value: new THREE.Matrix3() }, fov: { value: new THREE.Vector2() }, P: { value: V(0, 0, 9) }, sun: { value: V(1, 0, 0) }, pix: { value: 0.001 }, t: { value: 0 }, fireK: { value: 0 }, fireR: { value: 0.002 }, cloudy: { value: 1 }, have: { value: new THREE.Vector4() }, haveNor: { value: 0 }, haveWide: { value: 0 }, wide: { value: 1 }, goal: { value: g0 }, goalE: { value: gE }, goalN: { value: gN }, goalLat: { value: new THREE.Vector2(Math.sin(GOAL.lat * Math.PI / 180), Math.cos(GOAL.lat * Math.PI / 180)) }, fromGoal: { value: V() }, rise: { value: 1 },
    clouds: { value: clouds.texture }, day: { value: blue }, night: { value: black }, caDay: { value: blue }, caNight: { value: black }, bayDay: { value: blue }, bayNight: { value: black }, sfDay: { value: blue }, sfNight: { value: black }, oakDay: { value: blue }, oakNight: { value: black }, endDay: { value: blue }, endNight: { value: black }, norDay: { value: blue }, norNight: { value: black }, naBox: box('na'), norBox: near('nor'), caBox: box('ca'), bayBox: near('bay'), sfBox: near('sf'), oakBox: near('oak'), spotBox: near('spot') };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: u, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: 'varying vec2 q; void main(){ q = position.xy; gl_Position = vec4(position.xy, .99997, 1.); }',
    fragmentShader: `${NOISE} varying vec2 q; uniform mat3 rot; uniform vec2 fov; uniform vec3 P, sun, goal, goalE, goalN, fromGoal; uniform vec4 have; uniform vec2 goalLat; uniform float pix, t, fireK, fireR, cloudy, rise, haveNor, haveWide, wide;
      uniform sampler2D clouds, day, night, caDay, caNight, bayDay, bayNight, sfDay, sfNight, oakDay, oakNight, norDay, norNight, endDay, endNight; uniform vec4 naBox, norBox, caBox, bayBox, sfBox, oakBox, spotBox;
      vec2 inBox(vec2 l, vec4 b){ return vec2((l.y-b.y)/(b.w-b.y), (l.x-b.x)/(b.z-b.x)); }
      float edge(vec2 u, float f){ vec2 e = smoothstep(0., f, u)*smoothstep(0., f, 1.-u); return e.x*e.y; }
      vec3 lin(vec3 c){ return c*c*(c*.3+.7); }
      void main(){
        vec3 rd = normalize(rot*vec3(q*fov, -1.)); float b = dot(P, rd); if (b > 0.) discard;
        vec3 m = P-b*rd; float p2 = dot(m, m), p = sqrt(p2), px = pix*-b, cover = clamp((1.-p)/px+.5, 0., 1.); vec3 c = vec3(0.);
        float high = length(P)-1., air = mix(.007, .016, smoothstep(.02, .6, high));
        if (cover > 0.) {
          float s = rise/(-b+sqrt(max(0., b*b-rise))); vec3 n = normalize(P+s*rd); float face = max(.02, -dot(n, rd)), foot = s*pix/sqrt(face);
          vec2 l = vec2(asin(clamp(n.y,-1.,1.)), atan(-n.z, n.x))*57.29578; vec2 g = vec2(l.y/360.+.5, l.x/180.+.5);
          float lod = log2(max(1e-6, foot*652.)); vec3 a = lin(textureLod(day, g, lod).rgb); float w = textureLod(night, g, lod).r;
          vec2 k = inBox(l, naBox); float e = wide > .5 ? edge(k, .12)*haveWide : 0.; if (e > 0.) { float d = lod+2.; a = mix(a, lin(textureLod(endDay, k, d).rgb), e); w = mix(w, textureLod(endNight, k, d).r, e); }
          k = inBox(l, caBox); e = edge(k, .10)*have.x; if (e > 0.) { float d = lod+4.32; a = mix(a, lin(textureLod(caDay, k, d).rgb), e); w = mix(w, textureLod(caNight, k, d).r, e); }
          vec3 D = fromGoal+s*rd; float away = length(D), y = dot(D, goalE), no = dot(D, goalN), h = 1.+dot(D, goal), x = h*goalLat.y-no*goalLat.x, yx = y/x;
          l = vec2((no-goalLat.x*y*yx*.5)/(h+goalLat.y*y*yx*.5), yx*(1.-yx*yx/3.))*57.29578; bool close = away < .05;   // degrees from the goal
          // the closer maps fade in on the way down
          k = inBox(l, norBox); float closer = smoothstep(.10,.035,high); e = close ? edge(k, .22)*haveNor*closer : 0.; if (e > 0.) { float d = lod+6.73; a = mix(a, lin(textureLod(norDay, k, d).rgb)*mix(.8, .5, smoothstep(.02,.07,high)), e); w = mix(w, textureLod(norNight, k, d).r, e); }
          k = inBox(l, bayBox); e = close ? edge(k, .14)*have.y*closer : 0.; if (e > 0.) { float d = lod+8.14; a = mix(a, lin(textureLod(bayDay, k, d).rgb)*.8, e); w = mix(w, textureLod(bayNight, k, d).r*mix(.72, 1.15, smoothstep(-1.,1.5,d)), e); }
          k = inBox(l, sfBox); e = close ? edge(k, .10)*have.z*closer : 0.; if (e > 0.) { float d = lod+9.88; a = mix(a, lin(textureLod(sfDay, k, d).rgb)*.8, e); w = mix(w, textureLod(sfNight, k, d).r*mix(.85, 1.15, smoothstep(-.5,1.5,d)), e); }
          k = inBox(l, oakBox); e = close ? edge(k, .10)*have.w*closer : 0.; if (e > 0.) { float d = lod+9.88; a = mix(a, lin(textureLod(oakDay, k, d).rgb)*.8, e); w = mix(w, min(1., textureLod(oakNight, k, d).r*(1.1+1.1*smoothstep(.0, 3., d))), e); }
          k = inBox(l, spotBox); e = close && wide < .5 ? edge(k, .16)*haveWide : 0.; if (e > 0.) { float d = lod+12.06; a = mix(a, lin(textureLod(endDay, k, d).rgb)*.8, e); w = mix(w, min(1., textureLod(endNight, k, d).r*(1.15+1.1*smoothstep(.0, 2.5, d))), e); }
          float sea = smoothstep(.0,.02, a.b-a.r*1.15), up = dot(n, sun), light = smoothstep(-.10,.30,up)*max(.10,up+.1), dark = smoothstep(.06,-.14,up);
          vec2 cg = g+vec2(t*.000012, 0.); float cl = textureLod(clouds, cg, log2(max(1e-6, foot*326.))).r*cloudy, sh = textureLod(clouds, cg+vec2(.0016,-.001), lod).r*cloudy;
          vec3 moon = vec3(.040,.058,.105);
          float map = smoothstep(.03,.12,high)*smoothstep(3.2,1.8,high);   // from a map's distance the night is lighter, so the coast shows
          c = (a*2.9 + sea*vec3(.010,.050,.115))*light*(1.-.55*sh) + mix(a, vec3(.010,.014,.022), sea)*moon*(.9+2.6*smoothstep(.2,.01,high)*smoothstep(.0002,.004,high)+5.5*map)*dark + sea*vec3(.0010,.0034,.0105)*map*dark;   // at night the sea is black, whichever map it's from
          c += pow(max(0., dot(reflect(rd, n), sun)), 90.)*sea*vec3(1.,.72,.42)*1.6*(1.-cl);
          vec3 lamp = mix(vec3(1.,.48,.13), vec3(1.,.86,.62), smoothstep(.25,1.,w));
          c += lamp*(w*w*mix(.60, 3.2, smoothstep(.05,1.6,high)) + w*.05)*dark*(1.-.8*cl);
          c = mix(c, vec3(1.,.97,.93)*light*2.5 + moon*.55*dark + vec3(1.,.38,.12)*.35*smoothstep(.22,.0,abs(up)), cl*.9);
          float f = away; c += a*vec3(1.,.42,.10)*fireK*exp(-f*f/(fireR*fireR))*3.;          // the fireball lights the ground
          float haze = pow(1.-face, 3.); float lit = smoothstep(-.22,.35,up);
          c += vec3(.16,.42,1.)*haze*(lit*1.15+.018) + vec3(1.,.40,.12)*haze*smoothstep(.20,.0,abs(up+.05))*.35;
          c = mix(c, vec3(.012,.018,.034), (1.-exp(-s*pow(1.-face,2.)*2.2/max(.02,high*6.+.05)))*.6*dark);
        }
        float o = max(0., p-1.), up = dot(m/p, sun), lit = smoothstep(-.28,.30,up); vec3 sky = mix(vec3(1.,.42,.14), vec3(.22,.52,1.), smoothstep(-.12,.18,up));
        vec3 glow = sky*(exp(-o/air)*1.15+exp(-o/(air*4.))*.18)*lit + vec3(.10,.19,.30)*exp(-o/air)*.16;
        c = c*cover + glow*(1.-cover);
        gl_FragColor = vec4(c, max(cover, (1.-cover)*clamp(exp(-o/air)*.8, 0., 1.)));
      }` }));
  mesh.frustumCulled = false; mesh.renderOrder = -8;
  // The widest and the closest maps share one pair of slots, since a graphics card only promises 16: see place().
  const ends = { na: [blue, black, 0], spot: [blue, black, 0] };
  const load = (name, file, then) => new Promise(done => new THREE.ImageBitmapLoader().setOptions({ imageOrientation: 'flipY', colorSpaceConversion: 'none' }).load(new URL(`tex/${file}.jpg`, import.meta.url).href, img => {
    const t = new THREE.Texture(img); t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 1; if (!then) t.wrapS = THREE.RepeatWrapping; t.needsUpdate = true;
    if (/night/.test(file)) { t.format = THREE.RedFormat; }   // lamps need one channel, and a quarter of the memory
    renderer.initTexture(t); if (u[name]) u[name].value = t; then?.(t); done(true);
  }, undefined, e => { console.error(`couldn't load ${file}`, e); done(false); }));
  return { mesh, u, place(P) { u.P.value.copy(P); u.fromGoal.value.copy(P).sub(g0); const d = P.length(); u.rise.value = (d - 1) * (d + 1); const far = d > 1.02; u.wide.value = far ? 1 : 0; [u.endDay.value, u.endNight.value, u.haveWide.value] = far ? ends.na : ends.spot; },
    async load() {   // one at a time, so the show never stutters for long
    await load('day', 'earth-day'); await load('night', 'earth-night');
    await load('', 'na-day', t => { ends.na[0] = t; }); await load('', 'na-night', t => { ends.na[1] = t; ends.na[2] = 1; });
    await load('caDay', 'ca-day'); await load('caNight', 'ca-night', () => { u.have.value.x = 1; });
    await load('norDay', 'nor-day'); await load('norNight', 'nor-night', () => { u.haveNor.value = 1; });
    await load('bayDay', 'bay-day'); await load('bayNight', 'bay-night', () => { u.have.value.y = 1; });
    await load('sfDay', 'sf-day'); await load('sfNight', 'sf-night', () => { u.have.value.z = 1; });
    await load('oakDay', 'oak-day'); await load('oakNight', 'oak-night', () => { u.have.value.w = 1; });
    await load('', 'spot-day', t => { ends.spot[0] = t; }); await load('', 'spot-night', t => { ends.spot[1] = t; ends.spot[2] = 1; });
  } };
}

// A few motes of dust catching the light, and the fire round the ball seen from behind.
export function makeDrift() {
  const n = 70, r = rngOf(5), pos = [], look = [];
  for (let i = 0; i < n; i++) { const z = 2 * r() - 1, a = r() * 6.283, d = 3 + 9 * r(), q = Math.sqrt(1 - z * z); pos.push(q * Math.cos(a) * d, z * d, q * Math.sin(a) * d); look.push(r(), r(), r()); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('look', new THREE.Float32BufferAttribute(look, 3));
  const u = { t: { value: 0 }, k: { value: 0 }, px: { value: 1 } };
  const motes = new THREE.Points(g, new THREE.ShaderMaterial({ ...add, uniforms: u,
    vertexShader: 'attribute vec3 look; uniform float t, k, px; varying float b; void main(){ vec3 p = position + .8*vec3(sin(t*.05+look.x*40.), sin(t*.04+look.y*40.), cos(t*.045+look.z*40.)); gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.); b = k*pow(abs(sin(t*(.15+.25*look.x)+look.y*30.)), 6.)*.8; gl_PointSize = px*(3.+5.*look.z); }',
    fragmentShader: 'precision highp float; varying float b; void main(){ float d = max(0., 1.-length(gl_PointCoord-.5)*2.); gl_FragColor = vec4(vec3(1.,.88,.66)*b*d*d, 1.); }' }));
  motes.frustumCulled = false; motes.renderOrder = 3;
  const flames = [false, true].map(front => { const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ ...add, depthTest: !front, uniforms: { t: u.t, k: { value: 0 }, turb: { value: turbulence() } },
    vertexShader: 'varying vec2 q; void main(){ q = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `${TURB} varying vec2 q; uniform float t, k; void main(){ float r = length(q)*4.6; if (r > 4.6) discard; vec2 a = normalize(q+1e-5); float f = atan(a.y, a.x)/6.2831853;   // whole tiles round it, so no seam
      float n = textureLod(turb, vec2(f*2., (r*.75-t*2.4)*.125), 0.).r, m = textureLod(turb, vec2(f*5., (r*1.3-t*4.2)*.125), 0.).r;
      float ahead = smoothstep(-.3,.9,a.y); float reach = (.45+1.9*k*(.12+.55*n+.45*m))*(1.-.45*ahead); float body = smoothstep(1.+reach, 1.-.25*k, r);
      float h = body*(.22+1.1*n*n+.62*m*m+.20*m)*k*.80; ${front
        ? 'h *= smoothstep(.55,1.15,r)*.75; h = h*smoothstep(.28,.62,m);'
        : 'h += k*exp(-max(0.,r-1.)*2.6)*.42;'}
      gl_FragColor = vec4(fire(h)*smoothstep(4.6,3.2,r), 1.); }` })); m.scale.setScalar(4.6); m.renderOrder = front ? 7 : -3; return m; });
  return { motes, flames, u };
}
