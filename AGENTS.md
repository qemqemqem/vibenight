# vibenight: instructions for coding agents

vibenight plays a rotation of small web pieces (visuals, toys, games) on a big
screen. Everyone's phone is a remote, and a game controller when a piece wants one.
People add pieces by opening pull requests. A PR that passes the checks merges
on its own and shows up on the screen within a minute.

**If you're adding or changing a piece, work only inside `library/<your-slug>/`.**
Everything else (the engine) belongs to the maintainers listed in
`.github/MAINTAINERS`. CI refuses PRs that touch it.

## Quick start

```bash
npm install
npm run new -- my-piece        # creates library/my-piece/ from the starter template
npm run dev -- my-piece        # loops your piece; open the printed "Dev view" URL
npm run check -- my-piece      # the same checks CI runs (needs: npx playwright install chromium)
git checkout -b my-piece && git add library/my-piece && git commit -m "Add my-piece"
git push -u origin my-piece && gh pr create --fill
```

The dev view shows the projector with virtual phones beside it. Click a phone,
then use arrows/WASD and Z/X. You can also open the piece directly at
`http://localhost:7071/library/my-piece/`. Standalone, the SDK fakes a host:
the keyboard is player 1 and the mouse acts as a touchpad.

## What a piece is

A folder `library/<slug>/` (slug: lowercase letters, digits, dashes) with:

- `vibe.yaml`: metadata (below). Required.
- `index.html`: the page shown full-screen on the projector. It must import the SDK and call `vn.ready()`.
- Anything else you need: JS, images, sounds, models. No build step: the files are served as they are.
- Optional: your own phone controller page (see Phone controllers).

Limits: 10 MB per file, 30 MB per piece, 500 files, no symlinks or submodules.

## vibe.yaml

```yaml
title: Neon Snake                  # required, ≤ 60 chars, shown on screen
author: your-github-login          # required; must be the PR author for a new piece
description: Snakes eat light.     # required, ≤ 280 chars

# How long it stays on screen
ends: timer        # timer: the engine moves on after `seconds` (default)
                   # self:  you call vn.end() when done (e.g. race over); `seconds` is a safety cap
seconds: 30        # timer: 10–300 (default 30) · self: 20–600 (default 300)

# Phones. Leave both keys out for a watch-only piece.
controller: joystick   # none | joystick | dpad | touchpad | buttons | my-controller.html
buttons: [Jump, Fire]  # labels for the joystick/dpad A/B buttons, or the list for `buttons`
players:               # optional; with a controller and no players block: drop-in, up to 32
  min: 1               # needs at least this many to start (0 = fine with nobody)
  max: 8
  join: lobby          # lobby: a join countdown runs over your piece before it starts
                       # anytime: people drop in and out whenever
  lobby_seconds: 20    # 5–60

# How it's introduced on the big screen
intro:
  style: overlay       # overlay: an info box over your running piece (default)
                       # card: a full-screen title card first · none: just a small title tag
  seconds: 15          # overlay 3–30 (default 15) · card 2–10 (default 5)
  hint: Tilt to steer  # one line on how to play, ≤ 120 chars
# (shorthand: `intro: card` sets only the style)

# Optional
editors: [a-friend]    # others who may edit this folder; ["*"] lets anyone
tags: [particles]
entry: index.html      # the page to load (default index.html)
notes: anything        # free text for humans; ignored by the engine
```

Unknown keys are errors, so typos surface.

**The intro:** the overlay and the card show your `title`, `@author`,
`description`, and a how-to-play line (how to join, plus your `hint`). The
overlay sits in the lower-left over your running piece, and its time counts
against `seconds`. Afterwards it shrinks to a faint title tag.

**Picking `ends`:** use `timer` for visuals and toys. Use `self` for games with a
natural end, and call `vn.end({ winner })` when it comes; `seconds` is only the
fallback. Phones can vote to skip anything, or vote "linger" (timer pieces get
more time) or "again" (self-ending pieces replay).

## The SDK (`/sdk/vibenight.js`)

```js
import vn from '/sdk/vibenight.js';

const c = vn.canvas();              // full-window 2D canvas: c.ctx, c.width, c.height (CSS px, tracks resizes)
// vn.canvas({ context: 'webgl2' }) for a GL canvas (you handle the DPR scale then)

vn.onJoin(p => { /* p = { id, name, color, index } */ });
vn.onLeave(p => { });
vn.onInput((p, input) => {
  // input.type === 'pad'    → { x, y, a, b, buttons }   x/y in -1..1, y positive = down
  // input.type === 'touch'  → { phase: 'start'|'move'|'end', x, y }   x/y in 0..1
  // input.type === 'custom' → { data }   from your own controller page
});
vn.pad(p.id);                       // latest pad state, for polling in your loop
vn.players;                         // players right now
vn.onStart(({ players }) => { });   // play begins (after any lobby); late registration still fires
vn.onEnd(() => { });                // about 1 s before you're removed: fade out, stop sounds
vn.onReact((emoji, name) => { });   // audience reactions: one of 🔥 😂 🤯 ❤️ 👏 😱 🎉 💀
                                    // (the engine already floats each one, with the sender's name, over your piece)

vn.loop((dt, t) => { });            // rAF loop; dt in seconds (capped at 0.1)
vn.timeLeft();                      // seconds until the engine moves on
vn.toPhone(p.id, { text: 'Lap 2/3' });   // built-in controllers show `text`; your own get any data ('*' = all players)
vn.vibrate(p.id, 40);
vn.end({ winner: 'Ada', message: 'Photo finish!', scores: [{ name: 'Ada', score: 3, color: '#f55' }] });

vn.audio();                         // shared AudioContext, already resumed
vn.tone(440, 0.1, { type: 'square', gain: 0.15, slide: 880 });   // quick synth blip
vn.rng(42);                         // seeded random → () => [0, 1); vn.rng() seeds from the clock
vn.palette;                         // the player colours
vn.ready();                         // REQUIRED, once you're loaded
```

Rules of thumb:

- **Call `vn.ready()`** once you're set up. The engine waits for it before fading
  you in and starting your clock. Without it, you're skipped after 20 s.
- **Don't block the main thread.** The SDK sends a heartbeat every second; 8 s
  of silence and you're skipped.
- **Uncaught errors get reported** to the engine, and to your phone if you
  entered your GitHub login there. An error thrown inside `vn.loop` stops the loop
  and counts as a crash.
- **Fill the window and handle resizes.** The projector is probably 1920×1080
  (16:9), but don't assume it. `vn.canvas()` handles this for you. Resizing a
  canvas resets its context state (transform, `imageSmoothingEnabled`, fonts),
  so set that state each frame rather than once.
- **Sound is on.** Keep it reasonable, and stop it in `vn.onEnd`.
- **No players is normal.** Look good with zero players (attract mode), and
  cope with players joining and leaving at any time.
- **Draw your own scores and names**: the engine's overlays stay out of the
  way, apart from a small title tag in the lower-left and an info box when you start.

## Libraries

Vendored, so no internet is needed: `import * as THREE from '/vendor/three.module.min.js';`
CDN imports (esm.sh, unpkg, jsdelivr) work when the venue has internet, but
vendoring a copy into your folder is safer.

## Phone controllers

What a player sees on their phone, under the engine's thin top bar (back button,
title, their name and colour), belongs entirely to your piece.

- Built-ins (`controller: joystick | dpad | buttons | touchpad`) are ordinary pages in
  `engine/sdk/pads/`. They send `pad` or `touch` input and show any `{ text }` you send with `vn.toPhone`.
- To make your own, set `controller: controller.html` (any .html path in your folder):

```html
<!doctype html>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<link rel="stylesheet" href="/sdk/padkit.css">
<body>
<script type="module">
  import vnc from '/sdk/controller.js';
  import { joystick, buttons, statusLine, playerColor } from '/sdk/padkit.js';
  playerColor();                       // CSS var --me = this player's colour
  statusLine(document.body);           // shows { text } from vn.toPhone
  const row = document.createElement('div');
  row.style.cssText = 'flex:1;display:flex';
  document.body.append(row);
  joystick(row);                       // sends pad x/y
  buttons(row, ['Boost']);             // sends pad a / buttons[0]
  vnc.onReady(({ player, piece }) => { /* player.name, player.color */ });
  vnc.onMessage(d => { /* data from vn.toPhone(p.id, d) */ });
  // vnc.send(anyData) → onInput(p, { type: 'custom', data })
  // vnc.pad({ x, y, a, b, buttons }) · vnc.touch(phase, x, y) · vnc.vibrate(ms)
</script>
```

Open `http://localhost:7071/library/<slug>/controller.html` directly to build it;
`vnc` logs what it would send.

## How CI decides

`vibenight/policy` (engine/ci/policy-core.js):
- Every changed file is under `library/<slug>/`.
- A new piece's `author` is the PR author.
- An existing piece is changed only by its author or `editors`, and only the author changes `author`/`editors`.
- `vibe.yaml` is valid, the entry file (and controller page) exist, and the size limits hold.

`vibenight/smoke` (engine/ci/smoke.js): loads the piece in a headless projector
page with fake phones mashing buttons (and sending the odd reaction) for about
10 s. It fails on: never calling `vn.ready()`, uncaught errors, freezing, or a
blank screen (with the engine's overlays hidden).

If both pass, the PR merges itself, usually about 5 minutes after you push. A
bot comment on the PR explains any failure.

## Engine layout (for maintainers)

```
engine/server/   director.js (rotation state machine) · hub.js (WebSockets) · server.js (HTTP) · manifest.js (vibe.yaml contract)
engine/web/      host.* (projector) · index.html + phone.* (phones) · dev.html (projector + virtual phones)
engine/sdk/      vibenight.js (piece SDK) · controller.js + padkit.* + pads/ (phone controllers)
engine/ci/       policy-core.js · policy.js · smoke.js
engine/tools/    new-piece.js · check.js
engine/test/     node --test
deploy/          running it on a server
```

`npm test` runs the unit tests.
