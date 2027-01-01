#!/usr/bin/env node
// Smoke test: load each piece in a real (headless) projector page with fake
// phones, and fail on load failures, uncaught errors, crashes, freezes or a
// blank screen.
//
//   node engine/ci/smoke.js <slug> [<slug>…] [--library DIR] [--seconds N] [--shots DIR] [--report FILE] [--headed]
//
// Players: WebSocket bots for built-in controllers (up to 10 for big games);
// pieces with their own controller page get two real phone pages that join and
// fuzz the controller (random taps, drags, button presses).
// The piece's code runs only inside Chromium; Node never imports it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { startHarness, CHROMIUM_ARGS } from '../tools/harness.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function smoke(slugs, { libraryDir = path.join(ROOT, 'library'), seconds = 10, shots = null, headed = false, log = console.log } = {}) {
  const browser = await chromium.launch({ headless: !headed, args: CHROMIUM_ARGS });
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
  const result = { slug, ok: false, problems, warnings, screenshot: null, thumb: null };
  const h = await startHarness({
    slug, libraryDir, browser,
    // long outros so the result of this play is still there when we read it
    director: { readyTimeoutSeconds: 50, resultSeconds: 600, noticeSeconds: 600, transitionSeconds: 600 },
  });
  const consoleErrors = [];
  h.host.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 300)); });
  try {
    const piece = h.director.pieces.get(slug);
    if (!piece) { problems.push(`no folder library/${slug}`); return result; }
    if (!piece.manifest) { problems.push(...piece.errors.map(e => `vibe.yaml: ${e}`)); return result; }
    const m = piece.manifest;
    if (m.enabled === false) {
      warnings.push('skipped: enabled: false (it stays out of rotation until you turn it on, and gets checked then)');
      log('  skipped (enabled: false)');
      result.ok = true;
      return result;
    }
    const custom = m.controller.endsWith('.html');

    if (m.players) {
      if (custom) for (let i = 0; i < Math.min(2, m.players.max); i++) await h.addPhone();
      else h.addBots(Math.min(m.players.max, m.players.max >= 8 ? 10 : Math.max(m.players.min, 2)));
    }
    h.addBots(1, 'react'); // an audience member who only sends reactions
    if (custom) {
      await h.waitPhase(['intro', 'lobby', 'playing'], 15_000);
      for (const p of h.phones) await p.join();
    }

    const phase = await h.waitPhase(['playing', 'outro']);
    let p = h.play();
    if (phase !== 'playing' && phase !== 'outro') {
      problems.push(`never started playing (phase: ${phase})`);
      return result;
    }
    log(`  playing with ${p.players} player(s)${custom ? ' (real phones fuzzing the controller)' : ''}; watching for ${seconds}s`);

    const fuzzing = custom ? Promise.all(h.phones.map(ph => ph.fuzz(seconds).catch(e => warnings.push(`fuzz: ${e.message}`)))) : null;
    let shot = null;
    const watchUntil = Date.now() + seconds * 1000;
    const shotAt = Date.now() + Math.min(seconds * 1000 * 0.6, 6000);
    while (Date.now() < watchUntil) {
      await sleep(250);
      p = h.play();
      if (!shot && Date.now() >= shotAt && p.phase === 'playing') shot = await screenshot(h);
      if (p.phase !== 'playing') break;
    }
    await fuzzing;
    if (!shot && h.play().phase === 'playing') shot = await screenshot(h);
    await sleep(1500);   // let any last report (e.g. a heartbeat timeout) land
    p = h.play();

    if (!p.ready) problems.push('never called vn.ready()');
    if (p.reason === 'Crashed') problems.push('crashed (see errors below)');
    for (const e of p.errors) problems.push(`uncaught error: ${e}`);
    for (const e of h.errors.filter(e => !e.startsWith('piece:'))) problems.push(e);
    if (p.phase === 'outro' && p.reason && p.reason !== 'Crashed') warnings.push(`ended early: ${p.reason}`);
    for (const e of consoleErrors) warnings.push(`console.error: ${e}`);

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
    await h.close();
  }
  result.ok = problems.length === 0;
  return result;
}

// Clean projector screenshot, its pixel spread (blank check) and a 640x360 JPEG thumbnail.
export async function screenshot(h) {
  const png = await h.shot();
  const { stddev, jpeg } = await h.host.evaluate(async b64 => {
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

// What to do about each kind of failure, in plain words (the PR comment shows these).
const FIXES = [
  [/never loaded the vibenight SDK/, 'Your entry page has to load the SDK: `import vn from \'/sdk/vibenight.js\'` in a module script.'],
  [/never called vn\.ready|never started playing/, 'Call `vn.ready()` once your piece has set itself up. The engine gives up after 45 s, so keep the setup before it short.'],
  [/stopped responding|frozen/, 'Something blocked the page for 8 s (a long loop, or loading everything synchronously). Split the work up, or move it to a worker.'],
  [/looks blank/, 'The screenshot about 6 s in was one flat colour. Draw something from the start. CI\'s browser has no GPU, so WebGL runs slowly in software there: make sure it still draws.'],
  [/uncaught error|crashed|projector:|phone |controller \(/, 'Your code threw an error; the message above says what. Run it with `npm run dev -- <slug>` and watch the browser console.'],
];

export function report(results) {
  const lines = [];
  const ok = results.every(r => r.ok);
  lines.push(ok ? '### ✅ Smoke test: OK' : '### ❌ Smoke test: failed');
  lines.push('');
  for (const r of results) {
    lines.push(`**${r.slug}**: ${r.ok ? 'passed' : 'failed'}`);
    for (const p of r.problems) lines.push(`- ❌ ${p}`);
    for (const w of r.warnings.slice(0, 8)) lines.push(`- ⚠️ ${w}`);
    if (r.ok) continue;
    const fixes = FIXES.filter(([re]) => r.problems.some(p => re.test(p))).map(([, fix]) => fix.replace('<slug>', r.slug));
    lines.push('', '**How to fix it:**');
    for (const f of fixes) lines.push(`- ${f}`);
    lines.push(`- Run the same test on your machine: \`npm run check -- ${r.slug}\`.`);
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
