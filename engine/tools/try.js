#!/usr/bin/env node
// npm run try -- <slug> [--phones 2] [--bots 4] [--seconds 20] [--shots 5,10,15] [--size 1920x1080]
//                       [--thumbnail] [--script my-test.mjs] [--headed] [--gpu] [--lobby 20] [--no-idle-end]
// --lobby: lobby length (the harness default is 3 s) · --no-idle-end: scripted matches won't be ended for "no input"
// --seed N: fix the play's random seed (vn.random / Math.random), e.g. to get the same track every run
// --gpu renders with this machine's GPU (when headless Chromium can get it), for realistic thumbnails.
//
// A quick real session: projector, phone pages that join and fuzz the
// controller, bots, and clean screenshots (engine overlays hidden) saved to
// .data/shots/<slug>-<seconds>s.png. --thumbnail saves the last shot as
// library/<slug>/thumbnail.jpg. --script runs your own file instead:
//   export default async function (h) { await h.phones[0].join(); … }   (see engine/tools/harness.js)
// Exits non-zero if anything threw errors.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startHarness } from './harness.js';
import { screenshot } from '../ci/smoke.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const o = { slug: null, phones: 2, bots: 0, seconds: 20, shots: null, size: '1280x720', thumbnail: false, script: null, headed: false };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--phones') o.phones = Number(args[++i]);
  else if (a === '--bots') o.bots = Number(args[++i]);
  else if (a === '--seconds') o.seconds = Number(args[++i]);
  else if (a === '--shots') o.shots = args[++i].split(',').map(Number);
  else if (a === '--size') o.size = args[++i];
  else if (a === '--thumbnail') o.thumbnail = true;
  else if (a === '--script') o.script = path.resolve(args[++i]);
  else if (a === '--headed') o.headed = true;
  else if (a === '--gpu') o.gpu = true;
  else if (a === '--lobby') o.lobby = Number(args[++i]);
  else if (a === '--no-idle-end') o.noIdleEnd = true;
  else if (a === '--seed') o.seed = Number(args[++i]);
  else o.slug = a;
}
if (!o.slug) {
  console.error('usage: npm run try -- <slug> [--phones 2] [--bots 4] [--seconds 20] [--shots 5,10,15] [--size 1920x1080] [--thumbnail] [--script file.mjs] [--headed]');
  process.exit(2);
}
const [w, hgt] = o.size.split('x').map(Number);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const director = {};
if (o.lobby) director.lobbySeconds = o.lobby;
if (o.noIdleEnd) director.idleEndSeconds = 0;
if (Number.isFinite(o.seed)) director.seed = o.seed;
const h = await startHarness({ slug: o.slug, phones: 0, bots: o.bots, headed: o.headed, gpu: o.gpu, viewport: { width: w, height: hgt }, director });
const m = h.manifest();
if (!m) { console.error(`library/${o.slug}: ${h.director.pieces.get(o.slug)?.errors.join('; ') ?? 'not found'}`); await h.close(); process.exit(1); }
const phones = m.players ? Math.min(o.phones, m.players.max) : 0;
for (let i = 0; i < phones; i++) await h.addPhone();
console.log(`▶ ${o.slug}: ${phones} phone page(s), ${o.bots} bot(s)`);

let last = null;
try {
  if (o.script) {
    const mod = await import(pathToFileURL(o.script).href);
    await mod.default(h);
  } else {
    await h.waitPhase(['intro', 'lobby', 'playing']);
    for (const p of h.phones) await p.join();
    const phase = await h.waitPhase(['playing', 'outro']);
    console.log(`  phase: ${phase}`);
    const t0 = Date.now();
    const shotTimes = o.shots ?? [Math.round(o.seconds / 2), o.seconds];
    const fuzz = Promise.all(h.phones.map(p => p.fuzz(o.seconds).catch(() => {})));
    const dir = path.join(ROOT, '.data', 'shots');
    fs.mkdirSync(dir, { recursive: true });
    for (const s of shotTimes) {
      await sleep(Math.max(0, t0 + s * 1000 - Date.now()));
      last = await screenshot(h);
      const file = path.join(dir, `${o.slug}-${s}s.png`);
      fs.writeFileSync(file, last.png);
      const p = h.play();
      console.log(`  ${s}s: ${path.relative(process.cwd(), file)} · phase ${p?.phase} · ${p?.players} players · pace ${p?.rate}×`);
    }
    await fuzz;
  }
} finally {
  if (o.thumbnail && last) {
    fs.writeFileSync(path.join(ROOT, 'library', o.slug, 'thumbnail.jpg'), last.thumb);
    console.log(`  thumbnail: library/${o.slug}/thumbnail.jpg`);
  }
  const p = h.play();
  const errs = [...new Set([...h.errors, ...(p?.errors ?? []).map(e => `piece: ${e}`)])];
  console.log(errs.length ? `\n❌ errors:\n${errs.map(e => `   - ${e}`).join('\n')}` : '\n✅ no errors');
  await h.close();
  process.exit(errs.length ? 1 : 0);
}
