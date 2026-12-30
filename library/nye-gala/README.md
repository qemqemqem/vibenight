# Midnight: the New Year's Eve games' light show

Black, gold and ivory, with real lighting. `gala.js` draws a night city or a dark ballroom behind the page, and a mirror
ball, sparks and glitter in front of it, in WebGPU. `gala.css` has the type, colors and parts that go with it. Look at
`kit.html` (`?part=title|question|reveal&scene=…`) and `index.html` (`?scene=…`).

```js
import { gala } from '/library/nye-gala/gala.js';
const g = await gala({ scene: 'city' });     // before vn.ready()
```

Positions are in u, from the window's top left: 1u is 1% of a 16:9 stage's width (`--u` in CSS).

| Call | What it does |
|---|---|
| `g.scene(name, seconds)` | `city`, `rooftop` (searchlights), `sky` (stars only), `ballroom` (gold leaf wall), `club` (with lasers), `vault` (lasers from wall to wall) |
| `g.to({ dim: 0.6, lasers: 0 }, seconds)`, `g.set({…})` | Ease or set any of `DEFAULTS` |
| `g.ball.set({ x, y, r, light })`, `await g.ball.to({…}, seconds)` | The mirror ball. `r: 0` is no ball. It lights the room, so moving it moves the light |
| `g.at(el, fx, fy)` | Where an element is, in u. `fx`, `fy`: 0 to 1 across it |
| `g.rocket(to, { kind, c, power })`, `g.firework(at, …)`, `g.show(seconds, perSecond)` | Fireworks behind the page. `kind`: `shell` or `willow`. `c`: `gold`, `pale`, `white`, `rose`, `ice` or `[r, g, b]` |
| `g.glitter(at, { count, spread, up })`, `g.confetti(at)`, `g.sparks(at)`, `g.bubbles(at)` | In front of the page |
| `g.flash(power)` | The whole room lights up for a moment |

- **Quiet while people read, big when something happens.** Use `dim: 0.5` to `0.7` behind a question. Save fireworks, glitter and `flash` for reveals and winners.
- **`wash`** drifts faint spots over the page itself. Keep it at 0.5 or less where there's text.
- **The page's own background must be on `html`, not on a full-screen div,** or it hides the light show.
- **Without WebGPU** (GitHub's test machine, an old browser) `g.ok` is false and nothing is drawn. The page must still be playable and look right on plain black.
- On a slow machine it draws fewer pixels. `g.fps` and `g.gpuTime()` say how it's doing.
- **Phones** use only `gala.css` (`<body class="phone">`), never `gala.js`.
