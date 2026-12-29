// Test harness: a real server, a headless projector, real phone pages and bots,
// with helpers. Used by the smoke test and `npm run try`; import it in your own
// scripts too:
//
//   import { startHarness } from '../../engine/tools/harness.js';
//   const h = await startHarness({ slug: 'my-piece', phones: 2, bots: 4 });
//   await h.phones[0].join();
//   await h.phones[0].fuzz(5);              // random taps and drags on its controller
//   await h.phones[1].drag([[0.2, 0.5], [0.8, 0.5]]);   // points in 0..1 of the controller
//   await h.phones[1].react('🎉');
//   console.log(await h.phones[0].status()); // the controller's status line
//   await h.shot('.data/shots/me.png');      // projector, engine overlays hidden
//   h.play();                                // { phase, slug, ready, errors, players, rate, … }
//   await h.restart();                       // a fresh play of the piece
//   console.log(h.errors);                   // page errors from the projector, phones and piece
//   await h.close();
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createVibeServer } from '../server/server.js';
import { bot } from '../ci/bots.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));
export const OVERLAYS_CSS = '#info,#votebox,.timebar,#pace,#result,#card,#qr,#toasts,#reactions,#paused,#forge-strip,#forge-alert,#show{display:none!important}';
export const CHROMIUM_ARGS = ['--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader'];

export async function startHarness({
  slug,
  libraryDir = path.join(ROOT, 'library'),
  phones = 0,
  bots = 0,
  headed = false,
  viewport = { width: 1280, height: 720 },
  director = {},
  browser: sharedBrowser = null,
  gpu = false,
} = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vibenight-harness-'));
  const server = createVibeServer({
    port: 0, piecesPort: 0, bind: '127.0.0.1',
    libraryDir, dataDir, adminKey: 'harness', statsFile: null, scanMs: 600_000,
    publicUrl: 'http://127.0.0.1/',
    director: { only: slug, idleRate: 1, lobbySeconds: 3, ...director },
    log: () => {},
  });
  const urls = await server.start();
  const d = server.director;
  const errors = [];
  d.on(ev => { if (ev.type === 'pieceError') errors.push(`piece: ${ev.message}`); });

  const gpuArgs = ['--enable-gpu', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=gl-egl'];
  const browser = sharedBrowser ?? await chromium.launch({ headless: !headed, args: gpu ? [...CHROMIUM_ARGS, ...gpuArgs] : CHROMIUM_ARGS });
  const hostCtx = await browser.newContext({ viewport });
  const host = await hostCtx.newPage();
  host.on('pageerror', e => errors.push(`projector: ${e.message}`));
  await host.goto(`${urls.host}&autostart=1`);

  const manifest = () => d.pieces.get(slug)?.manifest ?? null;
  const phoneList = [];
  for (let i = 0; i < phones; i++) phoneList.push(await openPhone(browser, urls, i, errors));
  const botList = Array.from({ length: bots }, (_, i) => bot(urls.port, i + 100, { getManifest: manifest }));

  const h = {
    server, urls, director: d, host, phones: phoneList, bots: botList, errors, browser,
    manifest,
    async addPhone() { const p = await openPhone(browser, urls, phoneList.length, errors); phoneList.push(p); return p; },
    addBots(n, behaviour) { for (let i = 0; i < n; i++) botList.push(bot(urls.port, botList.length + 100, { getManifest: manifest, behaviour })); },
    play() {
      const p = d.play;
      if (!p) return null;
      return { playId: p.playId, slug: p.slug, phase: d.phase, ready: p.ready, errors: p.errors, reason: p.reason, result: p.result, players: p.players.size, rate: p.rate, progress: p.progress, total: p.total,
        points: [...p.points].map(([id, n]) => ({ name: p.known.get(id), points: n })), highlights: p.highlights };
    },
    async waitPhase(phases, ms = 60_000) {
      const want = [].concat(phases);
      const t0 = Date.now();
      while (Date.now() - t0 < ms) {
        if (want.includes(d.phase)) return d.phase;
        await sleep(100);
      }
      return d.phase;
    },
    async restart() { d.admin('play', slug); await sleep(300); },
    /** Screenshot the projector with the engine's overlays hidden. Returns the PNG buffer. */
    async shot(file = null, { clean = true } = {}) {
      const style = clean ? await host.addStyleTag({ content: OVERLAYS_CSS }) : null;
      await sleep(60);
      const png = await host.screenshot(file ? { path: file } : {});
      if (style) await style.evaluate(el => el.remove());
      return png;
    },
    async close() {
      for (const b of botList) b.stop();
      for (const p of phoneList) await p.context.close();
      await hostCtx.close();
      if (!sharedBrowser) await browser.close();
      await server.stop();
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
  return h;
}

async function openPhone(browser, urls, i, errors) {
  const names = ['Ada', 'Bo', 'Cy', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal'];
  const name = names[i % names.length];
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true });
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(`phone ${name}: ${e.message}`));
  // errors inside the controller iframe surface as console errors
  page.on('console', m => { if (m.type() === 'error' && /controller|library\//.test(m.location()?.url ?? '')) errors.push(`controller (${name}): ${m.text().slice(0, 200)}`); });
  await page.goto(`http://localhost:${urls.port}/?id=harness-phone-${i}-0000&name=${name}`);

  const ctl = () => page.frames().find(f => /\/sdk\/pads\/|\/library\//.test(f.url()));
  const box = async () => page.locator('#pad-body iframe').boundingBox();
  const at = async ([x, y]) => { const b = await box(); return [b.x + x * b.width, b.y + y * b.height]; };

  return {
    page, context, name,
    /** Tap Join (or "Play along") if it's offered; opens the controller. */
    async join() {
      if (await page.isVisible('#join')) await page.click('#join');
      await page.waitForSelector('#pad-body iframe', { timeout: 10_000 }).catch(() => {});
      await sleep(600);
    },
    frame: ctl,
    /** Tap at a point given in 0..1 of the controller area. */
    async tap(pt) { const [x, y] = await at(pt); await page.mouse.click(x, y); },
    /** Drag through points given in 0..1 of the controller area. */
    async drag(points, { stepMs = 30 } = {}) {
      const [x0, y0] = await at(points[0]);
      await page.mouse.move(x0, y0);
      await page.mouse.down();
      for (const pt of points.slice(1)) {
        const [x, y] = await at(pt);
        await page.mouse.move(x, y, { steps: 4 });
        await sleep(stepMs);
      }
      await page.mouse.up();
    },
    /** Random taps, drags and button presses on the controller for `seconds`. */
    async fuzz(seconds = 5) {
      const end = Date.now() + seconds * 1000;
      let n = 0;
      while (Date.now() < end) {
        n++;
        const f = ctl();
        if (!f || !(await box())) { await sleep(200); continue; }
        const buttons = await f.locator('button:visible').all().catch(() => []);
        if (buttons.length && n % 3 === 0) {
          await buttons[n % buttons.length].click({ timeout: 1000 }).catch(() => {});
        } else if (n % 2) {
          const r = () => 0.1 + Math.random() * 0.8;
          await this.drag([[r(), r()], [r(), r()], [r(), r()]], { stepMs: 15 });
        } else {
          await this.tap([0.1 + Math.random() * 0.8, 0.1 + Math.random() * 0.8]);
        }
        await sleep(120);
      }
    },
    async react(e = '🎉') {
      if (await page.isVisible('#pad')) await page.click('#pad-back');
      await page.click(`[data-react="${e}"]`);
    },
    /** The controller's status line text (built-in pads), or ''. */
    async status() { return (await ctl()?.locator('.pk-status').textContent().catch(() => '')) ?? ''; },
  };
}
