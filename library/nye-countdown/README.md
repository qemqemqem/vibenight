# Countdown to 2027

A disco ball falls from deep space to San Francisco, and lands at midnight in California.

To see any moment, open the piece on its own with a time: `/library/nye-countdown/?at=23:58:30`. Add `&speed=10` to run
it faster.

| Time | What happens |
|---|---|
| 11:30 | The ball in deep space. The camera circles it, and planets, moons and stars drift past |
| 11:50 | It's heading for Earth. The clock grows |
| 11:55 | California |
| 11:57 | San Francisco, and it starts to burn |
| 11:58 | From the bay: a fireball over the city |
| 11:59 | Riding it down, then back to the bay. The clock grows again |
| 11:59:50 | The last ten seconds, in a big circle |
| Midnight | It explodes, and there are fireworks for the rest of the show |

- `main.js`: the timeline, the camera and the words. `space.js`: sky, ball, planets, Earth. `city.js`: San Francisco, the
  fireball, the explosion and the fireworks. `post.js`: glow and film look. `sound.js`.
- Every frame depends only on the time, so a reload or a second screen picks up at the same moment.
- `tex/`: Blue Marble and Black Marble (NASA), aerial photos of the Bay Area (USGS, The National Map), with its water and
  streets from TIGERweb (US Census Bureau). All public domain.
