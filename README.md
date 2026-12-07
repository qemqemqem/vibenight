# vibenight 🌙

**A party where everyone vibecodes little visuals, toys and games, and the big screen plays them.**

You build something with your coding agent and open a pull request. If it
passes the checks it merges itself, and a minute later it's on the projector
with your name on it. Everyone else rates it, skips it, begs for more, or grabs
their phone and plays.

![The projector moving from one piece to the next](docs/media/rotation.gif)

## Your phone is the remote (and the controller)

Scan the QR code at the party and you get:

- 🔥 👍 👎 to rate whatever's on screen, plus ⏭ **Skip** and ⏳ **Linger**.
- Emoji reactions that float up the big screen (some pieces react to them).
- **Up next**: what's coming, with thumbnails. **Pick something to play next** from the library.
- A **controller** when a game wants players: a joystick, buttons, a touchpad,
  or whatever the piece's author dreamed up.

![The phone: remote, game lobby, joystick and library](docs/media/phones.png)

Nobody fiddling with their phone? Things move along faster. A busy room keeps
a piece around longer.

![Two phones racing in Loop Racers](docs/media/loop-racers.gif)

![Painting living cells from a phone in Life Paint](docs/media/life-paint.gif)

## Make something

You'll need GitHub, Node 20+, and a coding agent (Claude Code, Cursor, whatever you like).

**1. Get in.** You need edit access to the repo. At the bottom of the phone
page, tap **✍️ Want to make pieces? Ask for edit access on GitHub**: it opens a
short request form with your name filled in (or open
[the form](https://github.com/qemqemqem/vibenight/issues/new?template=access-request.yml)
yourself). Once Andrew adds you, GitHub emails you an invitation: accept it there
or at https://github.com/qemqemqem/vibenight/invitations.

**2. Set up.**

```bash
git clone https://github.com/qemqemqem/vibenight && cd vibenight
npm install
npx playwright install chromium     # for the checks
```

**3. Start a piece.**

```bash
npm run new -- my-thing             # a joystick game starter (or --watch for a visual, --custom for your own phone page)
npm run dev -- my-thing --bots 4    # open the "Dev view" URL it prints; bots play along
```

The dev view shows the projector with fake phones next to it. Click a phone,
then use the arrow keys and Z/X. `npm run try -- my-thing` runs a quick
session with phones and bots and saves screenshots.

**4. Vibe.** Tell your agent something like:

> Read AGENTS.md, then turn library/my-thing into a game where everyone's phone
> is a joystick and they herd glowing jellyfish into a net.

[AGENTS.md](AGENTS.md) is the full contract, written for coding agents: the
metadata, the SDK, phone controllers and the rules. You don't need to read it,
but your agent does.

Use whatever you like:
- plain JS, or TypeScript/JSX with no build step;
- React, p5, Phaser, PixiJS, three.js or Tone, imported by name;
- Python via Pyodide;
- Rust or C compiled to WebAssembly;
- a Godot or Unity web export.

If it runs in a browser, it can go on the big screen.

**5. Check it and ship it.**

```bash
npm run check -- my-thing           # the same checks CI runs; also makes a thumbnail
git checkout -b my-thing
git add library/my-thing && git commit -m "Add my-thing"
git push -u origin my-thing
gh pr create --fill
```

Within about five minutes the PR merges itself. New pieces jump the queue, so
yours plays next. If a check fails, the bot comments on your PR with the
reason; fix it and push again. Draft PRs merge too once they pass. If it isn't
ready yet, push the branch without opening a PR, or set `enabled: false`.

### The rules

- **Stay in your folder.** Only touch `library/<your-thing>/`. Everything else is the engine.
- **Your piece is yours.** Only you can change it, unless you list friends under
  `editors:` in its `vibe.yaml`, or write `editors: anyone` to make it free for
  anyone to edit. Want to riff on someone else's piece? Copy it into a new
  folder: remixing is encouraged.
- **Say what it is.** `kind: vibe` (just watch), `toy` (drop in and play) or
  `game` (players and a winner). The host can choose which kinds play.
- **Still working on it?** `enabled: false` keeps it out of rotation, so you can
  merge work in progress and turn it on when it's ready.
- **It has to run.** CI loads your piece in a headless projector with fake
  players. It must start, not crash, not freeze, and not be a black screen.
- **Be original, and keep it fun for the room.** Make your own games; don't copy existing ones.

### Need ideas?

A crowd-controlled kaiju, a collaborative pixel mural, a shader that reacts to
emoji, hot potato with a phone that buzzes, a sing-along visualiser, an
everyone-versus-the-screen boss fight, a drawing game, a weird screensaver, a
dance battle judged by reactions…

## What's in the library

| | | | |
|---|---|---|---|
| [![Langton's Ants](library/langtons-ant/thumbnail.jpg)](library/langtons-ant) | [![Lantern Maze](library/maze-3d/thumbnail.jpg)](library/maze-3d) | [![Life Paint](library/life-paint/thumbnail.jpg)](library/life-paint) | [![Loop Racers](library/loop-racers/thumbnail.jpg)](library/loop-racers) |
| **Langton's Ants**: turmites build highways; emoji add ants | **Lantern Maze**: an endless walk through 3D mazes | **Life Paint**: Game of Life you paint from your phone | **Loop Racers**: up to 8 players race 3 laps |
| [![Sketch Swarm](library/sketch-swarm/thumbnail.jpg)](library/sketch-swarm) | [![Crowd Rally](library/crowd-rally/thumbnail.jpg)](library/crowd-rally) | [![Neon Trails](library/neon-trails/thumbnail.jpg)](library/neon-trails) | [![Reaction Fireworks](library/reaction-fireworks/thumbnail.jpg)](library/reaction-fireworks) |
| **Sketch Swarm**: draw a creature, watch it swim | **Crowd Rally**: the whole room on two paddles | **Neon Trails**: light-trail arena, last rider wins | **Reaction Fireworks**: every emoji launches a firework |
| [![Flock](library/flock/thumbnail.jpg)](library/flock) | [![Sound Garden](library/sound-garden/thumbnail.jpg)](library/sound-garden) | [![Doodle Duel](library/doodle-duel/thumbnail.jpg)](library/doodle-duel) | [![Trivia Sprint](library/trivia-sprint/thumbnail.jpg)](library/trivia-sprint) |
| **Flock**: herd thousands of birds with your finger | **Sound Garden**: pick an instrument; the room makes music | **Doodle Duel**: draw the prompt, the room votes | **Trivia Sprint**: fast quiz with kudos and streaks |
| [![Ringout Rumble](library/ringout-rumble/thumbnail.jpg)](library/ringout-rumble) | | | |
| **Ringout Rumble**: platform brawler, knock them off the island | | | |

Browse every piece in [`library/`](library).

## Hosting the party

Running the projector, the admin phone, the live settings (run length, pace,
skip and linger rules) and the server: see **[docs/HOSTING.md](docs/HOSTING.md)**.
The short version: `npm install && npm run party`, then open the projector URL it prints. It keeps itself on the latest `main`.
