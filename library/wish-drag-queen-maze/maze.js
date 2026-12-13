// The club floor plan. One tile = 12 buffer pixels.
//   #  wall          .  glitter (a sequin)       o  cocktail (slay mode)
//   P  the velvet queue (zombies wait here)      D  the velvet rope (only zombies pass)
//   Q  the runway, where the queen enters        (space) floor with nothing on it
// Row 10 runs off both edges: the side doors wrap around.
export const ROWS = [
  '###########################',
  '#.........#######.........#',
  '#.#######.#PPPPP#.#######.#',
  '#.#######.#PPPPP#.#######.#',
  '#o........###D###........o#',
  '#.###.###.........###.###.#',
  '#.###.###.###.###.###.###.#',
  '#.###.................###.#',
  '#.###.###.........###.###.#',
  '#.###.###..#...#..###.###.#',
  ' ............#............ ',
  '#.###.###..#...#..###.###.#',
  '#.###.###.........###.###.#',
  '#.###.................###.#',
  '#.###.###.###.###.###.###.#',
  '#.###.###.###.###.###.###.#',
  '#o........###Q###........o#',
  '#.#######.###.###.#######.#',
  '#.#######.###.###.#######.#',
  '#.........................#',
  '###########################',
];

export const MW = ROWS[0].length;
export const MH = ROWS.length;
export const TILE = 12;

export const FLOOR = 0, WALL = 1, PEN = 2, DOOR = 3;
export const grid = new Uint8Array(MW * MH);
export const SEQUINS = [];      // tile indexes that start with glitter
export const COCKTAILS = [];    // [x, y]
export const PEN_SLOTS = [];    // [x, y] inside the queue
let start = null;
for (let y = 0; y < MH; y++) {
  for (let x = 0; x < MW; x++) {
    const ch = ROWS[y][x];
    const i = y * MW + x;
    grid[i] = ch === '#' ? WALL : ch === 'P' ? PEN : ch === 'D' ? DOOR : FLOOR;
    if (ch === '.') SEQUINS.push(i);
    if (ch === 'o') COCKTAILS.push([x, y]);
    if (ch === 'P') PEN_SLOTS.push([x, y]);
    if (ch === 'Q') start = [x, y];
  }
}
// zombies line up in the queue from the middle out
PEN_SLOTS.sort((a, b) => Math.abs(a[0] - 13) - Math.abs(b[0] - 13) || b[1] - a[1]);

export const QUEEN_START = start;
export const DOOR_TILE = [13, 4];
export const EXIT_TILE = [13, 5];
export const BUBBLY_TILE = [13, 13];
export const DANCE = { x0: 9, y0: 7, x1: 17, y1: 13 };
export const RUNWAY = { x: 13, y0: 14, y1: 18 };

export const wrapX = x => ((x % MW) + MW) % MW;
export const tileAt = (x, y) => (y < 0 || y >= MH ? WALL : grid[y * MW + wrapX(x)]);
export const isWall = (x, y) => tileAt(x, y) === WALL;

export const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
export const DIR4 = [DIRS.up, DIRS.left, DIRS.down, DIRS.right];

// Breadth-first distances from a set of source tiles over tiles where walk(type) is true.
// Returns an Int16Array (unreached = 9999).
const queue = new Int32Array(MW * MH);
export function bfs(sources, walk) {
  const dist = new Int16Array(MW * MH).fill(9999);
  let head = 0, tail = 0;
  for (const i of sources) {
    if (dist[i] === 9999) { dist[i] = 0; queue[tail++] = i; }
  }
  while (head < tail) {
    const i = queue[head++];
    const x = i % MW, y = (i / MW) | 0;
    const d = dist[i] + 1;
    for (const [dx, dy] of DIR4) {
      const ny = y + dy;
      if (ny < 0 || ny >= MH) continue;
      const j = ny * MW + wrapX(x + dx);
      if (dist[j] !== 9999 || !walk(grid[j])) continue;
      dist[j] = d;
      queue[tail++] = j;
    }
  }
  return dist;
}
export const queenWalk = t => t === FLOOR;
