# The San Francisco Ball Drop

A disco ball falls from deep space to the Bay Area, and lands at midnight in California. Nothing is explained in
words: there's only the clock, and the show's name now and then (`TITLES` in `main.js`).

To see any moment, open the piece on its own with a time: `/library/nye-countdown/?at=23:58:30`. Add `&speed=10` to run
it faster.

| Time | What happens |
|---|---|
| 11:30 | The ball in deep space. The camera circles it, rests, and moves on, and planets and moons drift past |
| 11:41 | A look at North America, and a far-off glint |
| 11:46 | A quiet night in San Francisco, with a new star over it |
| 11:50 | The clock grows. The Earth comes into view behind the ball |
| 11:52 | Downtown, and the star is brighter |
| 11:54 | Above North America as the ball goes by, then in on the West Coast at sunset. It starts to burn |
| 11:56 | Under the Golden Gate Bridge, then beside the ball as it hits the air, trailing fire |
| 11:57 | Down the map from the West Coast to the whole Bay |
| 11:58 | From the bay: a fireball in the sky |
| 11:58:40 | The Bay again, then San Francisco and Oakland, then the streets of Oakland |
| 11:59 | The clock grows again. Back to the bay as it comes in |
| 11:59:50 | The last ten seconds, in a big circle |
| Midnight | It explodes, and the city burns. "2027", "Happy New Year!" and the fireworks fill the screen to the end |
| 12:00:10 | Fire trucks and fireboats come in. We join a boat's crew, then go up to the ladders, as the fires go out one by one |
| 12:03 | The last fire is out. The lights come back on, the crews leave, and the city is back to normal |
| 12:05 | Down among the partiers on the pier, over to the party boat at 12:07, and back to the pier to the end |

- `main.js`: the timeline. `SHOTS` lists every shot: when it starts, how long it takes to dissolve in, and its camera.
  `space.js`: sky, ball, rays, planets, Earth. `fire.js`: the trail of fire. `city.js`: San Francisco, the explosion, the
  fires and the fireworks. `crew.js`: the firefighters, and which hose puts out which fire, and when. `party.js`: the
  partiers, in every scene on the ground. `shapes.js`: what people, boats and trucks are built from. `post.js`: dissolves,
  glow and film look. `sound.js`.
- `GOAL` in `space.js` is the spot on the map it dives at. The maps in `tex/` nest, each sharper than the last: `earth`, `na`,
  `ca`, `nor`, `bay`, then `sf` and `oak`, then `spot`. The last two would need redoing for a goal somewhere else.
- The ball spins smoothly at first and tumbles more and more wildly as it falls (`tumble` in `space.js`).
- Every frame depends only on the time, so a reload or a second screen picks up at the same moment.
- `tex/`: Blue Marble and Black Marble (NASA), aerial photos of the Bay Area (USGS, The National Map), with its water and
  streets from TIGERweb (US Census Bureau). All public domain.
