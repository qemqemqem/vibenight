// The crew: everybody in black tie, drawn as silhouettes with a thin gold light down one side. For the big screen and the
// phones alike. The player's color is only in a bow tie, a pocket square or a jewel (--c).
// The picture is 200 × 250 and fades out at the bottom.

// Every piece is its outline in light with its black shape on top, so the light only shows at the edge.
const piece = d => `<path class="rim" d="${d}"/><path class="body" d="${d}"/>`;
const mirror = d => `<g transform="matrix(-1 0 0 1 200 0)">${d}</g>`;

const HEAD = 'M100 28C116 28 122.5 40 122 54C124.5 52.5 127 54.5 126.3 59C125.5 64.5 123.5 69.5 120.3 69.5C118.8 75.5 116.5 80.5 113 84.5C108.5 89.5 104.5 92.5 100 92.5S91.5 89.5 87 84.5C83.5 80.5 81.2 75.5 79.7 69.5C76.5 69.5 74.5 64.5 73.7 59C73 54.5 75.5 52.5 78 54C77.5 40 84 28 100 28Z';
const FACE = 'M100 30C114 30 120 41 119.5 56C119.2 67 115.5 76 110 83.5C106 89 103 91.5 100 91.5S94 89 90 83.5C84.5 76 80.8 67 80.5 56C80 41 86 30 100 30Z';
const SUIT = 'M87 80C87.5 95 86 101 79 105C66 110.5 48 112 35 116.5C24 121 19.5 132 18 150C15.5 182 13 216 12 252H188C187 216 184.5 182 182 150C180.5 132 176 121 165 116.5C152 112 134 110.5 121 105C114 101 112.5 95 113 80Z';
const GOWN = 'M92 80C92.5 97 91.5 105 85 109C75 115 62 116 55 124C48 133 47 152 45 172C43 196 40 222 38 252H52C55 226 59 202 65 184C68 204 69 220 64 252H136C131 220 132 204 135 184C141 202 145 226 148 252H162C160 222 157 196 155 172C153 152 152 133 145 124C138 116 125 115 115 109C108.5 105 107.5 97 108 80Z';

const TUX = `<path class="shirt" d="M87 101L100 176L113 101L100 110Z"/>
  <path class="satin" d="M85 102L77 109L70 138L82 141L77 149L99 192L99.5 172Z"/>${mirror('<path class="satin" d="M85 102L77 109L70 138L82 141L77 149L99 192L99.5 172Z"/>')}`;
const BOW = '<path class="gem" d="M100 112.5C95 107 88 104.5 82.5 105.5C81 110 81 116 82.5 120.5C88 121.5 95 119 100 113.5C105 119 112 121.5 117.5 120.5C119 116 119 110 117.5 105.5C112 104.5 105 107 100 112.5Z"/><rect class="knot" x="96.8" y="108.5" width="6.4" height="9" rx="2"/>';
const SQUARE = '<path class="gem" d="M132 158L134 150.5L152 147.5L152.5 155Z"/>';
const JEWEL = y => `<path class="gem" d="M100 ${y - 8}L106 ${y}L100 ${y + 10}L94 ${y}Z"/><path class="facet" d="M100 ${y - 8}L106 ${y}H94Z"/>`;
const CHAIN = (y, w = 14) => `<path class="chain" d="M${100 - w} ${y - 26}Q${100 - w * 0.8} ${y - 12} 100 ${y - 8}Q${100 + w * 0.8} ${y - 12} ${100 + w} ${y - 26}"/>`;
const DROPS = '<path class="glint" d="M79.5 72L82 78L79.5 86L77 78ZM120.5 72L123 78L120.5 86L118 78Z"/>';
const SWEETHEART = '<path class="seam" d="M62 158C70 146 88 144 100 157C112 144 130 146 138 158"/>';
const DOMINO = '<path class="mask" d="M100 58.5C95 53 87.5 51.5 78.7 49.5C78.2 57 80.5 65.5 87 67.5C92.5 69 96 64 100 63.5C104 64 107.5 69 113 67.5C119.5 65.5 121.8 57 121.3 49.5C112.5 51.5 105 53 100 58.5Z"/><path class="eyes" d="M84 57.5C88 56.5 92 58 94.5 61.5C90.5 63.5 86 62 84 57.5ZM116 57.5C112 56.5 108 58 105.5 61.5C109.5 63.5 114 62 116 57.5Z"/>';

const LOOKS = [
  // side parting, bow tie
  piece(SUIT) + TUX + BOW + piece(HEAD) + piece('M76.5 58C72.5 38 78 20 97 17.5C115 14 128 25 125 46C124.5 51 124 55 123 58C121.5 50 120 44 116 39C106 41 92 40 86 34C81 40 78.5 48 76.5 58Z') + DOMINO,
  // an updo and a jewel
  piece(GOWN) + SWEETHEART + CHAIN(132) + JEWEL(132) + piece('M100 18C91 18 86 13 87.5 8C90 2.5 110 2.5 112.5 8C114 13 109 18 100 18Z') + piece(FACE) + piece('M79 60C74 40 78 14 100 12C122 14 126 40 121 60C119 48 115 40 106 35C96 42 84 46 79 60Z') + DROPS,
  // a hat over the eyes
  piece(SUIT) + TUX + BOW + piece(HEAD) + piece('M74 42C74 26 78 10 86 8C92 6 96 11 100 11S108 5 115 8C123 12 126 28 126 40Z') + piece('M56 47C62 40 72 39 80 40C94 42 108 41 122 37C132 34 142 34 147 38C143 46 130 52 112 54C92 57 68 56 56 47Z'),
  // a sleek bob and a choker
  piece(GOWN) + SWEETHEART + piece('M74 88C70 70 68 40 78 26C88 13 112 13 122 26C132 40 130 70 126 88C122 92 116 92 112 90L88 90C84 92 78 92 74 88Z') + piece('M92 80C92.5 97 91.5 105 85 109H115C108.5 105 107.5 97 108 80Z') + '<path class="chain" d="M91.5 98Q100 103 108.5 98"/>' + JEWEL(108) + piece(FACE) + piece('M80 60C78 44 82 28 100 27C118 28 122 44 120 60C119 52 118 48 117 46H83C82 48 81 52 80 60Z') + DOMINO,
  // cropped, pocket square
  piece(SUIT) + TUX + SQUARE + '<path class="knot" d="M95 106H105L103 114L107 160L100 170L93 160L97 114Z"/>' + piece(HEAD) + piece('M77.5 52C75 34 82 22 100 21.5C118 22 125 34 122.5 52C121 44 118 38 113 36C104 33 96 33 87 36C82 38 79 44 77.5 52Z'),
  // a wide brim
  piece(GOWN) + SWEETHEART + CHAIN(132) + JEWEL(132) + piece(FACE) + piece('M78 40C78 22 86 12 102 12C118 12 126 24 125 40Z') + piece('M34 58C40 42 66 33 98 34C132 32 160 30 170 40C166 50 146 52 122 50C94 50 60 52 34 58Z') + DROPS,
  // long waves
  piece('M100 10C78 10 68 28 69 52C70 70 62 78 60 94C58 112 66 124 74 130C84 128 90 118 91 104H109C110 118 118 130 130 134C140 126 144 112 141 96C138 80 131 70 131 52C132 28 122 10 100 10Z') + piece(GOWN) + SWEETHEART + CHAIN(128) + JEWEL(128) + piece(FACE) + piece('M79 62C74 40 80 15 102 14C123 16 127 40 121 62C121 48 116 36 104 28C98 40 84 46 79 62Z') + DROPS,
  // full round hair, a tuxedo and earrings
  piece('M100 4C74 4 57 22 57 44C57 63 68 76 82 80H118C132 76 143 63 143 44C143 22 126 4 100 4Z') + piece(SUIT) + TUX + BOW + piece(FACE) + piece('M79.5 58C76 44 80 30 100 29C120 30 124 44 120.5 58C120 48 116 41 110 38.5C104 36.5 96 36.5 90 38.5C84 41 80 48 79.5 58Z') + DROPS,
];

const COLORS = ['#ff5d5d', '#4dabff', '#ffd23f', '#4ce08a', '#c77dff', '#ff9f43', '#00d2d3', '#ff6bcb', '#a3e635', '#f8fafc', '#fb7185', '#38bdf8'];   // vn.palette
/** A player's look comes from their color, so their phone and the big screen agree. */
const lookOf = color => Math.max(0, COLORS.indexOf(String(color).toLowerCase())) % LOOKS.length;
/** What every picture on the page is colored with: put it in the page once. */
export const DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
  <linearGradient id="crew-rim" x1="0" x2="1" y1="0.35" y2="0"><stop offset="0" stop-color="#e3b45c" stop-opacity="0.32"/><stop offset="0.3" stop-color="#e3b45c" stop-opacity="0.05"/><stop offset="0.62" stop-color="#e3b45c" stop-opacity="0.15"/><stop offset="0.9" stop-color="#ffe3a6"/></linearGradient>
  <linearGradient id="crew-body" x1="0" x2="1" y1="0" y2="0.3"><stop offset="0" stop-color="#060508"/><stop offset="0.7" stop-color="#09080b"/><stop offset="1" stop-color="#1a1510"/></linearGradient>
  <linearGradient id="crew-satin" x1="0" x2="1" y1="0" y2="0.5"><stop offset="0" stop-color="#3a2a12"/><stop offset="0.6" stop-color="#8a6428"/><stop offset="0.82" stop-color="#ecc273"/><stop offset="1" stop-color="#9a6d28"/></linearGradient>
</defs></svg>`;

/** Someone with this color, as an svg string. */
export const crew = color => `<svg class="crew" viewBox="0 0 200 250" aria-hidden="true">${LOOKS[lookOf(color)]}</svg>`;
