# Adding facts to Liars' Ball

Everything the game asks is in `facts.json`. Add an entry, then run `node check.mjs` in this folder. It names anything
that's missing, too long or too close to the truth.

```json
{
  "id": "toilet",
  "fact": "A man climbed into the tank of a portable toilet to get back ___",
  "truth": "his bottle of Mountain Dew",
  "fakes": ["his wedding ring", "a frightened raccoon", "…at least six of these"],
  "close": ["mountain dew", "soda", "bottle"],
  "detail": "He was in there for about eight hours. Firefighters in Kansas City had to cut the toilet open.",
  "source": "https://…"
}
```

- **fact**: one short, plain, true sentence that ends in `___`. Aim for under 80 characters, 95 at the very most (the check
  allows 130). See "How to write the sentence".
- **truth**: what goes in the hole, written the way a guest would type it: a short phrase of up to 45 characters, no full stop.
- **fakes**: the game's own lies. They fill up the list when few people are playing, and they're what "Write one for me" offers.
- **close**: words that give the truth away. Someone who types one of these is asked for a different lie. Words of five letters or
  more also catch longer forms ("bicycl" catches "bicycles").
- **detail**: a line shown with the truth, up to 125 characters.
- **source**: the page that says it's true.

## How to write the sentence

People read it once, across a room, and have 40 seconds to write a lie. They have to know at once what to type.

- **Who did what.** Start with the subject: "Dutch villagers celebrate New Year's Eve by blowing up ___".
- **The hole comes last, and it's a thing:** an object, an animal, a person, a place. If it has to be an action, put it after a
  plain "to". Never put it in the middle, or after "that", "because", "while", "when" or "they".
- **Leave out the date and the place,** unless the sentence is wrong or dull without them. They can go in the detail line.
- **No side clauses,** no strings of "of", "for" and "with", and no "the giveaway was", "it's ___" or "is said to have".
- **Test it:** read it aloud with the word "blank" at the end. If you can't say what kind of answer is wanted, write it again. If
  it can't be said that plainly, pick another fact.

## What makes a good one

The room plays two games with each fact: writing a lie that somebody will believe, then picking the truth out of a list. A
fact is good when both are fun. The room is smart, curious and well read, so go for odd history, strange science, words, customs and old
predictions, more than for local news. In order of importance:

1. **The truth sounds like one of the lies.** On the list it should be neither the sensible answer nor the silliest one.
   When it's revealed, people should say "no way!", not "of course" and not "who cares".
2. **Nobody knows it already.** If a guest who reads the news could fill in the hole, leave it out, however funny it is. The same goes
   for a truth that's the first joke everyone thinks of: they'd type it, and the game would have to refuse it.
3. **The surprise is in the hole, not in the set-up.** The sentence gives a situation you can picture, and stops one beat before
   the odd part. If it's already funny without the ending, the ending has nothing left to do.
4. **The hole takes many different things.** Try to write five lies in a minute. If they're all foods, or all names, the hole is
   too narrow. The one above is about right: he could have been after any object or animal.
5. **Nothing in the sentence points at the truth.** "People who want a year of travel run around the block with ___" is a
   suitcase before anyone has picked up a phone.
6. **The truth is written like a guest's lie:** short, plain, lower case. An exact number or a careful adjective stands
   out as something that was looked up. Save those for the detail line.
7. **It can be read aloud in one breath,** and needs no explaining: one idea, everyday words, no names the room won't know.
8. **The house lies are as good as a funny friend's.** Each is a different sort of thing, about as long as the truth and in the
   same tone. At least two are boringly believable, because those are the ones that fool people. None may be true by accident.
9. **The detail line gets a second laugh or answers "but why?"** It never just repeats the truth.
10. **The room laughs with people, not at them.** A bit rude is fine at a party. No deaths, no victims, no "look at these
    strange foreigners".
11. **It's true, and only the truth is true.** It comes from a page that was read, not from a headline or a listicle, and it's worded so
    that it stays true: a year, or "one way to…", where that's needed.

Before you add it, read the sentence aloud with the truth in it, then with each of the lies. They should all sound right.

Across the whole set, mix the subjects. Two facts about animals in luggage are one fact too many, and so are ten that open with "In November".

The game uses facts it hasn't asked on this computer yet, in a random order, and starts again with the oldest when it runs out.
A fact can have a photo of the truth: `photos/<id>.jpg`, with its credit in `photos.json`. It works as in the quizzes; see
"Photos" in `../nye-last-10-years/quiz/QUESTIONS.md`.

`node --test` checks the scoring rules in `game.js`.
