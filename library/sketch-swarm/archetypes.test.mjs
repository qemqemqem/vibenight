// Archetype test for Sketch Swarm. Not loaded by the piece.
//
//   node library/sketch-swarm/archetypes.test.mjs                   shape analysis only
//   npm run try -- sketch-swarm --script library/sketch-swarm/archetypes.test.mjs
//                                                                    + release them from a phone and watch them move
//
// Hand-drawn-ish stroke sets in the phone's format (flat [x, y, …] in 0..1, y down), each
// with the archetype the heuristics should find.
import { analyse } from './shape.js';

let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const shaky = pts => pts.map((v, i) => +(v + (rnd() - 0.5) * 0.008).toFixed(3));
const line = (...xy) => {
  const out = [];
  for (let i = 0; i + 3 < xy.length; i += 2) {
    const n = Math.max(2, Math.round(Math.hypot(xy[i + 2] - xy[i], xy[i + 3] - xy[i + 1]) / 0.03));
    for (let j = 0; j < n; j++) out.push(xy[i] + (xy[i + 2] - xy[i]) * j / n, xy[i + 1] + (xy[i + 3] - xy[i + 1]) * j / n);
  }
  out.push(xy[xy.length - 2], xy[xy.length - 1]);
  return shaky(out);
};
const ellipse = (cx, cy, rx, ry, a0 = 0, a1 = Math.PI * 2, n = 28) =>
  shaky(Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; }).flat());
const dot = (x, y) => ellipse(x, y, 0.015, 0.015, 0, Math.PI * 2, 6);
const wavy = (x0, y0, x1, y1, amp, waves, n = 36) => {
  const len = Math.hypot(x1 - x0, y1 - y0), nx = -(y1 - y0) / len, ny = (x1 - x0) / len, out = [];
  for (let i = 0; i <= n; i++) { const f = i / n, s = Math.sin(f * waves * Math.PI * 2) * amp; out.push(x0 + (x1 - x0) * f + nx * s, y0 + (y1 - y0) * f + ny * s); }
  return shaky(out);
};

export const SHAPES = {
  // a box body, a round head with an eye on the right, four straight legs
  dog: { want: 'walker', strokes: [
    line(0.2, 0.35, 0.7, 0.35, 0.7, 0.6, 0.2, 0.6, 0.2, 0.35),
    ellipse(0.8, 0.33, 0.1, 0.09), dot(0.83, 0.3),
    line(0.25, 0.6, 0.24, 0.85), line(0.35, 0.6, 0.36, 0.85), line(0.55, 0.6, 0.54, 0.85), line(0.65, 0.6, 0.67, 0.85),
    line(0.2, 0.4, 0.1, 0.3),
  ] },
  // an oval, a triangle tail on the left, an eye on the right, a dorsal fin
  fish: { want: 'swimmer', strokes: [
    ellipse(0.55, 0.5, 0.3, 0.16),
    line(0.26, 0.5, 0.06, 0.34, 0.1, 0.5, 0.06, 0.66, 0.26, 0.5),
    dot(0.74, 0.46),
    line(0.45, 0.35, 0.53, 0.22, 0.62, 0.35),
  ] },
  // one long wavy line with a little head at the end
  snake: { want: 'slitherer', strokes: [
    wavy(0.05, 0.55, 0.82, 0.5, 0.07, 2),
    ellipse(0.88, 0.5, 0.06, 0.05), dot(0.9, 0.48),
  ] },
  // a dome and five wavy tentacles
  jelly: { want: 'floater', strokes: [
    ellipse(0.5, 0.4, 0.28, 0.22, Math.PI, Math.PI * 2),
    line(0.22, 0.4, 0.78, 0.4),
    ...[0.27, 0.38, 0.5, 0.62, 0.73].map((x, i) => wavy(x, 0.43, x + (i % 2 ? 0.02 : -0.02), 0.92, 0.03, 2)),
    dot(0.42, 0.3), dot(0.58, 0.3),
  ] },
  // an oval body with two big wings rising out of its back
  bird: { want: 'flyer', strokes: [
    ellipse(0.5, 0.62, 0.2, 0.1),
    line(0.42, 0.55, 0.25, 0.25, 0.05, 0.35),
    line(0.58, 0.55, 0.75, 0.25, 0.95, 0.35),
    dot(0.66, 0.6),
  ] },
};

// The same scaling swarm.js uses before analysing: centred, longer side 1.
export function normalise(strokes) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const s of strokes) for (let i = 0; i < s.length; i += 2) { a = Math.min(a, s[i]); c = Math.max(c, s[i]); b = Math.min(b, s[i + 1]); d = Math.max(d, s[i + 1]); }
  const e = Math.max(c - a, d - b, 0.2), ox = (a + c) / 2, oy = (b + d) / 2;
  return strokes.map(s => { const o = new Float32Array(s.length); for (let i = 0; i < s.length; i += 2) { o[i] = (s[i] - ox) / e; o[i + 1] = (s[i + 1] - oy) / e; } return o; });
}

function checkShapes() {
  let ok = true;
  for (const [name, { want, strokes }] of Object.entries(SHAPES)) {
    const r = analyse(normalise(strokes));
    const pass = r.arch === want;
    ok &&= pass;
    console.log(`${pass ? 'ok  ' : 'FAIL'} ${name.padEnd(6)} → ${r.arch.padEnd(10)} (want ${want}) legs ${r.features.legs} tentacles ${r.features.tentacles} tail ${r.features.tail} fins ${r.features.fins} wings ${r.features.wings} elong ${r.features.elong} head ${r.headSide}`);
  }
  return ok;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Harness test: phones release each shape; we read the creatures from the projector and compare
// how they move. Then a ❤️ from an owner merges two creatures, and after a projector reload the
// released drawings come back as starters.
export default async function test(h) {
  if (!checkShapes()) throw new Error('shape analysis failed');
  await h.waitPhase('playing');
  while (h.phones.length < 2) await h.addPhone();
  for (const p of h.phones) await p.join();
  await sleep(800);
  const piece = () => h.host.frames().find(f => /library\/sketch-swarm\//.test(f.url()));
  const send = (phone, data) => phone.frame().evaluate(async d => { const m = await import('/sdk/controller.js'); m.default.send(d); }, data);
  const read = () => piece().evaluate(() => window.__swarm.snapshot());
  let ok = true;
  const fail = msg => { ok = false; console.log('FAIL ' + msg); };

  // 4 per player: the bird comes from the second phone
  const names = Object.keys(SHAPES);
  for (const [i, name] of names.entries()) {
    const { strokes } = SHAPES[name];
    await send(h.phones[i < 4 ? 0 : 1], { type: 'creature', strokes, colors: strokes.map(() => null) });
    await sleep(1400);
  }
  await sleep(1000);

  // they swim on their own (nobody touches a stick): sample where each one goes
  const tracks = new Map();
  for (let i = 0; i < 24; i++) {
    for (const k of await read()) {
      if (!k.owner || k.gone) continue;
      if (!tracks.has(k.id)) tracks.set(k.id, { ...k, ys: [], xs: [] });
      tracks.get(k.id).ys.push(k.y / k.H); tracks.get(k.id).xs.push(k.x / k.W);
    }
    if (i === 8) await h.shot('.data/shots/sketch-swarm-archetypes.png');
    await sleep(250);
  }
  const byArch = {};
  for (const t of tracks.values()) {
    const meanY = t.ys.reduce((a, b) => a + b, 0) / t.ys.length;
    const spreadY = Math.max(...t.ys) - Math.min(...t.ys), travel = Math.max(...t.xs) - Math.min(...t.xs);
    byArch[t.arch] = { meanY, spreadY, travel, low: t.ys.filter(y => y > 0.72).length / t.ys.length };
    console.log(`  ${t.arch.padEnd(10)} mean y ${meanY.toFixed(2)} · y range ${spreadY.toFixed(2)} · x travel ${travel.toFixed(2)}`);
  }
  for (const name of names) if (!byArch[SHAPES[name].want]) fail(`no ${SHAPES[name].want} in the pond for the ${name}`);
  const { walker, flyer, swimmer, floater, slitherer } = byArch;
  if (walker && walker.meanY < 0.75) fail('the walker should stay down on the sea bed');
  if (flyer && flyer.meanY > 0.3) fail('the flyer should stay up in the air');
  if (walker && swimmer && swimmer.meanY > walker.meanY - 0.08) fail('the swimmer should swim above the walker');
  if (walker && walker.low < 0.75) fail('the walker should spend most of its time on the ground');
  if (floater && slitherer && floater.travel > slitherer.travel + 0.15) fail('the floater should drift less than the slitherer travels');

  // a ❤️ from an owner: their creature falls for its neighbour and they merge
  const before = (await read()).filter(k => !k.gone).length;
  await h.phones[0].react('❤️');
  let merged = null;
  for (let i = 0; i < 40 && !merged; i++) {
    await sleep(250);
    merged = (await read()).find(k => k.strokes > 0 && k.name && /&|\+/.test(k.name) || false) ?? null;
    const now = (await read()).filter(k => !k.gone).length;
    if (now < before) merged ??= { count: now };
  }
  if (!merged) fail('a ❤️ from an owner should merge two creatures within 10 s');
  else console.log('  merged:', JSON.stringify(merged).slice(0, 120));
  await h.shot('.data/shots/sketch-swarm-merged.png');

  // saved drawings come back as starters after the projector reloads
  await h.host.reload();
  await h.waitPhase('playing');
  let starters = [];
  for (let i = 0; i < 40 && !starters.length; i++) {
    await sleep(250);
    starters = await piece()?.evaluate(() => window.__swarm?.snapshot().filter(k => k.earlier)).catch(() => []) ?? [];
  }
  console.log(`  after reload: ${starters.length} starters from earlier drawings: ${starters.map(k => `${k.name} (${k.arch})`).join(', ')}`);
  if (starters.length < 2) fail('the released drawings should come back as starters after a reload');
  await h.shot('.data/shots/sketch-swarm-reloaded.png');

  const errors = h.errors.filter(e => !/favicon/.test(e));
  if (errors.length) fail('errors: ' + errors.join(' | '));
  console.log(ok ? 'PASS archetypes, merging and saved starters' : 'FAIL');
  if (!ok) process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) process.exitCode = checkShapes() ? 0 : 1;
