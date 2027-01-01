// The partiers. Every scene on the ground has some: on a pier in front of the camera, along the waterfront, on three rooftops and
// on a party boat. They drink, point at the thing in the sky, count down with their arms up, duck, kiss, and cheer to the end.
import * as THREE from 'three';
import { NOISE } from './glsl.js';
import { rngOf } from './fire.js';
import { model, box, rod, blob, detail } from './shapes.js';

const V = (...a) => new THREE.Vector3(...a);
const clamp = x => Math.min(1, Math.max(0, x)), ease = x => { x = clamp(x); return x * x * (3 - 2 * x); }, between = (T, a, b) => ease((T - a) / (b - a)), lerp = (a, b, k) => a + (b - a) * k;

// ---- a person, one unit tall, facing -z, arms hanging ----
// Each corner keeps three numbers: the joint it turns with (0 body, 1 and 2 the left arm, 3 and 4 the right), what it belongs to
// (0 everyone, or a thing only some people have), and whose color it takes (0 its own, 1 clothes, 2 skin, 3 hair).
const FLUTE = 1, SPARKLER = 2, CONE = 3, TOPHAT = 4, LONG = 5, BUN = 6;
const HAND = [0.165, 0.445, -0.03], TIP = [0.165, 0.20, -0.05];
function person(dress, round) {
  detail.round = round;
  const m = model(), BLACK = [0.02, 0.02, 0.024], GOLD = [0.95, 0.62, 0.20], GLASS = [0.75, 0.72, 0.62], own = [1, 1, 1];
  const put = (g, color, glow, joint, item, kind) => m.add(g, color, glow, joint, item, kind);
  if (dress) {
    put(rod([0, 0.20, 0.01], [0, 0.53, 0], 0.165, 0.088), own, 0, 0, 0, 1); put(rod([0, 0.52, 0], [0, 0.76, -0.01], 0.088, 0.108), own, 0, 0, 0, 1); put(blob(0.10, 0, 0.765, -0.015, 1.35, 0.5, 0.8), own, 0, 0, 0, 2);
    for (const x of [-0.055, 0.055]) { put(rod([x, 0.03, 0.01], [x, 0.22, 0], 0.028, 0.04), own, 0, 0, 0, 2); put(box(0.055, 0.03, 0.13, x, 0.02, -0.01), BLACK, 0, 0, 0, 0); }
  } else {
    for (const x of [-0.07, 0.07]) { put(rod([x * 1.15, 0.03, 0], [x * 0.9, 0.47, 0], 0.048, 0.068), own, 0, 0, 0, 1); put(box(0.07, 0.04, 0.16, x * 1.15, 0.02, -0.03), BLACK, 0, 0, 0, 0); }
    put(rod([0, 0.40, 0.01], [0, 0.62, 0], 0.138, 0.120), own, 0, 0, 0, 1); put(rod([0, 0.62, 0], [0, 0.79, -0.01], 0.120, 0.128), own, 0, 0, 0, 1); put(blob(0.125, 0, 0.785, -0.01, 1.35, 0.52, 0.85), own, 0, 0, 0, 1);
    put(rod([0, 0.825, -0.01], [0, 0.85, -0.015], 0.055), [0.75, 0.72, 0.68], 0, 0, 0, 0);
  }
  put(rod([0, 0.79, -0.01], [0, 0.87, -0.02], 0.036), own, 0, 0, 0, 2); put(blob(0.075, 0, 0.90, -0.025, 0.92, 1.1, 1), own, 0, 0, 0, 2); put(blob(0.083, 0, 0.918, -0.010, 0.95, 1.02, 0.98), own, 0, 0, 0, 3);
  if (dress) { put(blob(0.078, 0, 0.84, 0.030, 1.05, 1.5, 0.62), own, 0, 0, LONG, 3); put(blob(0.040, 0, 0.965, 0.058), own, 0, 0, BUN, 3); }
  for (const s of [-1, 1]) {
    const j = s < 0 ? 1 : 3, k = dress ? 2 : 1, r = dress ? 0.030 : 0.043;
    put(rod([s * 0.155, 0.785, -0.01], [s * 0.165, 0.615, -0.01], r * 1.1, r), own, 0, j, 0, k); put(rod([s * 0.165, 0.625, -0.01], [s * 0.165, 0.465, -0.03], r, r * 0.8), own, 0, j + 1, 0, k); put(blob(0.034, s * HAND[0], HAND[1], HAND[2]), own, 0, j + 1, 0, 2);
  }
  // in the right hand
  const up = (k, side = 0) => [HAND[0] + side, HAND[1] - 0.46 * k, HAND[2] - 0.02 - 0.89 * k];
  put(rod(up(-0.02), up(0.07), 0.007), GLASS, 0.5, 4, FLUTE, 0); put(rod(up(0.07), up(0.20), 0.014, 0.024), GOLD, 1.3, 4, FLUTE, 0);
  put(rod(HAND, TIP, 0.006), GLASS, 0.3, 4, SPARKLER, 0);
  put(new THREE.ConeGeometry(0.062, 0.19, Math.max(5, Math.round(12 * round))).translate(0, 1.075, -0.01), GOLD, 0.25, 0, CONE, 0); put(blob(0.022, 0, 1.175, -0.01), [1, 0.95, 0.85], 0.6, 0, CONE, 0);
  put(rod([0, 0.975, -0.015], [0, 1.115, -0.015], 0.070, 0.076), BLACK, 0, 0, TOPHAT, 0); put(rod([0, 0.968, -0.015], [0, 0.980, -0.015], 0.118), BLACK, 0, 0, TOPHAT, 0); put(rod([0, 0.982, -0.015], [0, 1.006, -0.015], 0.073), GOLD, 0.3, 0, TOPHAT, 0);
  detail.round = 1;
  return m;
}

// How a person stands at any moment. Everything that belongs to a person, the sparks on a sparkler too, goes through this.
const POSE = /* glsl */`attribute vec4 spot, who; attribute vec3 mate;   // spot: x, y, z, facing. who: size, number 0 to 1, in the right hand, keenness 0 to 1. mate: which way a partner is, and how far to lean
  uniform float t, cheer, point, flinch, kiss, hop, count;
  mat3 rx(float a){ float c = cos(a), s = sin(a); return mat3(1.,0.,0., 0.,c,s, 0.,-s,c); } mat3 ry(float a){ float c = cos(a), s = sin(a); return mat3(c,0.,-s, 0.,1.,0., s,0.,c); } mat3 rz(float a){ float c = cos(a), s = sin(a); return mat3(c,s,0., -s,c,0., 0.,0.,1.); }
  vec3 pose(vec3 p, float joint, out mat3 turn){
    float n = who.y*6.2832, love = mate.y > 0. ? kiss : 0., turns = .5+.5*sin(t*(.35+.3*who.y)+n*3.);
    float up = smoothstep(who.w*.75, who.w*.75+.25, cheer)*mix(smoothstep(.15, .55, turns+cheer*.35), 1., count)*(1.-love)*(1.-flinch);
    float there = step(1.-point, fract(who.y*7.3))*(1.-up)*(1.-love)*(1.-flinch);
    turn = mat3(1.);
    if (joint > .5) {
      float s = joint < 2.5 ? -1. : 1., right = step(2.5, joint), wave = sin(t*(5.+2.*who.y)+n+s), glass = right*step(.5, who.z)*step(who.z, 1.5), spark = right*step(1.5, who.z);
      float a = .12+.06*sin(t*1.1+n+s), bend = .30, out_ = .10;                                                            // hanging
      a = mix(a, .50+.06*sin(t*.9+n), glass); bend = mix(bend, 1.52+.25*pow(max(0., sin(t*.5+n)), 12.), glass);            // holding a glass, and now and then a sip
      a = mix(a, 1.25+.2*wave, spark); bend = mix(bend, .8, spark);
      a = mix(a, 2.02, there*right); bend = mix(bend, .04, there*right);                                                   // pointing at the sky
      float both = mix(1., step(.35, fract(who.y*13.7)), 1.-right), k = up*both;
      a = mix(a, mix(2.65+.22*wave, 2.05+.1*wave, glass), k); bend = mix(bend, mix(.28+.25*wave, .18, glass), k); out_ = mix(out_, .36+.08*wave, k);
      a = mix(a, 1.75, flinch); bend = mix(bend, 1.1, flinch); a = mix(a, 1.15, love); bend = mix(bend, .75, love); out_ = mix(out_, -.15, love);
      vec3 S = vec3(s*.155, .785, -.01), E = vec3(s*.165, .620, -.01);
      if (joint < 1.5 || (joint > 2.5 && joint < 3.5)) { turn = rz(s*out_*cos(a))*rx(a); p = S + turn*(p-S); }
      else { mat3 U = rz(s*out_*cos(a))*rx(a); turn = U*rx(bend); p = S + U*(E-S) + turn*(p-E); }
    }
    mat3 body = ry(mix(spot.w + .12*sin(t*.4+n), mate.x, love))*rz(.030*sin(t*(1.2+cheer)+n)*(1.-love))*rx(.20*flinch - .10*love + .05*up);
    p = body*p; turn = body*turn; p *= who.x;
    float jump = mix(max(0., sin(t*(5.5+1.5*who.y)+n)), abs(sin(3.14159*hop)), count);
    p.y += who.x*(.16*jump*up*step(.25, fract(who.y*5.1)) - .07*flinch);
    return p + spot.xyz + vec3(sin(mate.x), 0., cos(mate.x))*-mate.y*love;
  }`;

export function makeParty({ light, LIT, quay, roofs, soft }) {
  const group = new THREE.Group(), r = rngOf(365), mood = Object.fromEntries(['cheer', 'point', 'flinch', 'kiss', 'hop', 'count', 'come', 'fall'].map(k => [k, { value: 0 }]));
  const uniforms = { ...light, ...mood };
  const folk = new THREE.ShaderMaterial({ uniforms,
    vertexShader: `${POSE} attribute vec4 paint, cloth; attribute vec3 part, looks; uniform float come; varying vec3 w, n, v, c, o; varying float glow, shine;
      void main(){ bool on = (part.y < .5 || abs(part.y-who.z) < .5 || abs(part.y-looks.z) < .5 || (part.y > 4.5 && abs(part.y-5.-step(.6, fract(who.y*17.))) < .5)) && (spot.z > -4. || fract(who.y*3.7) <= come);
        mat3 turn; vec3 p = pose(position, part.x, turn); o = position; n = normalize(mat3(modelMatrix)*(turn*normal)); vec4 q = modelMatrix*vec4(p, 1.); w = q.xyz; v = cameraPosition-w;
        vec3 skin = mix(vec3(.58,.36,.24), vec3(.12,.060,.035), looks.x), hair = mix(vec3(.018,.012,.010), mix(vec3(.30,.18,.07), vec3(.34,.32,.30), step(.85, looks.y)), smoothstep(.45, .75, looks.y));
        c = part.z < .5 ? paint.rgb : part.z < 1.5 ? cloth.rgb : part.z < 2.5 ? skin : hair; glow = paint.a; shine = abs(part.z-1.) < .5 ? cloth.a : 0.; gl_Position = on ? projectionMatrix*viewMatrix*q : vec4(2.,2.,2.,1.); }`,
    fragmentShader: `${NOISE} ${LIT} varying vec3 w, n, v, c, o; varying float glow, shine; void main(){ vec3 N = normalize(n); float rim = pow(1.-max(0., dot(N, normalize(v))), 2.2);
      vec3 a = c*(vec3(.11,.10,.115)*(1.+.5*N.y) + vec3(.62,.44,.25)*(max(0., dot(N, vec3(.34,.56,.75)))*.62 + max(0., dot(N, vec3(0.,-.25,-.97)))*.5) + lit(w, N)*1.7) + c*glow;
      vec3 g = floor(o*58.); float h = h13(g); a += shine*c*pow(.5+.5*sin(t*(1.5+4.*h)+h*90.), 18.)*step(.35, h)*6.; gl_FragColor = vec4(a + rim*(vec3(1.,.55,.24)*(.035+.10*min(fireK, 3.)) + burst*.55), 1.); }` });
  const sparkler = new THREE.ShaderMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, uniforms,
    vertexShader: `${POSE} uniform float come; varying vec2 q; varying float id; void main(){ q = position.xy; id = who.y*50.; mat3 turn; vec4 p = modelViewMatrix*vec4(pose(vec3(${TIP.join(',')}), 4., turn), 1.); p.xy += q*who.x*.44; gl_Position = spot.z > -4. || fract(who.y*3.7) <= come ? projectionMatrix*p : vec4(2.,2.,2.,1.); }`,
    fragmentShader: `${NOISE} uniform float t; varying vec2 q; varying float id; void main(){ float d = length(q), a = atan(q.y, q.x)/6.2832+.5, s = exp(-d*9.)*.5+exp(-d*34.)*3.;
      for (int i = 0; i < 3; i++) { float k = float(i), many = 9.+7.*k, tick = floor(t*(15.+6.*k)+id), x = a*many+h11(tick)*many, far = .25+.72*h12(vec2(mod(floor(x), many)+k*40., tick)); s += exp(-abs(fract(x)-.5)*d/many*6.2832*95.)*smoothstep(far, far*.3, d)*1.5; }
      gl_FragColor = vec4(mix(vec3(1.,.66,.26), vec3(1.,.95,.82), exp(-d*5.))*s*1.9*smoothstep(1.,.8,d), 1.); }` });

  // ---- who's there ----
  const SUITS = [[0.022, 0.022, 0.026], [0.022, 0.022, 0.026], [0.06, 0.058, 0.062], [0.50, 0.46, 0.39], [0.030, 0.034, 0.055]], GOWNS = [[0.62, 0.38, 0.11, 1], [0.62, 0.38, 0.11, 1], [0.55, 0.54, 0.53, 0.8], [0.035, 0.033, 0.036, 0.9], [0.66, 0.60, 0.50, 0.1], [0.50, 0.34, 0.22, 0.7]];
  // spots: [[x, y, z, size], …]. Neighbors sometimes make a couple.
  function crowd(spots, round, { sparklers = 0.22 } = {}) {
    const all = { 0: [], 1: [] }, lit = [], me = [];
    spots.forEach(([x, y, z, size], i) => me.push({ x, y, z, size: size * (0.90 + 0.18 * r()), yaw: (r() - 0.5) * 0.9, id: r(), dress: i % 2 ? 1 : 0, hand: r() < sparklers ? SPARKLER : r() < 0.55 ? FLUTE : 0, keen: r(), mate: [0, 0, 0], hat: r() < 0.28 ? CONE : r() < 0.14 ? TOPHAT : 0 }));
    for (let i = 0; i + 1 < me.length; i += 2) { const a = me[i], b = me[i + 1], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz); if (d < 0.75 && r() < 0.55) { const gap = (d - 0.17) / 2; a.mate = [Math.atan2(-dx, -dz), gap, 0]; b.mate = [Math.atan2(dx, dz), gap, 0]; } }
    for (const p of me) { all[p.dress].push(p); if (p.hand === SPARKLER) lit.push(p); }
    const fill = (g, list) => {
      const give = (name, size, get) => g.setAttribute(name, new THREE.InstancedBufferAttribute(Float32Array.from(list.flatMap(get)), size));
      give('spot', 4, p => [p.x, p.y, p.z, p.yaw]); give('who', 4, p => [p.size, p.id, p.hand, p.keen]); give('mate', 3, p => p.mate); g.instanceCount = list.length; return g;
    };
    const out = [];
    for (const dress of [0, 1]) {
      const list = all[dress]; if (!list.length) continue;
      const g = fill(person(dress, round).done(new THREE.InstancedBufferGeometry()), list), cloth = [], looks = [];
      for (const p of list) { const c = (dress ? GOWNS : SUITS)[Math.floor(r() * (dress ? GOWNS : SUITS).length)]; cloth.push(c[0], c[1], c[2], c[3] ?? 0); looks.push(r() ** 1.3, r(), p.hat); }
      g.setAttribute('cloth', new THREE.InstancedBufferAttribute(new Float32Array(cloth), 4)); g.setAttribute('looks', new THREE.InstancedBufferAttribute(new Float32Array(looks), 3)); out.push(new THREE.Mesh(g, folk));
    }
    if (lit.length) { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); const m = new THREE.Mesh(fill(g, lit), sparkler); m.renderOrder = 7; out.push(m); }
    for (const m of out) m.frustumCulled = false;
    return out;
  }

  // ---- where they stand ----
  const solid = new THREE.ShaderMaterial({ uniforms: light,
    vertexShader: 'attribute vec4 paint; varying vec3 w, n; varying vec4 k; void main(){ k = paint; n = normalize(mat3(modelMatrix)*normal); vec4 p = modelMatrix*vec4(position,1.); w = p.xyz; gl_Position = projectionMatrix*viewMatrix*p; }',
    fragmentShader: `${NOISE} ${LIT} varying vec3 w, n; varying vec4 k; void main(){ vec3 N = normalize(n); vec3 a = k.rgb*(1.-.35*step(.5, N.y)*step(.90, fract(w.x*3.)))*(.85+.3*noise(w*6.)); gl_FragColor = vec4(a*(vec3(.13,.11,.10) + vec3(.55,.38,.20)*max(0., dot(N, vec3(.3,.8,.5)))*.55 + lit(w, N)*1.5) + k.rgb*k.a, 1.); }` });
  const bulbs = pts => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); const m = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, uniforms: light,
    vertexShader: 'uniform float px, t; varying vec3 c; void main(){ vec4 p = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*p; c = vec3(1.,.64,.27)*(1.1+.25*sin(t*1.7+position.x*9.)); gl_PointSize = clamp(px*190./-p.z, 2., 46.); }',
    fragmentShader: 'precision highp float; varying vec3 c; void main(){ float d = length(gl_PointCoord-.5)*2.; gl_FragColor = vec4(c*(exp(-d*d*30.)*1.5 + exp(-d*5.)*.22*smoothstep(1.,.6,d)), 1.); }' })); m.frustumCulled = false; m.renderOrder = 6; return m; };
  const stages = {}, WOOD = [0.14, 0.095, 0.06], IRON = [0.05, 0.048, 0.05];
  const stage = (name, ...things) => { const g = new THREE.Group(); g.add(...things); g.visible = false; group.add(g); stages[name] = g; return g; };
  // A pier with a railing and a string of lights, and people in loose groups along it. x0 to x1, its middle at z, its deck at y.
  function pier(name, x0, x1, z, y, { rows = 3, gap = 0.62, round = 0.5 } = {}) {
    const m = model(), deep = 0.72 * rows + 0.5, front = z - deep / 2, L = x1 - x0, spots = [], lights = [];
    m.add(box(L, 0.10, deep, (x0 + x1) / 2, y - 0.05, z), WOOD).add(box(L, 0.16, 0.06, (x0 + x1) / 2, y - 0.10, z + deep / 2), IRON);
    for (let x = x0 + 0.3; x < x1; x += 2.3) for (const s of [-1, 1]) m.add(rod([x, -0.1, z + s * deep * 0.38], [x, y - 0.05, z + s * deep * 0.38], 0.08, 0.08, 7), WOOD);
    for (let x = x0; x <= x1; x += 0.62) m.add(box(0.03, 0.31, 0.03, x, y + 0.155, front + 0.06), IRON);
    for (const h of [0.12, 0.31]) m.add(box(L, 0.025, 0.03, (x0 + x1) / 2, y + h, front + 0.06), IRON);
    for (let x = x0; x <= x1; x += 0.31) lights.push(x, y + 0.36 - 0.05 * Math.sin((x - x0) / 1.24 * Math.PI) ** 2, front + 0.06);
    for (let i = 0; i < rows; i++) for (let x = x0 + 0.5 + 0.3 * r(); x < x1 - 0.5; x += gap * (0.72 + 0.5 * r())) { if (Math.sin(x * 1.15 + i * 2 + y * 9) > 0.62) { x += 0.4; continue; } spots.push([x, y, front + 0.42 + i * 0.72 + 0.3 * r(), 0.62]); }
    const deck = new THREE.Mesh(m.done(), solid); deck.frustumCulled = false;
    return stage(name, deck, bulbs(lights), ...crowd(spots, soft ? 0.35 : round));
  }
  pier('calm', 0.5, 13.5, 35.4, 0.62, { rows: 2, gap: 0.95 });
  pier('closer', -41, -23, 13.8, 1.62);
  pier('bridge', 18.6, 31, 28, 0.62);
  pier('main', -13, 14.4, 35.4, 1.9);

  // in town: along the waterfront, and on the roofs of three towers that didn't catch fire
  const street = [], n = soft ? 30 : 110;
  for (let i = 0; i < n; i++) { const x = -44 + 50 * (i + 0.7 * r()) / n, q = quay(x); street.push([x, q.y, q.z + 0.78 - 0.4 * r(), 0.42]); }
  const high = [], party = [];
  for (const { x, z, w, d, top, turn } of roofs) {
    const at = (u, v) => [x + u * Math.cos(turn) + v * Math.sin(turn), z - u * Math.sin(turn) + v * Math.cos(turn)], many = Math.round(w / 0.24);
    for (let i = 0; i < many * 2; i++) { const [a, b] = at(((i % many + 0.5 * r()) / (many - 0.5) - 0.5) * (w - 0.24), d / 2 - 0.14 - Math.floor(i / many) * 0.36); high.push([a, top, b, 0.46]); }
    for (let i = 0; i <= 8; i++) { const [a, b] = at((i / 8 - 0.5) * w, d / 2); party.push(a, top + 0.06, b); }
  }
  const roofLights = bulbs(party); stage('town', ...crowd([...street, ...high], 0.34, { sparklers: 0.3 }), roofLights);

  // the party boat
  const bm = model(), IVORY = [0.60, 0.57, 0.51], GOLD = [0.60, 0.40, 0.14], L = 5.6, aboard = [], rope = [];
  const hull = (y0, y1, beam, color) => { const g = new THREE.BoxGeometry(L, y1 - y0, beam * 2, 24, 1, 1).translate(0, (y0 + y1) / 2, 0), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), bow = clamp((-x - 0.9) / 1.9); p.setXYZ(i, x - 0.4 * bow * y, y, p.getZ(i) * (1 - 0.96 * bow ** 2.2) * (0.84 + 0.3 * y)); } const f = g.toNonIndexed(); f.computeVertexNormals(); bm.add(f, color); };
  hull(-0.05, 0.42, 0.85, IVORY); hull(0.42, 0.48, 0.865, GOLD); hull(0.48, 0.54, 0.85, IVORY);
  for (const x of [-1.5, -0.2, 1.1, 2.4]) for (const s of [-1, 1]) bm.add(rod([x, 0.54, s * 0.76], [x, 1.50, s * 0.76], 0.018, 0.018, 6), GOLD);
  for (const s of [-1, 1]) { bm.add(box(4.2, 0.02, 0.02, 0.5, 0.80, s * 0.80), GOLD); for (let x = -1.5; x <= 2.41; x += 0.16) rope.push(x, 1.50 - 0.16 * Math.sin((x + 1.5) / 1.3 * Math.PI) ** 2, s * 0.76); }
  for (let i = 0; i < 16; i++) aboard.push([-1.5 + (i >> 1) * 0.50 + 0.12 * r() + (i % 2) * 0.16, 0.54, i % 2 ? -0.38 + 0.1 * r() : 0.30 + 0.1 * r(), 0.58]);
  const deckM = new THREE.Mesh(bm.done(), solid); deckM.frustumCulled = false;
  const boat = stage('boat', deckM, bulbs(rope), ...crowd(aboard, 0.5));

  // confetti, gold and white, over the pier
  const CF = soft ? 80 : 620, cg = new THREE.InstancedBufferGeometry(), cs = Float32Array.from({ length: CF * 4 }, () => r()); cg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -0.6, 0, 1, -0.6, 0, 1, 0.6, 0, -1, 0.6, 0], 3)); cg.setIndex([0, 1, 2, 0, 2, 3]); cg.setAttribute('s', new THREE.InstancedBufferAttribute(cs, 4)); cg.instanceCount = CF;
  const confetti = new THREE.Mesh(cg, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms,
    vertexShader: `attribute vec4 s; uniform float t, fall; varying vec3 c; void main(){ float a = fract(t*(.085+.05*s.w)+s.x), spin = t*(3.+5.*s.y)+s.z*40.; vec3 p = vec3(-12.+25.*s.y+sin(t*.9+s.x*50.)*.35, mix(5.4, 1.9, a), 33.4+5.2*s.z+cos(t*.8+s.w*50.)*.3);
      float x = cos(spin), y = sin(spin); vec3 e = vec3(position.x*cos(s.w*9.)-position.y*x*sin(s.w*9.), position.x*sin(s.w*9.)+position.y*x*cos(s.w*9.), position.y*y); vec4 v = modelViewMatrix*vec4(p+e*.030, 1.); c = mix(vec3(1.,.66,.22), vec3(1.,.95,.86), step(.62, s.w))*(.16+.75*abs(y)); gl_Position = s.z <= fall && -v.z > 1.2 ? projectionMatrix*v : vec4(2.,2.,2.,1.); }`,
    fragmentShader: `${NOISE} uniform vec3 burst; varying vec3 c; void main(){ gl_FragColor = vec4(c*(vec3(.75)+burst*.8), 1.); }` }));
  confetti.frustumCulled = false; group.add(confetti);

  return { group,
    // where: the scene's name, or 'main' from 11:58 on
    update(where, T, camera) {
      for (const name of ['calm', 'closer', 'bridge', 'main']) stages[name].visible = name === where && (name !== 'main' || camera.position.z > 33);   // not once we've flown over it
      const late = where === 'main', after = T >= 0;
      stages.town.visible = after ? T > 34 : !late; mood.come.value = after ? 1.001 * clamp((T - 34) / 36) : 1;   // back on the streets once the crews are there
      boat.visible = where !== 'bridge' && (T < 0 || T > 30);
      const k = between(T, 30, 64); boat.position.set(after ? lerp(40, -11.8, k) : where === 'closer' ? -26 - 0.02 * (T + 450) : -24, 0.03 * Math.sin(T * 1.2), after ? 4.3 : 4.6); boat.rotation.set(0.02 * Math.sin(T * 1.05), 0, 0.012 * Math.sin(T * 0.8));
      mood.cheer.value = where === 'calm' ? 0.16 : where === 'closer' ? 0.45 : where === 'bridge' ? 0.30 : T < -46 ? 0.34 : T < 0 ? 0.40 + 0.35 * between(T, -40, -14) + 0.25 * between(T, -13, -10) : T < 2 ? 1 : 0.86 + 0.14 * Math.sin(T * 0.21);
      mood.point.value = where === 'calm' ? 0.5 * between(T, -842, -828) : where === 'bridge' ? 0.65 : late && T < 0 ? 0.55 * (1 - between(T, -24, -12)) : 0;
      mood.count.value = after ? 0 : between(T, -11, -10); mood.hop.value = T;
      mood.flinch.value = after ? 1 - between(T, 1.6, 3.2) : 0; mood.kiss.value = between(T, 3.4, 5) * (1 - between(T, 12, 14));
      mood.fall.value = after ? between(T, 2, 5) * (1 - between(T, 40, 52)) + between(T, 176, 184) : 0; confetti.visible = stages.main.visible && mood.fall.value > 0;
    },
    mirrored(on) { group.visible = !on; } };
}
