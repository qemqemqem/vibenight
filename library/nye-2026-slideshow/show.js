// 2026 in Pictures: one full-screen photo and one fact at a time, for as long
// as it's left on. The slides are in slides.json (README.md says how to add one),
// the changes of photo in transitions.js.
//
// Opened on its own, ?slide=<id> starts at a slide and ?transition=<name> uses only that one.
import vn from '/sdk/vibenight.js';
import { TRANSITIONS, STILL, PIECES } from './transitions.js';

const HOLD = 20;           // seconds each photo stays up between changes
const ZOOM = 0.06;         // how much closer (or further) a photo gets while it's up
const SNUG = 1.06;         // a photo this near the screen's shape fills it
const LIFE = HOLD + 9;     // seconds that zoom takes: the hold, a change on each side, and some to spare
const MAX_PIXELS = 2.6e6;  // the photos are 1920 wide, so a 4K canvas would only cost more
const FLASHY = 0.3;        // how often the change of photo is a flashy one
const MEMORY = 'nye-2026-slideshow';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);

// ---- the slides ---------------------------------------------------------------
let slides = await (await fetch('slides.json')).json();
{
  // extra/ holds slides that only this server has (README.md says why). Each goes in after the others from its day,
  // and replaces a slide here with the same id.
  const res = await fetch('extra/slides.json');
  if (!res.ok && res.status !== 404) throw new Error(`extra/slides.json: ${res.status}`);
  const day = s => { const [month, d] = s.date.split(' '); return 100 * MONTHS.indexOf(month) + (Number(d) || 0); };
  const extra = res.ok ? await res.json() : [];
  const ids = new Set(extra.map(s => s.id));
  slides = slides.filter(s => !ids.has(s.id));
  let at = 0;
  for (const s of extra) {
    while (at < slides.length && day(slides[at]) <= day(s)) at++;
    slides.splice(at++, 0, s);
  }
}
{
  const seen = new Set();
  for (const s of slides) {
    const need = ['id', 'date', 'fact', 'source', 'photo', 'place', 'focus', 'credit'].filter(k => !s[k]);
    if (need.length) throw new Error(`slides.json: slide "${s.id}" has no ${need.join(', ')}`);
    if (!['tl', 'tr', 'bl', 'br'].includes(s.place)) throw new Error(`slides.json: "${s.id}" place must be tl, tr, bl or br`);
    if (seen.has(s.id)) throw new Error(`slides.json: two slides are called "${s.id}"`);
    seen.add(s.id);
  }
}

// ---- where the show had got to --------------------------------------------------
// A play lasts a minute or less, so each one carries on from the last.
function recall() {
  if (params.has('slide')) return Math.max(0, slides.findIndex(s => s.id === params.get('slide')));
  try { return Math.max(0, slides.findIndex(s => s.id === localStorage.getItem(MEMORY))); }
  catch (e) { console.warn('No storage here, so the show starts from the first slide:', e.message); return 0; }
}
function remember(i) {
  try { localStorage.setItem(MEMORY, slides[i % slides.length].id); } catch { /* recall() has said so */ }
}

// ---- WebGL --------------------------------------------------------------------
const canvas = $('show');
const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
if (!gl) throw new Error('This slideshow needs WebGL 2, and this browser has none');

const SCREEN = `#version 300 es
out vec2 vP;
void main() { vP = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.; gl_Position = vec4(vP * 2. - 1., 0., 1.); }`;

let programs;   // name → { prog, u }
function program(vert, frag) {
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]]) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src); gl.compileShader(sh); gl.attachShader(prog, sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(sh));
    gl.deleteShader(sh);
  }
  gl.linkProgram(prog);
  const u = {};
  for (let i = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) {
    const { name } = gl.getActiveUniform(prog, i);
    u[name] = gl.getUniformLocation(prog, name);
  }
  return { prog, u };
}
function buildPrograms() {
  programs = { still: program(SCREEN, STILL), pieces: program(PIECES.vert, PIECES.frag) };
  for (const [name, t] of Object.entries(TRANSITIONS)) programs[name] = program(SCREEN, t.frag);
  gl.bindVertexArray(gl.createVertexArray());
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
}
buildPrograms();

function upload(pic, bitmap) {
  pic.w = bitmap.width; pic.h = bitmap.height;
  pic.tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, pic.tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  bitmap.close();
}

async function bitmapOf(slide) {
  const res = await fetch(slide.photo, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${slide.photo}: ${res.status}`);
  return createImageBitmap(await res.blob());
}
const makePic = i => ({ i, slide: slides[i], tex: null, w: 1, h: 1, age: 0, closer: Math.random() < .5 });

// Where the screen sits on the photo: centre and size, in photo coordinates. The whole
// photo shows, with room beside or above it if it's another shape, and it zooms slowly
// towards the slide's focus point, or back out from it.
function crop(pic) {
  const r = canvas.width / canvas.height / (pic.w / pic.h);   // over 1: the screen is the wider one
  const snug = Math.max(r, 1 / r) < SNUG;
  const acrossFits = snug ? r > 1 : r < 1;     // the photo is exactly as wide as the screen, or exactly as tall
  const full = acrossFits ? [1, 1 / r] : [r, 1];
  const pose = zoom => {
    const size = full.map(s => s / zoom);
    return [...pic.slide.focus.map((f, k) => size[k] >= 1 ? .5 : Math.min(1 - size[k] / 2, Math.max(size[k] / 2, f))), ...size];
  };
  const t = Math.min(1, pic.age / LIFE), k = pic.closer ? t : 1 - t, whole = pose(1), close = pose(1 + ZOOM);
  return whole.map((v, n) => v + (close[n] - v) * k);
}

function draw(name, a, b, p, seed = 0) {
  const { prog, u } = programs[name];
  gl.useProgram(prog);
  for (const [unit, pic, tex, cropU, lod] of [[0, a, 'uA', 'uCropA', 'uLodA'], [1, b, 'uB', 'uCropB', 'uLodB']]) {
    if (!pic) continue;
    const c = crop(pic);
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, pic.tex);
    gl.uniform1i(u[tex], unit);
    gl.uniform4fv(u[cropU], c);
    gl.uniform1f(u[lod], Math.max(0, Math.log2(pic.w * c[2] / canvas.width)));
  }
  gl.uniform1f(u.uP, p);
  gl.uniform1f(u.uT, clock % 1000);
  gl.uniform1f(u.uSeed, seed);
  gl.uniform1f(u.uAsp, canvas.width / canvas.height);
  gl.uniform1f(u.uHigh, canvas.height);
  if (name === 'pieces') {
    const rows = 22, cols = Math.round(rows * canvas.width / canvas.height);
    gl.uniform2f(u.uGrid, cols, rows);
    gl.enable(gl.BLEND);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, cols * rows);
    gl.disable(gl.BLEND);
  } else {
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

let live = false;          // on screen (false until the engine starts us)

// ---- keeping up on a slow machine -----------------------------------------------
// Without a GPU the canvas gets fewer pixels, counted separately for the photo and
// the transitions: a photo that's barely moving looks better sharp than smooth. It gets
// them back after `need` smooth goes, and each time that turns out too soon it waits
// twice as long before trying again.
const SCALES = [1, .75, .5, .35];
const meter = (slow, steps) => ({ slow, steps, step: 0, ms: 16, frames: 0, time: 0, good: 0, need: 1 });
const pace = { hold: meter(85, 2), turn: meter(48, 3) };   // slow: ms a frame that's too many
let mode = 'hold';
function setMode(m) {
  const was = pace[mode];
  if (was.step && was.time > 500 && was.ms < 38 && ++was.good >= was.need) { was.step--; was.good = 0; }
  mode = m;
  Object.assign(pace[m], { ms: 16, frames: 0, time: 0 });
  resize();
}
function measure(ms) {
  const q = pace[mode];
  if (!live || ++q.frames < 4) return;      // a resize or an upload makes the first few slow
  q.time += ms;
  q.ms += (Math.min(ms, 160) - q.ms) * .15;
  if (q.time > 700 && q.ms > q.slow && q.step < q.steps) {
    Object.assign(q, { step: q.step + 1, ms: 16, frames: 0, time: 0, good: 0, need: Math.min(16, q.need * 2) });
    resize();
  }
}
function resize() {
  const px = innerWidth * innerHeight * devicePixelRatio ** 2;
  const scale = devicePixelRatio * Math.min(1, Math.sqrt(MAX_PIXELS / px)) * SCALES[pace[mode].step];
  const w = Math.max(2, Math.round(innerWidth * scale)), h = Math.max(2, Math.round(innerHeight * scale));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  gl.viewport(0, 0, w, h);
}

// ---- the words ------------------------------------------------------------------
const caption = $('caption'), scrim = $('scrim');
let place = 'bl', spoken = null;   // the corner, and the photo the words belong to
function say(pic) {
  const slide = pic.slide;
  spoken = pic;
  place = slide.place;
  caption.dataset.place = scrim.dataset.place = place;
  $('date').textContent = slide.date;
  $('fact').textContent = slide.fact;
  caption.classList.toggle('long', slide.fact.length > 130);
  vn.source(slide.fact, slide.source);
  const c = slide.credit;
  $('note').textContent = slide.note ?? '';
  $('credit').textContent = `${c.label ?? 'Photo'}: ${c.author}, ${c.licence}`;
  shrinkWrap();
  placeCaption();
  caption.getBoundingClientRect();   // so the entrance starts from here
  caption.classList.add('on'); scrim.classList.add('on');
}
// The browser gives wrapped text its full width even when every line is shorter.
// Fit the box to the lines, so a caption on the right really sits at the right.
function shrinkWrap() {
  caption.style.width = '';
  // beside a tall photo, the words fit in the room next to it
  const room = (innerWidth - innerHeight * spoken.w / spoken.h) / 2 / innerWidth;
  caption.style.maxWidth = room > .2 ? `${room * 100 - 6.5}vw` : '';
  const lines = [...caption.children].flatMap(p => {
    const range = document.createRange();
    range.selectNodeContents(p);
    return [...range.getClientRects()].map(r => r.width);
  });
  caption.style.width = `${Math.ceil(Math.max(...lines)) + 1}px`;
}
function hush() { caption.classList.remove('on'); scrim.classList.remove('on'); }

// Keep clear of what the engine draws over us: the title tag, the votes, the join code.
function placeCaption() {
  const H = innerHeight, bottom = place[0] === 'b';
  let gap = H * (bottom ? .11 : .07);
  caption.style.setProperty('--low', `${H * .11}px`);
  caption.style.setProperty('--high', `${H * .07}px`);
  const me = caption.getBoundingClientRect();
  for (const name of ['info', 'votes', 'qr']) {
    const r = vn.overlays?.[name];
    if (!r || r.x > me.right + 16 || r.x + r.w < me.left - 16) continue;
    if (bottom && r.y + r.h > H * .55) gap = Math.max(gap, H - r.y + H * .025);
    if (!bottom && r.y < H * .45) gap = Math.max(gap, r.y + r.h + H * .025);
  }
  caption.style.setProperty(bottom ? '--low' : '--high', `${Math.min(gap, H * .5)}px`);
}
vn.onOverlays(placeCaption);
addEventListener('resize', () => { resize(); shrinkWrap(); placeCaption(); });

// ---- the show -------------------------------------------------------------------
let clock = 0;             // seconds since the page loaded
let ending = false;        // the engine is moving on: stay on this photo
let cur, next = null;      // the photo that's up, and the one after it once it's loaded
let held = 0;              // seconds the current photo has been up
let turn = null;           // the change in progress: { name, p, seed, said }
let request = 0;           // which fetchNext() is the latest one

async function load(i) {
  const pic = makePic(i);
  upload(pic, await bitmapOf(pic.slide));
  return pic;
}
// Slide i, or the first one after it that will load. While a photo is already up
// there's no hurry: it waits longer each time, so the show outlasts a server restart.
async function loadFrom(i, { patient }) {
  for (let miss = 0; ; miss++) {
    try { return await load((i + miss) % slides.length); }
    catch (e) {
      console.error('Skipping a slide:', e);
      if (patient) await new Promise(r => setTimeout(r, Math.min(30, 2 ** miss) * 1000));
      else if (miss + 1 === slides.length) throw new Error('None of the photos would load');
    }
  }
}
const following = i => (i + 1) % slides.length;
function dropNext() { request++; if (next) gl.deleteTexture(next.tex); next = null; }
async function fetchNext(i = following(cur.i)) {
  dropNext();
  const mine = request, pic = await loadFrom(i, { patient: true });
  if (mine === request) next = pic; else gl.deleteTexture(pic.tex);
}

// Mostly quiet changes, with a flashy one now and then. Each kind goes through all
// of its own, in a shuffled order, before any comes round again.
const bags = { quiet: [], flashy: [] };
let lastTurn = null;
function pickTransition() {
  if (params.has('transition')) return params.get('transition');
  const kind = Math.random() < FLASHY ? 'flashy' : 'quiet';
  if (!bags[kind].length) {
    bags[kind] = Object.keys(TRANSITIONS).filter(n => !!TRANSITIONS[n].quiet === (kind === 'quiet'))
      .map(n => [Math.random(), n]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    if (bags[kind][0] === lastTurn) bags[kind].push(bags[kind].shift());
  }
  return lastTurn = bags[kind].shift();
}
function startTurn() {
  turn = { name: pickTransition(), p: 0, seed: Math.random(), said: false };
  hush();
  setMode('turn');
}
function endTurn() {
  gl.deleteTexture(cur.tex);
  cur = next; next = null; turn = null; held = 0;
  remember(cur.i);
  setMode('hold');
  fetchNext();
}

function step(dt) {
  clock += dt;
  cur.age += dt;
  if (!turn) {
    if (live) held += dt;
    if (held > HOLD / 2 && !cur.seen) { cur.seen = true; remember(following(cur.i)); }   // cut off sooner, it comes back in the next play
    if (held >= HOLD && next && !ending) startTurn();
  }
  if (turn) {
    next.age += dt;
    turn.p = Math.min(1, turn.p + dt / TRANSITIONS[turn.name].seconds);
    if (turn.p > .74 && !turn.said) { turn.said = true; say(next); }
    if (turn.p >= 1) endTurn();
  }
}
function render() {
  if (!turn) return draw('still', null, cur, 1);
  draw(turn.name, cur, next, turn.p, turn.seed);
  if (TRANSITIONS[turn.name].pieces) draw('pieces', cur, next, turn.p, turn.seed);
}

// A laptop that sleeps or switches GPU can take the context away. Build it all again.
let lost = false;
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; });
canvas.addEventListener('webglcontextrestored', async () => {
  buildPrograms();
  if (turn) { cur = next; turn = null; held = 0; if (!caption.classList.contains('on')) say(cur); }
  dropNext();
  upload(cur, await bitmapOf(cur.slide));
  lost = false;
  setMode('hold');
  fetchNext();
});

// For the tests: jump about, and hold a change half way.
const show = globalThis.slideshow = {
  slides, transitions: Object.keys(TRANSITIONS), frozen: false, pace, canvas,
  get state() { return { slide: cur.slide.id, next: next?.slide.id ?? null, turn: turn && { name: turn.name, p: turn.p }, held, clock }; },
  // Put slide `id` up at once, `age` seconds into its movement.
  async jump(id, age = 6) {
    this.frozen = true;
    const pic = await load(slides.findIndex(s => s.id === id));
    dropNext();
    gl.deleteTexture(cur.tex);
    cur = pic; cur.age = age; turn = null; held = 0; say(pic); setMode('hold'); render(); fetchNext();
  },
  // Stop part way through a change from the current slide to `id`.
  async freeze(name, p, id, seed = .37) {
    this.frozen = true;
    if (next?.slide.id !== id) await fetchNext(slides.findIndex(s => s.id === id));
    turn = { name, p, seed, said: false }; next.age = p * 2.5;
    p > .74 ? say(next) : hush();
    setMode('turn'); render();
  },
};

cur = await loadFrom(recall(), { patient: false });
await Promise.all([document.fonts.load('40px Shrikhand'), document.fonts.load('650 40px Bricolage')]);
setMode('hold');
say(cur);
render();
remember(cur.i);
fetchNext();

vn.onStart(() => { live = true; });
vn.onEnd(() => { ending = true; });
let last = 0;
vn.loop(() => {
  const now = performance.now(), ms = last ? now - last : 16;
  last = now;
  if (lost) return;
  if (ms < 1000) measure(ms);
  if (!show.frozen) step(Math.min(ms, 250) / 1000);
  if (!lost) render();
});
vn.ready();
