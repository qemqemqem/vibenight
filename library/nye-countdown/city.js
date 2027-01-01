// San Francisco at night from the north side of the bay: the bridge on the right, downtown on the left. One unit is about 35 m,
// and the towers stand taller than life so they read across a room. Everything in `world` is drawn twice: upside down for the
// reflection in the water, then for real.
import * as THREE from 'three';
import { NOISE } from './glsl.js';
import { makeFire, makeStar, TURB, turbulence, rngOf } from './fire.js';
import { makeCrew } from './crew.js';
import { makeParty } from './party.js';

const V = (...a) => new THREE.Vector3(...a);
const add = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };
const hump = (x, z, cx, cz, r, h) => h * Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (r * r));
const shore = x => -7 + 1.6 * Math.sin(x * 0.16) + 0.8 * Math.sin(x * 0.47 + 1) - (x > 9 ? (x - 9) * 0.35 : 0);
// How high the ground is. Below 0 is bay.
function ground(x, z) {
  const inland = Math.min(1, Math.max(0, (shore(x) - z) / 3)) * Math.min(1, Math.max(0, (x + 52) / 6));
  const h = 0.5 + hump(x, z, -15, -12, 3.2, 2.4) + hump(x, z, -4, -17, 5, 3) + hump(x, z, -11, -24, 6, 2.6) + hump(x, z, 9, -24, 9, 3.2) + hump(x, z, 4, -60, 15, 6.6) + hump(x, z, 20, -62, 13, 5.2) + hump(x, z, 28, -40, 14, 4.5) + hump(x, z, -32, -62, 20, 4);
  return inland * h - (1 - inland) * 0.6;
}
export const IMPACT = V(-20, 9, -27);

export function makeCity(sky, { soft }) {
  const scene = new THREE.Scene(), world = new THREE.Group();
  scene.add(world);
  // the light everything shares: the fireball (or the blast), and the glow of fireworks
  const light = { fireAt: { value: V(0, 50, 0) }, fireK: { value: 0 }, skyK: { value: 0 }, burst: { value: V(0, 0, 0) }, t: { value: 0 }, px: { value: 1 }, shock: { value: -1 }, dark: { value: 0 } };
  const LIT = /* glsl */`uniform vec3 fireAt, burst; uniform float fireK, t, shock, dark;
    vec3 lit(vec3 w, vec3 n){ vec3 l = fireAt-w; float d = length(l); return vec3(1.,.46,.13)*fireK*(.22+.9*max(0., dot(n, l/d)))/(1.+d*d*.0011) + burst*(.25+.75*max(0., dot(n, normalize(vec3(-.2,.8,.4))))); }
    float ringAt(vec3 w){ float r = length(w.xz-vec2(${IMPACT.x}.,${IMPACT.z}.)); return shock < 0. ? 0. : exp(-pow((r-shock*26.)/(2.+shock*3.), 2.))*exp(-shock*.9); }`;

  // ---- sky ----
  const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { ...light, sky: { value: sky.cube }, smoke: { value: 0 }, turb: { value: turbulence() } },
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `${TURB} varying vec3 d; uniform samplerCube sky; uniform vec3 fireAt, burst; uniform float skyK, t, smoke; void main(){ vec3 p = normalize(d); float y = max(0., p.y);
      vec3 c = mix(vec3(.050,.040,.046), vec3(.0045,.007,.018), pow(y, .42)); c += vec3(.34,.17,.055)*exp(-y*13.)*(.45+.55*exp(-pow((p.x+.30)*2.4,2.)));
      c += textureCube(sky, vec3(p.x, p.y, -p.z)).rgb*.55*smoothstep(.10,.5,y);
      vec3 f = normalize(fireAt-vec3(3.,2.6,46.)); float k = max(0., dot(p, f));
      vec2 q = p.xz/(y+.14); float cl = tur(q*1.1+vec2(t*.012,.3))*.82 + tur(q*.47-vec2(t*.004,1.7))*.30 + tur(q*4.3+vec2(t*.02,t*.008))*.12 - .12, cover = smoothstep(.46,.78,cl)*smoothstep(.02,.16,y);
      c = mix(c, vec3(.020,.018,.022)+vec3(.12,.06,.02)*exp(-y*6.), cover*.75);
      c += skyK*vec3(1.,.36,.08)*(pow(k,90.)*.55 + pow(k,14.)*.10 + pow(k,3.)*.020)*(1.+cover*2.2*(.3+cl));
      c += burst*(.05+.20*cover+.10*exp(-y*5.)) + smoke*vec3(.040,.027,.018)*tur(q*.9+t*.02)*smoothstep(.75,.05,y);
      gl_FragColor = vec4(c, 1.); }` }));
  dome.renderOrder = -10; dome.frustumCulled = false; world.add(dome);

  // ---- land, and the lamps on it ----
  const land = new THREE.PlaneGeometry(130, 84, 200, 130).rotateX(-Math.PI / 2).translate(0, 0, -48), lp = land.attributes.position;
  for (let i = 0; i < lp.count; i++) lp.setY(i, ground(lp.getX(i), lp.getZ(i)));
  land.computeVertexNormals();
  world.add(new THREE.Mesh(land, new THREE.ShaderMaterial({ uniforms: light, vertexShader: 'varying vec3 w, n; void main(){ w = position; n = normal; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `${NOISE} ${LIT} varying vec3 w, n; void main(){ if (w.y < -.1) discard; float g = fbm(w.xz*1.7, 4); vec3 a = mix(vec3(.030,.034,.030), vec3(.075,.062,.05), g); vec3 c = a*(.20 + lit(w, normalize(n))*1.6) + vec3(1.,.55,.2)*ringAt(w)*.5;
      c = mix(c, vec3(.030,.021,.016)+burst*.03, smoothstep(40.,150.,length(w-vec3(3.,2.,46.)))*.6); gl_FragColor = vec4(c, 1.); }` })));
  // the waterfront road, where the fire trucks will stand
  const quay = x => ({ z: shore(x) - 1.45, y: 0.34, yaw: -Math.atan2(shore(x + 0.5) - shore(x - 0.5), 1) }), road = [];
  for (let x = -49.5; x < 17; x += 0.5) for (const [a, b] of [[[-0.95, 0.34], [0.95, 0.34]], [[0.95, 0.34], [1.0, -0.1]]]) { const p = (x, [dz, y]) => [x, y, quay(x).z + dz]; road.push(...p(x, a), ...p(x, b), ...p(x + 0.5, b), ...p(x, a), ...p(x + 0.5, b), ...p(x + 0.5, a)); }
  const rdg = new THREE.BufferGeometry(); rdg.setAttribute('position', new THREE.Float32BufferAttribute(road, 3)); rdg.computeVertexNormals();
  world.add(new THREE.Mesh(rdg, new THREE.ShaderMaterial({ uniforms: light, side: THREE.DoubleSide, vertexShader: 'varying vec3 w; void main(){ w = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `${NOISE} ${LIT} varying vec3 w; void main(){ float top = step(.335, w.y); vec3 a = mix(vec3(.060,.052,.046), vec3(.050,.048,.046), top)*(.8+.4*noise(w.xz*3.)); gl_FragColor = vec4(a*(.20+lit(w, vec3(0.,1.,0.))*1.4) + vec3(1.,.55,.2)*ringAt(w)*.5, 1.); }` })));
  const r = rngOf(1906), lamps = [], lampC = [];
  const wild = (x, z) => (x > 4 && z > -30) || (x > 18) || Math.hypot(x - 4, (z + 60) * 1.1) < 7 || Math.hypot(x - 20, z + 62) < 6;   // the Presidio and the peaks are dark
  for (let i = 0; i < 15000; i++) {
    const x = -50 + 92 * r(), z = -7 - 68 * r() ** 0.9, h = ground(x, z);
    if (h < 0.25 || (wild(x, z) && r() < 0.93)) continue;
    // streets run in a grid, so the lamps line up
    const along = r() < 0.5, gx = along ? Math.round(x / 1.5) * 1.5 : x, gz = along ? z : Math.round(z / 2.1) * 2.1;
    lamps.push(gx, ground(gx, gz) + 0.12 + 0.2 * r(), gz);
    const w = r(); lampC.push(1, w < 0.72 ? 0.56 + 0.12 * r() : 0.86, w < 0.72 ? 0.20 : 0.66, 0.35 + 1.2 * r() ** 3);
  }

  // ---- buildings: boxes with lit windows ----
  const boxes = [];
  const put = (x, z, w, d, h, kind = 0, turn = 0) => boxes.push([x, z, w, d, h, kind, turn]);
  for (let i = 0; i < 2600; i++) {
    const x = -46 + 78 * r(), z = -8 - 48 * r() ** 0.85, g = ground(x, z);
    if (g < 0.3 || wild(x, z)) continue;
    const town = Math.exp(-(((x + 21) / 8.5) ** 2 + ((z + 26) / 10) ** 2)), soma = Math.exp(-(((x + 33) / 8) ** 2 + ((z + 24) / 9) ** 2));
    const h = 0.35 + 0.5 * r() + town * (1 + 7.2 * r() ** 1.6) + soma * 3.6 * r() ** 2.4 + hump(x, z, -4, -17, 5, 1) * 2.2 * r() ** 3;
    put(x, z, 0.45 + 0.35 * r() + 0.45 * town, 0.45 + 0.35 * r() + 0.45 * town, h, 0, town > 0.25 ? 0.25 : 0);
  }
  put(-18.2, -25, 1.9, 1.5, 9.2, 0, 0.25); put(-23.6, -23, 1.3, 1.3, 7.9, 0, 0.25); put(-27.2, -26, 1.2, 1.2, 8.3, 0, 0.25); put(-29.6, -27, 1.3, 1.1, 9.0, 0, 0.25); put(-21.2, -20, 1.2, 1.6, 6.3, 0, 0.25); put(-24.8, -19.5, 1.1, 1.1, 5.7, 0, 0.25);
  const bm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), null, boxes.length), seeds = new Float32Array(boxes.length * 4), m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion();
  boxes.forEach(([x, z, w, d, h, , turn], i) => { const y = Math.max(0, ground(x, z) - 0.4); bm.setMatrixAt(i, m4.compose(V(x, y, z), q4.setFromAxisAngle(V(0, 1, 0), turn), V(w, h + 0.4, d))); seeds.set([w, h + 0.4, d, r() * 100], i * 4); });
  bm.geometry.setAttribute('look', new THREE.InstancedBufferAttribute(seeds, 4));
  const WIN = /* glsl */`vec3 windows(vec2 uv, float id, float busy){ vec2 c = uv*vec2(6.4,5.6), i = floor(c), f = fract(c); float far = clamp(max(fwidth(c.x), fwidth(c.y))*1.1, 0., 1.);
      float r = h12(i+id*7.3), on = step(1.-busy, r)*(.35+.65*h12(i.yx+id)); float floor_ = step(.90, h12(vec2(i.y, id)))*.5; float hole = smoothstep(.10,.22,f.x)*smoothstep(.90,.78,f.x)*smoothstep(.16,.28,f.y)*smoothstep(.88,.76,f.y);
      vec3 tint = mix(vec3(1.,.50,.16), vec3(1.,.80,.50), h12(i+id*3.1)); tint = mix(tint, vec3(.80,.90,1.), step(.955, h12(vec2(id, i.y)))); return tint*step(dark, h11(id*1.7+.3))*mix((on+floor_)*hole, busy*.27, far); }`;   // past `dark`, the power's out
  bm.material = new THREE.ShaderMaterial({ uniforms: light,
    vertexShader: 'attribute vec4 look; varying vec3 w, n, o; varying vec4 k; void main(){ k = look; o = position*look.xyz; mat3 m = mat3(instanceMatrix); n = normalize(m*(normal/vec3(dot(m[0],m[0]), dot(m[1],m[1]), dot(m[2],m[2])))); vec4 p = instanceMatrix*vec4(position,1.); w = p.xyz; gl_Position = projectionMatrix*modelViewMatrix*p; }',
    fragmentShader: `${NOISE} ${LIT} ${WIN} varying vec3 w, n, o; varying vec4 k; void main(){ vec3 N = normalize(n); float roof = step(.5, N.y); vec2 uv = vec2(abs(N.x) > .6 || abs(o.x) > k.x*.499 ? o.z : o.x, o.y);
      vec3 a = mix(vec3(.045,.042,.045), vec3(.13,.11,.09), h11(k.w)); vec3 c = a*(.10 + lit(w, N)*1.5) + (1.-roof)*windows(uv, floor(k.w*10.), .24+.34*h11(k.w+3.))*1.15*smoothstep(.0,.5,o.y);
      c += roof*step(3.5, k.y)*vec3(.02) + vec3(1.,.55,.2)*ringAt(w)*.8; gl_FragColor = vec4(c, 1.); }` });
  bm.frustumCulled = false; world.add(bm);

  // ---- the ones everybody knows ----
  const solid = (geo, frag, u = {}) => { const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...light, ...u }, vertexShader: 'varying vec3 w, n, o; void main(){ o = position; n = normalize(mat3(modelMatrix)*normal); w = (modelMatrix*vec4(position,1.)).xyz; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `${NOISE} ${LIT} ${WIN} varying vec3 w, n, o; void main(){ vec3 N = normalize(n), c; ${frag} gl_FragColor = vec4(c, 1.); }` })); world.add(m); return m; };
  // Salesforce Tower: a rounded bullet with a lit crown
  const sf = new THREE.LatheGeometry([[1.15, 0], [1.15, 4], [1.1, 7], [1.0, 9.4], [0.84, 11.2], [0.62, 12.3], [0.3, 12.8], [0, 12.9]].map(p => new THREE.Vector2(...p)), 32);
  solid(sf, `float crown = smoothstep(10.4,10.9,o.y); c = vec3(.10,.10,.11)*(.1+lit(w,N)*1.5) + windows(vec2(atan(o.z,o.x)*1.2, o.y), 11., .44)*(1.-crown)*1.15; c += crown*mix(vec3(1.,.62,.18), vec3(1.,.93,.74), .5+.5*sin(atan(o.z,o.x)*3.+t*1.3+o.y*2.))*(.9+.7*step(.5,fract(o.y*5.)))*1.1;`).position.set(-25.6, 0.4, -29);
  // the Transamerica Pyramid
  solid(new THREE.ConeGeometry(1.5, 11.2, 4, 1).rotateY(Math.PI / 4 + 0.25).translate(0, 5.6, 0), `float top = smoothstep(8.7,8.9,o.y); c = vec3(.30,.28,.25)*(.10+lit(w,N)*1.3) + windows(vec2((abs(N.x) > abs(N.z) ? o.z : o.x), o.y*1.1), 5., .40)*(1.-top)*1.05 + top*vec3(1.,.90,.68)*(.35+.55*step(.5,fract(o.y*2.4))); c += vec3(1.,.95,.85)*smoothstep(11.,11.2,o.y)*6.;`).position.set(-15.4, 0.5, -19.5);
  // Coit Tower
  solid(new THREE.CylinderGeometry(0.34, 0.38, 2.9, 20).translate(0, 1.45, 0), 'float arch = step(2.42,o.y)*step(o.y,2.72)*step(.45,fract(atan(o.z,o.x)*2.55)); c = vec3(.80,.56,.32)*(.13+.30*smoothstep(0.,2.6,o.y))*(.55+.45*N.z)*(1.-.75*arch)*(.9+.1*cos(atan(o.z,o.x)*24.)) + lit(w,N)*.25;').position.set(-15 + 0.9, 2.6, -11.6);
  // Sutro Tower
  const metal = 'c = vec3(.17,.10,.08)*(.5+lit(w,N)*2.);';
  const sutro = ground(6, -60);
  for (const [dx, dz] of [[-0.55, 0], [0.55, 0], [0, -0.8]]) { const leg = solid(new THREE.CylinderGeometry(0.07, 0.12, 9.4, 6).translate(0, 4.7, 0), metal); leg.position.set(6 + dx, sutro, -60 + dz); }
  for (const y of [3, 5.2, 7.2]) solid(new THREE.BoxGeometry(1.5, 0.16, 0.9), metal).position.set(6, sutro + y, -60.3);

  // ---- the Golden Gate Bridge ----
  const N0 = V(13.6, 0, 14), S0 = V(9.5, 0, -14), dir = S0.clone().sub(N0).normalize(), yaw = Math.atan2(dir.x, dir.z), span = S0.distanceTo(N0), DECK = 2.5, TOP = 9.6;
  const paint = 'float up = .5+.5*smoothstep(0.,9.,w.y); c = vec3(.62,.115,.045)*(.26*up + lit(w,N)*1.25);';
  const part = (w, h, d, at, side, y) => { const m = solid(new THREE.BoxGeometry(w, h, d), paint); m.position.copy(at).addScaledVector(V(dir.z, 0, -dir.x), side).setY(y); m.rotation.y = yaw; };
  for (const at of [N0, S0]) {
    for (const s of [-0.62, 0.62]) { part(0.40, 4.2, 0.62, at, s, 2.1); part(0.34, 3, 0.52, at, s, 5.5); part(0.28, 2.8, 0.42, at, s, TOP - 1.3); }
    for (const [y, h] of [[3.9, 0.5], [5.9, 0.42], [7.7, 0.38], [9.3, 0.34]]) part(1.3, h, 0.34, at, 0, y);
    part(2.4, 0.7, 1.5, at, 0, 0.2);
  }
  const from = N0.clone().addScaledVector(dir, -24), to = S0.clone().addScaledVector(dir, 17), mid = from.clone().add(to).multiplyScalar(0.5);
  const deck = solid(new THREE.BoxGeometry(1.25, 0.26, from.distanceTo(to)), paint); deck.position.copy(mid).setY(DECK); deck.rotation.y = yaw;
  const sag = s => { const k = s / span; return k < 0 ? DECK + 0.2 + (TOP - DECK - 0.2) * Math.max(0, 1 + k * 1.35) ** 1.25 : k > 1 ? DECK + 0.2 + (TOP - DECK - 0.2) * Math.max(0, 1 - (k - 1) * 1.9) ** 1.25 : DECK + 0.55 + (TOP - DECK - 0.55) * (2 * k - 1) ** 2; };
  const ropes = [];
  for (const side of [-0.62, 0.62]) {
    const off = V(dir.z, 0, -dir.x).multiplyScalar(side), pts = [];
    for (let s = -24; s <= span + 17; s += 0.5) { const p = N0.clone().addScaledVector(dir, s).add(off).setY(sag(s)); pts.push(p); if (sag(s) > DECK + 0.3) ropes.push(p.x, p.y, p.z, p.x, DECK, p.z); }
    solid(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 200, 0.055, 6), paint);
    for (let s = -24; s < span + 17; s += 0.95) { const p = N0.clone().addScaledVector(dir, s).add(off); lamps.push(p.x, DECK + 0.42, p.z); lampC.push(1, 0.62, 0.24, 1.5); }
  }
  for (const at of [N0, S0]) { lamps.push(at.x, TOP + 0.3, at.z); lampC.push(1, 0.12, 0.05, 5); }
  lamps.push(6, sutro + 9.5, -60); lampC.push(1, 0.12, 0.05, 6);
  // the Bay Bridge, a string of white lights off to the left
  const bayAt = k => V(-38 - 46 * k, 0, -24 - 16 * k);
  for (let i = 0; i <= 4; i++) { const p = bayAt(0.08 + i * 0.21); solid(new THREE.BoxGeometry(0.5, 6.2, 0.5).translate(0, 3.1, 0), 'c = vec3(.20,.20,.22)*(.25+lit(w,N)*1.3);').position.copy(p); lamps.push(p.x, 6.5, p.z); lampC.push(1, 0.12, 0.05, 4); }
  for (let k = 0; k < 1; k += 0.0035) { const p = bayAt(k), f = (((k - 0.08) / 0.21) % 1 + 1) % 1; lamps.push(p.x, 2, p.z); lampC.push(1, 0.66, 0.30, 1.6); if (k > 0.08 && k < 0.92) { lamps.push(p.x, 2.3 + 3.7 * (2 * f - 1) ** 2, p.z); lampC.push(0.95, 0.96, 1, 2.6); } }
  const bayDeck = solid(new THREE.BoxGeometry(bayAt(0).distanceTo(bayAt(1)), 0.22, 0.6), 'c = vec3(.16,.16,.18)*(.2+lit(w,N));'); bayDeck.position.copy(bayAt(0.5)).setY(1.85); bayDeck.rotation.y = -Math.atan2(-16, -46) + Math.PI;
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(ropes, 3));
  world.add(new THREE.LineSegments(rg, new THREE.ShaderMaterial({ transparent: true, uniforms: light, vertexShader: 'varying vec3 w; void main(){ w = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: `precision highp float; ${LIT} varying vec3 w; void main(){ gl_FragColor = vec4(vec3(.62,.13,.05)*(.20+lit(w, vec3(0.,0.,1.))), .55); }` })));
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lamps, 3)); lg.setAttribute('look', new THREE.Float32BufferAttribute(lampC, 4));
  const lampPts = new THREE.Points(lg, new THREE.ShaderMaterial({ ...add, uniforms: light,
    vertexShader: 'attribute vec4 look; uniform float px, t; varying vec3 c; void main(){ vec4 p = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*p; float s = px*190.*(.10+.05*look.w)/-p.z; gl_PointSize = max(1.6, s); c = look.rgb*look.w*(.85+.15*sin(t*2.+position.x*50.))*min(1., s*s*.5+.35)*1.5; }',
    fragmentShader: 'precision highp float; varying vec3 c; void main(){ float d = length(gl_PointCoord-.5)*2.; gl_FragColor = vec4(c*pow(max(0.,1.-d),1.5), 1.); }' }));
  lampPts.frustumCulled = false; lampPts.renderOrder = 1; world.add(lampPts);
  // fog lying in the Gate
  const fog = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: light, vertexShader: 'varying vec2 u; varying vec3 w; void main(){ u = uv; w = (modelMatrix*vec4(position,1.)).xyz; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `${NOISE} ${LIT} varying vec2 u; varying vec3 w; void main(){ float n = fbm(vec3(w.x*.09-t*.05, w.y*.5, t*.03), 5); float a = smoothstep(.0,.25,u.x)*smoothstep(1.,.6,u.x)*smoothstep(1.,.15,u.y+(.5-n)*.9)*smoothstep(.28,.62,n); gl_FragColor = vec4(vec3(.060,.050,.046)+lit(w, vec3(0.,1.,0.))*.20, a*.72); }` }));
  for (const [x, y, z, sx, sy] of [[16, 1.3, -18, 62, 3.6], [22, 1.1, 2, 40, 2.6]]) { const f = fog.clone(); f.position.set(x, y, z); f.scale.set(sx, sy, 1); f.renderOrder = 2; world.add(f); }

  // the ball, falling past the city
  const ballAt = new THREE.Group(); world.add(ballAt);
  const fire = makeFire({ soft }), star = makeStar(); world.add(fire.group, star.mesh);

  // ---- midnight: the burst, and every mirror on the ball thrown into the sky ----
  const boom = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ ...add, uniforms: { s: { value: -1 } }, vertexShader: 'varying vec2 q; void main(){ q = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `${NOISE} varying vec2 q; uniform float s; void main(){ float d = length(q), R = .82*(1.-exp(-s*1.5)); vec3 p = vec3(q*3.2, s*.55); float n = fbm(p+1.6*fbm(p*1.6+3.,4), 6);
      float ball = smoothstep(R, R*.35, d+(n-.5)*.42*min(1.,s*2.)); float h = ball*(.25+1.5*n)*1.35*exp(-s*.48); vec3 c = (vec3(1.,.42,.09)*h*1.5 + vec3(1.,.70,.28)*h*h*2.6 + vec3(1.,.93,.76)*pow(h,5.)*2.2)*1.1;
      float ray = pow(noise(vec3(normalize(q+1e-5)*9., 2.)), 3.)*exp(-d*2.6)*exp(-s*1.7)*5.; c += ray*vec3(1.,.82,.5); gl_FragColor = vec4(c*smoothstep(1.,.8,d), 1.); }` }));
  boom.scale.setScalar(52); boom.renderOrder = 5; boom.visible = false; boom.position.copy(IMPACT); world.add(boom);
  const SH = soft ? 1500 : 9000, sp = new Float32Array(SH * 3), sv = new Float32Array(SH * 4);
  for (let i = 0; i < SH; i++) { const z = 1.5 * r() - 0.5, a = 6.2832 * r(), q = Math.sqrt(Math.max(0, 1 - z * z)), v = 14 + 62 * r() ** 1.5; sp.set([q * Math.cos(a) * v * 1.25, z * v, q * Math.sin(a) * v], i * 3); sv.set([r(), r(), r(), r()], i * 4); }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sg.setAttribute('look', new THREE.BufferAttribute(sv, 4));
  const shards = new THREE.Points(sg, new THREE.ShaderMaterial({ ...add, uniforms: { s: { value: -1 }, px: light.px },
    vertexShader: `attribute vec4 look; uniform float s, px; varying vec3 c; void main(){ float drag = .55+.5*look.x, e = (1.-exp(-drag*s))/drag; vec3 p = vec3(${IMPACT.toArray().map(x => x.toFixed(1)).join(',')}) + position*e; float fall = 1.1+1.7*look.y; p.y -= fall*(s-e)/drag*2.2; p.xz += vec2(sin(s*1.3+look.z*60.), cos(s*1.1+look.w*60.))*min(1.5,s*.2);
      vec4 v = modelViewMatrix*vec4(p,1.); gl_Position = projectionMatrix*v; float blink = pow(abs(sin(s*(2.+7.*look.z)+look.w*90.)), 14.); float life = smoothstep(26.+20.*look.x, 8., s)*step(0., p.y);
      c = mix(vec3(1.,.70,.30), vec3(1.,.97,.90), look.w)*(.25+7.*blink+5.*exp(-s*2.2))*life; gl_PointSize = life > 0. ? clamp(px*(170.+230.*blink)*(.3+.7*look.y)/-v.z, 1.6, 60.) : 0.; }`,
    fragmentShader: 'precision highp float; varying vec3 c; void main(){ vec2 q = (gl_PointCoord-.5)*2.; float d = length(q); float s = pow(max(0.,1.-d),2.)+.8*exp(-abs(q.x)*14.)*max(0.,1.-abs(q.y))+.8*exp(-abs(q.y)*14.)*max(0.,1.-abs(q.x)); gl_FragColor = vec4(c*s, 1.); }' }));
  shards.frustumCulled = false; shards.renderOrder = 6; shards.visible = false; world.add(shards);

  // ---- and the city burns: flames on the roofs, smoke over them, embers ----
  const burn = { turb: { value: turbulence() }, s: { value: -1 }, t: light.t, px: light.px }, FL = soft ? 40 : 300, fa = [], fb = [], fires = [];
  const safe = boxes.filter(([x, z]) => [[-18.2, -25], [-21.2, -20], [-24.8, -19.5]].some(p => p[0] === x && p[1] === z));   // there's a party on these roofs
  const hot = boxes.filter(b => !safe.includes(b)).map(([x, z, w, , h]) => ({ x, z, w, top: Math.max(0, ground(x, z) - 0.4) + h, d: Math.hypot(x - IMPACT.x, z - IMPACT.z) })).filter(b => b.x < 24).sort((p, q) => p.d - q.d);
  for (let i = 0; i < FL; i++) { const b = hot[Math.floor(hot.length * (i / FL) ** 1.25)], big = r() ** 2.2, tall = 1.6 + 5.2 * big + (b.d < 9 ? 1.6 : 0); fa.push(b.x, b.top * (0.45 + 0.5 * r()), b.z + 0.5, 0.35 + b.d * 0.14 + 5 * r()); fb.push(tall * (0.50 + 0.35 * r()), tall, r() * 60, 0.55 + 0.45 * r()); fires.push({ x: fa.at(-4), y: fa.at(-3), z: fa.at(-2), power: tall * tall }); }
  const crew = makeCrew({ light, LIT, fires, quay, soft }); world.add(crew.group);
  const party = makeParty({ light, LIT, quay, soft, roofs: safe.map(([x, z, w, d, h, , turn]) => ({ x, z, w, d, turn, top: Math.max(0, ground(x, z) - 0.4) + h + 0.4 })) }); world.add(party.group);
  const quads = (a, b) => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('at', new THREE.InstancedBufferAttribute(new Float32Array(a), 4)); g.setAttribute('look', new THREE.InstancedBufferAttribute(new Float32Array(b), 4)); g.instanceCount = a.length / 4; return g; };
  const stand = 'vec3 f = normalize(vec3(cameraPosition.x-at.x, 0., cameraPosition.z-at.z)), sd = vec3(f.z, 0., -f.x);';
  const flames = quads(fa, fb); flames.setAttribute('gone', new THREE.InstancedBufferAttribute(Float32Array.from(fires, f => f.out), 1));
  const blaze = new THREE.Mesh(flames, new THREE.ShaderMaterial({ ...add, side: THREE.DoubleSide, uniforms: burn,
    vertexShader: `attribute vec4 at, look; attribute float gone; uniform float s, t; varying vec2 q; varying float id, k; void main(){ ${stand} q = vec2(position.x+.5, position.y); id = look.z; float up = smoothstep(0., 5., s-at.w)*(1.-smoothstep(gone-5., gone, s)); k = look.w*up*(.82+.18*sin(t*7.+look.z*9.));
      vec3 p = at.xyz + sd*position.x*look.x*(.6+.4*up) + vec3(.35*position.y*position.y*look.y, position.y*look.y*(.35+.65*up)*(.88+.12*sin(t*2.3+look.z)), 0.); gl_Position = up > 0. ? projectionMatrix*modelViewMatrix*vec4(p, 1.) : vec4(2.,2.,2.,1.); }`,
    fragmentShader: `${TURB} varying vec2 q; varying float id, k; uniform float t; void main(){ vec2 c = vec2((q.x-.5)*2., clamp(q.y, 0., 1.)); float n = tur(vec2(c.x*1.3+id, c.y*2.1-t*1.25+id*2.)), e = tur(vec2(c.x*3.2-id, c.y*4.6-t*2.5));
      c.x += (n-.5)*1.1*c.y; float w = mix(.95, .10, pow(c.y, .8)); float h = (1.-abs(c.x)/w)*1.25 - c.y*.85 + (n-.5)*1.7 + (e-.5)*1.0 + .20; h = clamp(h, 0., 1.)*smoothstep(1.,.75,q.y)*smoothstep(0.,.06,q.y)*smoothstep(1.,.8,abs(q.x-.5)*2.); gl_FragColor = vec4(fire(h*.92)*k*.85, 1.); }` }));
  blaze.frustumCulled = false; blaze.renderOrder = 3; blaze.visible = false; world.add(blaze);
  const sa = [], sb = [], PL = soft ? 5 : 16;
  for (let i = 0; i < PL; i++) { const b = hot[Math.floor(hot.length * 0.85 * (i / PL))]; sa.push(b.x + 2 * r(), 1.5 + 2 * r(), b.z - 4 - 6 * r(), 2 + b.d * 0.12 + 3 * r()); sb.push(13 + 9 * r(), 26 + 16 * r(), r() * 60, 0.5 + 0.35 * r()); }
  const smoke = new THREE.Mesh(quads(sa, sb), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...burn, burst: light.burst },
    vertexShader: `attribute vec4 at, look; uniform float s; varying vec2 q; varying float id, k; void main(){ ${stand} q = vec2(position.x+.5, position.y); id = look.z; float up = smoothstep(0., 16., s-at.w); k = look.w*up*(1.-smoothstep(0., 55., s-90.-at.w*6.));
      vec3 p = at.xyz + sd*position.x*look.x*(.35+position.y) + vec3(6.*position.y*position.y, position.y*look.y*(.3+.7*up), 0.); gl_Position = up > 0. ? projectionMatrix*modelViewMatrix*vec4(p, 1.) : vec4(2.,2.,2.,1.); }`,
    fragmentShader: `${TURB} varying vec2 q; varying float id, k; uniform float t; uniform vec3 burst; void main(){ vec2 c = vec2((q.x-.5)*2., clamp(q.y, 0., 1.)); vec2 b = vec2(c.x*(.55+c.y)*1.9, c.y*5.6-t*.16); vec2 w = vec2(tur(b*.4+id+t*.03), tur(b*.4-id-t*.02))-.5; float n = tur(b*.75+w*2.6+id), m = tur(b*2.1+w*3.2-id);
      float a = smoothstep(.27,.60, n*.72+m*.32)*smoothstep(1.,.30,abs(c.x)+(n-.5)*1.1)*smoothstep(0.,.10,c.y)*smoothstep(1.,.35,c.y)*k; vec3 col = vec3(.020,.016,.015) + vec3(1.,.36,.08)*pow(1.-c.y, 3.5)*(.10+.55*pow(m, 2.)) + vec3(.055,.030,.016)*m*m*(1.-c.y)*2. + burst*.10*m; gl_FragColor = vec4(col, a); }` }));
  smoke.frustumCulled = false; smoke.renderOrder = 2; smoke.visible = false; world.add(smoke);
  const EM = soft ? 120 : 1100, ea = new Float32Array(EM * 3), eb = new Float32Array(EM * 4);
  for (let i = 0; i < EM; i++) { const b = hot[Math.floor(hot.length * 0.7 * r())]; ea.set([b.x, b.top * 0.8, b.z + 1], i * 3); eb.set([r(), r(), r(), 1 + b.d * 0.14 + 5 * r()], i * 4); }
  const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.BufferAttribute(ea, 3)); eg.setAttribute('look', new THREE.BufferAttribute(eb, 4));
  const embers = new THREE.Points(eg, new THREE.ShaderMaterial({ ...add, uniforms: burn,
    vertexShader: `attribute vec4 look; uniform float s, t, px; varying vec3 c; void main(){ float a = fract(t*(.07+.09*look.x)+look.y); vec3 p = position + vec3(a*7.*look.z+sin(a*11.+look.z*50.)*.9, a*(9.+15.*look.x), cos(a*9.+look.y*50.)*.9); vec4 v = modelViewMatrix*vec4(p,1.); gl_Position = projectionMatrix*v;
      float k = smoothstep(0.,6.,s-look.w)*(1.-smoothstep(0.,8.,s-60.-105.*look.z))*smoothstep(0.,.08,a)*pow(1.-a,1.4)*(.5+.5*sin(t*11.+look.z*70.)); c = mix(vec3(1.,.62,.22), vec3(1.,.24,.04), a)*k*4.; gl_PointSize = k > .01 ? clamp(px*(110.+90.*look.z)/-v.z, 1.4, 9.) : 0.; }`,
    fragmentShader: 'precision highp float; varying vec3 c; void main(){ float d = max(0., 1.-length(gl_PointCoord-.5)*2.); gl_FragColor = vec4(c*d*d*1.5, 1.); }' }));
  embers.frustumCulled = false; embers.renderOrder = 4; embers.visible = false; world.add(embers);

  // ---- fireworks ----
  const SHELLS = soft ? 6 : 18, STARS = soft ? 60 : 190, TRAIL = soft ? 3 : 7, fn = SHELLS * STARS * TRAIL, fd = new Float32Array(fn * 3), fi = new Float32Array(fn * 4);
  for (let s = 0, i = 0; s < SHELLS; s++) for (let j = 0; j < STARS; j++) { const z = 1 - 2 * (j + 0.5) / STARS, a = j * 2.39996, q = Math.sqrt(1 - z * z), v = 0.86 + 0.2 * r(), x = r(); for (let k = 0; k < TRAIL; k++, i++) { fd.set([q * Math.cos(a) * v, z * v, q * Math.sin(a) * v], i * 3); fi.set([s, k / TRAIL, x, r()], i * 4); } }
  const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.BufferAttribute(fd, 3)); fg.setAttribute('look', new THREE.BufferAttribute(fi, 4));
  const shellU = { at: { value: Array.from({ length: SHELLS }, () => new THREE.Vector4(0, 0, 0, -9)) }, hue: { value: Array.from({ length: SHELLS }, () => new THREE.Vector4(1, 1, 1, 0)) }, form: { value: Array.from({ length: SHELLS }, () => new THREE.Vector4(9, 1, 0, 0)) } };
  const fw = new THREE.Points(fg, new THREE.ShaderMaterial({ ...add, uniforms: { ...shellU, px: light.px },
    vertexShader: `attribute vec4 look; uniform vec4 at[${SHELLS}], hue[${SHELLS}], form[${SHELLS}]; uniform float px; varying vec3 c; void main(){ int i = int(look.x+.5); vec4 A = at[i], H = hue[i], F = form[i];   // form: size, life, willow, sparkle
      float age = A.w; vec3 p; float b = 0.;
      if (age < 0.) { float up = 1.+age/1.5 - look.y*.16; p = vec3(A.x+sin(up*9.+A.z)*.25, A.y*(1.-pow(1.-clamp(up,0.,1.),1.7)), A.z); b = look.z < .03 && up > 0. ? (1.-look.y)*1.1 : 0.; H.rgb = vec3(1.,.75,.4); }
      else { float s = max(0., age - look.y*(.16+.5*F.z)*min(1.,age*1.6)), drag = mix(1.9, 1.25, F.z), e = (1.-exp(-drag*s))/drag; p = A.xyz + position*F.x*e*drag; p.y -= mix(.9, 2.1, F.z)*(s-e)*1.3;
        float life = clamp(age/(F.y*(.75+.35*look.z)), 0., 1.); b = (1.-look.y*.85)*pow(1.-life, 1.25)*(1.+5.*exp(-age*5.)); b *= mix(1., step(.35, fract(look.w*17.+age*9.))*1.7, F.w*smoothstep(.3,.6,life)); H.rgb = mix(H.rgb, vec3(1.,.55,.18), F.z*smoothstep(.3,1.,life)); H.rgb = mix(H.rgb, vec3(1.,.95,.85), exp(-age*3.)); }
      vec4 v = modelViewMatrix*vec4(p,1.); gl_Position = projectionMatrix*v; c = H.rgb*b*5.5; gl_PointSize = b > .004 ? clamp(px*(330.-130.*look.y)/-v.z, 1.5, 20.) : 0.; }`,
    fragmentShader: 'precision highp float; varying vec3 c; void main(){ float d = length(gl_PointCoord-.5)*2.; gl_FragColor = vec4(c*pow(max(0.,1.-d),1.7), 1.); }' }));
  fw.frustumCulled = false; fw.renderOrder = 6; fw.visible = false; world.add(fw);
  // When each one bursts: thick and fast after midnight, a little slower while the fires are out, then a cheer when they're all out.
  const WHEN = []; for (let t = 2.2; t < 640; t += t < 75 ? 0.36 : t > 176 && t < 222 ? 0.38 : t > 540 ? 0.42 : 0.62) WHEN.push(t);
  const GOLDS = [[1, 0.72, 0.26], [1, 0.80, 0.42], [1, 0.95, 0.86], [1, 0.62, 0.18], [1, 0.88, 0.60], [0.72, 0.86, 1], [1, 0.45, 0.42], [1, 0.72, 0.26]];
  // Shell k is the same on every screen.
  function shell(k, t) {
    const q = rngOf(k * 2654435 + 5), willow = q() < 0.3, x = -34 + 62 * q(), z = -34 + 22 * q();
    return { t: t + 0.3 * q(), x, y: 17 + 15 * q(), z, c: GOLDS[Math.floor(q() * GOLDS.length)], size: (willow ? 8.5 : 6.5) + 6 * q() ** 2, life: willow ? 4.6 : 2.7 + q(), willow: willow ? 1 : 0, sparkle: q() < 0.45 ? 1 : 0 };
  }

  // ---- water ----
  const mirror = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ uniforms: { ...light, mirror: { value: mirror.texture }, res: { value: new THREE.Vector2(1, 1) } },
    vertexShader: 'varying vec3 w; void main(){ w = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `${NOISE} ${LIT} varying vec3 w; uniform sampler2D mirror; uniform float skyK; uniform vec2 res; void main(){ vec3 v = w-cameraPosition; float d = length(v); v /= d; float soft_ = 1./(1.+d*.045);
      vec2 p = w.xz; float a = noise(vec3(p*vec2(.9,2.4)+vec2(t*.35,t*.5), t*.5))-.5, b = noise(vec3(p*vec2(2.6,6.)-vec2(t*.6,-t*.4), t*.8))-.5, c_ = noise(vec3(p*vec2(7.,15.), t*1.4))-.5; float n = a*.55+b*.3+c_*.2;
      float ring = ringAt(w); vec2 uv = gl_FragCoord.xy/res; vec3 c = vec3(0.); float k = (.030+.05*ring)*(.35+soft_*1.8);
      for (int i = -2; i <= 2; i++) c += texture2D(mirror, clamp(uv+vec2(n*k*.35, n*k + float(i)*.0045*(1.+soft_*2.)), .001, .999)).rgb; c *= .2;
      float fres = .16+.84*pow(1.-max(0.,-v.y), 4.); c = c*fres*.86 + vec3(.0035,.007,.011) + vec3(1.,.50,.16)*skyK*.006*(1.+2.*a) + vec3(1.,.62,.28)*ring*(.6+b);
      gl_FragColor = vec4(c, 1.); }` }));
  water.renderOrder = -5; scene.add(water);

  const face = new THREE.Quaternion(), X = V(), Y = V(), Z = V(), basis = new THREE.Matrix4();
  const extra = [];   // rockets sent from phones: { t, x, y, z, … }
  return { scene, world, light, ballAt, fire, star, left: crew.left, dome: dome.material.uniforms,
    size(w, h) { mirror.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1)); water.material.uniforms.res.value.set(w, h); },
    launch(T, x) { const s = shell(Math.floor(x * 9999), 0); extra.push({ ...s, t: T + 1.4, y: 13 + 12 * x }); if (extra.length > 6) extra.shift(); },
    after(T, camera, where) {   // T ≥ 0: seconds since midnight
      const on = T >= 0; boom.visible = on && T < 14; shards.visible = on && T < 48; blaze.visible = embers.visible = on && T < 176; smoke.visible = on && T < 240; burn.s.value = T;
      light.dark.value = on ? Math.min(0.62, T * 0.05) * Math.min(1, Math.max(0, (206 - T) / 32)) : 0;   // the power goes, and comes back building by building
      party.update(where, T, camera);
      crew.update(T, light.t.value, water.material.uniforms.res.value.y); fw.visible = on || extra.length > 0;
      face.copy(camera.quaternion); boom.quaternion.copy(face); boom.material.uniforms.s.value = T; shards.material.uniforms.s.value = T; light.shock.value = on && T < 9 ? T : -1;
      light.burst.value.set(0, 0, 0);
      const list = extra.filter(s => T - s.t < 5);
      if (on) { let k = WHEN.findLastIndex(t => t < T + 1.5); for (const end = k - 26; k >= 0 && k > end && list.length < SHELLS; k--) { const s = shell(k, WHEN[k]); if (T - s.t < s.life && T - s.t > -1.5) list.push(s); } }
      for (let i = 0; i < SHELLS; i++) { const s = list[i]; if (!s) { shellU.at.value[i].set(0, -99, 0, 99); continue; } const age = T - s.t;
        shellU.at.value[i].set(s.x, s.y, s.z, age); shellU.hue.value[i].set(...s.c, 0); shellU.form.value[i].set(s.size, s.life, s.willow, s.sparkle);
        if (age > 0) { const b = 0.15 * Math.exp(-age * 2.6); light.burst.value.add(X.set(...s.c).multiplyScalar(b)); } }
    },
    draw(renderer, camera, target) {
      water.visible = false; world.scale.y = -1; crew.mirrored(true); party.mirrored(true); world.updateMatrixWorld(true);
      renderer.setRenderTarget(mirror); renderer.clear(); renderer.render(scene, camera);
      water.visible = true; world.scale.y = 1; crew.mirrored(false); party.mirrored(false); world.updateMatrixWorld(true);
      renderer.setRenderTarget(target); renderer.clear(); renderer.render(scene, camera);
    } };
}
