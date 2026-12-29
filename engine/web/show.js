// The show between two games, on the projector: the podium, and sometimes a
// highlight from earlier. The server decides when and what (director.js startShow,
// scoreboard.js planShow) and sends it as state.show = { id, startedAt, endsAt, beats };
// each beat lasts `seconds`, on the server's clock, so every screen is in step.
//
// It covers the piece that just ended, and stays up until the next one is ready.
import { esc } from './net.js';
import { character, colorOf } from './character.js';

// now(): the server's clock; loudness(): 0..1, this screen's volume (0 when muted)
export function initShow({ el, now, loudness }) {
  const scene = el.querySelector('.scene');
  let show = null;
  let beat = -1;
  let timers = [];
  let fading = 0;

  function play(next) {
    clearTimeout(fading);
    el.classList.remove('hidden', 'fading');
    if (show?.id !== next.id) beat = -1;
    show = next;
    tick();
  }

  function hide() {
    if (!show) return;
    show = null;
    timers.forEach(clearTimeout);
    el.classList.add('fading');
    fading = setTimeout(() => { el.classList.add('hidden'); scene.innerHTML = ''; }, 800);
  }

  // which beat the clock is in; past the last one it stays on it, until hide()
  function tick() {
    if (!show) return;
    let t = (now() - show.startedAt) / 1000;
    let i = 0;
    while (i < show.beats.length - 1 && t >= show.beats[i].seconds) t -= show.beats[i++].seconds;
    if (i === beat) return;
    beat = i;
    timers.forEach(clearTimeout);
    timers = [];
    const b = show.beats[i];
    (b.type === 'podium' ? podium : memory)(b);
  }
  setInterval(tick, 100);

  const at = (seconds, fn) => timers.push(setTimeout(fn, seconds * 1000));

  // ---- the podium: third, second, a drum roll, first, then the line and the rest ------
  const THIRD = 0.7, SECOND = 1.7, ROLL = 2.6, FIRST = 4.1, REST = 5;
  function podium(b) {
    const [first, second, third] = b.rows;
    const stand = (r, place, from) => (r ? `
      <div class="stand at${place}" style="--c:${colorOf(r.look)};--from:${from}s">
        <div class="who"><div class="dancer">${place === 1 ? CROWN : ''}${character(r.look, place === 1 ? 'joy' : place === 2 ? 'smile' : 'flat')}</div></div>
        <div class="block">
          <div class="place">${r.rank}</div>
          <div class="name" style="--len:${Math.max(7, [...r.name].length)}">${esc(r.name)}</div>
          <div class="pts">${r.points}${r.gained && r.gained !== r.points ? `<span class="gain">+${r.gained}</span>` : ''}</div>
        </div>
      </div>` : '');
    const rest = b.rows.slice(3).map((r, i) => `
      <li style="flex-shrink:${[...r.name].length > 8 ? 1 : 0};--from:${(REST + 0.3 + i * 0.12).toFixed(2)}s">
        <span class="n">${r.rank}</span>${character(r.look)}<span class="name">${esc(r.name)}</span><b>${r.points}</b></li>`).join('');
    // with one or two people the drum roll comes sooner
    const early = third ? 0 : second ? SECOND - THIRD : ROLL - THIRD;
    const firstAt = FIRST - early;
    scene.innerHTML = `<div class="podium" style="--early:${early}s">
      <div class="kicker">Party points</div>
      <h1 style="--from:${firstAt + 0.8}s;--len:${[...b.line].length}">${esc(b.line)}</h1>
      <div class="stands">${stand(second, 2, SECOND - early)}${stand(first, 1, firstAt)}${stand(third, 3, THIRD)}</div>
      ${rest ? `<ol class="rest">${rest}${b.more ? `<li class="more" style="--from:${REST + 1}s">+${b.more} more</li>` : ''}</ol>` : ''}
    </div>`;
    if (third) at(THIRD, () => thump(110));
    if (second) at(SECOND - early, () => thump(147));
    at(ROLL - early, () => drumroll(FIRST - ROLL));
    at(firstAt, () => { thump(196); fanfare(); confetti(colorOf(first.look)); });
  }

  // ---- a highlight from earlier ----------------------------------------------------------
  const TITLES = ['Remember this?', 'Let’s go back to this', 'Never forget'];
  function memory(b) {
    const mins = Math.round((now() - b.at) / 60000);
    const when = b.tonight
      ? mins < 2 ? 'just now' : mins < 60 ? `${mins} minutes ago` : mins < 90 ? 'an hour ago' : `${Math.round(mins / 60)} hours ago`
      : new Date(b.at).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
    const cast = b.players.filter(p => p.look !== null).slice(0, 4);
    scene.innerHTML = `<div class="memory${b.image ? '' : ' plain'}">
      <h1>${TITLES[show.id % TITLES.length]}</h1>
      <figure>
        ${b.image ? `<div class="photo"><img src="${esc(b.image)}" alt=""></div>`
          : `<div class="photo emoji" style="background:${colorOf(cast[0]?.look ?? null)}">${esc(b.emoji || '✨')}</div>`}
        <figcaption>${b.image && b.emoji ? `${esc(b.emoji)} ` : ''}${named(b.text, b.players)}</figcaption>
      </figure>
      <div class="sub">${esc(b.title)} · ${esc(when)}</div>
      <div class="cast">${cast.map((p, i) => `<div style="--from:${1.2 + i * 0.15}s">${character(p.look, 'joy')}<span>${esc(p.name)}</span></div>`).join('')}</div>
    </div>`;
    at(0.15, shutter);
  }

  // a player's name in the text, underlined in their colour
  function named(text, players) {
    const p = players.find(x => x.look !== null && text.includes(x.name));
    if (!p) return esc(text);
    const i = text.indexOf(p.name);
    const rest = players.filter(x => x !== p);
    return `${named(text.slice(0, i), rest)}<u style="text-decoration-color:${colorOf(p.look)}">${esc(p.name)}</u>${named(text.slice(i + p.name.length), rest)}`;
  }

  function confetti(color) {
    const box = document.createElement('div');
    box.className = 'confetti';
    const colors = [color, '#ff4fd8', '#4dd8ff', '#ffd66b', '#fff'];
    box.innerHTML = Array.from({ length: 90 }, (_, i) => {
      const a = Math.random() * Math.PI * 2, r = 18 + Math.random() * 34;
      return `<i style="--x:${(Math.cos(a) * r).toFixed(1)}vw;--y:${(Math.sin(a) * r * 0.6 - 14).toFixed(1)}vw;--r:${Math.round(Math.random() * 900 - 450)}deg;--d:${(2.2 + Math.random() * 1.8).toFixed(2)}s;background:${colors[i % colors.length]}"></i>`;
    }).join('');
    scene.appendChild(box);
  }

  // ---- sound: a few synth hits, on this screen's volume --------------------------------
  let ac = null;
  function out(gain) {
    const v = loudness();
    if (!v) return null;
    ac ??= new AudioContext();
    if (ac.state === 'suspended') ac.resume();
    const g = ac.createGain();
    g.gain.value = gain * v;
    g.connect(ac.destination);
    return g;
  }
  function note(dest, freq, when, seconds, { type = 'triangle', gain = 1, slide = null } = {}) {
    const t = ac.currentTime + when;
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + seconds);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + seconds + 0.05);
  }
  function tap(dest, when, gain, hz) {
    const t = ac.currentTime + when;
    const len = Math.round(ac.sampleRate * 0.06);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
    const s = ac.createBufferSource();
    const f = ac.createBiquadFilter();
    const g = ac.createGain();
    f.type = 'bandpass';
    f.frequency.value = hz;
    g.gain.value = gain;
    s.buffer = buf;
    s.connect(f).connect(g).connect(dest);
    s.start(t);
  }
  function thump(freq) {
    const o = out(0.35);
    if (!o) return;
    note(o, freq * 1.6, 0, 0.35, { type: 'sine', slide: freq * 0.5 });
    note(o, freq * 2, 0.03, 0.4, { gain: 0.5 });
  }
  function drumroll(seconds) {
    const o = out(0.5);
    if (!o) return;
    const n = Math.round(seconds * 24);
    for (let i = 0; i < n; i++) tap(o, (i / n) * seconds, 0.25 + 0.75 * (i / n), 320);
  }
  function fanfare() {
    const o = out(0.16);
    if (!o) return;
    for (const [i, chord] of [[0, [392, 494, 587]], [0.16, [392, 494, 587]], [0.32, [523, 659, 784, 1047]]]) {
      for (const f of chord) note(o, f, i, i === 0.32 ? 1.3 : 0.14, { type: 'sawtooth', gain: 0.4 });
    }
  }
  function shutter() {
    const o = out(0.5);
    if (!o) return;
    tap(o, 0, 0.9, 2600);
    tap(o, 0.09, 0.7, 1700);
    [523, 659, 988].forEach((f, i) => note(o, f, 0.3 + i * 0.09, 0.7, { type: 'sine', gain: 0.14 }));
  }

  return { play, hide, get on() { return !!show; } };
}

const CROWN = `<svg class="crown" viewBox="0 0 100 62" aria-hidden="true"><path d="M8 56L2 14L28 32L50 4L72 32L98 14L92 56Z" fill="#ffd23f" stroke="#c98a00" stroke-width="4" stroke-linejoin="round"/><circle cx="50" cy="42" r="6" fill="#ff4fd8"/><circle cx="26" cy="45" r="4" fill="#4dd8ff"/><circle cx="74" cy="45" r="4" fill="#4dd8ff"/></svg>`;
