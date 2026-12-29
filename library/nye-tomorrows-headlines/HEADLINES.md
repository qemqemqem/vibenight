# Adding headlines

Every headline is one entry in `headlines.json`:

```json
{ "section": "Science", "photo": "🧪", "headline": "Scientists apologize after ____", "house": ["teaching crows to use Venmo", "the hamster got tenure"] }
```

| key | what it is |
|---|---|
| `headline` | The headline, with one hole written as four underscores. Up to 90 characters. |
| `section` | The part of the paper it's from: Science, Sports, Local, Corrections… Any word works. |
| `photo` | One emoji. It's printed as a grainy news photo next to the story. |
| `house` | Two or more answers of ours, up to 60 characters each. |

House answers fill in when a line has no rival, when someone taps "Borrow one" on their phone, and in the lobby. They need to
be good, because players read them as the bar to beat.

What makes a headline work:

- **Put the hole where the joke lands**, which is nearly always the end.
- **Keep the setup straight-faced and specific.** "Mayor unveils ____ and asks residents not to lick it" gives people more to work with than "Mayor does ____".
- **Leave room.** If only one kind of answer fits, everybody writes the same one.
- **Try it with "soup".** If the headline still works, it's a good one.

After a change, check the file. It lists everything that's wrong at once:

```bash
node library/nye-tomorrows-headlines/check.mjs
```

The big screen's browser remembers which headlines it has used, so a second game the same night gets new ones first.
