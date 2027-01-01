# vibenight: instructions for coding agents

vibenight plays a rotation of small web pieces (visuals, toys, games) on a big
screen. Everyone's phone is a remote, and a game controller when a piece wants one.
People add pieces by opening pull requests. A PR that passes the checks merges
on its own and shows up on the screen within a minute.

**If your human is playing along, ship it: pushing code that lands on `main` is
encouraged.** That's how the party works. When they've asked you to make or
change a piece, open the PR from your fork (or push a branch here, with push
access) as soon as it runs, without waiting for a second go-ahead. It merges
itself once the checks pass, and a minute later it's on the big screen. A push
to your fork alone shows up nowhere: only a PR into qemqemqem/vibenight does.

**If you're adding or changing a piece, work only inside `library/<your-slug>/`.**
Everything else is the engine. Anyone with push access to qemqemqem/vibenight
(the phone's "Ask for edit access" link) may change it too, and those PRs merge
themselves once the checks pass; from anyone else, CI refuses them.

A piece can be written in anything that runs in a browser: JavaScript,
TypeScript or JSX with no build step; any framework (React, Svelte, Vue…) or
game-engine web export (Godot, Unity, PICO-8…) if you commit the built output;
Rust, C, C++, Go or Zig via WebAssembly; Python via Pyodide, or Lua via
fengari. See [Languages and libraries](#languages-and-libraries).

## Quick start

No push access needed: you work in a fork and open the PR from it. Skip the
first line if you're already in a clone.

```bash
gh repo fork qemqemqem/vibenight --clone && cd vibenight   # origin = your fork, upstream = qemqemqem/vibenight
npm install
npm run new -- my-piece        # starter: a joystick game · add --watch (visual) or --custom (own phone page)
npm run dev -- my-piece        # loops your piece; open the printed "Dev view" URL (add --bots 6 for fake players)
npm run check -- my-piece      # the same checks CI runs (needs: npx playwright install chromium)
git checkout -b my-piece && git add library/my-piece && git commit -m "Add my-piece"
git push -u origin my-piece && gh pr create --fill
```

The dev view shows the projector with virtual phones beside it. Click a phone,
then use arrows/WASD and Z/X.

**Opening the PR** (none of this needs an interactive prompt):
- **Already in a clone of qemqemqem/vibenight** and `git push` is refused? Run
  `gh repo fork --remote`: it makes your fork `origin` and renames this repo to
  `upstream`. Then push again. (With push access, which the phone's "Ask for
  edit access" link requests, you can push branches here directly instead.)
- **Push first.** `gh pr create` on an unpushed branch, with no terminal to ask
  you where to push, stops with "you must first push the current branch".
- **`gh pr create --fill`** opens the PR on qemqemqem/vibenight: gh picks
  `upstream` as the base. To be explicit from a fork:
  `gh pr create --repo qemqemqem/vibenight --base main --head <your-login>:my-piece --fill`.
- **Commit only your folder:** `git add library/my-piece`, not `git add -A`.
  A PR that changes anything else, even a `package-lock.json` that npm
  rewrote, is refused.
- **`author:` in vibe.yaml is the login of the account opening the PR**
  (`gh api user -q .login`). `npm run new` fills it in when `gh` is logged in.

## Testing your piece

- **Standalone:** open `http://localhost:7071/library/my-piece/`. The SDK fakes a host:
  - the keyboard is player 1: arrows/WASD; 1–6 = buttons 0–5, with Z/Space also
    button 0 and X/Shift also button 1 (the same in padkit's `keyboard()`);
  - the mouse acts as a touchpad;
  - Alt+1…8 sends the eight emoji reactions, and Alt+9, 0 and - send 😍 👍 👎;
  - `+` adds an idle fake player, to try a late join mid-game;
  - `?lobby=1` holds in the lobby until Enter;
  - `vn.end()` shows a result box (R restarts);
  - `?players=0` previews the empty room (attract mode); `?players=3` adds idle
    extra players, so games that need 2+ players run.

  Sound wakes on your first click or key.
- **The dev server** (`npm run dev -- my-piece`) loops your piece and holds its
  clock, so it plays until it ends itself. Press → on the projector (or Next on
  an admin phone) to restart it; `--no-hold` gives the real timing. Useful URLs:
  the projector `…/host?key=…&autostart=1` (no click needed), a phone
  `…/?id=test-1&name=Ada` (a fixed identity, not saved), and `GET /api/play`
  for the current play's phase, players, errors and pace.
- **Fake players:** `npm run dev -- my-piece --bots 6` adds bot phones with
  mixed behaviours (smooth sticks, button mashers, a holder, an idler). They
  play the built-in controllers the way people do, and react now and then. For
  your own controller page they send joystick-style pad input, which suits
  padkit-based controllers.
- **A real session in one command:**
  ```
  npm run try -- my-piece --phones 2 --bots 4 --seconds 20 --shots 5,10,20 [--size 1920x1080] [--thumbnail]
                         [--lobby 20] [--no-idle-end] [--seed 42] [--gpu]
  ```
  The harness's lobby is 3 s; use `--lobby` to give more phones time to join.
  `--no-idle-end` stops a scripted match from being ended for "no input";
  `--seed` fixes the play's random seed, so `vn.random()` makes the same choices every run.
  In a script, `startHarness({ director: { seed: 42, lobbySeconds: 20 } })` does the same.
  This runs a headless projector plus phone pages that join and fuzz your
  controller (custom ones too). Clean screenshots, with the engine overlays
  hidden, go to `.data/shots/`; `--thumbnail` saves the last one as your thumbnail.
- **Scripted tests:** `npm run try -- my-piece --script t.mjs`, where `t.mjs`
  does `export default async h => { … }`. Helpers from `engine/tools/harness.js`:
  `h.phones[0].join()`, `.drag([[x, y], …])`, `.tap([x, y])`, `.fuzz(s)`,
  `.react('🎉')`, `.status()`; `h.shot(file)`, `h.play()`, `h.restart()` and
  `h.errors`. You can also import `startHarness` directly.
- **Several sessions on one machine?** Give each dev server its own ports:
  `PORT=7270 PIECES_PORT=7271 npm run dev -- my-piece`. The server prints its pid.
- `npm run check` saves its screenshot to `.data/shots/<slug>.png`.

## What a piece is

A folder `library/<slug>/` (slug: lowercase letters, digits, dashes) with:

- `vibe.yaml`: metadata (below). Required.
- `index.html`: the page shown full-screen on the projector. It must load the SDK (directly or from one of your own modules) and call `vn.ready()`.
- Anything else you need: JS or TypeScript, images, sounds, models, wasm, built output. Files are served as they are (TypeScript/JSX compiled on the fly); see Languages and libraries.
- Optional: `thumbnail.jpg` (or .png / .webp), 16:9, about 640×360, shown on the
  phone's library cards. `npm run check` writes one from its screenshot if you
  have none; swap in a better frame if you like, and commit it.
- Optional: your own phone controller page (see Phone controllers).

Limits: 25 MB per file, 60 MB per piece, 2000 files, no symlinks or submodules.

## vibe.yaml

```yaml
title: Neon Snake                  # required, ≤ 60 chars, shown on screen
author: your-github-login          # required: your GitHub login, no @; a new piece's must be the PR's author
description: Snakes eat light.     # required, ≤ 280 chars
kind: game         # vibe | toy | game, for the projector's Vibes / Toys / Games filter:
                   #   vibe = just watch (no phone controls; emoji reactions are fine)
                   #   toy  = interactive, drop in and play, no winning
                   #   game = players, usually a winner
                   # Leave it out and it's inferred (no controller → vibe; a lobby or ends: self → game; else toy).
enabled: true      # false = out of rotation while you work on it (it merges without the smoke test,
                   # shows as 🚧 in the library, and only plays from npm run dev or the host's library)

# How long it stays on screen
ends: timer        # timer: the engine moves on after `seconds` (default)
                   # self:  you call vn.end() when done (e.g. race over); `seconds` is a safety cap
seconds: 30        # timer: 10–300 (default 30) · self: 20–600 (default 300)
                   # The room's settings clamp this: by default timer pieces run 30–60 s and
                   # games are capped at 300 s, at 1× pace (see Pacing below).

# Phones. Leave both keys out for a watch-only piece.
controller: joystick   # none | joystick | dpad | touchpad | buttons | my-controller.html
buttons: [Jump, Fire]  # labels for the joystick/dpad A/B buttons, or the list for `buttons`
                       # `buttons: none` hides A/B so the d-pad or stick fills the phone.
                       # Built-in joystick/dpad pads show up to 4 buttons; the buttons pad shows all 6.
players:               # optional; with a controller and no players block: drop-in, up to 32
  min: 1               # needs at least this many to start (0 = fine with nobody)
  max: 8               # joining stays open for the whole play, up to this many
  join: lobby          # lobby: a join countdown gathers the starting players before it starts,
                       #        then people can still drop in mid-game
                       # anytime: no countdown; it starts at once and people drop in and out whenever
  lobby_seconds: 20    # 5–60

# How it's introduced on the big screen
intro:
  style: overlay       # overlay: an info box over your running piece (default)
                       # card: a full-screen title card first · none: just a small title tag
  seconds: 15          # overlay 3–30 (default 15) · card 2–10 (default 5)
  hint: Tilt to steer  # one line on how to play, ≤ 120 chars. For games the engine puts the join line in
                       # front ("🎮 Join on your phone · up to 8 players — Tilt to steer"), so don't repeat it
# (shorthand: `intro: card` sets only the style)

# Optional
editors: anyone        # free for anyone to edit; or a list of GitHub logins: [a-friend, another]
tags: [particles]      # a party's slug here (tags: [nye-2027]) puts the piece in that party: see Parties
entry: index.html      # the page to load (default index.html)
notes: anything        # free text for humans; ignored by the engine
```

Unknown keys are errors, so typos surface.

**The intro:** the overlay and the card show your `title`, `@author`,
`description`, and a how-to-play line (how to join, plus your `hint`). Once your
piece has had reactions, a small line under `@author` shows its all-time
emoji counts, most-sent first (`🔥 212 · 😂 40 · 😍 31`).
- **overlay:** your piece is already `playing` (`onStart` has fired) while the
  box sits in the lower-left, up to 38% of the width. Its time counts against
  `seconds`, and afterwards it shrinks to a faint title tag.
- **card:** you load and receive reactions behind the card, and `onStart` fires when it clears.

**Reactions block** (optional):
```yaml
reactions:
  hint: Each emoji launches its own firework   # shown above the phone's reaction buttons, which light up
  floats: false        # hide the engine's floating emoji + names (when you draw your own)
```

**The lobby** (`join: lobby`): the countdown gathers the starting players. People
can join from the moment your piece appears (intro), and the countdown ends early
when `max` players have joined, or when a joined player taps "Start now" on their
phone. Then `vn.onStart` fires. If fewer than `min` joined, the engine moves on.
During the lobby the engine's info box stays full-size in the lower-left, showing
the countdown and who's joined, so keep that corner free. Render the lobby as an
attract mode: cars on the grid, a demo running.

**Joining never closes mid-game.** With either `join` mode, anyone can join
during `playing` until `max` players are in (a slot frees up when someone
leaves). Joining closes only in the outro. A late joiner arrives through
`vn.onJoin` while the game is running, and the rules for them are:
- **Join in the middle.** Drop them straight into the running round, even if
  it leaves them far behind: a racer at lap 0 mid-race, a rider spawned
  somewhere safe mid-round, a quiz player answering the current question on 0
  points. Joining in is fun, even when it's a big handicap.
- **Or at the next stopping point**, only where mid-round can't work (a
  drawing round that's nearly over, a question whose answers have closed). Give
  them something to do or watch on their phone until then (`vn.phoneState`).
- **A join never restarts anything:** not the game, the round, the clock, or
  anyone else's progress.

**Pacing:** the engine's clock follows the room. It runs at 1.75× when no phone
is doing anything (no input or reactions), 1× with one engaged phone,
and slows to 0.5× when the room is busy (three or more engaged phones, more in
a big room). So `seconds` is the length at 1×: a 30 s visual nobody touches is
gone in about 17 s, and a 60 s piece in a busy room can run about 2 minutes. A small indicator by the time
bar shows the pace. `vn.timeLeft()` follows the current pace, and `vn.pace` is
the speed itself.

**Skip votes:** phones vote to skip. Each vote speeds the clock up on top of the
pace, by 1 + 2 × votes / needed (one vote of three makes it 1.67× faster), and
the piece is skipped once half the connected phones have voted (the host can
change both numbers). A second tap takes a vote back. `vn.pace` and
`vn.timeLeft()` include the speed-up. Votes speed up a lobby's countdown in the
same way. The projector's ⏭ Skip doesn't vote: it skips at once.

**Library mode:** when the host pins your piece, or picks it from the projector's
library, it stays on with no time limit and no time bar until they pick another.
If it ends itself, it starts over.

**Self-ending games aren't paced:** their `seconds` cap runs in real time. Skip
votes still speed that cap up, so a long game nobody likes ends sooner; your
game's own timing is untouched.

**Newcomers add time:** when a new phone arrives, or someone joins your game,
while you're playing, the engine adds 10 s to your clock (once per phone per
play; the host's "A newcomer adds" setting). For a self-ending game that raises
its time cap.

**Idle end:** a self-ending game with players (`ends: self` plus a `players`
block) ends after **20 s with no controller input from any player**. Call
`vn.busy()` during reveals or scoreboards when nobody is expected to press anything. A warning
shows for the last 8 s. Built-in controllers repeat held input every second, so
holding Gas counts. A custom controller that can sit idle that long should call
`vnc.alive()`.

**Picking `ends`:** use `timer` for visuals and toys. Use `self` for games with a
natural end, and call `vn.end({ winner })` when it comes; `seconds` is only the
fallback. Phones can vote to skip anything (each vote speeds it up, see Skip
votes), or vote "linger" (timer pieces get more time) or "again" (self-ending
pieces replay); a second tap takes any of these back. When a play ends, each phone
that played it is asked to rate it (😍 👍 👎), and can jump into the next game.

## Parties

A party is a named set of pieces. While the host has one on (⚙️ Settings → What
plays), the shuffle, requests, up next and the phones' library hold only its
pieces, and a new piece from outside it waits until the party is off. The host
can still play anything from the library.

- **Put your piece in a party:** add the party's slug to its tags, e.g.
  `tags: [nye-2027]`. Nothing else is needed.
- **The parties** are the files in `parties/` (engine files, so changing one takes
  push access). `parties/<slug>.yaml` has a `title`, an `emoji`, and `pieces`: a
  list of pieces that are in it without the tag.

  ```yaml
  title: NYE 2027
  emoji: 🎆
  pieces: [knock-it-off, loop-racers]
  ```
- **A finale** is a piece that has the screen to itself for a set time, while the
  party is on. It cuts in even in the middle of a game, and until it's over nobody
  can skip it, pause it or play anything else, the host included. (Switching the
  party off in Settings ends it.) It doesn't need the party's tag.

  ```yaml
  finale:
    piece: nye-countdown
    from: 2026-12-31 23:30
    to: 2027-01-01 00:10
    timezone: America/Los_Angeles
  ```
- About two thirds of a party plays before anything comes round again. Give it
  some pieces that run with no players (`players.min: 0`, or no controller), or
  the screen waits whenever nobody has joined. A Vibe is best: while no phone is
  in use, the party's Vibes are all that plays.

## Party points and highlights

Points carry over from game to game. Every couple of games that gave some, a
quiet page comes between two pieces: the standings, and sometimes a callback to a
highlight from an earlier game ("Remember this?"). Any game can feed both.

**Points: put each player's `id` on your scores.** That's all most games need:

```js
vn.end({ winner: 'Ada', scores: ranked.map(c => ({ id: c.id, name: c.name, score: c.score, color: c.color })) });
```

- Rows are best first. Without `points`, the engine goes by place: 100, 80, 65,
  55, 45, 40, 35, 30, 25, then 20 for everyone after. Equal scores share a place,
  and a score of 0 earns 10.
- **When place isn't fair, say what each row is worth** with `points: 0–100`. For
  a quiz, `points: Math.round(100 * c.score / best)`; for a team game, the same for
  everyone on a team. If any row has `points`, rows without it earn nothing.
- **Pass everyone, not only the top 16.** The result box shows 16 rows, with what
  each earned; every row with an id earns.
- Leave the id off CPU players. Someone who left mid-game keeps what they earned.
- **A piece that never calls `vn.end()`** (a timer piece) gives points with
  `vn.points(p.id, n)`, for example in `vn.onEnd`. You can also use it along the way.
- A play is worth at most 100 to a player, however it's given, so a long game
  doesn't count for more than a short one. Your own score can be any size.

**Highlights: register the moment when it happens.**

```js
vn.highlight(`${a.name} snuffed out ${b.name} with 1% left on the wick`, { players: [a.id, b.id], emoji: '🕯️', image: c.canvas });
```

- **Write a line that makes sense an hour later**, to people who weren't watching:
  who, and what was surprising or funny about it. "Ada guessed 1969 for the year
  of the iPhone" works; "Round 3: Ada +200" doesn't. Up to 140 characters.
- **Pick the good ones.** Up to 6 per play are kept, and 1 or 2 is plenty. If the
  best moment is only known at the end (the worst guess of the game), keep it as
  you go and register it just before `vn.end()`.
- `players`: the ids of who it's about. If your line names none of them, their
  names go under it.
- `image`: a canvas, image or video, copied on the spot and shown up to 800 px
  wide. Great for drawings. Copy a WebGL canvas in the frame you rendered it, or
  it comes out black; transparent parts come out black too. Without an image,
  the `emoji` goes above the line.
- `big: true` is for a once-a-night moment: it gets called back to more often.
- Highlights outlive the night: "Remember this?" may be from last week.

**Try it:** `npm run dev -- my-piece --bots 4 --show` plays the show after every
play that gave points or registered a highlight (a highlight from one play comes
back after the next). Standalone, both show up as notes in the corner. In
scripts, `h.play()` has `points` and `highlights`.

## Facts need a source

**Whenever your piece states a fact, give phones a link to check it.** That goes
for quiz answers, slideshows, and the true answer in a bluffing game. Say it when
the fact appears, and not before, or it gives the answer away:

```js
vn.source('The Great Emu War ended in 1932.', 'https://en.wikipedia.org/wiki/Emu_War');
vn.source([question, answer, detail], [url, anotherUrl]);   // the parts of a quiz answer; up to 3 links
```

- Every phone shows it under "Now playing", joined or not, and keeps the night's
  facts in a "Sources" list. So a watch-only piece needs nothing else.
- **On your own controller page, put the link under the fact too:**
  `import { sourceLink } from '/sdk/padkit.js'`, then `box.append(sourceLink(url))`.
  It opens in a new tab. Style it with `.vn-source`.
- Use a page that really says it, and that anyone can read: no paywall, login or
  raw data. Keep the link with the fact in your data file, and have your check
  script refuse a fact without one.

## The SDK (`/sdk/vibenight.js`)

```js
import vn from '/sdk/vibenight.js';

const c = vn.canvas();              // full-window 2D canvas: c.ctx, c.width, c.height (CSS px, tracks resizes)
// vn.canvas({ context: 'webgl2', attrs: { antialias: false }, scale: 0.5 }): a GL canvas with context
// attributes; scale < 1 renders at lower resolution (with GL you handle the DPR scale yourself)
vn.fps;                             // smoothed frame rate of vn.loop: shed effects or resolution when it's low

vn.onJoin(p => { /* p = { id, name, color, colorName, index } */ });   // also called at once for players already
                                    // in, so define what the handler uses before registering it.
                                    // Fires mid-game too: joining stays open while playing, up to players.max
vn.onLeave(p => { });
vn.onInput((p, input) => {
  // input.type === 'pad'    → { x, y, a, b, buttons }   x/y in -1..1, y positive = down
  // input.type === 'touch'  → { phase: 'start'|'move'|'end', x, y, rawX, rawY, aspect, t }
  //                            x/y in 0..1 of the phone's pad; rawX/rawY unclamped (a flick runs off the edge);
  //                            t = the phone's own timestamp in ms (measure speed with it, not arrival time)
  //                            aspect = pad width / height (≈0.5 on a portrait phone): multiply x by aspect
  //                            to draw shapes unstretched. Moves come ≤30/s; a still finger repeats its 'move' each second.
  // input.type === 'custom' → { data }   from your own controller page
  // every input also has input.at: when the server received it (server clock, see vn.serverNow()), for fair timing
});
vn.pad(p.id);                       // latest pad state, for polling in your loop
vn.presses(p.id);                   // Set of newly pressed 'up' 'down' 'left' 'right' 'a' 'b' '0'…'5' since
                                    // you last asked (reading clears it): grid games, menus, jumps. Directions
                                    // come from the stick's dominant axis, so running diagonally isn't 'up'
vn.players;                         // players right now
vn.onStart(({ players }) => { });   // play begins (after any lobby); late registration still fires
vn.onEnd(() => { });                // the engine is moving on (time up, skipped, or just after vn.end()):
                                    // stop or fade your sounds, but KEEP DRAWING. Don't fade to black: you stay
                                    // on screen until the next piece is ready and the engine crossfades
                                    // (~6 s under the result box if you sent a result)
vn.onReact((emoji, name, player) => { });   // audience reactions: one of 🔥 😂 🤯 ❤️ 👏 😱 🎉 💀 😍 👍 👎
                                    // (each is also the phone's vote on your piece: the last one with a value counts).
                                    // Give emoji you don't know a default: the set may grow.
                                    // player is the sender if they've joined, else null
                                    // (the engine already floats each one, with the sender's name, over your piece)
vn.hearing;                         // what the projector hears when its host turns on 🎧 listen (the laptop's
                                    // sound, e.g. Spotify or a Strudel tab, or a mic): { on, level, bass, mid,
                                    // treble (0..1, auto-levelled), beat, bpm, spectrum (32 bars 0..1) }.
                                    // Off (the usual case, and always in CI): on: false and all zeros, so look
                                    // good without it and let the music add to the piece, not carry it
vn.onHear(h => { });                // ~30 times a second while listening (once more with on: false when it stops)
vn.onBeat(h => { });                // each beat it hears: pulse, flash, spawn

vn.loop((dt, t) => { });            // rAF loop; dt in seconds (capped at 0.1)
vn.serverNow();                     // the server's clock (ms), the same on every projector: time things with it
vn.timeLeft();                      // real seconds until the engine moves on, at the current pace
vn.pace;                            // clock speed: 1.75 quiet room … 1 … 0.5 busy room, × any skip-vote speed-up
vn.toPhone(p.id, { text: 'Lap 2/3' });   // a one-off message: built-in pads show `text` (≤ 80 chars); your own page gets
                                    // any data ('*' = every joined player). Max 200 KB.
vn.phoneState(p.id, { screen: 'vote', choices: [a, b] });   // what this player's controller should show NOW:
                                    // latest wins, the server keeps it and re-delivers it whenever the controller
                                    // (re)loads ('*' = shared state for everyone). Read with vnc.onState. Max 200 KB.
vn.vibrate(p.id, 40);               // '*' buzzes every player
vn.busy();                          // a self-ending game mid-reveal/cutscene: "not idle", holds off the idle end
vn.points(p.id, 40);                // party points, which carry over between games (≤ 100 per player per play);
                                    // usually an id on your vn.end() scores is all you need
vn.highlight('Ada won it on the last turn', { players: [p.id], emoji: '💥', image: c.canvas });
                                    // a moment a later show may call back to. See Party points and highlights
vn.source('Bananas are berries.', url);   // a fact, and a page that says so: phones link to it. See Facts need a source
vn.end({ winner: 'Ada', message: 'Photo finish!', scores: [{ id: p.id, name: 'Ada', score: '0:41.3', color: '#f55' }] });
// The engine shows this in a result box in the centre for ~6 s, so don't draw your own winner banner.
// winner ≤ 40 chars, message ≤ 120, up to 16 scores shown in the order given; score is a number or text ≤ 20.
// A row's id (a player's p.id) earns that player party points, by place or by the row's own points: 0–100.

vn.audio();                         // shared AudioContext, already resumed
vn.audioOut;                        // master bus (gain → limiter → speakers): connect your sounds HERE, not to
                                    // ctx.destination, so a room full of players can't blow the speakers
vn.tone(440, 0.1, { type: 'square', gain: 0.15, slide: 880 });   // quick synth blip
vn.random();                        // [0, 1) for GAME DECISIONS (question order, maps, who goes first): the same
                                    // sequence on every projector, so several screens stay in step
vn.rng(42);                         // your own seeded stream → () => [0, 1); vn.rng() uses the play's seed
vn.palette;                         // the 12 player colours (they repeat after 12 players);
                                    // players also carry p.colorName ('red', 'blue', …)
vn.progress();                      // 0..1 through the run: use this for an on-screen countdown,
                                    // since timeLeft() can grow when the room gets busy
vn.overlays;                        // where the engine is drawing over you now, in CSS px:
                                    // { info, votes, pace, result, toasts, qr }, each { x, y, w, h } or null
vn.onOverlays(rects => { });        // … and when that changes (e.g. the intro box shrinks to a tag)
vn.phase;                           // 'loading' | 'intro' | 'lobby' | 'playing' | 'outro'
vn.inEngine;                        // false when opened standalone
// vn.canvas() also returns c.canvas (the element) and c.dpr (its pixel ratio)
vn.ready();                         // REQUIRED, once you're loaded
```

Rules of thumb:

- **Call `vn.ready()`** once you're set up. The engine waits for it before fading
  you in and starting your clock. Without it, you're skipped after 45 s.
- **Don't block the main thread.** The SDK sends a heartbeat every second; 8 s
  of silence and you're skipped.
- **Uncaught errors get reported** to the engine, and to your phone if you
  entered your GitHub login there. An error thrown inside `vn.loop` stops the loop
  and counts as a crash.
- **Fill the window and handle resizes.** The projector is probably 1920×1080
  (16:9), but don't assume it. `vn.canvas()` handles this for you. Resizing a
  canvas resets its context state (transform, `imageSmoothingEnabled`, fonts),
  so set that state each frame rather than once.
- **Sound is on.** Route it through `vn.audioOut`, keep it reasonable, and start
  it in `vn.onStart`. You load hidden while the previous piece is still on
  screen, so sound at load overlaps it. After `vn.onEnd` you stay alive until
  the next piece is ready plus about a second: fade or stop your sound there.
  A projector can be muted (🔇): the SDK then suspends your page's
  AudioContexts and mutes its media elements, so don't time gameplay by
  `audioCtx.currentTime`, which stops while muted.
- **Look good at 6 seconds.** CI's screenshot, which becomes your default
  thumbnail, is taken about 6 s in. Slow-growing pieces should start with something on screen.
- **No players is normal.** Look good with zero players (attract mode), and
  cope with players joining and leaving at any time. While no phone is in use the
  shuffle picks only `kind: vibe` pieces; toys and games come back when someone
  opens the page or touches their phone.
- **Late joiners join in the middle.** Joining stays open after the lobby, so
  `vn.onJoin` can fire mid-round; don't assume `vn.onStart`'s players are
  everyone. Put the newcomer straight into play (a safe spawn, the back of the
  grid, 0 points on the current question), or at the next stopping point with
  something on their phone meanwhile. Never restart or reset the round, the
  clock or anyone's progress because someone joined.
- **Draw your own scores and names**, and keep them clear of the engine's
  overlays:
  - the info box, then a faint title tag, in the **lower-left**: up to 38vw wide.
    Its height grows with your description and hint, plus a small line of emoji
    counts (a 3-line description in a lobby is about 45% of the screen), so keep
    descriptions short or check `vn.overlays.info`;
  - toasts at the **top right**;
  - who's voting to skip or linger at the **bottom centre** (`vn.overlays.votes`),
    with a short pop above it for each new vote;
  - a thin time bar along the **bottom edge**, with a small pace label at its right end;
  - an optional QR code at the **bottom right** (the host can drag it elsewhere: `vn.overlays.qr`);
  - a result box in the **centre** after `vn.end()`.

  `vn.overlays` gives the live rectangles. The top-left and top-centre are yours.
- **Players come and go.** A player whose phone has been gone for 20 s leaves (`onLeave`).
- **Several projectors can show you at once**, each running its own copy of
  your piece with the same player input. `Math.random` is seeded per play and
  `vn.random()` is identical everywhere, so random choices match. Use
  `vn.random()` for decisions, because animation code that also calls
  `Math.random` can make the copies' sequences differ. Phones and results
  follow the first projector opened.

## Languages and libraries

Anything that runs in a browser works, in three tiers from easiest to most
involved. One rule covers all of them: the page the engine loads (`entry:`)
must load the SDK and call `vn.ready()`.

**1. No build step: JavaScript, TypeScript, JSX.**
- `.ts`, `.tsx` and `.jsx` files are compiled to JavaScript on the fly (esbuild:
  types are stripped, not checked). Load them from your page with
  `<script type="module" src="./main.ts">`, or import them from each other.
- Extensionless imports (`./util`) find `.ts`, `.tsx` or `.js`.
- JSX uses React's automatic runtime. Put `/** @jsxImportSource preact */` at the
  top of a file for Preact.

**Bare imports just work.** Your pages get an import map:

| import | from |
|---|---|
| `vibenight`, `vibenight/controller`, `vibenight/padkit` | the SDK |
| `three`, `p5`, `phaser`, `pixi.js`, `tone`, `matter-js` (default export) | bundled: work offline |
| `three/addons/…`, `react`, `react-dom/client`, `preact`, `preact/hooks`, `htm`, `gsap`, `howler`, `d3`, `cannon-es`, `simplex-noise`, `canvas-confetti`, `kaplay`, `lodash-es`, `chroma-js` | esm.sh / jsDelivr: need internet |

Anything else can come from a full URL, e.g.
`import confetti from 'https://esm.sh/canvas-confetti'`. A
`<script type="importmap">` of your own is merged with this one, and your
entries win.

**Classic script tags** for global-style libraries: `/vendor/p5.min.js` (p5
global mode works), `/vendor/phaser.min.js`, `/vendor/pixi.min.js`,
`/vendor/Tone.js`, `/vendor/matter.min.js`.

**2. Commit your build.** Anything with a build step works if you commit the build output to your folder:
- web frameworks: Vite, React, Svelte, Vue, Solid;
- Rust, C, C++, Go or Zig compiled to WebAssembly (`.wasm` is served with the right type);
- game-engine web exports: Godot, Unity, Defold, PICO-8.

Point `entry:` at the built page (e.g. `entry: dist/index.html`; Vite needs
`base: './'`). Neither the server nor CI ever runs your build. The built page
must still load the SDK and call `vn.ready()`. For an engine export you can't
edit, write a small `index.html` that imports `vibenight`, embeds the export in
an iframe, and calls `vn.ready()` once it's up.

**3. An interpreter in the browser: Python, Lua.** Python runs via Pyodide (needs internet; about 10 MB and a few seconds to start):

```html
<script src="https://cdn.jsdelivr.net/pyodide/v0.28.3/full/pyodide.js"></script>
<script type="module">
  import vn from 'vibenight';
  const py = await loadPyodide();
  py.globals.set('vn', vn);
  await py.runPythonAsync(`
from js import document
# … draw on a canvas, call vn.ready() when set up
vn.ready()
`);
</script>
```

Lua works the same way with fengari.

**Limits:**
- 25 MB per file, 60 MB per piece, 2000 files;
- the engine waits up to 45 s for `vn.ready()`, enough for heavy runtimes;
- CI renders without a GPU.

three.js: let three make its own canvas rather than using `vn.canvas()`:

```js
import * as THREE from '/vendor/three.module.min.js';
import vn from '/sdk/vibenight.js';
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
document.body.style.margin = '0';
document.body.appendChild(renderer.domElement);
const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 100);
const fit = () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
fit(); addEventListener('resize', fit);
// … build the scene, render once, then:
vn.ready();
```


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
  vnc.onReady(({ piece }) => { /* piece.title, piece.buttons */ });
  vnc.onPlayer(player => { /* player.name, player.color, player.colorName; may arrive after onReady */ });
  vnc.onMessage(d => { /* data from vn.toPhone(p.id, d) */ });
  // vnc.send(anyData) → onInput(p, { type: 'custom', data })
  // vnc.pad({ x, y, a, b, buttons }) · vnc.touch(phase, x, y, aspect) · vnc.vibrate(ms)
  // vnc.onState(s => …) → the latest vn.phoneState for this player (and '*'), on load and on every change
  // vnc.alive() → keeps a self-ending game from idling out while players wait; doesn't affect the pace
  //   (touches and keys on your page count as playing automatically, and do count for the pace)
  // vnc.send is limited to 200 KB per message: send simplified points, not canvas.toDataURL()
</script>
```

Open `http://localhost:7071/library/<slug>/controller.html` directly to build it;
`vnc` logs what it would send.

Your controller page lives for the whole play: "← Remote" only hides it, and
"🎮 Back to the game" brings it back. But a phone can still reload at any time
(a lock screen, a refresh), so:
- put what the controller should show in `vn.phoneState`, which is always re-delivered;
- the controller stays open through the outro, so a final `phoneState`
  can show "You won!" while the result box is up;
- use `vn.toPhone` for one-off events. The phone replays the last 30 of these on
  a reload, so make them safe to receive twice;
- keep in-progress work, like a half-finished drawing, in `sessionStorage`.

`vn.toPhone('*', d)` reaches every *joined* player.

## How CI decides

`vibenight/policy` (engine/ci/policy-core.js):
- Every changed file is under `library/<slug>/`, unless the PR author has push access or is in
  `.github/MAINTAINERS`: they may change the engine (and its smoke test runs their engine).
- A new piece's `author` is the PR author.
- An existing piece is changed only by its author or `editors`, and only the author changes `author`/`editors`.
  That holds even if its vibe.yaml on main is broken: the owner is read from its `author:` line,
  and a folder with no readable owner is left to maintainers.
- `vibe.yaml` is valid, the entry file (and controller page) exist, the size limits hold, and no
  file name has a control character (like a line break) in it.
- The changed pages and scripts pass a few safety checks (engine/ci/scan-core.js), which block
  only the openly malicious:
  - crypto-miners;
  - running code hidden in an encoded string (`eval(atob(…))`);
  - cookies set for a whole domain (`domain=example.com`);
  - asking the browser for a saved password, a one-time code or card details
    (`autocomplete="current-password"`), a passkey (`navigator.credentials`) or a crypto wallet.

  Things with honest uses only get a note at the end of the bot comment: a password-style field
  for a secret word, a form that posts to another site, `top.location`, service workers,
  obfuscated code. If the safety check blocks your piece by mistake, say so in a comment on the
  PR: a maintainer can add the `safety-ok` label, and it then merges as usual. The label waives
  the safety check only, and a new push takes it off.

`vibenight/smoke` (engine/ci/smoke.js): loads the piece in a headless projector
page with fake phones mashing buttons (and sending the odd reaction) for about
10 s. It fails on: not calling `vn.ready()` within 45 s, uncaught errors,
freezing (no SDK heartbeat for 8 s), or a blank screen (screenshot about 6 s in,
with the engine's overlays hidden).

CI's Chromium has no GPU. WebGL, canvas filters and big blurs run in software,
often at a few frames a second. That's fine as long as you don't block the main
thread for seconds at a time or do heavy setup before `vn.ready()`. Drop costly
effects if the frame rate is low.

If both pass, the PR merges itself, usually 2–5 minutes after you push.
PRs from forks are checked and merged exactly like branches pushed here: the
gate runs on `pull_request_target`, so a first-time contributor's PR doesn't
wait for anyone's approval. Draft PRs merge too once they pass. If the piece
isn't ready, push the branch without opening a PR, or merge it with
`enabled: false`.

A bot comment on the PR explains any failure and how to fix it. Fix it on the
same branch and push: every push re-runs the checks. To watch, use the PR
number `gh pr create` printed, and name this repo (from a fork, `--repo`
matters):

```bash
gh pr checks <n> --repo qemqemqem/vibenight --watch    # vibenight/policy + vibenight/smoke; wait ~30 s after opening,
                                                       # or it can exit before the run registers
gh pr view <n> --repo qemqemqem/vibenight --json state,statusCheckRollup
gh pr view <n> --repo qemqemqem/vibenight --json comments -q '.comments[-1].body'   # the bot's report
gh run list --repo qemqemqem/vibenight --workflow vibe-gate --limit 5              # then: gh run watch <id> --repo qemqemqem/vibenight
```

If both checks pass but the merge itself fails, the bot says so: push an empty
commit to retry.

## Engine layout (for maintainers)

```
engine/server/   director.js (rotation state machine) · scoreboard.js (party points, highlights, the show between games) · hub.js (WebSockets) · server.js (HTTP) · manifest.js (vibe.yaml contract) · parties.js
engine/web/      host.* (projector) · show.* (the standings and highlights between games) · character.js + ink.js (the players' characters on their phones, hand-drawn outlines) · index.html + phone.* (phones) · dev.html (projector + virtual phones)
engine/sdk/      vibenight.js (piece SDK) · controller.js + padkit.* + pads/ (phone controllers)
engine/ci/       policy-core.js · policy.js · smoke.js
engine/tools/    new-piece.js · check.js
engine/test/     node --test
parties/         named sets of pieces the host can limit the room to (see Parties)
deploy/          running it on a server
```

`npm test` runs the unit tests.
