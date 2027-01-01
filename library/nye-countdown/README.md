# Countdown to 2027

A disco ball falls from deep space to the Bay Area, and lands at midnight in California. Nothing is explained in words: there's
only the clock.

To see any moment, open the piece on its own with a time: `/library/nye-countdown/?at=23:58:30`. Add `&speed=10` to run
it faster.

| Time | What happens |
|---|---|
| 11:30 | The ball in deep space. The camera circles it, rests, and moves on, and planets and moons drift past |
| 11:41 | A look at the Earth, and a far-off glint |
| 11:46 | A quiet night in San Francisco, with a new star over it |
| 11:50 | The clock grows. The Earth comes into view behind the ball |
| 11:52 | Downtown, and the star is brighter |
| 11:54 | From above California, as the ball goes by. It starts to burn |
| 11:56 | Under the Golden Gate Bridge, then beside the ball as it hits the air, trailing fire |
| 11:58 | From the bay: a fireball in the sky |
| 11:59 | The clock grows again. Down with it to the streets of Oakland, then back to the bay |
| 11:59:50 | The last ten seconds, in a big circle |
| Midnight | It explodes, and the city burns under fireworks for the rest of the show |

- `main.js`: the timeline. `SHOTS` lists every shot: when it starts, how long it takes to dissolve in, and its camera.
  `space.js`: sky, ball, rays, planets, Earth. `fire.js`: the trail of fire. `city.js`: San Francisco, the explosion, the
  fires and the fireworks. `post.js`: dissolves, glow and film look. `sound.js`.
- `GOAL` in `space.js` is the spot on the map it dives at. The `oak` and `spot` maps in `tex/` are the sharp ones around it,
  so they'd need redoing for a goal somewhere else.
- Every frame depends only on the time, so a reload or a second screen picks up at the same moment.
- `tex/`: Blue Marble and Black Marble (NASA), aerial photos of the Bay Area (USGS, The National Map), with its water and
  streets from TIGERweb (US Census Bureau). All public domain.
