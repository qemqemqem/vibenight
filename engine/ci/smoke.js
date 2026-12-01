#!/usr/bin/env node
// Smoke test: load each piece in a real (headless) projector page with fake
// phones mashing buttons, and fail on load failures, uncaught errors, crashes,
// or a blank screen.
//
//   node engine/ci/smoke.js <slug> [<slug>…] [--library DIR] [--seconds N] [--shots DIR] [--report FILE] [--headed]
//
// The piece's code runs only inside Chromium; Node never imports it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import WebSocket from 'ws';
import { createVibeServer } from '../server/server.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export async function smoke(slugs, { libraryDir = path.join(ROOT, 'library'), seconds = 10, shots = null, headed = false, log = console.log } = {}) {
  const browser = await chromium.launch({
    headless: !headed,
    args: ['--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader'],
  });
  const results = [];
  try {
    for (const slug of slugs) {
      log(`\n▶ ${slug}`);
      const r = await smokeOne(browser, slug, { libraryDir, seconds, shots, log });
      results.push(r);
      log(r.ok ? `  ✅ ${slug} passed` : `  ❌ ${slug} failed:\n${r.problems.map(p => `     - ${p}`).join('\n')}`);
    }
  } finally {
    await browser.close();
  }
  return results;
}

async function smokeOne(browser, slug, { libraryDir, seconds, shots, log }) {
  const problems = [];
  const warnings = [];
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vibenight-smoke-'));
  const server = createVibeServer({
    port: 0, piecesPort: 0, bind: '127.0.0.1',
    libraryDir, dataDir, adminKey: 'smoke', statsFile: null, scanMs: 600_000,
    publicUrl: 'http://127.0.0.1/',
    // long outros so the result of this play is still there when we read it
    director: { only: slug, idleRate: 1, lobbySeconds: 3, readyTimeoutSeconds: 25, resultSeconds: 600, noticeSeconds: 600, transitionSeconds: 600 },
    log: () => {},
  });
  const urls = await server.start();
  const piece = server.director.pieces.get(slug);
  const bots = [];
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  const result = { slug, ok: false, problems, warnings, screenshot: null };

  try {
    if (!piece) { problems.push(`no folder library/${slug}`); return result; }
    if (!piece.manifest) { problems.push(...piece.errors.map(e => `vibe.yaml: ${e}`)); return result; }
    const m = piece.manifest;

    page.on('console', msg => {
      if (msg.type() === 'error') warnings.push(`console.error: ${msg.text().slice(0, 300)}`);
    });
    page.on('pageerror', e => problems.push(`projector page error: ${e.message}`));

    await page.goto(`${urls.host}&autostart=1`);

    // Fake phones
    if (m.players) {
      const n = Math.min(m.players.max, Math.max(m.players.min, 2));
      for (let i = 0; i < n; i++) bots.push(bot(urls.port, i, m));
    }

    const play = async () => (await fetch(`http://127.0.0.1:${urls.port}/api/play`)).json();
    const deadline = Date.now() + 40_000;
    let p = await play();
    while (Date.now() < deadline && !(p && (p.phase === 'playing' || p.phase === 'outro'))) {
      await sleep(250);
      p = await play();
    }
    if (!p || (p.phase !== 'playing' && p.phase !== 'outro')) {
      problems.push(`never started playing (phase: ${p?.phase ?? 'none'})`);
      return result;
    }
    log(`  playing with ${p.players} fake player(s); watching for ${seconds}s`);

    let shot = null;
    const watchUntil = Date.now() + seconds * 1000;
    const shotAt = Date.now() + Math.min(seconds * 1000 * 0.6, 6000);
    while (Date.now() < watchUntil) {
      await sleep(250);
      p = await play();
      if (!shot && Date.now() >= shotAt && p.phase === 'playing') shot = await screenshot(page);
      if (p.phase !== 'playing') break;
    }
    if (!shot && p.phase === 'playing') shot = await screenshot(page);
    await sleep(1500);   // let any last report (e.g. a heartbeat timeout) land
    p = await play();

    if (!p.ready) problems.push('never called vn.ready()');
    if (p.reason === 'Crashed') problems.push('crashed (see errors below)');
    for (const e of p.errors) problems.push(`uncaught error: ${e}`);
    if (p.phase === 'outro' && p.reason && p.reason !== 'Crashed') warnings.push(`ended early: ${p.reason}`);

    if (shot) {
      if (shots) {
        fs.mkdirSync(shots, { recursive: true });
        result.screenshot = path.join(shots, `${slug}.png`);
        fs.writeFileSync(result.screenshot, shot.png);
      }
      result.thumb = shot.thumb;
      if (shot.stddev < 2) problems.push(`the screen looks blank (pixel spread ${shot.stddev.toFixed(2)})`);
    } else {
      warnings.push('ended before a screenshot could be taken');
    }
  } catch (e) {
    problems.push(`smoke test error: ${e.message}`);
  } finally {
    for (const b of bots) b.stop();
    await context.close();
    await server.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
  result.ok = problems.length === 0;
  return result;
}

async function screenshot(page) {
  // hide every engine overlay so only the piece itself counts
  await page.addStyleTag({ content: '#info,#votes,.timebar,#pace,#result,#card,#qr,#toasts,#reactions,#paused{display:none!important}' });
  await sleep(100);
  const png = await page.screenshot();
  const { stddev, jpeg } = await page.evaluate(async b64 => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 96; c.height = 54;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, 96, 54);
    const d = ctx.getImageData(0, 0, 96, 54).data;
    let sum = 0, sum2 = 0;
    const n = d.length / 4;
    for (let i = 0; i < d.length; i += 4) {
      const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      sum += l; sum2 += l * l;
    }
    const t = document.createElement('canvas');
    t.width = 640; t.height = 360;
    t.getContext('2d').drawImage(img, 0, 0, 640, 360);
    return { stddev: Math.sqrt(Math.max(0, sum2 / n - (sum / n) ** 2)), jpeg: t.toDataURL('image/jpeg', 0.82).split(',')[1] };
  }, png.toString('base64'));
  return { png, stddev, thumb: Buffer.from(jpeg, 'base64') };
}

const REACTIONS = ['🔥', '😂', '🤯', '❤️', '👏', '😱', '🎉', '💀'];

// A fake phone: joins, sends random input and the occasional reaction.
function bot(port, i, m) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const id = `smokebot-${i}-${Math.random().toString(36).slice(2, 8)}`;
  let timer = null;
  let joinedPlay = 0;
  ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', role: 'phone', id, name: `Bot ${i + 1}` })));
  ws.on('message', raw => {
    const msg = JSON.parse(raw);
    const s = msg.state;
    if (!s?.play) return;
    if (joinedPlay !== s.play.playId && ['intro', 'lobby', 'playing'].includes(s.phase)) {
      joinedPlay = s.play.playId;
      ws.send(JSON.stringify({ t: 'join' }));
    }
  });
  let t = 0;
  timer = setInterval(() => {
    // (pad/touch input every tick; an emoji reaction every few seconds to exercise vn.onReact)
    if (ws.readyState !== 1) return;
    t++;
    let d;
    if (m.controller === 'touchpad') {
      d = { type: 'touch', phase: t % 10 === 0 ? 'start' : 'move', x: Math.random(), y: Math.random() };
    } else if (m.controller.endsWith('.html')) {
      d = null; // custom controllers send piece-specific data; bots don't fake it
    } else {
      d = { type: 'pad', x: Math.sin(t / 7 + i), y: Math.cos(t / 11 + i), a: t % 4 < 3, b: t % 13 === 0, buttons: [t % 4 < 3, t % 13 === 0, t % 5 === 0] };
    }
    if (d) ws.send(JSON.stringify({ t: 'in', d }));
    if (t % 45 === i * 7) ws.send(JSON.stringify({ t: 'react', e: REACTIONS[t % REACTIONS.length] }));
  }, 66);
  return { stop: () => { clearInterval(timer); ws.close(); } };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

export function report(results) {
  const lines = [];
  const ok = results.every(r => r.ok);
  lines.push(ok ? '### ✅ Smoke test: OK' : '### ❌ Smoke test: failed');
  lines.push('');
  for (const r of results) {
    lines.push(`**${r.slug}**: ${r.ok ? 'passed' : 'failed'}`);
    for (const p of r.problems) lines.push(`- ❌ ${p}`);
    for (const w of r.warnings.slice(0, 8)) lines.push(`- ⚠️ ${w}`);
  }
  return lines.join('\n') + '\n';
}

// CLI
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = { slugs: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--library') opt.libraryDir = path.resolve(args[++i]);
    else if (a === '--seconds') opt.seconds = Number(args[++i]);
    else if (a === '--shots') opt.shots = path.resolve(args[++i]);
    else if (a === '--report') opt.report = path.resolve(args[++i]);
    else if (a === '--headed') opt.headed = true;
    else opt.slugs.push(a);
  }
  if (!opt.slugs.length) {
    console.error('usage: node engine/ci/smoke.js <slug> [...] [--library DIR] [--seconds N] [--shots DIR] [--report FILE]');
    process.exit(2);
  }
  const results = await smoke(opt.slugs, opt);
  const md = report(results);
  if (opt.report) fs.writeFileSync(opt.report, md);
  process.exit(results.every(r => r.ok) ? 0 : 1);
}
