// The podium, drawn: a house gig where the podium is three stacks of loudspeakers and
// everyone below third is the crowd at the barrier. Third arrives, then second, the
// lights go down for a drum roll, and first is blown out of the top of their stack
// while the whole room turns their colour.
//
// podium(beat) → { cues, draw(ctx, t, view) }. Coordinates are a 1920 × 1080 picture;
// `view` is how far the window shows past it (show.js).
import { INK, TAPE, arc, clamp, easeBoth, easeIn, easeOut, fit, ink, letter, lerp, mix, oval, pop, put, ramp, ring, rnd, sketch, slab, star, tape, widthOf, wrap } from './ink.js';
import { blend, both, colorOf, drawCharacter, hatOf, idle, squash, towards } from './character.js';

const NIGHT = '#4b2491', DUSK = '#35165f', BOX = '#26123f', EDGE = '#553390', STEEL = '#9a86c4', HOLE = '#12071f';
const BEAT = 0.5;                                  // the party runs at 120 bpm
const WIDTH = 330;                                 // of a stack
const HEAD = 146;                                  // the amp on top of it: a name and a score
const CAB = { 1: 232, 2: 158, 3: 106 };             // the speaker under it, by rank
const CONE = { 1: 96, 2: 64, 3: 44 };
const REST = [[-56, 18], [56, 18]], UP = [[-46, -56], [46, -56]], BITE = [[-13, 17], [13, 17]];

export function podium({ rows, more = 0, line }) {
  const stars = rows.slice(0, 3);
  const crowd = rows.slice(3);
  const floor = crowd.length ? 806 : 926;
  const big = crowd.length ? 1 : 1.12;             // with nobody at the barrier the stage comes closer

  // ---- when: third, second, the drum roll, then everyone ranked first together ------------
  const time = { crowd: 0.55, shuffle: 1.35 };
  const clock0 = crowd.length ? 2.3 : 1.7;          // third lands (or whoever comes first)
  let clock = clock0;
  const land = [];
  for (const i of [2, 1]) if (stars[i] && stars[i].rank > 1) { land[i] = clock; clock += 1.35; }
  time.roll = clock - 0.35;
  time.first = time.roll + 1.7;
  stars.forEach((r, i) => { land[i] ??= time.first + 0.8; });
  time.crown = time.first + 1.75;
  time.line = time.first + 1.2;

  // ---- who, and where ----------------------------------------------------------------------
  const off = stars.length === 2 ? 190 : 0;
  const cast = stars.map((r, i) => {
    const tier = Math.min(r.rank, 3);
    const x = 960 + [0, -380, 380][i] * big + off;
    const h = (CAB[tier] + HEAD) * big;
    return { ...r, i, tier, x, h, top: floor - h, land: land[i], won: r.rank === 1, s: (r.rank === 1 ? 1.5 : 1.34) * big, color: colorOf(r.look), side: [0, -1, 1][i] };
  });
  const heroes = cast.filter(c => c.won);
  const hero = cast[0];
  // whoever led last time comes on wearing the crown, and loses it to the new leader
  const was = r => (r.moved === null ? null : r.rank + r.moved);
  const old = hero.moved > 0 && heroes.length === 1 ? rows.findIndex(r => was(r) === 1) : -1;

  // the crowd starts in the order of last time and hops into the order of now
  const slots = crowd.length + (more ? 1 : 0);
  const slotWidth = Math.min(292, 1480 / Math.max(1, slots));
  const slotX = i => 960 + (i - (slots - 1) / 2) * slotWidth;
  const here = crowd.map((r, i) => ({ i, was: was(r) })).filter(r => r.was > 3 && r.was <= 3 + crowd.length + 1).sort((a, b) => a.was - b.was || a.i - b.i);
  const seats = here.map(r => r.i).sort((a, b) => a - b);
  const fans = crowd.map((r, i) => {
    const k = here.findIndex(h => h.i === i);
    return { ...r, i, color: colorOf(r.look), x: slotX(i), from: slotX(k < 0 ? i : seats[k]) };
  });

  const cues = [[0.3, 'slap'], [time.roll, 'roll', time.first - time.roll], [time.first, 'boom'], [time.first + 0.05, 'cheer'], [time.crown, 'crown'], [time.line, 'slap']];
  if (crowd.length) cues.push([time.crowd, 'chatter', crowd.length]);
  if (fans.some(f => f.from !== f.x)) cues.push([time.shuffle, 'hop']);
  for (const c of cast) {
    cues.push([c.land, 'land', [0, 196, 147, 110][c.tier]], [c.land + 0.15, 'count', c.won ? 1 : 0.75]);
    if (!c.won) cues.push([c.land - 0.85, 'thud'], [c.land - 0.55, 'thud']);
    else cues.push([time.first - 1.25, 'thud'], [time.first - 0.85, 'thud']);
  }
  cues.sort((a, b) => a[0] - b[0]);

  const beat = t => (t < time.first ? 0 : Math.exp(-5 * (((t - time.first) / BEAT) % 1)));
  const sway = t => (t < time.first ? 0 : Math.sin(((t - time.first) / BEAT) * Math.PI));   // one way, then the other
  const tense = t => ramp(t, time.roll, time.roll + 0.3) * (t < time.first ? 1 : 0);

  function draw(ctx, t, view) {
    const u = t - time.first;
    ctx.save();
    if (!view.calm) {
      const knock = [...cast.map(c => ring(t, c.land, 9, 9) * 7), ring(t, time.first, 11, 5) * 20].reduce((a, b) => a + b, 0);
      const near = 1 + 0.03 * ramp(t, time.roll, time.first) * (u < 0 ? 1 : Math.exp(-5 * u));
      ctx.translate(960, 540 + knock);
      ctx.scale(near, near);
      ctx.translate(-960, -540);
    }
    room(ctx, t, view);
    for (const h of heroes) if (t > h.land) put(ctx, h.x, h.top - 92 * h.s, { rot: t * 0.12, sx: pop(t, h.land, 0.45) * h.s * (1 + 0.04 * beat(t)) }, () => ink(ctx, sketch(star(116, 18, 0.84), 1.6), mix(h.color, '#ffffff', 0.62), 5));
    stage(ctx, t, view);
    confetti(ctx, t, view, 0);
    for (const c of [...cast].reverse()) {
      const flying = c.won && u < 0.3;
      if (flying) star3(ctx, c, t);
      stack(ctx, c, t);
      if (!flying) star3(ctx, c, t);
    }
    confetti(ctx, t, view, 1);
    if (crowd.length) barrier(ctx, t, view);
    if (old >= 0) handover(ctx, t);
    if (tense(t)) spotlight(ctx, t, view);
    ctx.restore();
    words(ctx, t);
    if (u >= 0 && u < 0.25 && !view.calm) { ctx.fillStyle = `rgba(255, 255, 255, ${0.75 * (1 - u / 0.25)})`; ctx.fillRect(view.x0, view.y0, view.x1 - view.x0, view.y1 - view.y0); }
  }

  // ---- the room: dark, a ripple for each arrival, then sound waves in the winner's colour ----
  function room(ctx, t, view) {
    ctx.fillStyle = mix(NIGHT, DUSK, tense(t));
    ctx.fillRect(view.x0 - 40, view.y0 - 40, view.x1 - view.x0 + 80, view.y1 - view.y0 + 80);
    const disc = sketch(oval(100, 100, 40), 0.22);
    for (const c of cast.filter(x => !x.won)) {
      const k = ramp(t, c.land, c.land + 1.1);
      if (k > 0 && k < 1) for (const lag of [0, 0.16]) {
        const q = clamp(k * 1.2 - lag);
        if (!q) continue;
        ctx.globalAlpha = 0.5 * (1 - q);
        put(ctx, c.x, c.top + HEAD * big, { sx: 1 + easeOut(q) * 8 }, () => ink(ctx, disc, null, 22 * (1 - q) / (1 + easeOut(q) * 8) * 2.5, c.color));
        ctx.globalAlpha = 1;
      }
    }
    const u = t - time.first;
    if (u < 0) return;
    const tones = heroes.length > 1 ? heroes.map(h => h.color) : [hero.color, mix(hero.color, INK, 0.13)];
    const reach = Math.hypot(view.x1 - view.x0, view.y1 - view.y0) * 0.72 * easeOut(ramp(u, 0, 0.7));
    const [cx, cy] = [heroes.reduce((a, h) => a + h.x, 0) / heroes.length, floor - (CAB[1] / 2) * big];
    const step = 150, flow = (u / BEAT) * 0.5;       // a wave every other beat
    const circle = r => { ctx.beginPath(); ctx.arc(cx, cy, r, 0, 2 * Math.PI); };
    ctx.fillStyle = tones[0];
    circle(reach); ctx.fill();
    for (let n = 0; (n - 1 + (flow % 1)) * step < reach; n++) {
      const tone = (((n - Math.floor(flow)) % tones.length) + tones.length) % tones.length;
      const outer = Math.min(reach, (n + (flow % 1)) * step), inner = Math.max(0, (n - 1 + (flow % 1)) * step);
      if (!tone || outer <= inner) continue;
      ctx.strokeStyle = tones[tone];
      ctx.lineWidth = outer - inner + 1;
      circle((outer + inner) / 2); ctx.stroke();
    }
  }

  function stage(ctx, t, view) {
    const w = view.x1 - view.x0 + 80;
    const lit = ramp(t, time.first, time.first + 0.4);
    ctx.fillStyle = mix('#1d0b36', mix(hero.color, '#1d0b36', 0.78), lit);
    ctx.fillRect(view.x0 - 40, floor, w, view.y1 - floor + 80);
    ctx.fillStyle = INK;
    ctx.fillRect(view.x0 - 40, floor - 3, w, 7);
    ctx.fillRect(view.x0 - 40, floor + 26 * big, w, 6);
  }

  // ---- a stack: the speaker drops in, then the amp on top of it --------------------------------
  function stack(ctx, c, t) {
    const at = c.won ? [time.first - 1.25, time.first - 0.85] : [c.land - 0.85, c.land - 0.55];
    if (t < at[0] - 0.32) return;
    const cab = CAB[c.tier];
    const counting = t > c.land + 0.15 && t < c.land + (c.won ? 1.15 : 0.9);
    const pump = counting ? 0.5 + 0.5 * Math.sin(t * 44) : Math.max(beat(t), Math.abs(ring(t, c.land, 5, 5)));
    const shiver = c.won && t < time.first ? Math.sin(t * 90) * 4 * tense(t) * ramp(t, at[1], time.first) : 0;
    const fall = from => (1 - easeIn(ramp(t, from - 0.32, from))) * -1100;
    const flat = from => { const k = ring(t, from, 4, 9) * 0.12; return { sx: 1 + k * 0.5, sy: 1 - k }; };
    const heavy = { sx: 1 + ring(t, c.land, 4, 8) * 0.04, sy: 1 - ring(t, c.land, 4, 8) * 0.07 };
    put(ctx, c.x + shiver, floor, { sx: big * heavy.sx, sy: big * heavy.sy }, () => {
      put(ctx, 0, fall(at[0]) / big, flat(at[0]), () => speaker(ctx, c, cab, pump));
      if (t > at[1] - 0.32) put(ctx, 0, fall(at[1]) / big - cab, flat(at[1]), () => amp(ctx, c, t, pump, counting));
    });
    for (const from of at) dust(ctx, c.x, from === at[0] ? floor : floor - cab * big, t - from);
  }

  function speaker(ctx, c, h, pump) {
    put(ctx, 0, -h / 2, {}, () => {
      ink(ctx, sketch(slab(WIDTH, h, 14), 1.6), BOX, 0);
      ink(ctx, sketch(`M${-WIDTH / 2 + 16} ${-h / 2 + 9}H${WIDTH / 2 - 16}`), null, 6, EDGE);
      ink(ctx, sketch(slab(WIDTH, h, 14), 1.6), null, 7);
      const r = CONE[c.tier];
      if (c.tier > 1) for (const s of [-1, 1]) put(ctx, s * (WIDTH / 2 - 38), 0, {}, () => horn(ctx, Math.min(22, h * 0.24), pump));
      else for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put(ctx, sx * (WIDTH / 2 - 30), sy * (h / 2 - 32), {}, () => horn(ctx, 15, pump));
      ink(ctx, sketch(oval(r + 8, r + 8, 18), 0.8), STEEL, 6);
      ink(ctx, sketch(oval(r - 3, r - 3, 18), 0.8), c.color, 4);
      put(ctx, 0, 0, { sx: 1 + pump * 0.05 }, () => ink(ctx, sketch(oval(r * 0.82, r * 0.82, 18), 0.8), HOLE, 4));
      if (r > 50) ink(ctx, sketch(oval(r * 0.67, r * 0.67, 16), 0.8), null, 2.5, EDGE);
      put(ctx, 0, 0, { sx: 1 + pump * 0.16 }, () => {
        ink(ctx, sketch(oval(r * 0.54, r * 0.54, 16), 0.8), c.color, 5);
        letter(ctx, String(c.rank), r * 0.78, { fill: INK });
      });
    });
  }
  function horn(ctx, r, pump) {
    ink(ctx, sketch(oval(r), 0.7), STEEL, 4);
    put(ctx, 0, 0, { sx: 0.62 + pump * 0.12 }, () => ink(ctx, sketch(oval(r), 0.5), HOLE, 0));
  }

  function amp(ctx, c, t, pump, counting) {
    put(ctx, 0, -HEAD / 2, {}, () => {
      ink(ctx, sketch(slab(WIDTH - 14, HEAD, 14), 1.6), BOX, 0);
      ink(ctx, sketch(`M${-WIDTH / 2 + 24} ${-HEAD / 2 + 9}H${WIDTH / 2 - 24}`), null, 6, EDGE);
      ink(ctx, sketch(slab(WIDTH - 14, HEAD, 14), 1.6), null, 7);
      // the score, on a lit window with a level meter beside it
      put(ctx, -20, 31, {}, () => {
        ink(ctx, sketch(slab(238, 66, 10)), HOLE, 5);
        const landed = t >= c.land + 0.15;
        const n = Math.round(lerp(c.points - c.gained, c.points, easeOut(ramp(t, c.land + 0.15, c.land + (c.won ? 1.15 : 0.9)))));
        digits(ctx, landed ? n : null, counting, c, t);
      });
      for (let i = 0; i < 5; i++) {
        const on = t > c.land && (counting ? 0.3 + 0.7 * rnd(Math.floor(t * 14), c.i) : 0.25 + pump * 0.75) * 5 > i;
        ink(ctx, sketch(`M${WIDTH / 2 - 50} ${56 - i * 13}H${WIDTH / 2 - 26}`, 0.5), null, 8, on ? (i > 3 ? '#ff5d5d' : i > 2 ? '#ffd23f' : '#4ce08a') : '#3b2168');
      }
      // the name goes on with the person: a strip of tape across the top
      const k = ramp(t, c.land + 0.02, c.land + 0.14);
      if (k) put(ctx, 0, -36, { rot: (rnd(c.look, 3) - 0.5) * 0.05, sx: lerp(1.5, 1, k), sy: lerp(1.5, 1, k) }, () => {
        ink(ctx, sketch(tape(WIDTH - 34, 48)), TAPE, 4);
        const f = fit(ctx, c.name, WIDTH - 62, 36, 21);
        letter(ctx, f.text, f.px, { fill: INK });
      });
    });
    // what they made since last time, slapped on the corner
    const g = t - c.land - (c.won ? 1.2 : 0.95);
    if (c.gained && c.gained !== c.points && g > 0) put(ctx, WIDTH / 2 + 2, -HEAD - 16, { rot: 0.16, sx: lerp(2, 1, easeOut(ramp(g, 0, 0.16))) }, () => {
      ink(ctx, sketch(star(47)), '#ffd23f', 5);
      letter(ctx, `+${c.gained}`, [34, 34, 32, 27, 22, 18][Math.min(5, String(c.gained).length)], { fill: INK });
    });
  }
  // each digit in a place of its own, so the number doesn't jiggle while it counts
  function digits(ctx, n, counting, c, t) {
    const text = n === null ? '–' : String(n);
    if (n !== null && !counting) return letter(ctx, text, text.length > 5 ? 44 : 58, { fill: c.color });
    const px = text.length > 5 ? 44 : 58, w = px * 0.72;
    [...text].forEach((d, i) => put(ctx, (i - (text.length - 1) / 2) * w, counting ? Math.sin(t * 30 + i) * 2 : 0, {}, () => letter(ctx, d, px, { fill: n === null ? EDGE : c.color })));
  }
  function dust(ctx, x, y, u) {
    if (u <= 0 || u > 0.45) return;
    const k = easeOut(u / 0.45);
    for (const s of [-1, 1]) for (const [far, size, up] of [[60, 20, 12], [95, 14, 26], [36, 15, 32]]) {
      put(ctx, x + s * (WIDTH / 2 + far * k), y - up * k - 6, { sx: 1 - k }, () => ink(ctx, sketch(oval(size), 0.8), '#cbbbe8', 4));
    }
  }

  // ---- the three of them ---------------------------------------------------------------------------
  function star3(ctx, c, t) {
    const pose = c.won ? winner(c, t) : runnerUp(c, t);
    if (!pose) return;
    const crown = c.won ? t >= time.crown : c.i === old && t < time.first + 0.25;
    if (crown) {
      const hit = c.won ? ring(t, time.crown, 3, 7) * 0.35 : 0;
      pose.hat = false;
      pose.over = () => put(ctx, 0, 6, { rot: (c.won ? sway(t) * 0.08 : 0.1), sx: 1 + hit, sy: 1 - hit }, crownOn);
    }
    if (!c.won || t < time.crown) Object.assign(pose, extras(c, t, c.land + 1.2, pose));
    drawCharacter(ctx, c.look, pose);
    if (!c.won || old >= 0) return;
    // nobody to take it from: it comes down from above, and knocks their hat off
    crownFalls(ctx, c, t);
  }
  function crownFalls(ctx, c, t) {
    const k = ramp(t, time.crown - 0.45, time.crown);
    if (k > 0 && k < 1) put(ctx, c.x, lerp(-160, c.top - 112 * c.s, easeIn(k) * 0.5 + k * 0.5), { rot: (1 - k) * -0.7, sx: c.s }, crownOn);
  }
  function hatFlies(ctx, c, t) {
    const v = t - time.crown;
    if (v < 0 || v > 1.4) return;
    const hat = hatOf(c.look);
    put(ctx, c.x + v * 420, c.top - 118 * c.s - 620 * v + 1100 * v * v, { rot: v * 9, sx: c.s }, () => hat(ctx, t));
  }

  function runnerUp(c, t) {
    if (t < c.land - 0.62) return null;
    const u = ramp(t, c.land - 0.62, c.land);
    const life = idle(t, c.look);
    const base = { ...life, s: c.s, x: c.x, y: c.top, hands: REST };
    if (u < 1) return { ...base, x: lerp(c.x + c.side * 460, c.x, u), y: lerp(floor + 330, c.top, u) - 330 * arc(u), rot: c.side * -0.5 * (1 - u), hands: UP, feet: [[-6, -12], [6, -18]], mouth: 'oh', lid: 0, sx: 0.9, sy: 1.12 };
    Object.assign(base, both(life, squash(t, c.land)));
    const v = t - time.first;
    const eye = towards([c.x, c.top - 90], [hero.x, floor - 330 * big]);
    if (t < c.land + 0.95) return { ...base, mouth: 'joy', hands: blend(REST, UP, 0.75 + 0.2 * Math.sin(t * 22)), eyes: [0, 0] };
    if (v < 0) {
      const k = tense(t);
      if (!k) return { ...base, eyes: [Math.sin(t * 1.4) * 0.8, 0] };
      return { ...base, x: c.x + Math.sin(t * 70) * 1.5 * k, eyes: eye, mouth: 'grit', brow: 'worry', front: k > 0.5, hands: blend([[-42, 24], [42, 24]], BITE, k) };
    }
    const hop = ramp(v, 0.02, 0.5);
    if (hop < 1) return { ...base, y: c.top - 74 * arc(hop), eyes: [c.side * -0.6, -0.8], mouth: 'oh', hands: blend(REST, UP, 0.6), feet: [[-6, -10], [6, -10]] };
    if (v < 1.5) return { ...base, ...both(life, squash(v, 0.5, 0.2)), eyes: [c.side * -0.8, -0.4], mouth: 'oh', hands: [[-60, -8], [60, -8]] };
    // second claps along; third would rather dance
    const b = beat(t);
    if (c.i === 1) return { ...base, eyes: [c.side * -0.7, -0.2], mouth: 'smile', front: true, hands: [[-9 - 20 * (1 - b), 12], [9 + 20 * (1 - b), 12]], sy: base.sy * (1 - 0.03 * b) };
    return { ...base, rot: sway(t) * 0.09, mouth: 'joy', hands: blend(REST, UP, 0.55 + 0.45 * sway(t)).map((h, i) => (i ? h : [h[0], -h[1] - 38])), sy: base.sy * (1 - 0.05 * b) };
  }

  function winner(c, t) {
    const u = t - time.first;
    if (u < 0) return null;
    const life = idle(t, c.look);
    const base = { ...life, s: c.s, x: c.x, y: c.top, hands: REST };
    const fly = ramp(u, 0, 0.8);
    if (fly < 1) return { ...base, y: lerp(c.top + 210, c.top, fly) - 190 * arc(fly), spin: easeOut(fly) * Math.PI * 4 * (c.i === 1 ? -1 : 1), hands: UP, feet: [[-8, -10], [8, -10]], mouth: 'oh', lid: 0 };
    Object.assign(base, both(life, squash(t, c.land, 0.38)));
    if (t < time.crown) return { ...base, mouth: 'joy', hands: blend(REST, UP, 0.8 + 0.2 * Math.sin(t * 24)), eyes: [0, u > 1.3 ? -1 : 0] };
    // the crown lands: flattened for a moment, then nothing but dancing
    const v = t - time.crown;
    if (v < 0.45) return { ...base, ...both(life, squash(t, time.crown, 0.3)), lid: v < 0.2 ? 1 : 0, eyes: [0, -1], mouth: v < 0.2 ? 'grit' : 'oh', hands: [[-58, -4], [58, -4]] };
    const side = sway(t), up = Math.abs(side), lift = side > 0 ? 0 : 1;
    return {
      ...base, y: c.top - 26 * up * c.s, rot: side * 0.13, sx: 1.05 - 0.09 * up, sy: 0.94 + 0.1 * up,
      hands: lift ? [[-50, -58], [58, 6]] : [[-58, 6], [50, -58]], feet: lift ? [[-6, -16 * up], [0, 0]] : [[0, 0], [6, -16 * up]],
      mouth: 'joy', happy: Math.floor(v / (BEAT * 4)) % 2 === 0,
    };
  }

  // a sign for places climbed, a raincloud for two or more lost
  function extras(r, t, from, pose) {
    const k = pop(t, from, 0.35);
    if (t < from || tense(t)) return {};
    if (r.moved > 0 && !(r.won && old >= 0)) return { hands: [pose.front ? REST[0] : pose.hands[0], [54, -34 - 7 * Math.sin(t * 7)]], front: false, held: ctx => put(ctx, 0, 0, { sx: k }, () => sign(ctx, r.moved)) };
    if (r.moved <= -2) {
      const wet = pose.over;
      return { over: ctx => { wet?.(ctx); put(ctx, 0, -52, { sx: k }, () => cloud(ctx, t)); }, ...(pose.mouth === 'smile' ? { mouth: 'sad' } : {}) };
    }
    return {};
  }

  // ---- the crowd, at the barrier ---------------------------------------------------------------------
  function barrier(ctx, t, view) {
    const rail = 962;
    const v = t - time.first;
    if (more) {   // the rest of the room, too many to name
      const x = slotX(slots - 1);
      const up = pop(t, time.crowd + crowd.length * 0.09, 0.45);
      [[-62, 0.86], [58, 0.9], [-4, 1.04]].forEach(([dx, s], i) => put(ctx, x + dx, 1010 + (1 - up) * 190 - 16 * Math.abs(sway(t + i * 0.13)) - 60 * arc(ramp(v, 0.03 * i, 0.45 + 0.03 * i)), { sx: s }, () => {
        ink(ctx, sketch('M-46 0V-70Q-44 -112 0 -114Q44 -112 46 -70V0Z'), ['#5b3a94', '#4d2d80', '#6b48a8'][i], 5);
        for (const e of [-14, 14]) put(ctx, e, -72, {}, () => ink(ctx, sketch(oval(5, 8), 0.4), INK, 0));
      }));
    }
    for (const f of fans) fan(ctx, f, t);
    const lit = ramp(t, time.first, time.first + 0.4);
    ink(ctx, sketch(`M${view.x0 - 60} ${rail + 8}H${view.x1 + 60}V${view.y1 + 60}H${view.x0 - 60}Z`), mix('#24103f', mix(hero.color, '#24103f', 0.82), lit), 0);
    put(ctx, 960, rail + 10, {}, () => ink(ctx, sketch(slab(view.x1 - view.x0 + 160, 25, 12)), STEEL, 6));
    fans.forEach(f => {
      const from = time.shuffle + (fans.some(g => g.from !== g.x) ? 0.6 : 0) + f.i * 0.07;
      const k = ramp(t, from, from + 0.13);
      if (!k) return;
      const w = slotWidth - 22;
      put(ctx, f.x, 1033, { rot: (rnd(f.look, 5) - 0.5) * 0.035, sx: lerp(1.6, 1, k) }, () => {
        const left = -w / 2 + 62, name = fit(ctx, f.name, w - 76, 33, 20);
        ink(ctx, sketch(tape(w, 82)), f.color, 5);
        put(ctx, left - 26, 0, {}, () => letter(ctx, `${f.rank}`, 54, { fill: INK }));
        put(ctx, left, -17, {}, () => letter(ctx, name.text, name.px, { fill: INK, align: 'left' }));
        put(ctx, left, 19, {}, () => letter(ctx, `${f.points}`, 32, { fill: mix(f.color, INK, 0.78), align: 'left' }));
      });
    });
    if (more) {
      const k = pop(t, time.crowd + crowd.length * 0.09 + 0.3, 0.35);
      put(ctx, slotX(slots - 1), 1033, { sx: k, rot: 0.02 }, () => { ink(ctx, sketch(tape(slotWidth - 40, 60)), STEEL, 5); letter(ctx, `+${more} more`, 32, { fill: INK }); });
    }
  }

  function fan(ctx, f, t) {
    const up = pop(t, time.crowd + f.i * 0.09, 0.45);
    if (t < time.crowd + f.i * 0.09) return;
    const k = ramp(t, time.shuffle + 0.04 * f.i, time.shuffle + 0.55 + 0.04 * f.i);
    const v = t - time.first;
    const climbing = f.x < f.from;
    const life = idle(t, f.look);
    const y = 1006 + (1 - up) * 200;
    let pose = { ...life, s: 1.22, x: lerp(f.from, f.x, easeBoth(k)), y: y - (f.from !== f.x ? (climbing ? 92 : 14) * arc(k) : 0), hands: [[-44, 14], [44, 14]], mouth: 'smile', eyes: [Math.sin(t * 1.1 + f.i * 2) * 0.7, -0.2] };
    const eye = towards([pose.x, 880], [hero.x, 420]);
    if (k > 0 && k < 1 && f.from !== f.x) pose = { ...pose, rot: (f.x > f.from ? 1 : -1) * 0.12 * arc(k), hands: climbing ? UP : REST, mouth: climbing ? 'joy' : 'oh' };
    const someone = cast.find(c => !c.won && t > c.land - 0.6 && t < c.land + 0.9);
    if (someone) pose = { ...pose, eyes: towards([pose.x, 880], [someone.x, someone.top - 80]), mouth: 'joy' };
    if (tense(t)) pose = { ...pose, x: pose.x + Math.sin(t * 60 + f.i) * 1.5, eyes: eye, mouth: f.i % 2 ? 'grit' : 'oh', brow: 'worry', front: true, hands: BITE };
    if (v >= 0) {
      const hop = ramp(v, 0.04 * f.i, 0.5 + 0.04 * f.i);
      const wave = Math.sin(((v / BEAT) + f.i * 0.35) * Math.PI);
      pose = { ...pose, y: y - 96 * arc(hop) - (v > 0.7 ? 20 * Math.abs(wave) : 0), eyes: eye, mouth: v < 0.5 ? 'oh' : 'joy', hands: blend(UP, [[-62, -40], [30, -60]], 0.5 + 0.5 * wave), rot: v > 0.7 ? wave * 0.06 : 0 };
    }
    if (f.i + 3 === old && t < time.first + 0.25) { pose.hat = false; pose.over = () => put(ctx, 0, 6, { rot: 0.1 }, crownOn); }
    Object.assign(pose, extras(f, t, time.shuffle + 1.1, pose));
    drawCharacter(ctx, f.look, pose);
  }

  // the crown leaves last time's leader and lands on the new one
  function handover(ctx, t) {
    const k = ramp(t, time.first + 0.25, time.crown);
    hatFlies(ctx, hero, t);
    if (!k || k === 1) return;
    const loser = cast[old] ? { x: cast[old].x, y: cast[old].top - 112 * cast[old].s, s: cast[old].s } : { x: fans[old - 3].x, y: 1006 - 112 * 1.22, s: 1.22 };
    const to = { x: hero.x, y: hero.top - 112 * hero.s, s: hero.s };
    put(ctx, lerp(loser.x, to.x, k), lerp(loser.y, to.y, k) - 300 * arc(k) + 40, { rot: k * Math.PI * 4, sx: lerp(loser.s, to.s, k) }, crownOn);
  }

  // ---- lights down: one spotlight, hunting ---------------------------------------------------------------
  function spotlight(ctx, t, view) {
    const k = tense(t) * easeOut(ramp(t, time.roll, time.roll + 0.35));
    const p = ramp(t, time.roll, time.first - 0.3);
    const home = easeBoth(ramp(p, 0.62, 1));
    const x = lerp(960 + Math.sin(p * 9.5 + 0.6) * 520, hero.x, home);
    const y = lerp(floor - 250 + Math.cos(p * 7) * 130, floor - 230 * big, home);
    const r = lerp(190, 300, home);
    ctx.fillStyle = `rgba(12, 3, 28, ${0.74 * k})`;
    ctx.beginPath();
    ctx.rect(view.x0 - 40, view.y0 - 40, view.x1 - view.x0 + 80, view.y1 - view.y0 + 80);
    ctx.ellipse(x, y, r, r * 0.92, 0, 0, 2 * Math.PI);
    ctx.fill('evenodd');
    ctx.fillStyle = `rgba(255, 240, 200, ${0.13 * k})`;
    ctx.beginPath(); ctx.moveTo(960 - 26, view.y0 - 60); ctx.lineTo(x - r, y); ctx.ellipse(x, y, r, r * 0.92, 0, Math.PI, 0, true); ctx.lineTo(960 + 26, view.y0 - 60); ctx.fill();
  }

  // ---- paper: out of the winner's speaker, then down to the floor --------------------------------------------
  const papers = Array.from({ length: 190 }, (_, i) => {
    const h = heroes[i % heroes.length], a = -Math.PI / 2 + (rnd(i, 1) - 0.5) * 2.7, v = 700 + rnd(i, 2) * 2300;
    return {
      x: h.x, y: floor - (CAB[1] / 2) * big, vx: Math.cos(a) * v * 1.15, vy: Math.sin(a) * v, fall: 250 + rnd(i, 3) * 200, layer: i % 5 ? 0 : 1,
      color: [h.color, '#ff4fd8', '#4dd8ff', '#ffd23f', '#ffffff'][i % 5], kind: i % 9 === 0 ? 'ribbon' : 'bit', turn: rnd(i, 4) * 6, spin: 2 + rnd(i, 5) * 7, rest: floor + 4 + rnd(i, 6) * 34, size: 0.8 + rnd(i, 7) * 0.7,
    };
  });
  function confetti(ctx, t, view, layer) {
    const u = t - time.first;
    if (u < 0) return;
    const drag = 2.6, gone = 1 - Math.exp(-drag * u);
    for (const p of papers) {
      if (p.layer !== layer) continue;
      let y = p.y + (p.vy / drag) * gone + p.fall * (u - gone / drag);
      const x = p.x + (p.vx / drag) * gone + Math.sin(u * 2 + p.turn) * 14;
      const down = y > p.rest;
      if (down) y = p.rest;
      if (y > view.y1 + 40) continue;
      const a = down ? p.turn : p.turn + u * p.spin;
      put(ctx, x, y, { rot: down ? p.turn : a * 0.6, sx: p.size, sy: p.size * (down ? 0.35 : Math.cos(a) || 0.1) }, () => {
        if (p.kind === 'ribbon') ink(ctx, sketch('M-30 0Q-20 -16 -10 0Q0 16 10 0Q20 -16 30 0'), null, 7, p.color);
        else { ctx.fillStyle = p.color; ctx.fillRect(-10, -7, 20, 14); }
      });
    }
  }

  // ---- what it says: "Party points" until the lights come up, then the news ---------------------------------------
  let laid = null;
  function headline(ctx) {   // one big line if it fits, else two that stay clear of the crown
    const one = wrap(ctx, line, { width: 1560, px: 92, max: 1, min: 62 });
    return one.lines.length === 1 ? one : wrap(ctx, line, { width: 1560, px: 62, max: 2, min: 30 });
  }
  function words(ctx, t) {
    laid ??= { title: wrap(ctx, 'Party points', { width: 1500, px: 118, max: 1 }), line: headline(ctx) };
    const out = ramp(t, time.first - 0.05, time.first + 0.2);
    const up = easeBoth(ramp(t, clock0 - 0.95, clock0 - 0.6));
    if (out < 1) put(ctx, 960, lerp(430, 104, up) - 330 * easeIn(out), { sx: lerp(1.7, 1, up) }, () => put(ctx, -960, 0, {}, () => say(ctx, laid.title, 0, t, 0.3)));
    else say(ctx, laid.line, 92, t, time.line);
  }
  return { cues, draw, times: { ...time, land } };
}

// words that slap on one after another, and bob a little
export function say(ctx, { px, lines }, y, t, from) {
  lines.forEach((l, row) => l.words.forEach(w => {
    const at0 = from + w.i * 0.075;
    if (t < at0) return;
    const wide = widthOf(ctx, w.text, px);
    const k = pop(t, at0, 0.32);
    put(ctx, 960 - l.width / 2 + w.x + wide / 2, y + (row - (lines.length - 1) / 2) * px * 1.1 - 5 * Math.abs(Math.sin(t * 2 + w.i * 0.7)), { rot: (rnd(w.i, 9) - 0.5) * 0.05, sx: lerp(1.9, 1, k) }, () => letter(ctx, w.text, px, { line: px * 0.24, drop: px * 0.1 }));
  }));
}

export function crownOn(ctx) {
  ink(ctx, sketch('M-31 2L-37 -31L-18 -18L0 -42L18 -18L37 -31L31 2Q0 11 -31 2Z'), '#ffd23f', 0);
  ink(ctx, sketch('M8 5Q20 5 31 2L37 -31L24 -23Z'), '#eda81c', 0);
  ink(ctx, sketch('M-31 2L-37 -31L-18 -18L0 -42L18 -18L37 -31L31 2Q0 11 -31 2Z'), null, 5);
  for (const [x, y, r, c] of [[0, -9, 6.5, '#ff4fd8'], [-19, -8, 4.5, '#4dd8ff'], [19, -8, 4.5, '#4dd8ff']]) put(ctx, x, y, {}, () => ink(ctx, sketch(oval(r), 0.4), c, 3));
}
function sign(ctx, n) {
  ink(ctx, sketch('M0 14V-40'), null, 11);
  ink(ctx, sketch('M0 14V-40'), null, 4.5, '#d9a066');
  put(ctx, 0, -58, { rot: 0.07 }, () => {
    ink(ctx, sketch(slab(70, 46, 5)), '#fff', 4.5);
    put(ctx, n > 9 ? -20 : -15, 0, {}, () => ink(ctx, sketch('M0 -14L13 2H5V13H-5V2H-13Z', 0.7), '#1fae62', 3));
    put(ctx, n > 9 ? 13 : 14, 0, {}, () => letter(ctx, String(n), 32, { fill: INK }));
  });
}
function cloud(ctx, t) {
  for (let i = 0; i < 5; i++) { const k = (t * 1.6 + i * 0.37) % 1; ctx.globalAlpha = 1 - k; ink(ctx, sketch('M0 0L-2 9', 0.3), null, 4, '#8fd0ff'); put(ctx, -24 + i * 12, 14 + k * 46, {}, () => ink(ctx, sketch('M0 0L-2 9', 0.3), null, 4, '#8fd0ff')); }
  ctx.globalAlpha = 1;
  put(ctx, Math.sin(t * 1.7) * 4, 0, {}, () => ink(ctx, sketch('M-34 12Q-50 8 -42 -8Q-36 -20 -23 -15Q-16 -34 4 -28Q18 -26 21 -14Q38 -20 43 -4Q46 10 33 12Q0 17 -34 12Z'), '#b9c3da', 5));
}
