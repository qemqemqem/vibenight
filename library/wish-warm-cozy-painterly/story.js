// The storyteller. Pieces have no text AI, so this is a hand-written one: a word bank
// with proper grammar (articles, plurals, verb tenses) and a few hundred sentence
// templates that stitch everyone's words into one tale across three chapters.
//
// Pure module: no DOM, no SDK. Every random choice goes through the rng it's given,
// so every projector tells the same tale. `node check-story.mjs` prints samples.

// ---- the word bank --------------------------------------------------------------
// Each player gets four of each, every chapter.

const NOUNS = `moose|moose raccoon snowman|snowmen marshmallow yeti owl kettle accordion ghost mitten pinecone
grandmother wizard toaster astronaut lighthouse sock philosopher potato|potatoes badger comet teapot banjo glacier
sasquatch lumberjack squirrel cactus|cacti unicorn avalanche cheese_wheel penguin goose|geese mountain_goat lantern
snail ferret bagel igloo robot mime poet dentist cloud moth sea_captain hedgehog wolf|wolves elf|elves mouse|mice
walrus tuba pancake snow_globe garden_gnome librarian jellyfish|jellyfish dragon sloth houseplant grandfather_clock
opera_singer pickle fox bear reindeer|reindeer snowflake vampire hamster trombone duck knight tortoise bucket
volcano|volcanoes octopus croissant lamp llama kitten`;

const ADJECTIVES = `sleepy enormous haunted sparkly damp lonely suspicious majestic tiny ancient grumpy glittering existential
soggy magnificent nervous invisible fuzzy philosophical crunchy melancholy polite feral velvet cursed wobbly luminous
bewildered forgotten overcooked tender legendary mysterious dramatic cozy frostbitten gentle ridiculous sentimental
heroic fluffy shy sarcastic slightly_damp extremely_small mildly_famous tragic glamorous misunderstood stubborn
enchanted hollow thunderous wise bashful rusty half-asleep cosmic unbothered honest elegant oblivious ominous jolly
frozen peculiar noble startled squishy unusually_tall flustered smug sincere emotional puzzled radiant homesick
reckless humble fancy nostalgic wistful brave lukewarm opinionated very_round`;

const ADVERBS = `wistfully dramatically loudly gently majestically suspiciously backwards in_slow_motion with_great_dignity
for_no_reason sideways furiously politely tenderly mysteriously gracefully awkwardly joyfully sadly quietly
enthusiastically reluctantly heroically sleepily nervously proudly secretly accidentally on_purpose upside_down
magnificently sheepishly grumpily elegantly recklessly cautiously bravely happily inexplicably beautifully clumsily
slowly briskly softly fiercely philosophically theatrically sincerely absent-mindedly triumphantly apologetically
rhythmically ominously cheerfully lovingly desperately smugly shyly tragically existentially all_night_long
like_nobody_was_watching with_a_tiny_hat_on in_a_minor_key at_a_respectful_distance without_explanation
for_exactly_one_minute in_perfect_silence as_loudly_as_possible very_carefully like_a_professional with_feeling
to_the_beat in_circles twice anyway`;

// base[:past[:participle[:ing]]]; anything left out follows the usual rules
const VERBS = `dance sing:sang:sung wander sneeze ponder giggle whisper tumble waltz yodel:yodeled:yodeled:yodeling sulk
shimmer hum:hummed:hummed:humming howl gallop meditate sparkle wobble snore weep:wept:wept juggle philosophize moonwalk
hibernate levitate apologize panic:panicked:panicked:panicking knit:knitted:knitted:knitting gossip sigh sprint
twirl glow melt evaporate sizzle waddle hiccup:hiccupped:hiccupped:hiccupping tiptoe:tiptoed:tiptoed:tiptoeing bloom
daydream bounce vanish shrug:shrugged:shrugged:shrugging blush nap:napped:napped:napping cartwheel hop:hopped:hopped:hopping purr sway flicker
crumble sob:sobbed:sobbed:sobbing wiggle shuffle scuttle strut:strutted:strutted:strutting swoon glitter chuckle
cackle grumble mumble yawn stretch hover drift spin:spun:spun:spinning swim:swam:swum:swimming fly:flew:flown:flying
sleep:slept:slept freeze:froze:frozen rise:rose:risen shine:shone:shone beatbox breakdance tap-dance ice-skate
somersault pirouette harmonize quack squeak whistle rumble simmer glide tremble ooze`;

const words = s => s.trim().split(/\s+/).map(w => w.replace(/_/g, ' '));

const VOWEL_SOUND_EXCEPTIONS = /^(honest|hour|heir|honou?r)/i;
const CONSONANT_SOUND_EXCEPTIONS = /^(uni|use|usu|eu|one|once|ubiq|ufo)/i;
export function article(w) {
  if (VOWEL_SOUND_EXCEPTIONS.test(w)) return 'an';
  if (CONSONANT_SOUND_EXCEPTIONS.test(w)) return 'a';
  return /^[aeiou]/i.test(w) ? 'an' : 'a';
}

export function pluralize(noun) {
  const parts = noun.split(' ');
  const last = parts.pop();
  let pl;
  if (/(s|x|z|ch|sh)$/.test(last)) pl = `${last}es`;
  else if (/[^aeiou]y$/.test(last)) pl = `${last.slice(0, -1)}ies`;
  else pl = `${last}s`;
  return [...parts, pl].join(' ');
}

export function thirdPerson(base) {
  if (/(s|x|z|ch|sh|o)$/.test(base)) return `${base}es`;
  if (/[^aeiou]y$/.test(base)) return `${base.slice(0, -1)}ies`;
  return `${base}s`;
}

function regularPast(base) {
  if (/e$/.test(base)) return `${base}d`;
  if (/[^aeiou]y$/.test(base)) return `${base.slice(0, -1)}ied`;
  return `${base}ed`;
}

function regularIng(base) {
  if (/ie$/.test(base)) return `${base.slice(0, -2)}ying`;
  if (/[^aeiouy]e$/.test(base) || /[^e]ue$/.test(base)) return `${base.slice(0, -1)}ing`;
  return `${base}ing`;
}

export const BANK = {
  noun: words(NOUNS).map(s => {
    const [w, pl] = s.split('|');
    return { w, pl: pl ?? pluralize(w) };
  }),
  adj: words(ADJECTIVES).map(w => ({ w })),
  adv: words(ADVERBS).map(w => ({ w })),
  verb: words(VERBS).map(s => {
    const [w, past, pp, ing] = s.split(':');
    const p = past ?? regularPast(w);
    return { w, s: thirdPerson(w), past: p, pp: pp ?? p, ing: ing ?? regularIng(w) };
  }),
};

export const CATS = ['adj', 'noun', 'verb', 'adv'];          // phone order: a ___ ___ that ___ ___
export const CAT_LABELS = {
  adj: { ask: 'What kind?', name: 'adjective' },
  noun: { ask: 'Who or what?', name: 'noun' },
  verb: { ask: 'Does what?', name: 'verb' },
  adv: { ask: 'How?', name: 'adverb' },
};

// ---- small helpers -----------------------------------------------------------------
const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
export function shuffle(rng, arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
export const titleCase = s => s.split(' ').map((w, i) => (i > 0 && /^(a|an|the|of|and|to|in|on|with|at)$/.test(w) ? w : w.replace(/^[a-z]/, c => c.toUpperCase()).replace(/-([a-z])/g, (m, c) => `-${c.toUpperCase()}`))).join(' ');

// The fire tells its own words when there aren't enough people (or anyone at all).
export const FIRE = Object.freeze({ id: 'fire', name: 'the fire', color: '#ffb257', fire: true });

// ---- dealing ---------------------------------------------------------------------------
// One shuffled deck per word kind, drawn from without repeats until it runs out, so
// nobody at the fire gets the same choices as anyone else this chapter.
export class Dealer {
  constructor(rng) {
    this.rng = rng;
    this.decks = {};
    for (const k of CATS) this.decks[k] = [];
  }
  draw(k, avoid) {
    if (!this.decks[k].length) this.decks[k] = shuffle(this.rng, BANK[k].map((_, i) => i));
    let i = this.decks[k].pop();
    // don't hand out the same word twice in one hand after a reshuffle
    for (let tries = 0; avoid.has(i) && tries < 8; tries++) {
      if (!this.decks[k].length) this.decks[k] = shuffle(this.rng, BANK[k].map((_, j) => j));
      i = this.decks[k].pop();
    }
    avoid.add(i);
    return i;
  }
  /** A hand: four indices into BANK for each kind of word. */
  hand(n = 4) {
    const h = {};
    for (const k of CATS) {
      const seen = new Set();
      h[k] = Array.from({ length: n }, () => this.draw(k, seen));
    }
    return h;
  }
}

/** The display words for a hand (what the phone shows). Verbs show their base form. */
export const handWords = h => Object.fromEntries(CATS.map(k => [k, h[k].map(i => BANK[k][i].w)]));

/**
 * A phrase: one person's four words for a chapter.
 *   by: who picked (a player { id, name, color } or FIRE)
 *   adj/noun/verb/adv: { e: bank entry, fill: true when the fire chose it for them }
 */
export function makePhrase(by, hand, picks, rng) {
  const ph = { by };
  for (const k of CATS) {
    const i = picks?.[k];
    if (Number.isInteger(i) && i >= 0 && i < hand[k].length) ph[k] = { e: BANK[k][hand[k][i]], fill: false };
    else ph[k] = { e: BANK[k][pick(rng, hand[k])], fill: true };
  }
  return ph;
}

// ---- tokens --------------------------------------------------------------------------
// A sentence is a list of parts: plain strings, and word tokens { w, by, k, fill } that the
// big screen paints in the picker's colour with their name under it.
const tok = (slot, by, k, w) => ({ w, by, k, fill: slot.fill });

function forms(ph) {
  const { by } = ph;
  const a = ph.adj, n = ph.noun, v = ph.verb, d = ph.adv;
  return {
    by,
    adj: () => tok(a, by, 'adj', a.e.w),
    noun: () => tok(n, by, 'noun', n.e.w),
    nouns: () => tok(n, by, 'noun', n.e.pl),
    base: () => tok(v, by, 'verb', v.e.w),
    s: () => tok(v, by, 'verb', v.e.s),
    past: () => tok(v, by, 'verb', v.e.past),
    pp: () => tok(v, by, 'verb', v.e.pp),
    ing: () => tok(v, by, 'verb', v.e.ing),
    adv: () => tok(d, by, 'adv', d.e.w),
    // "a soggy moose", "an honest yeti"
    aAN: () => [`${article(a.e.w)} `, tok(a, by, 'adj', a.e.w), ' ', tok(n, by, 'noun', n.e.w)],
    theAN: () => ['the ', tok(a, by, 'adj', a.e.w), ' ', tok(n, by, 'noun', n.e.w)],
    aN: () => [`${article(n.e.w)} `, tok(n, by, 'noun', n.e.w)],
    nounWord: n.e.w,
  };
}

// A character from an earlier chapter, brought back with their original picker's colours.
function castForms(c) {
  if (!c) return { the: () => ['the fire'], noun: () => 'fire', nounWord: 'fire', by: FIRE };
  return {
    the: () => ['the ', { w: c.adj, by: c.by, k: 'adj', fill: c.fillA }, ' ', { w: c.noun, by: c.by, k: 'noun', fill: c.fillN }],
    noun: () => ({ w: c.noun, by: c.by, k: 'noun', fill: c.fillN }),
    nounWord: c.noun,
    by: c.by,
  };
}

// Flatten, merge strings, and capitalise the start of every sentence (strings or tokens).
export function finish(parts) {
  const flat = [];
  const walk = x => { if (Array.isArray(x)) x.forEach(walk); else if (x != null && x !== '') flat.push(x); };
  walk(parts);
  const out = [];
  let text = '';
  for (const p of flat) {
    // a new sentence: the very start, after . ! ? (but not ?” before a dialogue tag), or an opening quote
    const atStart = /^\s*$/.test(text) || /([.!?]|\.”)\s+$/.test(text) || /(^|\s)“$/.test(text);
    if (typeof p === 'string') {
      let s = p;
      if (atStart) s = s.replace(/^(\s*“?)([a-z])/, (m, pre, c) => pre + c.toUpperCase());
      // capitalise inside a string too, after a full stop
      s = s.replace(/((?:[.!?]|\.”)\s+“?)([a-z])/g, (m, pre, c) => pre + c.toUpperCase());
      text += s;
      if (typeof out.at(-1) === 'string') out[out.length - 1] += s;
      else out.push(s);
    } else {
      const t = { ...p };
      if (atStart) t.w = cap(t.w);
      text += t.w;
      out.push(t);
    }
  }
  return out;
}

export const plain = parts => parts.map(p => (typeof p === 'string' ? p : p.w)).join('');

// ---- the mysteries: what tonight's tale is about -----------------------------------
const MYSTERIES = [
  ['the last marshmallow', 'the Last Marshmallow'],
  ['the missing left mitten of the universe', 'the Left Mitten of the Universe'],
  ['the meaning of snow', 'the Meaning of Snow'],
  ['the moon’s spare key', 'the Moon’s Spare Key'],
  ['the recipe for perfect cocoa', 'the Perfect Cocoa'],
  ['the mountain’s secret name', 'the Mountain’s Secret Name'],
  ['the sound one snowflake makes', 'the Sound of One Snowflake'],
  ['the map to the bottom of the sky', 'the Map to the Bottom of the Sky'],
  ['the first sock ever lost', 'the First Lost Sock'],
  ['a jar with tomorrow inside it', 'the Jar With Tomorrow Inside'],
  ['the aurora’s off switch', 'the Aurora’s Off Switch'],
  ['the world’s most patient egg', 'the Most Patient Egg'],
  ['a very small door in a very large tree', 'the Very Small Door'],
  ['the song the pine trees forgot', 'the Forgotten Pine Song'],
  ['the last page of the night', 'the Last Page of the Night'],
];

// ---- templates ---------------------------------------------------------------------------
// $ = the phrase's word forms, C = a returning character, M = the mystery, X = words from
// someone else at the fire. Every phrase template uses all four of its picker's words.

const OPENINGS = {
  meet: [
    M => ['Long ago, on a mountain very much like this one, everyone was looking for ', M, '.'],
    M => ['This is the story of ', M, '. It begins, as the best stories do, in the snow.'],
    M => ['Once, under an aurora that hummed like an old fridge, a small fire was guarding ', M, '.'],
    M => ['High on the mountain, where the pines wear snow like hats, nobody had seen ', M, ' in a hundred years.'],
    M => ['Once upon a cold night, the stars were whispering about ', M, ', and the forest was listening.'],
  ],
  trouble: [
    M => ['Then, at exactly midnight, the aurora hiccupped, and ', M, ' vanished.'],
    M => ['Then the fire went out. Only for a second. But long enough for ', M, ' to disappear.'],
    M => ['Then the mountain cleared its throat and announced that ', M, ' was not where anyone had left it.'],
    M => ['Suddenly, every star in the sky shuffled one step to the left, and ', M, ' was gone.'],
    M => ['And then the snow began falling upwards, which is never a good sign for ', M, '.'],
  ],
  resolve: [
    M => ['Just before dawn, the aurora leaned down and whispered something about ', M, '.'],
    () => ['In the end, as with all ends, it came down to the snow.'],
    () => ['By the time the stars began to fade, everyone was very tired and slightly wiser.'],
    () => ['And then, without warning, everything made sense. Briefly.'],
    M => ['The fire, burning low now, decided it was time everyone learned the truth about ', M, '.'],
  ],
};

const SINGLES = {
  meet: [
    ($) => ['First came ', $.aAN(), ', who ', $.past(), ' ', $.adv(), ' at the edge of the firelight.'],
    ($) => ['Out of the pines stumbled ', $.aAN(), ', ', $.ing(), ' ', $.adv(), ', as if it owned the mountain.'],
    ($) => ['Then ', $.aAN(), ' arrived, ', $.ing(), ' ', $.adv(), ', and nobody dared to ask why.'],
    ($) => [$.adv(), ', ', $.aAN(), ' ', $.past(), '. Everyone pretended this was normal.'],
    ($) => ['Next was ', $.aAN(), ' that had been ', $.ing(), ' ', $.adv(), ' since the last ice age and saw no reason to stop.'],
    ($) => ['Someone had invited ', $.aAN(), '. It ', $.past(), ' ', $.adv(), ' to say hello.'],
    ($) => [$.aAN(), ' ', $.past(), ' ', $.adv(), ' in the snow, which is, honestly, how most legends start.'],
    ($) => ['From behind a snowdrift appeared ', $.aAN(), ', ', $.ing(), ' ', $.adv(), '.'],
    ($) => ['And who could forget ', $.aAN(), ', ', $.ing(), ' ', $.adv(), ' by the woodpile?'],
    ($) => ['There was also ', $.aAN(), ', who mostly just ', $.past(), ' ', $.adv(), ' and seemed at peace with it.'],
    ($) => [$.aAN(), ' ', $.past(), ' ', $.adv(), ', quietly convinced it was the main character.'],
    ($) => ['Nobody remembers when ', $.aAN(), ' sat down. It simply ', $.past(), ' ', $.adv(), ', and then it was there.'],
  ],
  trouble: [
    ($, C) => [C.the(), ' turned to ', $.aAN(), ' for help, but it only ', $.past(), ' ', $.adv(), '.'],
    ($) => ['Panicking, ', $.aAN(), ' ', $.past(), ' ', $.adv(), ', which helped no one and yet, somehow, helped.'],
    ($) => ['Meanwhile, ', $.aAN(), ' began ', $.ing(), ' ', $.adv(), ', hoping nobody would notice. Everybody noticed.'],
    ($, C) => [$.aAN(), ' said it had a plan. The plan was to ', $.base(), ' ', $.adv(), '. ', C.the(), ' was not convinced.'],
    ($, C) => [C.the(), ' searched everywhere and found only ', $.aAN(), ', ', $.ing(), ' ', $.adv(), ' under a pine tree.'],
    ($) => ['Somewhere in the dark, ', $.aAN(), ' ', $.past(), ' ', $.adv(), ', and the whole forest held its breath.'],
    ($) => ['“Maybe if we all ', $.base(), ' ', $.adv(), ',” suggested ', $.aAN(), '. So they all did. For forty minutes.'],
    ($, C) => [C.the(), ' tried to ', $.base(), ' ', $.adv(), ', but kept getting distracted by ', $.aAN(), '.'],
    ($) => ['Clearly, the answer was ', $.aAN(), '. Nobody knew why. It just ', $.past(), ' ', $.adv(), ', and it felt right.'],
    ($, C) => [$.adv(), ', ', $.aAN(), ' ', $.past(), '. ', C.the(), ' took careful notes.'],
    ($, C) => ['“Has anyone checked ', $.aAN(), '?” asked ', C.the(), '. The ', $.noun(), ' was busy. It ', $.past(), ' ', $.adv(), '.'],
    ($) => ['A search party was formed. It consisted of ', $.aAN(), ', and it mostly ', $.past(), ' ', $.adv(), '.'],
  ],
  resolve: [
    ($) => ['And in that moment, ', $.aAN(), ' understood that it had been ', $.ing(), ' ', $.adv(), ' all along, and that this was enough.'],
    ($) => [$.aAN(), ' looked up at the aurora, ', $.past(), ' ', $.adv(), ', and felt, for the first time, completely understood.'],
    ($, C) => ['“Are we all just ', $.adj(), ' ', $.nouns(), ', ', $.ing(), ' ', $.adv(), ' in the dark?” asked ', C.the(), '. Nobody answered. The fire crackled.'],
    ($, C) => [$.aAN(), ' ', $.past(), ' ', $.adv(), ' and suddenly understood: every ', C.noun(), ' is just ', $.aN(), ' that hasn’t ', $.pp(), ' yet.'],
    ($) => [$.adv(), ', ', $.aAN(), ' ', $.past(), ', and somewhere very far away, the universe ', $.past(), ' back.'],
    ($) => [$.aAN(), ' stopped ', $.ing(), ' ', $.adv(), ' for a moment, and in the silence it heard the mountain say: “Me too.”'],
    ($, C) => [C.the(), ' hugged ', $.aAN(), '. It was the only thing left to do. Then they both ', $.past(), ' ', $.adv(), ', together, until sunrise.'],
    ($) => [$.aAN(), ' ', $.past(), ' ', $.adv(), ' one last time, and the stars, very gently, applauded.'],
    ($, C, M) => ['It turns out you cannot find ', M, '. You can only ', $.base(), ' ', $.adv(), ', like ', $.aAN(), ', and hope it finds you.'],
    ($) => ['“I finally get it,” whispered ', $.aAN(), ', ', $.ing(), ' ', $.adv(), '. It did not get it. But it was close.'],
  ],
};

// Two people's phrases in one sentence, for a big circle (keeps each chapter a sensible length).
const PAIRS = {
  meet: [
    (a, b) => [a.aAN(), ' and ', b.aAN(), ' arrived together. One ', a.past(), ' ', a.adv(), '; the other ', b.past(), ' ', b.adv(), '.'],
    (a, b) => ['First came ', a.aAN(), ', ', a.ing(), ' ', a.adv(), ', followed closely by ', b.aAN(), ', ', b.ing(), ' ', b.adv(), '.'],
    (a, b) => [a.aAN(), ' ', a.past(), ' ', a.adv(), ' by the fire, while ', b.aAN(), ' ', b.past(), ' ', b.adv(), ' right next to it.'],
    (a, b) => ['Behind ', a.aAN(), ', who ', a.past(), ' ', a.adv(), ', trudged ', b.aAN(), ', which ', b.past(), ' ', b.adv(), ' for the rest of the evening.'],
    (a, b) => [a.aAN(), ' had been ', a.ing(), ' ', a.adv(), ' for hours when ', b.aAN(), ' showed up, ', b.ing(), ' ', b.adv(), '. They became friends immediately.'],
    (a, b) => ['Nobody invited ', a.aAN(), ' or ', b.aAN(), ', but there they were: one ', a.ing(), ' ', a.adv(), ', the other ', b.ing(), ' ', b.adv(), '.'],
  ],
  trouble: [
    (a, b) => [a.aAN(), ' ', a.past(), ' ', a.adv(), ', so ', b.aAN(), ' ', b.past(), ' ', b.adv(), ', and things only got worse from there.'],
    (a, b) => ['While ', a.aAN(), ' ', a.past(), ' ', a.adv(), ', ', b.aAN(), ' ', b.past(), ' ', b.adv(), ' in the corner, which did not help.'],
    (a, b) => ['Nobody could agree. ', a.aAN(), ' wanted to ', a.base(), ' ', a.adv(), '. ', b.aAN(), ' preferred to ', b.base(), ' ', b.adv(), '.'],
    (a, b) => ['“This is all your fault,” said ', a.aAN(), ', ', a.ing(), ' ', a.adv(), '. ', b.aAN(), ' only ', b.past(), ' ', b.adv(), ' in reply.'],
    (a, b) => ['To help, ', a.aAN(), ' ', a.past(), ' ', a.adv(), '. To help even more, ', b.aAN(), ' ', b.past(), ' ', b.adv(), '. Neither of these helped.'],
    (a, b) => [a.aAN(), ' drew a map, stopping now and then to ', a.base(), ' ', a.adv(), ', while ', b.aAN(), ' ', b.past(), ' ', b.adv(), ' over its shoulder.'],
  ],
  resolve: [
    (a, b) => [a.aAN(), ' and ', b.aAN(), ' looked at each other. One ', a.past(), ' ', a.adv(), '. The other ', b.past(), ' ', b.adv(), '. It was, they agreed, the meaning of life.'],
    (a, b) => ['And in that moment, ', a.aAN(), ' ', a.past(), ' ', a.adv(), ', ', b.aAN(), ' ', b.past(), ' ', b.adv(), ', and everything was, briefly, okay.'],
    (a, b) => [a.aAN(), ' finally ', a.past(), ' ', a.adv(), ', and ', b.aAN(), ', for the first time in its life, ', b.past(), ' ', b.adv(), '. Something in the sky went click.'],
    (a, b) => ['“We were never lost,” said ', a.aAN(), ', ', a.ing(), ' ', a.adv(), '. “No,” agreed ', b.aAN(), ', ', b.ing(), ' ', b.adv(), '. “We were just early.”'],
    (a, b) => ['Before the stars went out, ', a.aAN(), ' taught ', b.aAN(), ' how to ', a.base(), ' ', a.adv(), ', and learned in return how to ', b.base(), ' ', b.adv(), '.'],
    (a, b) => [a.aAN(), ' and ', b.aAN(), ' watched the sunrise together. One ', a.past(), ' ', a.adv(), ', the other ', b.past(), ' ', b.adv(), ', and neither was lonely ever again.'],
  ],
};

const CLOSINGS = {
  meet: [
    (C) => ['Nobody knew why they had all come. Least of all ', C.the(), '.'],
    () => ['The fire crackled, as if it already knew how this would end.'],
    (C, M) => ['They sat in a circle, as strangers do, and pretended not to be thinking about ', M, '.'],
    () => ['Above them, a shooting star went by. Everyone agreed it was a sign. Of what, nobody could say.'],
    (C) => [C.the(), ' said, to nobody in particular, “I have a good feeling about tonight.” It was wrong. Mostly.'],
  ],
  trouble: [
    (C, M, X) => ['It was, everyone agreed, the most ', X.adj(), ' night the mountain had ever seen.'],
    () => ['The fire sighed. It had seen this before. It had seen everything before.'],
    (C, M) => ['And still, nobody had found ', M, '.'],
    () => ['Then everyone went quiet, because the aurora had started humming, and it was humming at them.'],
    (C, M, X) => ['Somewhere in the dark, ', C.the(), ' felt deeply, profoundly ', X.adj(), '.'],
  ],
};

// How the mystery turns out, then the moral. These mix words from different people.
const ENDINGS = [
  (C, M) => ['As for ', M, '? It had been in ', C.the(), '’s pocket the whole time.'],
  (C, M, X) => ['As for ', M, ', it had never been lost at all. It had just been feeling a little ', X.adj(), '.'],
  (C, M) => [C.the(), ' found ', M, ' at last, exactly where it had started looking.'],
  (C, M) => ['Nobody ever found ', M, '. But by then, nobody needed to.'],
  (C, M, X) => [M, ' was never found, and honestly? The ', X.noun(), ' preferred it that way.'],
];

const MORALS = [
  (P, V) => ['And that is why, to this day, ', P.nouns(), ' ', V.base(), ' ', V.adv(), ' whenever the aurora comes out.'],
  (P, V) => ['The moral of the story: never trust ', P.aAN(), ' that ', V.s(), ' ', V.adv(), '. Unless it brings marshmallows.'],
  (P, V) => ['And if you listen closely on cold nights, you can still hear ', P.aAN(), ' ', V.ing(), ' ', V.adv(), ' somewhere on the mountain.'],
  (P, V) => ['So remember: we are all just ', P.adj(), ' ', P.nouns(), ', ', V.ing(), ' ', V.adv(), ' around a fire. And that is plenty.'],
  (P, V) => ['The fire, which had seen everything, said nothing. It just crackled ', V.adv(), ', the way ', P.nouns(), ' do.'],
];

export const CHAPTER_TITLES = {
  meet: ['The Gathering', 'Strangers in the Snow', 'Who Came to the Fire'],
  trouble: ['The Trouble', 'Midnight, and Something Wrong', 'The Great Wobble'],
  resolve: ['The Understanding', 'What the Aurora Said', 'Dawn, More or Less'],
};

// ---- the tale --------------------------------------------------------------------------
export class Tale {
  constructor(rng) {
    this.rng = rng;
    const [m, mt] = pick(rng, MYSTERIES);
    this.mystery = m;
    this.mysteryTitle = mt;
    this.cast = [];        // characters met so far: { adj, noun, by, chapter, fillA, fillN }
    this.phrases = [];     // every phrase told, for the moral
    this.decks = {};       // template decks, so a chapter doesn't repeat itself
    this.titles = {};
  }

  draw(name, list) {
    if (!this.decks[name]?.length) this.decks[name] = shuffle(this.rng, list.map((_, i) => i));
    return list[this.decks[name].pop()];
  }

  arcFor(index, total) {
    if (index === total - 1 && total > 1) return 'resolve';
    if (index === 0) return 'meet';
    return 'trouble';
  }

  chapterTitle(arc) {
    this.titles[arc] ??= shuffle(this.rng, CHAPTER_TITLES[arc]);
    return this.titles[arc].shift() ?? CHAPTER_TITLES[arc][0];
  }

  // A returning character: this person's own earlier one if they have one, else anyone's.
  castFor(by, notNoun) {
    const pool = this.cast.filter(c => c.noun !== notNoun);
    if (!pool.length) return castForms(null);
    const own = pool.filter(c => c.by.id === by.id);
    return castForms(own.length ? own[0] : pick(this.rng, pool));
  }

  remember(ph, chapter) {
    if (this.cast.some(c => c.noun === ph.noun.e.w)) return;
    this.cast.push({ adj: ph.adj.e.w, noun: ph.noun.e.w, by: ph.by, chapter, fillA: ph.adj.fill, fillN: ph.noun.fill });
  }

  /**
   * Tell one chapter. phrases: this chapter's phrases. index/total: where it sits in the tale.
   * Returns { arc, sentences: [{ parts, by: [ids credited] }] }. The resolving chapter also
   * sets this.moral, for the very end.
   */
  chapter(index, total, phrases) {
    const arc = this.arcFor(index, total);
    const lone = total === 1;
    const M = this.mystery;
    const order = shuffle(this.rng, phrases);
    const sentences = [];
    const add = parts => {
      const fin = finish(parts);
      const by = [...new Set(fin.filter(p => typeof p !== 'string').map(p => p.by.id))];
      sentences.push({ parts: fin, by });
    };

    add(this.draw(`open-${arc}`, OPENINGS[arc])(M));

    // about four sentences of people's words: pair people up when the circle is big
    const units = [];
    let pairs = Math.min(Math.floor(order.length / 2), Math.max(0, order.length - 4));
    for (let i = 0; i < order.length;) {
      if (pairs > 0 && i + 1 < order.length) { units.push([order[i], order[i + 1]]); i += 2; pairs--; }
      else { units.push([order[i]]); i += 1; }
    }
    for (const u of units) {
      if (u.length === 2) {
        add(this.draw(`pair-${arc}`, PAIRS[arc])(forms(u[0]), forms(u[1])));
      } else {
        const ph = u[0];
        add(this.draw(`one-${arc}`, SINGLES[arc])(forms(ph), this.castFor(ph.by, ph.noun.e.w), M));
      }
      // characters are remembered after their first line, so they come back later
      for (const ph of u) this.remember(ph, index);
    }
    this.phrases.push(...order);

    const others = order.length ? order : [];
    const X = others.length ? forms(pick(this.rng, others)) : null;
    if (arc === 'resolve' || lone) {
      const C = this.castFor(FIRE, null);
      add(this.draw('ending', ENDINGS.filter((f, i) => X || ![1, 4].includes(i)))(C, M, X));
      this.moral = this.makeMoral();   // told on its own, as the tale's last word
    } else {
      const C = this.castFor(pick(this.rng, order)?.by ?? FIRE, null);
      const list = CLOSINGS[arc].filter((f, i) => X || !(arc === 'trouble' && [0, 4].includes(i)));
      add(this.draw(`close-${arc}`, list)(C, M, X));
    }
    return { arc, sentences };
  }

  // The moral mixes the hero's noun (the tale's first character) with someone else's verb.
  makeMoral() {
    const all = this.phrases;
    if (!all.length) return { parts: finish(['And the fire crackled on, waiting for someone to sit down.']), by: [] };
    const hero = this.hero();
    const P = forms(hero);
    const others = all.filter(ph => ph.by.id !== hero.by.id);
    const V = forms(others.length ? pick(this.rng, others) : pick(this.rng, all));
    const fin = finish(pick(this.rng, MORALS)(P, V));
    return { parts: fin, by: [...new Set(fin.filter(p => typeof p !== 'string').map(p => p.by.id))], moral: true };
  }

  hero() {
    const first = this.cast[0];
    return this.phrases.find(ph => first && ph.noun.e.w === first.noun) ?? this.phrases[0];
  }

  /** "The Soggy Moose and the Last Marshmallow" */
  title() {
    const c = this.cast[0];
    if (!c) return titleCase(`a tale of ${this.mysteryTitle}`);
    return titleCase(`the ${c.adj} ${c.noun} and ${this.mysteryTitle}`);
  }
}

/** A one-line demo for the lobby, all in the fire's own words. */
export function demoLine(rng) {
  const hand = new Dealer(rng).hand(1);
  const ph = makePhrase(FIRE, hand, null, rng);
  const t = pick(rng, [...SINGLES.meet, ...SINGLES.resolve.filter(f => f.length < 2)]);
  return finish(t(forms(ph), castForms(null), 'tonight’s mystery'));
}
