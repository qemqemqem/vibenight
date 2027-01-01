# The NYE quizzes' questions

Five games share the code in this folder. Each has its own `questions.json`:

| Game | Folder | Asks |
|---|---|---|
| The Last 10 Years | `library/nye-last-10-years/` | 12 questions: which year was it, 2017 to 2026? |
| The Last 25 Years | `library/nye-last-25-years/` | 12 questions, 2002 to 2026 |
| The Last 100 Years | `library/nye-last-100-years/` | 12 questions, 1927 to 2026 |
| That Was 2026 | `library/nye-2026-facts/` | 14 questions, multiple choice or a number |
| What Are the Odds, 2027? | `library/nye-2027-odds/` | 12 questions about what prediction markets say |

To add a question, add a line to the file. Then run this, which lists every mistake it finds:

```bash
node library/nye-last-10-years/quiz/check.mjs
```

## The kinds of question

Any kind works in any of the games. A question has exactly one of `year`, `options`, `number`, `odds` or `chance`. (The `link` is left out of the other examples to keep them short.)

Every question also needs a `link`: the web page that says so, or a list of two if the `fact` needs its own. Phones show it with the answer, so pick a page people can read without paying or signing in, and check that it really says it. For odds, link to the market's own page. Its numbers keep moving, so the phone says which day yours are from.

```json
{ "q": "The Berlin Wall fell.", "year": 1989, "round": 100, "link": "https://en.wikipedia.org/wiki/Fall_of_the_Berlin_Wall" }
{ "q": "Which film won Best Picture?", "options": ["Sinners", "Hamnet"], "answer": "Hamnet" }
{ "q": "How many goals were scored?", "number": 308, "unit": "goals" }
{ "q": "According to Polymarket, who is most likely to win the Super Bowl?", "odds": { "San Francisco 49ers": 28, "Buffalo Bills": 19.5 }, "source": "Polymarket, December 29" }
{ "q": "According to Kalshi, what’s the chance of a recession in 2027?", "chance": 28, "source": "Kalshi, December 29" }
```

- **`year`**: players pick a year. `round` is 10, 25 or 100, for the game it's in.
- **`options`**: 2 to 6 of them. `answer` is one of them, spelled the same. The order is shuffled in each game.
- **`number`**: players type it. `prefix` goes in front (`"$"`), `unit` after (`"miles"`, `"%"`).
- **`odds`**: players pick an option, and the market's favorite is the best answer.
- **`chance`**: players type a percentage. The market's figure is the answer.

`odds` and `chance` need a `source` with its date, because odds go stale. The big screen shows it with the answer.

Nobody knows yet what will happen, so the question has to name the market and ask what it thinks: "According to Kalshi, who is most likely to…" or "According to Polymarket, what’s the chance…", never "Who will…". The check refuses a question that doesn't.

Any question can also have:

- **`fact`**: one line shown with the answer, up to 140 characters.
- **`id`**: a name for the question, such as `"Y10-01"`. A browser remembers which questions it has asked and picks new ones for the next game.
- **`miss`** (numbers only): how far off a guess can be before it scores nothing. It's half the answer unless you say otherwise.

## Photos

A question can have a photo of its answer. It drops onto the big screen after the reveal, so it can't give anything away.

1. Save it as `photos/<id>.jpg` in the quiz's folder: landscape, about 1400 pixels wide, up to 260 KB, and free to share (CC0, CC BY, CC BY-SA or public domain).
2. Add it to the quiz's `photos.json`:

```json
"Y10-01": { "credit": "Jane Doe, CC BY 4.0", "page": "https://the-photo's-page", "note": "Optional: say so here if it isn't the thing itself" }
```

A question without a photo shows its fact and nothing else.

## Scoring

- A guess scores up to 1000 points. The closer it is, the more it scores.
- For a year, the limit is 5, 10 or 25 years off, depending on the game. For a percentage it's 40 points off.
- A spot-on guess gets 500 more. The closest guess gets 250 more, if more than one person answered.
- A right multiple-choice answer scores 1000. For `odds`, other options score in proportion to their odds against the favorite's.
- The last question counts double.

## Settings

Each game's `index.html` sets how many questions it asks and how many seconds each one lasts. The engine ends any game after 300 seconds unless the host raises that limit, so a game stops asking when time is short and goes to the winner.
