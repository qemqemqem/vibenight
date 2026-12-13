// Shared by the projector (main.js) and the phone (controller.html).

// What a phone can whisper to a bud. The phone sends an index into this list,
// so only these kind words ever reach the big screen.
export const COMPLIMENTS = [
  'You’re blooming gorgeous',
  'Love your petals',
  'What a stem!',
  'You smell amazing',
  'You light up the meadow',
  'Photosynthesis suits you',
  'Such strong roots',
  'Un-be-leaf-able!',
  'You rose to the occasion',
  'My favourite flower',
  'You’ve really grown',
  'The bees are obsessed',
  'Iris-istible!',
  'So much pollen-tial',
  'Lilac you a lot',
  'Daisy-zling!',
  'Best bud ever',
  'You make the sun shine',
  'Worth every weed',
  'Top-tier chlorophyll',
  'Gorgeous colour today',
  'So fresh, so dewy',
  'You’re a natural',
  'Fan-tulip-tastic!',
  'Never change, petal',
  'You’re the whole bouquet',
];

// Reactions that count as compliments, their bloom colour and what they say.
export const KIND = {
  '❤️': { color: '#ff3b5c', words: ['Love you, little bud', 'All my love!', 'Heart you!'] },
  '😍': { color: '#ff6fb5', words: ['Gorgeous!!', 'Stunning!', 'Look at you!'] },
  '👏': { color: '#ffc93c', words: ['Bravo, buds!', 'Standing ovation!', 'Encore!'] },
  '🎉': { color: 'rainbow', words: ['Party petals!', 'Woo, flowers!', 'Here’s to you!'] },
  '👍': { color: '#6fb6ff', words: ['Looking good!', 'Nice one, bud', 'Solid bloom'] },
  '🔥': { color: '#ff7a2f', words: ['You’re on fire!', 'So hot right now', 'Too hot to handle'] },
};

// What the flowers say back to everything else.
export const QUIPS = {
  '😂': ['hehe', 'tee-hee', 'stop it!', 'hahaha', 'you’re silly'],
  '😱': ['eek!', 'what?!', '!!!', 'don’t scare us'],
  '🤯': ['whoa', 'wow!!', 'mind = blown', 'pollen everywhere'],
  '💀': ['brrr…', 'so cold…', '*faints*', 'chilly!'],
  '👎': ['hmph!', 'rude!', 'well I never!', 'how dare'],
};

// Shy buds murmur these when nobody has said anything nice for a while.
export const WHISPERS = [
  'psst… say something nice?',
  'do I look okay?',
  'I’d bloom for a heart…',
  'compliments welcome…',
  'be honest… am I pretty?',
  'one kind word…',
  'I’m a little shy',
  'is anyone out there?',
  'a little love, maybe?',
  'I could be a rose…',
];

// The strip of the screen (fractions of its height) the phone's garden map covers.
export const BAND = { y0: 0.44, y1: 0.84 };
