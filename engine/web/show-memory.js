// A highlight from earlier, drawn: the people it's about carry a giant photo on, the
// flash goes off, and there it is. With nobody left to carry it, it swings in on strings.
//
// memory(beat, { now, title }) → { cues, draw(ctx, t, view) }, like podium() in show-podium.js.
import { INK, TAPE, arc, easeBoth, easeIn, easeOut, fit, font, ink, letter, lerp, mix, oval, pop, put, ramp, ring, rnd, sketch, slab, tape, widthOf, wrap } from './ink.js';
import { colorOf, drawCharacter, idle } from './character.js';
import { say } from './show-podium.js';

const NIGHT = '#2b1150', PAPER = '#fffaf0';
const FLOOR = 1000, HOLD = 838;                   // soles of the feet; the photo's lower edge
const STOP = 1.4, FLASH = 1.75, WRITE = 2.15;

export function memory(b, { now, title }) {
  const cast = b.players.filter(p => p.look !== null).slice(0, 4).map(p => ({ ...p, color: colorOf(p.look) }));
  const color = cast[0]?.color ?? '#c77dff';
  const photo = b.image ? new Image() : null;
  if (photo) photo.src = b.image;
  const cues = [[0.25, 'slap'], [FLASH, 'shutter'], ...(cast.length ? [0.4, 0.62, 0.84, 1.06, 1.28].map(t => [t, 'step']) : [[0.7, 'thud']])];
  cues.sort((x, y) => x[0] - y[0]);
  const names = marks(b.text, cast);

  let laid = null;
  function layout(ctx) {
    const seen = photo?.naturalWidth ? photo.naturalWidth / photo.naturalHeight : 16 / 9;
    if (laid?.seen === seen) return laid;
    const head = wrap(ctx, title, { width: 1500, px: 96, max: 1 });
    const wide = photo ? Math.min(1000, Math.max(780, 470 * seen)) : 860;
    const text = wrap(ctx, b.text, { width: wide - 20, px: 46, max: b.text.length > 105 ? 4 : b.text.length > 60 ? 3 : 2, min: 26 });
    const words = text.lines.length * text.px * 1.18 + 26;
    const tall = 838 - 176 - words - 44;            // what's left for the picture
    const h = photo ? Math.min(tall, wide / seen) : Math.min(tall, 420);
    const w = photo ? h * seen : wide;
    return (laid = { seen, head, text, words, w, h, W: Math.max(w, Math.min(wide, Math.max(...text.lines.map(l => l.width)) + 20)) + 48, H: h + words + 40 });
  }

  function draw(ctx, t, view) {
    const l = layout(ctx);
    room(ctx, t, view);
    const come = easeOut(ramp(t, 0.25, STOP)) * 0.4 + easeBoth(ramp(t, 0.25, STOP)) * 0.6;
    const walking = t < STOP;
    const x = cast.length ? lerp(-1100, 960, come) : 960;
    const step = Math.abs(Math.sin(t * 14));
    const bob = walking && cast.length ? -16 * step : -5 * Math.sin(t * 3.1);
    const drop = cast.length ? 0 : (1 - easeOut(ramp(t, 0.35, 0.8))) * -1100;
    const tilt = -0.018 + (walking && cast.length ? 0.03 * Math.sin(t * 14) : 0.012 * Math.sin(t * 1.55)) + ring(t, cast.length ? STOP : 0.75, 1.5, 2.6) * 0.085;

    // their feet on the floor, the photo over their heads
    const spread = Math.min(l.W * 0.78, 300 * (cast.length - 1));
    const spots = cast.map((p, i) => x + (cast.length > 1 ? (i / (cast.length - 1) - 0.5) * spread : 0));
    if (!cast.length) for (const s of [-1, 1]) {
      ctx.strokeStyle = INK; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(960 + s * l.W * 0.36, view.y0 - 20); ctx.lineTo(960 + s * l.W * 0.38, HOLD - l.H + 30 + drop); ctx.stroke();
    }
    put(ctx, x, HOLD + bob + drop, { rot: tilt }, () => picture(ctx, l, t));
    cast.forEach((p, i) => carrier(ctx, p, i, spots[i], t, { bob, walking, tilt, x }));
    say(ctx, l.head, 92, t, 0.25);
  }

  // the wavy lines that mean "earlier": wild at first, then only breathing
  function room(ctx, t, view) {
    const [a, c] = [mix(color, NIGHT, 0.66), mix(color, NIGHT, 0.54)];
    ctx.fillStyle = a;
    ctx.fillRect(view.x0, view.y0, view.x1 - view.x0, view.y1 - view.y0);
    const swing = 16 + 80 * Math.exp(-2.4 * t), tall = 170, slide = (t * 26) % tall;
    ctx.fillStyle = c;
    for (let y = view.y0 - 2 * tall - slide; y < view.y1 + tall; y += tall) {
      ctx.beginPath();
      for (const [edge, dir] of [[0, 1], [tall / 2, -1]]) for (let i = 0; i <= 24; i++) {
        const at = lerp(view.x0 - 10, view.x1 + 10, dir > 0 ? i / 24 : 1 - i / 24);
        ctx.lineTo(at, y + edge + swing * Math.sin(at / 150 + t * 2.2 * (1 + Math.exp(-2 * t))));
      }
      ctx.fill();
    }
    ctx.fillStyle = mix(color, NIGHT, 0.88);
    ctx.fillRect(view.x0, FLOOR - 22, view.x1 - view.x0, view.y1 - FLOOR + 22);
    ctx.fillStyle = INK;
    ctx.fillRect(view.x0, FLOOR - 25, view.x1 - view.x0, 7);
  }

  function picture(ctx, l, t) {
    const top = -l.H;
    put(ctx, 14, -l.H / 2 + 18, {}, () => ink(ctx, sketch(slab(l.W, l.H, 8), 1.6), 'rgba(18, 7, 31, 0.45)', 0));
    put(ctx, 0, -l.H / 2, {}, () => ink(ctx, sketch(slab(l.W, l.H, 8), 1.6), PAPER, 7));
    const shown = t >= FLASH;
    ctx.save();
    ctx.translate(0, top + 24 + l.h / 2);
    const frame = sketch(slab(l.w, l.h, 5), 1);
    ink(ctx, frame, shown ? '#12071f' : '#3a2b57', 0);
    ctx.clip(frame);
    if (shown && photo?.naturalWidth) ctx.drawImage(photo, -l.w / 2, -l.h / 2, l.w, l.h);
    if (shown && !photo) sticker(ctx, l, t);
    if (!shown) letter(ctx, '?', l.h * 0.5, { fill: '#5d4a86' });
    const flash = 1 - ramp(t, FLASH, FLASH + 0.7);
    if (shown && flash) { ctx.fillStyle = `rgba(255, 255, 255, ${flash})`; ctx.fillRect(-l.w / 2, -l.h / 2, l.w, l.h); }
    ctx.restore();
    put(ctx, 0, top + 24 + l.h / 2, {}, () => ink(ctx, frame, null, 5));
    caption(ctx, l, t, top + 24 + l.h + 20);

    // where it's from, on the tape that holds the corner
    const from = `${b.title}, ${ago(b, now)}`;
    const wide = Math.min(l.W * 0.8, widthOf(ctx, from, 30) + 56);
    put(ctx, -l.W / 2 + wide / 2 - 34, top + 4, { rot: -0.035 }, () => {
      ink(ctx, sketch(tape(wide, 50)), TAPE, 4);
      const f = fit(ctx, from, wide - 44, 30, 18);
      letter(ctx, f.text, f.px, { fill: INK });
    });
    if (photo && b.emoji) {
      const k = pop(t, FLASH + 0.45, 0.4);
      if (t > FLASH + 0.45) put(ctx, l.W / 2 - 22, top + 40, { rot: 0.18 + Math.sin(t * 2.4) * 0.06, sx: k }, () => emoji(ctx, b.emoji, 118));
    }
  }

  // no picture: the emoji it came with, as big as it goes, with a ring of little ones
  function sticker(ctx, l, t) {
    const u = t - FLASH, thump = Math.exp(-5 * ((u / 0.5) % 1));
    for (let i = 8; i >= 0; i--) put(ctx, 0, 0, { sx: (i + ((u * 0.8) % 1)) * 0.8 + 0.01 }, () => ink(ctx, sketch(oval(100, 100, 40), 0.22), (i - Math.floor(u * 0.8)) % 2 ? color : mix(color, INK, 0.13), 0));
    const face = b.emoji || '✨';
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * 2 * Math.PI + u * 0.25, far = easeOut(ramp(u, 0.05, 0.6)) * l.w * 0.4;
      put(ctx, Math.cos(a) * far, Math.sin(a) * far * 0.46, { rot: a + u }, () => emoji(ctx, face, 52 + rnd(i) * 26));
    }
    put(ctx, 0, 0, { sx: pop(t, FLASH, 0.5) * (1 + 0.06 * thump), rot: Math.sin(u * 3.1) * 0.07 }, () => emoji(ctx, face, l.h * 0.62));
  }

  function caption(ctx, l, t, y0) {
    const { px, lines } = l.text;
    lines.forEach((line, row) => {
      const y = y0 + (row + 0.5) * px * 1.18;
      const x0 = -line.width / 2;
      for (const w of line.words) {
        const k = ramp(t, WRITE + w.i * 0.055, WRITE + w.i * 0.055 + 0.16);
        if (!k) continue;
        for (const m of names) {   // a swipe of marker behind each name, in their colour
          const start = l.starts?.[w.i] ?? (l.starts = startsOf(b.text))[w.i];
          const [from, to] = [Math.max(m.from, start), Math.min(m.to, start + w.text.length)];
          if (from >= to) continue;
          const a = widthOf(ctx, w.text.slice(0, from - start), px), z = widthOf(ctx, w.text.slice(0, to - start), px);
          const more = to < m.to && line.words.at(-1) !== w ? l.text.gap : 0;
          ctx.fillStyle = mix(m.color, INK, 0.08);
          ctx.fillRect(x0 + w.x + a - 5, y - px * 0.12, (z - a + 10 + more) * k, px * 0.5);
        }
        put(ctx, x0 + w.x, y + 10 * (1 - k), {}, () => { ctx.globalAlpha = k; letter(ctx, w.text, px, { fill: INK, align: 'left' }); });
      }
    });
  }

  function carrier(ctx, p, i, x, t, { bob, walking, tilt, x: mid }) {
    const life = idle(t, p.look);
    const s = 1.36;
    const phase = t * 14 + i * 1.9;
    const seen = t > FLASH;
    const held = HOLD + bob + (x - mid) * tilt;      // the photo's edge over this one's head
    const reach = (held + 10 - FLOOR) / s + 60;
    const hop = seen ? 0 : walking ? 7 * Math.abs(Math.sin(phase)) : 0;
    drawCharacter(ctx, p.look, {
      ...life, s, x, y: FLOOR - hop, rot: walking ? 0.09 : Math.sin(t * 3.1 + i) * 0.03,
      hands: [[-36, reach], [36, reach]], front: true,
      feet: walking ? [[Math.sin(phase) * 14, -10 * Math.max(0, Math.cos(phase))], [-Math.sin(phase) * 14, -10 * Math.max(0, -Math.cos(phase))]] : [[0, 0], [0, 0]],
      eyes: walking ? [0.9, -0.2] : seen ? [0, -1] : [Math.sin(t * 9) * 0.4, 0],
      mouth: walking ? 'grit' : seen ? 'joy' : 'smile', happy: seen && Math.floor(t * 0.7 + i * 0.5) % 2 === 1, hat: false,
    });
    const k = ramp(t, STOP + 0.1 + i * 0.1, STOP + 0.24 + i * 0.1);
    if (!k) return;
    const f = fit(ctx, p.name, 264, 32, 19);
    const wide = widthOf(ctx, f.text, f.px) + 48;
    put(ctx, x, 1044, { rot: (rnd(p.look, 3) - 0.5) * 0.06, sx: lerp(1.6, 1, k) }, () => { ink(ctx, sketch(tape(Math.round(wide), 48)), p.color, 4.5); letter(ctx, f.text, f.px, { fill: INK }); });
  }

  return { cues, draw };
}

function emoji(ctx, face, px) {
  ctx.font = font(px);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.fillText(face, 0, px * 0.06);
}
// where each of the text's words starts
const startsOf = text => [...text.matchAll(/\S+/g)].map(m => m.index);
// where the players' names stand in the text; a longer name first, so "Al" isn't found in "Alma"
function marks(text, players) {
  const out = [];
  for (const p of [...players].sort((a, b) => b.name.length - a.name.length)) {
    for (let i = text.indexOf(p.name); i >= 0; i = text.indexOf(p.name, i + p.name.length)) {
      const to = i + p.name.length;
      const whole = !/[\p{L}\p{N}]/u.test(text[i - 1] ?? ' ') && !/[\p{L}\p{N}]/u.test(text[to] ?? ' ');
      if (whole && !out.some(m => i < m.to && to > m.from)) out.push({ from: i, to, color: p.color });
    }
  }
  return out;
}
function ago(b, now) {
  const mins = Math.round((now - b.at) / 60000);
  if (!b.tonight) return new Date(b.at).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
  return mins < 2 ? 'just now' : mins < 60 ? `${mins} minutes ago` : mins < 90 ? 'an hour ago' : `${Math.round(mins / 60)} hours ago`;
}
