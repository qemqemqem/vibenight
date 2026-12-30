// The light show behind (and in front of) the New Year's Eve games: a night city, a mirror ball that throws spots and
// rays, lasers, searchlights, fireworks and glitter. README.md has the whole API.
//
//   const g = await gala({ scene: 'city' });
//   g.to({ dim: 0.7, lasers: 0 }, 1);            // ease any of the DEFAULTS
//   g.ball.set({ x: 84, y: 20, r: 8 });          // u, from the window's top left
//   g.glitter(g.at(button), { count: 300 });
//
// Without WebGPU (GitHub's test machine, an old browser) every call still works and nothing is drawn: g.ok is false,
// and the page shows its own black background.
import { BACK, FRONT, SIM, SPARKS, POST } from './shaders.js';

export const DEFAULTS = {
  stars: 1, city: 1, horizon: 46, water: 1, haze: 0.8,      // the night. horizon: how far down the rooftops' feet are, in u
  wall: 0,                                                  // 1: indoors, a black wall with gold leaf that shows where light falls
  spots: 1, rays: 1, wash: 0,                               // the ball's spots, its rays, and faint spots over the page itself
  searchlights: 0, lasers: 0, vault: 0,                     // vault 1: lasers from wall to wall, not fans from the corners
  dust: 14,                                                 // gold motes let loose each second
  dim: 0, flash: 0, exposure: 1, bloom: 1, gold: 0.5,       // dim 1: quiet enough to read over. gold 0: a silver ball
  spin: 0.35, tiles: 22,
};
export const SCENES = {
  city: {},
  rooftop: { horizon: 52, water: 0, searchlights: 0.8 },
  ballroom: { wall: 1, city: 0, stars: 0, water: 0 },
  club: { wall: 1, city: 0, stars: 0, water: 0, lasers: 1, rays: 1.3 },
  vault: { wall: 0.8, city: 0, stars: 0, water: 0, lasers: 0.7, vault: 1, spots: 0.3, rays: 0.3 },
  sky: { city: 0, water: 0 },
};
export const COLORS = { gold: [1, 0.66, 0.22], pale: [1, 0.86, 0.62], white: [0.93, 0.96, 1], rose: [1, 0.42, 0.36], ice: [0.5, 0.75, 1] };

const N = 12288, LEVELS = 6, HDR = 'rgba16float', EVENTS = 24;
const ease = k => k * k * (3 - 2 * k);
const color = c => (typeof c === 'string' ? COLORS[c] : c) ?? COLORS.gold;
function seeded(a) { return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** u: how many CSS pixels 1u is. */
export const uPx = () => Math.min(innerWidth / 100, innerHeight / 56.25);

export async function gala({ scene = 'city', seed = 2027, scale = 1, gpu = true, maxPixels = 2.1e6 } = {}) {
  const rnd = seeded(seed), P = { ...DEFAULTS, ...(typeof scene === 'string' ? SCENES[scene] : scene) }, moves = new Map();
  const ballAt = { x: 80, y: 18, r: 0, light: 1, cord: -2 }, ballMoves = new Map();
  let events = [], head = 0, glows = [], rockets = [], timers = [], t = 0, spin = 0, dustDue = 0, scaleNow = scale, stopped = false, frame = 0;

  const add = e => { if (events.length < EVENTS) { events.push(e); } };
  const emit = (kind, at, count, { vx = 0, vy = 0, speed = 10, life = 1.5, size = 0.2, layer = 1, c = 'gold', bright = 1 }) => {
    count = Math.min(Math.round(count), N / 3); if (count < 1) return;
    add({ x: at.x, y: at.y, vx, vy, color: [...color(c), bright], speed, life, size, layer, start: head, count, kind, seed: Math.floor(rnd() * 1000) });
    head = (head + count) % N;
  };
  const glow = (at, power, c = 'gold', reach = 11, fade = 1.1) => { glows.push({ ...at, power, c: color(c), reach, fade }); if (glows.length > 6) glows.shift(); };
  const later = (s, fn) => timers.push({ at: t + s, fn });

  const g = {
    ok: false, fps: 60, params: P, uPx,
    /** Ease any of the DEFAULTS to new values over some seconds. */
    to(values, seconds = 0.8) { for (const [k, v] of Object.entries(values)) { if (!(k in DEFAULTS)) throw new Error(`gala: no setting called ${k}`); moves.set(k, { from: P[k], to: v, at: t, for: Math.max(seconds, 1e-3) }); } },
    set(values) { for (const [k, v] of Object.entries(values)) { if (!(k in DEFAULTS)) throw new Error(`gala: no setting called ${k}`); moves.delete(k); P[k] = v; } },
    scene(name, seconds = 1.5) { if (!SCENES[name]) throw new Error(`gala: no scene called ${name}`); g.to({ ...DEFAULTS, ...SCENES[name] }, seconds); },
    /** The mirror ball: { x, y, r } in u, light 0..1.5, cord: how far up its cord goes. r 0 is no ball. */
    ball: {
      set(v) { for (const k in v) { ballMoves.delete(k); ballAt[k] = v[k]; } },
      to(v, seconds = 0.8) { for (const k in v) ballMoves.set(k, { from: ballAt[k], to: v[k], at: t, for: Math.max(seconds, 1e-3) }); return new Promise(r => later(seconds, r)); },
      at: ballAt,
    },
    /** The middle of an element (or a point in it, 0..1), in u. */
    at(el, fx = 0.5, fy = 0.5) { const r = el.getBoundingClientRect(), u = uPx(); return { x: (r.left + r.width * fx) / u, y: (r.top + r.height * fy) / u, w: r.width / u, h: r.height / u }; },
    flash(power = 1) { P.flash = Math.max(P.flash, power); moves.set('flash', { from: P.flash, to: 0, at: t, for: 0.7 }); },
    /** A shell bursting. kind: 'shell', 'willow' (long gold trails) or 'ring'. front: over the page. */
    firework(at, { c = 'gold', power = 1, kind = 'shell', front = false } = {}) {
      const layer = front ? 1 : 0;
      if (kind === 'willow') emit(6, at, 340 * power, { speed: 17 * Math.sqrt(power), life: 3, size: 0.12, layer, c, bright: 0.9 });
      else emit(0, at, 420 * power, { speed: 25 * Math.sqrt(power), life: 1.9, size: 0.13, layer, c });
      emit(0, at, 70 * power, { speed: 9, life: 1.2, size: 0.13, layer, c: 'white' });
      glow(at, 1.1 * power, c);
    },
    /** A rocket that climbs from the rooftops and bursts at a place. Resolves at the bang. */
    rocket(to, { from = { x: to.x + (rnd() - 0.5) * 12, y: P.horizon }, seconds = 1.1, ...burst } = {}) { return new Promise(done => rockets.push({ from, to, at: t, for: seconds, done: () => { g.firework(to, burst); done(); } })); },
    /** Glitter thrown from a place. up: how hard it's thrown upward. */
    glitter(at, { count = 220, spread = 13, up = 14, c = 'gold', life = 2.6, size = 0.27, front = true } = {}) {
      emit(2, at, count * 0.75, { vy: -up, speed: spread, life, size, layer: front ? 1 : 0, c }); emit(2, at, count * 0.25, { vy: -up, speed: spread, life, size, layer: front ? 1 : 0, c: 'white' });
    },
    confetti(at, { count = 160, spread = 20, up = 22, colors = ['gold', 'white', [0.05, 0.05, 0.06]], life = 4, front = true } = {}) { for (const c of colors) emit(3, at, count / colors.length, { vy: -up, speed: spread, life, size: 0.46, layer: front ? 1 : 0, c }); },
    bubbles(at, { count = 60, spread = 6, life = 3.2, front = true } = {}) { emit(5, at, count, { speed: spread, life, size: 0.28, layer: front ? 1 : 0, c: 'pale', bright: 0.7 }); },
    sparks(at, { count = 60, speed = 14, c = 'pale', front = true } = {}) { emit(0, at, count, { speed, life: 0.8, size: 0.11, layer: front ? 1 : 0, c }); },
    glow,
    /** Rockets for a while: per second, across the top of the sky. */
    show(seconds = 6, perSecond = 1.6, { top = 7, bottom = 24, left = 8, right = 92, colors = ['gold', 'pale', 'white'] } = {}) {
      for (let s = 0; s < seconds; s += 1 / perSecond * (0.6 + 0.8 * rnd())) {
        const kind = rnd() < 0.35 ? 'willow' : 'shell', c = colors[Math.floor(rnd() * colors.length)], to = { x: left + rnd() * (right - left), y: top + rnd() * (bottom - top) }, power = 0.7 + rnd() * 0.7;
        later(s, () => g.rocket(to, { kind, c, power }));
      }
    },
    stop() { stopped = true; back.remove(); front.remove(); device?.destroy(); },
  };

  const canvas = (id, z) => { const c = document.createElement('canvas'); c.id = id; c.style.cssText = `position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:${z}`; return c; };
  const back = canvas('gala-back', -1), front = canvas('gala-front', 40);
  let device = null, draw = () => {};

  if (gpu && navigator.gpu) {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (adapter) {
      device = await adapter.requestDevice({ requiredFeatures: adapter.features.has('timestamp-query') ? ['timestamp-query'] : [] });
      device.addEventListener('uncapturederror', e => reportError(new Error(`gala: ${e.error.message}`)));
      device.lost.then(i => { if (i.reason === 'destroyed') return; g.ok = false; back.remove(); front.remove(); document.documentElement.classList.remove('gala'); reportError(new Error(`gala: lost the GPU: ${i.message}`)); });
      document.body.prepend(back); document.body.append(front);
      const css = document.createElement('style'); css.textContent = 'html.gala { background: #000 } html.gala body { background: none !important }'; document.head.append(css);   // or the page's own black hides the back picture
      draw = await painter(device, back, front); g.ok = true; document.documentElement.classList.add('gala');
    }
  }
  if (!g.ok) console.warn('gala: no WebGPU here, so the games show plain black instead of the light show.');

  const glide = (map, target) => { for (const [k, m] of map) { const f = Math.min(1, (t - m.at) / m.for); target[k] = m.from + (m.to - m.from) * ease(f); if (f >= 1) map.delete(k); } };
  let last = performance.now(), slow = 0, fast = 0;
  function tick(now) {
    if (stopped) return;
    requestAnimationFrame(tick);
    const real = (now - last) / 1000, dt = Math.min(0.05, real); last = now; t += dt; frame++;
    g.fps += (1 / Math.max(real, 0.001) - g.fps) * 0.05;
    glide(moves, P); glide(ballMoves, ballAt); spin += P.spin * dt;
    timers = timers.filter(x => (x.at > t ? true : (x.fn(), false)));
    rockets = rockets.filter(r => {
      const f = Math.min(1, (t - r.at) / r.for), k = 1 - (1 - f) ** 2, at = { x: r.from.x + (r.to.x - r.from.x) * k, y: r.from.y + (r.to.y - r.from.y) * k };
      emit(1, at, 3, { vy: 2, speed: 1.6, life: 0.5, size: 0.1, layer: 0, c: 'gold', bright: 0.8 }); if (f >= 1) r.done(); return f < 1;
    });
    for (const w of glows) w.power *= Math.exp(-dt / w.fade * 1.6);
    dustDue += P.dust * dt;
    if (dustDue >= 1) { const u = uPx(); emit(4, { x: innerWidth / u / 2, y: innerHeight / u / 2 }, Math.floor(dustDue), { speed: 62, life: 7, size: 0.13, layer: 0, c: 'pale', bright: 0.8 }); dustDue %= 1; }
    if (g.ok) {
      // A slow machine gets fewer pixels rather than fewer frames.
      if (frame > 90) { if (g.fps < 42) slow += dt; else slow = 0; if (slow > 1.5 && scaleNow > 0.5) { scaleNow = Math.max(0.5, scaleNow * 0.82); slow = 0; g.scale = scaleNow; } }
      draw({ t, dt, P, ball: ballAt, spin, glows, events, scale: scaleNow, maxPixels });
    }
    events = [];
  }
  g.gpuTime = () => draw.time?.();
  requestAnimationFrame(tick);
  return g;
}

// ---- drawing --------------------------------------------------------------------------------------------------------
async function painter(device, back, front) {
  const format = navigator.gpu.getPreferredCanvasFormat(), ctx = [back, front].map((c, i) => { const x = c.getContext('webgpu'); x.configure({ device, format, alphaMode: i ? 'premultiplied' : 'opaque' }); return x; });
  const mod = (label, code) => device.createShaderModule({ label, code });
  const M = { back: mod('back', BACK), front: mod('front', FRONT), sim: mod('sim', SIM), sparks: mod('sparks', SPARKS), post: mod('post', POST) };
  const over = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } }, plus = { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } };
  const V = GPUShaderStage.VERTEX, F = GPUShaderStage.FRAGMENT, C = GPUShaderStage.COMPUTE;
  const sceneL = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: V | F, buffer: {} }, { binding: 1, visibility: V, buffer: { type: 'read-only-storage' } }] });
  const postL = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: F, texture: {} }, { binding: 1, visibility: F, sampler: {} }, { binding: 2, visibility: F, texture: {} }, { binding: 3, visibility: F, buffer: {} }] });
  const simL = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: C, buffer: {} }, { binding: 1, visibility: C, buffer: { type: 'storage' } }] });
  const pipe = (m, vs, fs, layout, target, blend) => device.createRenderPipelineAsync({ label: fs, layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }), vertex: { module: m, entryPoint: vs }, fragment: { module: m, entryPoint: fs, targets: [{ format: target, blend }] } });
  const [sky, wash, ball, cord, glint, spark, first, down, up, finish, sim] = await Promise.all([
    pipe(M.back, 'full', 'back', sceneL, HDR), pipe(M.front, 'full', 'wash', sceneL, HDR, plus), pipe(M.front, 'ballQuad', 'ball', sceneL, HDR, over), pipe(M.front, 'cordQuad', 'cord', sceneL, HDR, over),
    pipe(M.front, 'glintQuad', 'glint', sceneL, HDR, plus), pipe(M.sparks, 'sparkQuad', 'spark', sceneL, HDR, over),
    pipe(M.post, 'full', 'first', postL, HDR), pipe(M.post, 'full', 'down', postL, HDR), pipe(M.post, 'full', 'up', postL, HDR, plus), pipe(M.post, 'full', 'finish', postL, format),
    device.createComputePipelineAsync({ layout: device.createPipelineLayout({ bindGroupLayouts: [simL] }), compute: { module: M.sim, entryPoint: 'advance' } }),
  ]);
  const U = GPUBufferUsage, buf = (size, usage) => device.createBuffer({ size, usage: usage | U.COPY_DST });
  const G = [0, 1].map(() => buf((32 + 6 * 8) * 4 + 64, U.UNIFORM)), Mx = [0, 1].map(() => buf(32, U.UNIFORM)), S = buf(16 + EVENTS * 64, U.UNIFORM), P = buf(N * 64, U.STORAGE);
  const scenes = G.map(b => device.createBindGroup({ layout: sceneL, entries: [{ binding: 0, resource: { buffer: b } }, { binding: 1, resource: { buffer: P } }] }));
  const simG = device.createBindGroup({ layout: simL, entries: [{ binding: 0, resource: { buffer: S } }, { binding: 1, resource: { buffer: P } }] });
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const timing = device.features.has('timestamp-query') ? { set: device.createQuerySet({ type: 'timestamp', count: 2 }), out: device.createBuffer({ size: 16, usage: U.QUERY_RESOLVE | U.COPY_SRC }), read: device.createBuffer({ size: 16, usage: U.COPY_DST | U.MAP_READ }), busy: false, ms: 0 } : null;

  let size = '', layers = [];
  function resize(w, h) {
    if (size === `${w}x${h}`) return; size = `${w}x${h}`;
    for (const l of layers) l.all.forEach(x => x.destroy());
    layers = [back, front].map((c, i) => {
      c.width = w; c.height = h;
      const tex = (a, b) => device.createTexture({ size: [Math.max(1, a), Math.max(1, b)], format: HDR, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
      const scene = tex(w, h), steps = Array.from({ length: LEVELS }, (_, k) => tex(w >> (k + 1), h >> (k + 1))), black = tex(1, 1);
      const views = steps.map(x => x.createView()), sv = scene.createView();
      const group = (a, b) => device.createBindGroup({ layout: postL, entries: [{ binding: 0, resource: a }, { binding: 1, resource: sampler }, { binding: 2, resource: b }, { binding: 3, resource: { buffer: Mx[i] } }] });
      return { all: [scene, black, ...steps], sv, views, down: views.map((_, k) => group(k ? views[k - 1] : sv, black.createView())), up: views.map(v => group(v, black.createView())), finish: group(sv, views[0]) };
    });
  }
  const pass = (enc, view, load, fn, extra) => { const p = enc.beginRenderPass({ colorAttachments: [{ view, loadOp: load, storeOp: 'store', clearValue: [0, 0, 0, 0] }], ...extra }); fn(p); p.end(); };

  function draw({ t, dt, P: p, ball: b, spin, glows, events, scale, maxPixels }) {
    const dpr = Math.min(devicePixelRatio || 1, 2), k = Math.min(1, Math.sqrt(maxPixels / (innerWidth * innerHeight * dpr * dpr))) * dpr * scale;
    const w = Math.max(16, Math.round(innerWidth * k)), h = Math.max(16, Math.round(innerHeight * k)), px = uPx() * k; resize(w, h);
    const f = new Float32Array(G[0].size / 4);
    f.set([w, h, px, t, b.x, b.y, Math.max(b.r, 0), b.light, spin, 0.22, p.gold, p.tiles, p.stars, p.city, p.haze, p.lasers, p.spots, p.searchlights, p.rays, p.water, p.dim, p.flash, p.wash, p.exposure, p.horizon, p.wall, p.vault, 0, 1, 0.62, 0.2, b.cord]);
    glows.forEach((x, i) => f.set([x.x, x.y, x.power, x.reach, ...x.c, 1], 32 + i * 8));
    device.queue.writeBuffer(G[0], 0, f); f[27] = 1; device.queue.writeBuffer(G[1], 0, f);
    device.queue.writeBuffer(Mx[0], 0, new Float32Array([0.62 * p.bloom, p.exposure, p.dim, t % 10, 0, 1, 0, 0])); device.queue.writeBuffer(Mx[1], 0, new Float32Array([0.62 * p.bloom, p.exposure, 0, t % 10, 1, 0, 0, 0]));
    const s = new Float32Array(S.size / 4); s.set([dt, t, events.length, N]);
    events.forEach((e, i) => s.set([e.x, e.y, e.vx, e.vy, ...e.color, e.speed, e.life, e.size, e.layer, e.start, e.count, e.kind, e.seed], 4 + i * 16));
    device.queue.writeBuffer(S, 0, s);

    const enc = device.createCommandEncoder(), time = timing && !timing.busy;
    const c = enc.beginComputePass(time ? { timestampWrites: { querySet: timing.set, beginningOfPassWriteIndex: 0 } } : {}); c.setPipeline(sim); c.setBindGroup(0, simG); c.dispatchWorkgroups(N / 64); c.end();
    layers.forEach((l, i) => {
      pass(enc, l.sv, 'clear', r => {
        r.setBindGroup(0, scenes[i]);
        if (!i) { r.setPipeline(sky); r.draw(3); }
        else {
          if (p.wash > 0.001 && b.r > 0.05) { r.setPipeline(wash); r.draw(3); }
          if (b.r > 0.05) { r.setPipeline(cord); r.draw(6); r.setPipeline(ball); r.draw(6); }
        }
        r.setPipeline(spark); r.draw(6, N);
        if (i && b.r > 0.05) { r.setPipeline(glint); r.draw(6, 160); }
      });
      for (let j = 0; j < LEVELS; j++) pass(enc, l.views[j], 'clear', r => { r.setPipeline(j ? down : first); r.setBindGroup(0, l.down[j]); r.draw(3); });
      for (let j = LEVELS - 1; j > 0; j--) pass(enc, l.views[j - 1], 'load', r => { r.setPipeline(up); r.setBindGroup(0, l.up[j]); r.draw(3); });
      pass(enc, ctx[i].getCurrentTexture().createView(), 'clear', r => { r.setPipeline(finish); r.setBindGroup(0, l.finish); r.draw(3); }, i && time ? { timestampWrites: { querySet: timing.set, endOfPassWriteIndex: 1 } } : {});
    });
    if (time) { enc.resolveQuerySet(timing.set, 0, 2, timing.out, 0); enc.copyBufferToBuffer(timing.out, 0, timing.read, 0, 16); }
    device.queue.submit([enc.finish()]);
    if (time) { timing.busy = true; timing.read.mapAsync(GPUMapMode.READ).then(() => { const [a, z] = new BigUint64Array(timing.read.getMappedRange()); const ms = Number(z - a) / 1e6; if (ms > 0 && ms < 1000) timing.ms += (ms - timing.ms) * (timing.ms ? 0.1 : 1); timing.read.unmap(); timing.busy = false; }, () => {}); }
  }
  draw.time = () => (timing ? { ms: +timing.ms.toFixed(2), size } : null);
  return draw;
}
