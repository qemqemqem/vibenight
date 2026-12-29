# Adding facts to Liars' Ball

Everything the game asks is in `facts.json`. Add an entry, then run `node check.mjs` in this folder. It names anything
that's missing, too long or too close to the truth.

```json
{
  "id": "monkey",
  "fact": "In 2026 a baby monkey in a Japanese zoo became famous for never letting go of ___",
  "truth": "a stuffed orangutan",
  "fakes": ["a banana phone", "…at least six of these"],
  "close": ["orangutan", "stuffed", "toy"],
  "detail": "His name is Punch. His mother had abandoned him, so the keepers gave him a toy from IKEA.",
  "source": "https://…"
}
```

- **fact**: one true sentence with one `___`, up to 130 characters. The best holes can be filled by many kinds of thing. A
  hole that only fits a name, a number or a single category makes the lies all look alike.
- **truth**: what goes in the hole, written the way a guest would type it: a short phrase of up to 45 characters, no full stop.
- **fakes**: the game's own lies. They fill up the list when few people are playing, and they're what "Write one for me" offers.
- **close**: words that give the truth away. Someone who types one of these is asked for a different lie. Words of five letters or
  more also catch longer forms ("bicycl" catches "bicycles").
- **detail**: a line shown with the truth, up to 125 characters.
- **source**: the page that says it's true.

The game uses facts it hasn't asked on this computer yet, in a random order, and starts again with the oldest when it runs out.
A fact can have a photo of the truth: `photos/<id>.jpg`, with its credit in `photos.json`. It works as in the quizzes; see
"Photos" in `../nye-which-year/quiz/QUESTIONS.md`.

`node --test` checks the scoring rules in `game.js`.
