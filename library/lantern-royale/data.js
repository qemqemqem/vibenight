// Lantern Royale: the bestiary and the level-up abilities.

// ai: chase · weave (wisp) · hop (slime) · lunge (hornet) · ranged (spitter) · bomb (puffball) · elite (shade)
// face: the sprite turns to its heading
export const BUGS = {
  gnat: { name: 'Moth', r: 8, hp: 10, spd: 62, dmg: 3, xp: 1, color: '#b48cff', ai: 'chase', face: true, w: t => 10 },
  wisp: { name: 'Wisp', r: 9, hp: 16, spd: 84, dmg: 5, xp: 2, color: '#5fe3ff', ai: 'weave', face: true, w: t => (t > 8 ? 6 : 0) },
  slime: { name: 'Slime', r: 12, hp: 30, spd: 52, dmg: 6, xp: 2, color: '#6dffb0', ai: 'hop', split: 'slimelet', w: t => (t > 15 ? 4 : 0) },
  slimelet: { name: 'Slimelet', r: 7, hp: 9, spd: 74, dmg: 3, xp: 1, color: '#6dffb0', ai: 'hop', w: () => 0 },
  beetle: { name: 'Beetle', r: 13, hp: 40, spd: 42, dmg: 8, xp: 3, color: '#7ad35f', ai: 'chase', face: true, w: t => (t > 25 ? 4 : 0) },
  hornet: { name: 'Hornet', r: 10, hp: 20, spd: 70, dmg: 9, xp: 3, color: '#ffd23f', ai: 'lunge', face: true, w: t => (t > 30 ? 3 : 0) },
  spitter: { name: 'Spitter', r: 12, hp: 26, spd: 46, dmg: 4, xp: 3, color: '#c6ff4a', ai: 'ranged', w: t => (t > 40 ? 3 : 0) },
  puffball: { name: 'Puffball', r: 13, hp: 22, spd: 58, dmg: 0, xp: 3, color: '#ff9f43', ai: 'bomb', w: t => (t > 50 ? 3 : 0) },
  brute: { name: 'Brute', r: 18, hp: 120, spd: 34, dmg: 12, xp: 7, color: '#ff6a4d', ai: 'chase', w: t => (t > 70 ? 2 : 0) },
  shade: { name: 'Shade', r: 26, hp: 520, spd: 46, dmg: 16, xp: 0, color: '#b06bff', ai: 'elite', w: () => 0 },
};

// kind: weapon (a new way to hurt things) · passive (makes you better) · rare
export const UPGRADES = [
  // the lantern's own sparks
  { id: 'rate', icon: '🕯️', name: 'Quick Wick', desc: 'Sparks fire 18% faster', max: 6, color: '#ffd27a', kind: 'passive', apply: L => { L.interval *= 0.82; } },
  { id: 'dmg', icon: '🔥', name: 'Hot Embers', desc: '+30% damage to everything', max: 99, color: '#ff8a5c', kind: 'passive', apply: L => { L.dmg *= 1.3; } },
  { id: 'multi', icon: '🎇', name: 'Split Flame', desc: '+1 spark per volley', max: 4, color: '#ffb347', kind: 'passive', apply: L => { L.multi++; } },
  { id: 'pierce', icon: '📌', name: 'Needle Light', desc: 'Sparks pierce +1 target', max: 3, color: '#f4f1a0', kind: 'passive', apply: L => { L.pierce++; } },
  { id: 'big', icon: '🌕', name: 'Bonfire Sparks', desc: 'Bigger sparks: +20% damage and knockback', max: 3, color: '#ffc06b', kind: 'passive', apply: L => { L.sparkSize *= 1.3; L.dmg *= 1.2; } },
  { id: 'range', icon: '🔭', name: 'Long Light', desc: '+18% spark range', max: 4, color: '#ffe9a8', kind: 'passive', apply: L => { L.range *= 1.18; } },
  { id: 'crit', icon: '🍀', name: 'Lucky Spark', desc: '+12% chance to deal double damage', max: 4, color: '#8dff6b', kind: 'passive', apply: L => { L.crit += 0.12; } },
  { id: 'twin', icon: '☄️', name: 'Twin Bolt', desc: 'Your ember bolt fires +1 more at rivals', max: 2, color: '#ff6b9a', kind: 'passive', apply: L => { L.twin++; } },
  // new weapons
  { id: 'blades', icon: '🦋', name: 'Moth Blades', desc: '+1 blade circling you', max: 5, color: '#c9b8ff', kind: 'weapon', apply: L => { L.blades++; } },
  { id: 'pulse', icon: '💫', name: 'Lantern Pulse', desc: 'A shockwave every few seconds, bigger each rank', max: 5, color: '#7fe9d0', kind: 'weapon', apply: L => { L.pulse++; } },
  { id: 'chain', icon: '⚡', name: 'Chain Spark', desc: 'Lightning leaps between 3 targets (+1 a rank)', max: 4, color: '#9fd8ff', kind: 'weapon', apply: L => { L.chain++; } },
  { id: 'trail', icon: '♨️', name: 'Ember Trail', desc: 'Leave burning embers where you walk', max: 3, color: '#ff7b3a', kind: 'weapon', apply: L => { L.trail++; } },
  { id: 'moths', icon: '✨', name: 'Firefly Friends', desc: '+1 firefly that hunts for you', max: 4, color: '#e8ff7a', kind: 'weapon', apply: L => { L.fam.push({ x: L.x, y: L.y, tgt: null, cd: 0, a: Math.random() * 6.28 }); } },
  { id: 'comet', icon: '🌠', name: 'Starfall', desc: 'Stars crash down on nearby enemies', max: 4, color: '#c4b0ff', kind: 'weapon', apply: L => { L.comet++; } },
  { id: 'nova', icon: '💥', name: 'Dash Nova', desc: 'Your dash ends in a fiery blast', max: 3, color: '#ff5d3a', kind: 'weapon', apply: L => { L.nova++; } },
  // staying alive
  { id: 'health', icon: '🧥', name: 'Thick Cloak', desc: '+30 max health, heal 40', max: 99, color: '#ff7f9f', kind: 'passive', apply: L => { L.max += 30; L.hp = Math.min(L.max, L.hp + 40); } },
  { id: 'regen', icon: '💗', name: 'Slow Burn', desc: 'Heal 1.5 health a second', max: 4, color: '#ff9fd0', kind: 'passive', apply: L => { L.regen += 1.5; } },
  { id: 'vamp', icon: '🩸', name: 'Ember Thirst', desc: 'Heal 4% of the damage you deal', max: 3, color: '#ff4f6e', kind: 'passive', apply: L => { L.vamp += 0.04; } },
  { id: 'ward', icon: '🛡️', name: 'Glass Ward', desc: 'A ward blocks one hit, then recharges', max: 3, color: '#8ff0ff', kind: 'passive', apply: L => { L.ward++; L.wardUp = true; } },
  { id: 'thorns', icon: '🌵', name: 'Thorn Mantle', desc: 'Bugs that bite you get burned; rivals take 15% back', max: 3, color: '#a6e06b', kind: 'passive', apply: L => { L.thorns++; } },
  { id: 'frost', icon: '❄️', name: 'Frost Aura', desc: 'Bugs and rivals near you slow down', max: 3, color: '#bfe8ff', kind: 'passive', apply: L => { L.frost++; } },
  // moving and growing
  { id: 'speed', icon: '👟', name: 'Light Feet', desc: '+10% move speed', max: 4, color: '#8fd3ff', kind: 'passive', apply: L => { L.spd *= 1.1; } },
  { id: 'dash', icon: '💨', name: 'Quick Step', desc: 'Dash recharges 25% faster', max: 3, color: '#a0e4ff', kind: 'passive', apply: L => { L.dashMul *= 0.75; } },
  { id: 'magnet', icon: '🧲', name: 'Glow Lure', desc: '+50% pickup range', max: 4, color: '#9dff9a', kind: 'passive', apply: L => { L.magnet *= 1.5; } },
  { id: 'greed', icon: '💰', name: 'Glow Greed', desc: '+25% glow from everything', max: 3, color: '#ffe066', kind: 'passive', apply: L => { L.xpMul *= 1.25; } },
  { id: 'phoenix', icon: '🐦', name: 'Phoenix Wick', desc: 'Once, rise from the ashes with half health', max: 1, color: '#ffae3a', kind: 'rare', apply: L => { L.phoenix = true; } },
];
export const UP = Object.fromEntries(UPGRADES.map(u => [u.id, u]));
