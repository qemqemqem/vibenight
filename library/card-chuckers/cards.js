// Card Chuckers: the card generator and renderer, shared by the projector and the phone.
// A card is fully determined by its seed, so the phone picks a seed, shows the card,
// and sends only the seed when it's thrown. Every projector draws the same card.

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (r, list) => list[Math.floor(r() * list.length)];
const num = (r, a, b) => a + Math.floor(r() * (b - a + 1));

const FIRST = ['Dusty', 'Gutter', 'Chip', 'Moose', 'Lefty', 'Biff', 'Sven', 'Rhonda', 'Skip', 'Butch', 'Doreen', 'Pickles',
  'Tex', 'Mildred', 'Sully', 'Boomer', 'Gus', 'Wanda', 'Flip', 'Marv', 'Bev', 'Hank', 'Lulu', 'Ziggy'];
const LAST = ['McGlove', 'Pemberton', 'Vasquez', 'Kowalski', 'Thunderbutt', 'O\'Malley', 'Lindqvist', 'Featherby',
  'Grubb', 'Dingleberry', 'Marsh', 'Higgins', 'Ruckus', 'Applebaum', 'Stroganoff', 'Plunkett', 'Bumgardner', 'Nub'];

// Each template returns { type, name, set, art, stats, flavor, hue }.
const TEMPLATES = [
  r => ({ type: 'Baseball', art: '⚾', hue: 205,
    name: `${pick(r, FIRST)} ${pick(r, LAST)}`, set: `${num(r, 1971, 1994)} Rookie · ${pick(r, ['Shortstop', 'Left Field', 'Catcher', 'Relief Pitcher', 'Bat Boy', 'Mascot'])}`,
    stats: [['AVG', `.${num(r, 101, 249)}`], ['ERR', num(r, 20, 99)]],
    flavor: pick(r, ['Once caught a foul ball with his hat. Kept the hat.', 'Led the league in spitting, 1983.', 'His mom has 4,000 of this card.', 'Card smells faintly of bubblegum.']) }),
  r => ({ type: 'Bowling', art: '🎳', hue: 25,
    name: `"${pick(r, ['Gutter', 'Split', 'Turkey', 'Lane Nine', 'Big Shoes'])}" ${pick(r, FIRST)}`, set: `${pick(r, ['Tuesday Night', 'Sunday Seniors', 'Strike Kings', 'Pinbusters'])} League`,
    stats: [['AVG', num(r, 61, 129)], ['SHOE', `${num(r, 8, 15)}½`]],
    flavor: pick(r, ['Bowled a 300 once. Nobody saw it.', 'Owns his own ball. Named it Kevin.', 'Team shirt sponsored by a muffler shop.']) }),
  r => ({ type: 'Curling', art: '🥌', hue: 190,
    name: `${pick(r, ['Sweepin\'', 'Hurry-Hard', 'Frosty', 'Broomhilda'])} ${pick(r, FIRST)}`, set: `${pick(r, ['Winter Classic', 'Provincial Semis', 'Rink 4 Legends'])}`,
    stats: [['BRR', num(r, 9, 40)], ['YELL', `${num(r, 90, 120)}dB`]],
    flavor: pick(r, ['Has swept more ice than a Zamboni.', '"HARD! HARDER! OKAY STOP."', 'The stone weighs more than his car.']) }),
  r => ({ type: 'Golf', art: '⛳', hue: 110,
    name: `${pick(r, FIRST)} ${pick(r, LAST)} III`, set: `Country Club Series · Mulligan Ed.`,
    stats: [['HCP', num(r, 18, 36)], ['BALLS LOST', num(r, 300, 999)]],
    flavor: pick(r, ['Plays in socks with sandals. Undefeated at mini-golf.', 'Yells "Fore!" at random.', 'His caddie quit mid-swing.']) }),
  r => ({ type: 'Hot Dog Eating', art: '🌭', hue: 0,
    name: `${pick(r, FIRST)} "The ${pick(r, ['Vacuum', 'Bottomless', 'Hinge', 'Mustard Storm'])}"`, set: `Competitive Eating Pro Set`,
    stats: [['HDB', num(r, 41, 77)], ['CHEW', 'None']],
    flavor: pick(r, ['Unhinges jaw on request.', 'Doctor advises against this card.', 'Training diet: also hot dogs.']) }),
  r => ({ type: 'Lawn Bowls', art: '🟤', hue: 80,
    name: `${pick(r, ['Grandma', 'Grandpa', 'Aunt', 'Old Man'])} ${pick(r, FIRST)}`, set: `Retirement Village Invitational`,
    stats: [['AGE', num(r, 78, 103)], ['NAPS', num(r, 3, 9)]],
    flavor: pick(r, ['Will tell you about 1952.', 'Undisputed king of the green.', 'Brought a thermos. It is not tea.']) }),
  r => ({ type: 'Dragon', art: '🐉', hue: 350,
    name: `${pick(r, ['Infernal', 'Obsidian', 'Ultimate', 'Shadow', 'Chaos'])} ${pick(r, ['Flamdrake', 'Wyrmlord', 'Scaletyrant', 'Doomwing'])}`, set: `Lv ${num(r, 90, 99)} · Legendary Dragon`,
    stats: [['ATK', 9000], ['DEF', 9000]],
    flavor: pick(r, ['When this card is played, nothing happens.', 'Destroys all other cards. (It does not.)', 'Banned in 14 kitchen-table leagues.']) }),
  r => ({ type: 'Critter', art: pick(r, ['🐸', '🐭', '🐶', '🦔', '🐢', '🦆']), hue: 55,
    name: `${pick(r, ['Puddle', 'Zap', 'Mossy', 'Sizzle', 'Pebble', 'Fizz'])}${pick(r, ['pup', 'toad', 'mon', 'chu', 'kit', 'bun'])}`, set: `Basic · ${pick(r, ['Water', 'Zappy', 'Leaf', 'Rock', 'Soda'])} type`,
    stats: [['HP', num(r, 30, 70)], ['CUTE', 'Yes']],
    flavor: pick(r, ['It only knows one move: Be Thrown.', 'Evolves into a slightly bigger card.', 'Gotta throw \'em all.']) }),
  r => ({ type: 'Spell', art: pick(r, ['✨', '🔮', '🌀', '⚡']), hue: 275,
    name: `${pick(r, ['Arcane', 'Forbidden', 'Mana', 'Eldritch'])} ${pick(r, ['Floodgate', 'Counter-counter', 'Shuffle', 'Paperwork'])}`, set: `Instant · Costs ${num(r, 4, 12)} mana`,
    stats: [['MANA', num(r, 4, 12)], ['RULES', '6 pages']],
    flavor: pick(r, ['Read the 40-page ruling before playing.', 'Target player loses track of the rules.', 'Works best when thrown.']) }),
  r => ({ type: 'Utility', art: pick(r, ['🪨', '🧦', '📋', '🔑', '🧾']), hue: 0, gray: true,
    name: pick(r, ['A Regular Rock', 'Coupon: 10% Off Socks', 'Checklist Card', 'Rules Insert', 'Code Card (Unused)', 'Basic Energy', 'Receipt']),
    set: 'Filler · Every Pack Has One',
    stats: [['VALUE', '$0.00'], ['USE', 'Throw']],
    flavor: pick(r, ['You got three of these.', 'Technically a card.', 'Nobody has ever wanted this.']) }),
  r => ({ type: 'Hockey', art: '🏒', hue: 220,
    name: `${pick(r, FIRST)} "${pick(r, ['No Teeth', 'The Wall', 'Penalty Box', 'Slapshot'])}" ${pick(r, LAST)}`, set: `${num(r, 1976, 1992)} Ice Legends`,
    stats: [['PIM', num(r, 200, 480)], ['TEETH', num(r, 3, 19)]],
    flavor: pick(r, ['Spent the whole season in the penalty box.', 'Card is slightly chipped. So is he.']) }),
  r => ({ type: 'Darts', art: '🎯', hue: 140,
    name: `${pick(r, FIRST)} "${pick(r, ['Bullseye', 'Treble', 'Wobbly'])}" ${pick(r, LAST)}`, set: 'Pub League All-Stars',
    stats: [['180s', num(r, 0, 3)], ['PINTS', num(r, 6, 14)]],
    flavor: pick(r, ['Accuracy decreases with each pint.', 'Only ever hits the 1.']) }),
];

export const RARITIES = [
  { name: 'Common', sym: '●', w: 50, mult: 1 },
  { name: 'Uncommon', sym: '◆', w: 25, mult: 1 },
  { name: 'Rare', sym: '★', w: 14, mult: 1.5 },
  { name: 'Ultra Rare Holo', sym: '★★', w: 7, mult: 2, holo: true },
  { name: 'Misprint', sym: '?!', w: 3, mult: 1, misprint: true },
  { name: 'Secret Rare', sym: '✦', w: 1.5, mult: 3, holo: true },
];
const RW = RARITIES.reduce((s, x) => s + x.w, 0);

const cache = new Map();
export function makeCard(seed) {
  seed = seed >>> 0;
  if (cache.has(seed)) return cache.get(seed);
  const r = mulberry(seed);
  const c = pick(r, TEMPLATES)(r);
  let roll = r() * RW;
  let rar = RARITIES[0];
  for (const x of RARITIES) { if ((roll -= x.w) < 0) { rar = x; break; } }
  c.rarity = rar;
  c.seed = seed;
  c.price = rar.holo ? `$${num(r, 40, 900)}` : `$0.0${num(r, 1, 9)}`;
  c.tilt = (r() - 0.5) * 0.3;
  if (cache.size > 400) cache.delete(cache.keys().next().value);
  cache.set(seed, c);
  return c;
}

function roundRect(ctx, x, y, w, h, rad) {
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function fitText(ctx, text, maxW, size, weight = 800, family = 'system-ui, sans-serif') {
  let s = size;
  do { ctx.font = `${weight} ${s}px ${family}`; s -= 1; } while (ctx.measureText(text).width > maxW && s > 6);
}

// Draws a card face into (0, 0, w, h). w:h should be about 5:7.
export function drawCard(ctx, card, w, h, t = 0) {
  const u = w / 100;
  const hue = card.hue;
  const sat = card.gray ? 0 : 70;
  ctx.save();
  // border
  roundRect(ctx, 0, 0, w, h, 6 * u);
  ctx.fillStyle = card.rarity.holo ? `hsl(${(t * 60 + hue) % 360} 80% 60%)` : card.gray ? '#9a9a9a' : `hsl(${hue} ${sat}% 42%)`;
  ctx.fill();
  ctx.lineWidth = 1.2 * u;
  ctx.strokeStyle = '#1a1420';
  ctx.stroke();
  // inner panel
  roundRect(ctx, 4 * u, 4 * u, w - 8 * u, h - 8 * u, 3.5 * u);
  ctx.fillStyle = card.gray ? '#e6e3dc' : `hsl(${hue} 55% 88%)`;
  ctx.fill();
  // name bar
  ctx.fillStyle = card.gray ? '#cfcac0' : `hsl(${hue} 60% 76%)`;
  ctx.fillRect(6 * u, 6 * u, w - 12 * u, 13 * u);
  ctx.fillStyle = '#1a1420';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  fitText(ctx, card.name, w - 26 * u, 8.5 * u);
  ctx.fillText(card.name, 8 * u, 12.8 * u);
  ctx.textAlign = 'right';
  ctx.font = `900 ${7.5 * u}px system-ui, sans-serif`;
  ctx.fillText(card.rarity.sym, w - 8 * u, 12.8 * u);
  // art window
  const ax = 8 * u, ay = 22 * u, aw = w - 16 * u, ah = 56 * u;
  const g = ctx.createLinearGradient(ax, ay, ax + aw, ay + ah);
  g.addColorStop(0, card.gray ? '#ccc' : `hsl(${hue + 30} 70% 72%)`);
  g.addColorStop(1, card.gray ? '#888' : `hsl(${hue - 30} 60% 45%)`);
  ctx.fillStyle = g;
  ctx.fillRect(ax, ay, aw, ah);
  ctx.save();
  ctx.translate(ax + aw / 2, ay + ah / 2 + 2 * u);
  if (card.rarity.misprint) ctx.rotate(Math.PI);
  ctx.textAlign = 'center';
  ctx.font = `${38 * u}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
  ctx.fillText(card.art, 0, 0);
  ctx.restore();
  if (card.rarity.holo) {
    const sh = ((t * 0.8) % 2) - 0.5;
    const hg = ctx.createLinearGradient(ax + aw * sh - aw * 0.5, ay, ax + aw * sh + aw * 0.5, ay + ah);
    hg.addColorStop(0, 'rgba(255,255,255,0)');
    hg.addColorStop(0.45, 'rgba(255,120,240,0.35)');
    hg.addColorStop(0.5, 'rgba(255,255,255,0.7)');
    hg.addColorStop(0.55, 'rgba(120,240,255,0.35)');
    hg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = hg;
    ctx.fillRect(ax, ay, aw, ah);
  }
  ctx.lineWidth = 0.8 * u;
  ctx.strokeStyle = '#1a1420';
  ctx.strokeRect(ax, ay, aw, ah);
  // type line
  ctx.fillStyle = '#1a1420';
  ctx.textAlign = 'left';
  fitText(ctx, card.set, w - 18 * u, 6 * u, 700);
  ctx.fillText(card.set, 8 * u, 84 * u);
  // stats
  ctx.font = `900 ${8 * u}px system-ui, sans-serif`;
  const st = card.stats.map(([k, v]) => `${k} ${v}`).join('   ');
  fitText(ctx, st, w - 16 * u, 8 * u, 900);
  ctx.fillText(st, 8 * u, 95 * u);
  // flavour
  ctx.font = `italic 500 ${5.6 * u}px Georgia, serif`;
  const words = card.flavor.split(' ');
  let line = '', y = 106 * u;
  for (const wd of words) {
    const test = line ? line + ' ' + wd : wd;
    if (ctx.measureText(test).width > w - 18 * u && line) { ctx.fillText(line, 9 * u, y); line = wd; y += 6.8 * u; }
    else line = test;
  }
  if (line && y < h - 10 * u) ctx.fillText(line, 9 * u, y);
  // footer
  ctx.font = `700 ${4.6 * u}px system-ui, sans-serif`;
  ctx.globalAlpha = 0.75;
  ctx.fillText(`${card.rarity.name} · ${card.type}`, 8 * u, h - 8 * u);
  ctx.textAlign = 'right';
  ctx.fillText(card.price, w - 8 * u, h - 8 * u);
  ctx.restore();
}

export function drawBack(ctx, w, h, tint = '#c33') {
  const u = w / 100;
  ctx.save();
  roundRect(ctx, 0, 0, w, h, 6 * u);
  ctx.fillStyle = '#20183a';
  ctx.fill();
  ctx.lineWidth = 1.2 * u;
  ctx.strokeStyle = '#0d0a18';
  ctx.stroke();
  roundRect(ctx, 6 * u, 6 * u, w - 12 * u, h - 12 * u, 4 * u);
  ctx.strokeStyle = tint;
  ctx.lineWidth = 3 * u;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(w / 2, h / 2, 30 * u, 42 * u, 0.4, 0, Math.PI * 2);
  ctx.fillStyle = tint;
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${11 * u}px system-ui, sans-serif`;
  ctx.fillText('CARD', w / 2, h / 2 - 7 * u);
  ctx.fillText('CHUCK', w / 2, h / 2 + 7 * u);
  ctx.restore();
}
