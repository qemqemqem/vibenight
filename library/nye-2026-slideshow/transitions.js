// The changes of photo. Most are quiet: a fade, a slide to the side, a soft wipe.
// Now and then one is a midnight of its own: a mirror ball, a burst of confetti,
// a glass filling up, fireworks, streamers, the clock striking twelve, or gold leaf.
//
// A transition is a fragment shader that draws the screen at progress uP
// (0 = only the old photo, 1 = only the new one). In it:
//   A(p), B(p)   the old and new photos at p (0..1 across the screen, y up), moving as they move
//   vP, uAsp     this pixel (0..1), and the screen's width / height (uHigh: its height in pixels)
//   uT, uSeed    seconds, and a number that differs each time
// At uP = 0 and 1 it must show exactly A and B, or the cut will jump.
// `quiet: true` is for the calm ones (show.js picks those most of the time).
// `pieces: true` also draws the old photo as torn-up quads on top (see PIECES).

export const HEAD = `#version 300 es
precision highp float;
uniform sampler2D uA, uB;
uniform vec4 uCropA, uCropB;   // centre and size of the screen, in photo coordinates (over 1: wider or taller than the photo)
uniform float uLodA, uLodB, uP, uT, uSeed, uAsp, uHigh;
const float PI = 3.14159265, TAU = 6.2831853;
const vec3 GOLD = vec3(.965, .788, .27), PAPER = vec3(1., .98, .94);
// The whole photo, and where it leaves room, a dim blur of itself that carries on from its edge.
vec3 photo(sampler2D s, vec4 crop, float lod, vec2 p) {
  p = clamp(p, 0., 1.);
  vec2 q = crop.xy + (vec2(p.x, 1. - p.y) - .5) * crop.zw;
  vec2 in2 = clamp((.5 - abs(q - .5)) / (crop.zw * vec2(1. / uAsp, 1.) / uHigh) + .5, 0., 1.);   // how much of this pixel is photo
  float in1 = in2.x * in2.y;
  vec3 col = in1 > 0. ? textureLod(s, q, lod).rgb : vec3(0.);
  if (in1 > .999) return col;
  vec2 size = vec2(textureSize(s, 0)), m = 1. - abs(1. - mod(q, 2.));   // m: mirrored back into the photo
  float soft = log2(max(size.x, size.y) / 24.);
  vec2 d = .5 * exp2(soft) / size;
  vec3 blur = textureLod(s, m + d, soft).rgb + textureLod(s, m - d, soft).rgb
            + textureLod(s, m + vec2(d.x, -d.y), soft).rgb + textureLod(s, m + vec2(-d.x, d.y), soft).rgb;
  return mix(blur * .25 * .26, col, in1);
}
vec3 A(vec2 p) { return photo(uA, uCropA, uLodA, p); }
vec3 B(vec2 p) { return photo(uB, uCropB, uLodB, p); }
float h1(float n) { return fract(sin(n * 127.1 + 11.7) * 43758.5453); }
float h2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y);
}
vec3 party(float n) {   // the party's paper colours
  n = fract(n) * 5.;
  return n < 1. ? GOLD : n < 2. ? vec3(.85, .19, .36) : n < 3. ? vec3(.17, .31, .84) : n < 4. ? vec3(.12, .65, .45) : PAPER;
}
`;

const FRAG = 'in vec2 vP;\nout vec4 o;\n';

// One photo, while it's up.
export const STILL = `${HEAD}${FRAG}void main() { o = vec4(B(vP), 1.); }`;

export const TRANSITIONS = {
  fade: { seconds: 1.6, quiet: true, frag: `
void main() { o = vec4(mix(A(vP), B(vP), smoothstep(0., 1., uP)), 1.); }` },

  // The new photo pushes the old one off to the left or the right.
  slide: { seconds: 1.5, quiet: true, frag: `
void main() {
  float k = uP * uP * uP * (uP * (uP * 6. - 15.) + 10.), way = uSeed < .5 ? 1. : -1.;
  float x = vP.x + way * k;
  o = vec4(x >= 0. && x <= 1. ? A(vec2(x, vP.y)) : B(vec2(x - way, vP.y)), 1.);
}` },

  // A fade that crosses the screen from one side.
  wipe: { seconds: 1.9, quiet: true, frag: `
void main() {
  float k = uP * uP * (3. - 2. * uP), x = uSeed < .5 ? vP.x : 1. - vP.x;
  o = vec4(mix(A(vP), B(vP), smoothstep(0., .45, k * 1.45 - x)), 1.);
}` },

  // The photo is made of mirrors. They turn over in a ripple and catch the light.
  mirrorball: { seconds: 2.6, frag: `
void main() {
  vec2 g = vec2(floor(10. * uAsp + .5), 10.);
  vec2 c = floor(vP * g), f = fract(vP * g) - .5, mid = (c + .5) / g;
  vec2 from = vec2(h1(uSeed), h1(uSeed + 3.));
  float far = length(vec2(uAsp, 1.));
  float at = length((mid - from) * vec2(uAsp, 1.)) / far * .58 + h2(c + uSeed) * .06;
  float q = clamp((uP - at) / .36, 0., 1.);
  q = q * q * (3. - 2. * q);
  float th = q * PI, cs = cos(th), sn = sin(th), D = 1.7;
  // where this pixel lands on a square turning about its upright axis, seen in perspective
  float X = f.x * D / (cs * D - f.x * sn);
  float Y = f.y * (D + X * sn) / D;
  bool on = abs(X) < .5 && abs(Y) < .5 && (D + X * sn) > 0.;
  float turning = smoothstep(0., .06, q) * smoothstep(1., .94, q);
  vec3 col = vec3(.015, .012, .03);
  if (on) {
    vec2 p = (c + .5 + vec2(cs >= 0. ? X : -X, Y)) / g;
    col = cs >= 0. ? A(p) : B(p);
    col *= mix(1., .45 + .55 * abs(cs), turning);
    float edge = max(abs(X), abs(Y));
    col *= 1. - .55 * turning * smoothstep(.45, .5, edge);
    float glint = pow(max(0., cos(2. * th - 1.2 - 2.2 * h2(c + 7.))), 40.) * turning;
    col += glint * mix(PAPER, GOLD, h2(c + 2.)) * (.55 + .6 * smoothstep(.75, .0, length(vec2(X + .2, Y - .2))));
  }
  // the ball's spots of light sliding over the room
  float env = sin(PI * uP); env *= env;
  vec2 r = (vP - .5) * vec2(uAsp, 1.) * 5.5;
  r = mat2(.94, .34, -.34, .94) * r + vec2(uT * 1.3, uT * .25);
  vec2 rc = floor(r), rf = fract(r) - .5 - (vec2(h2(rc), h2(rc + 5.)) - .5) * .5;
  float spot = smoothstep(.20, .05, length(rf * vec2(1., 1.35))) * step(.35, h2(rc + 9.));
  col += spot * env * .30 * mix(PAPER, party(h2(rc + 3.)), .55);
  o = vec4(col, 1.);
}` },

  // The old photo is torn into confetti, which falls away from the new one.
  confetti: { seconds: 3.4, pieces: true, frag: `
void main() {
  o = vec4(B(vP) * mix(.45, 1., smoothstep(.15, .85, uP)), 1.);
}` },

  // Somebody pours: the new photo rises behind the bubbles.
  champagne: { seconds: 3, frag: `
float bubbles(vec2 q, float n) {
  vec2 c = floor(q), f = fract(q) - .5;
  float r = .10 + .22 * h2(c + n), d = length(f - (vec2(h2(c + n + 1.), h2(c + n + 2.)) - .5) * (.9 - 2. * r));
  float ring = smoothstep(r, r - .05, d) * (.25 + .75 * smoothstep(r - .16, r - .02, d));
  return ring * step(.5, h2(c + n + 4.));
}
void main() {
  float x = vP.x * uAsp, k = uP * uP * (3. - 2. * uP), s = uSeed * 40.;
  float wave = .012 + .03 * sin(PI * uP);
  float level = mix(-.14, 1.22, k) + wave * (sin(x * 2.6 + uT * 3.1 + s) + .6 * sin(x * 6.1 - uT * 4.3 + s) + .3 * sin(x * 12.7 + uT * 6.7));
  float d = level - vP.y;   // depth under the surface
  vec3 col;
  if (d < 0.) {
    col = A(vP) * (1. - .35 * exp(d * 28.));
  } else {
    float clear = max(smoothstep(.05, .62, d), smoothstep(.66, .98, uP)), wine = 1. - clear;
    vec2 bend = vec2(sin(vP.y * 34. + uT * 5.), cos(x * 27. - uT * 4.)) * .007 * wine;
    col = B(vP + bend);
    col = mix(col, col * vec3(1.05, .82, .36) + vec3(.30, .19, .02), wine * .8);
    float b = 0.;
    b += bubbles(vec2(x, vP.y - uT * .34) * 11. + s, 1.) * .8;
    b += bubbles(vec2(x + .02 * sin(vP.y * 20.), vP.y - uT * .52) * 23. + s, 2.) * .7;
    b += bubbles(vec2(x, vP.y - uT * .7) * 41. + s, 3.) * .55;
    col += b * vec3(1., .9, .62) * (.06 + .9 * wine) * smoothstep(1., .8, uP);
  }
  // the head of foam
  float thick = .028 + .03 * noise(vec2(x * 5. + s, uT * 1.4));
  float foam = smoothstep(-.012, -.004, d) * smoothstep(thick, thick * .35, d);
  if (foam > 0.) {
    float cells = bubbles(vec2(x + uT * .03, vP.y - level) * 62., 6.) + bubbles(vec2(x - uT * .02, vP.y - level) * 95., 8.);
    col = mix(col, vec3(1., .955, .82) * (.8 + .22 * cells), foam * .94);
  }
  o = vec4(col, 1.);
}` },

  // Shells burst in front of the old photo, and the new one is inside them.
  fireworks: { seconds: 3, frag: `
void main() {
  vec2 asp = vec2(uAsp, 1.);
  float open = 0.;
  vec3 glow = vec3(0.);
  float end = 1. - smoothstep(.72, .95, uP);
  for (int i = 0; i < 6; i++) {
    float n = float(i), k = uSeed * 17. + n * 3.7;
    float q = (uP - n * .075) / (1. - n * .075);
    if (q <= 0.) continue;
    vec2 at = vec2((fract(n * .618 + h1(uSeed)) * .84 + .08), .3 + .5 * h1(k + 1.));
    vec2 v = (vP - at) * asp;
    v.y += .10 * q * q;                                  // sparks fall as they fade
    float rad = length(v), R = (.42 + .2 * h1(k + 2.)) * (1. - exp(-6.5 * q)) + 7. * pow(max(0., uP - .5) * 2., 3.);
    float rays = 26. + floor(h1(k + 4.) * 10.);
    float a = (atan(v.y, v.x) / TAU + .5) * rays + h1(k + 5.);
    float id = mod(floor(a), rays), u = fract(a) - .5;
    float tip = R * (.62 + .38 * h1(id + k));
    float side = u / rays * TAU * rad;
    open = max(open, smoothstep(0., .012 + .02 * R, tip * (1. - .5 * abs(u)) - rad));
    vec3 hue = mix(party(h1(k + 6.)), GOLD, .25) + .1;
    float spark = .00007 / (dot(vec2(rad - tip, side), vec2(rad - tip, side)) + .00004);
    float tail = exp(-abs(side) * 260.) * smoothstep(tip * .35, tip, rad) * step(rad, tip);
    float fade = exp(-1.6 * q);
    glow += (hue * (spark * .9 + tail * 1.1) + PAPER * min(1., spark * .25)) * fade * end;
    glow += PAPER * exp(-rad * 9.) * exp(-q * 13.) * 1.4;   // the flash as it goes off
  }
  open = max(open, smoothstep(.9, .99, uP));
  vec3 col = mix(A(vP) * mix(1., .55, smoothstep(0., .25, uP)), B(vP), open);
  o = vec4(col + min(glow, 1.6), 1.);
}` },

  // Rolls of party paper drop down the screen, and the new photo is printed on them.
  streamers: { seconds: 2.7, frag: `
void main() {
  float n = floor(uAsp * 6.5 + .5);
  float sway = .0045 * sin(PI * uP) * sin(vP.y * 9. + uT * 4.);
  float xs = (vP.x + sway) * n, i = clamp(floor(xs), 0., n - 1.), u = xs - i;
  bool up = h1(i + uSeed * 9.) > .66;                   // some unroll upwards
  float s = up ? vP.y : 1. - vP.y;
  float q = clamp((uP - .42 * h1(i * 1.7 + uSeed * 5.)) / .57, 0., 1.);
  q = q * q * (3. - 2. * q) * .55 + q * .45;
  float r = mix(.085, .03, sqrt(q));                    // the roll gets thinner as it runs out
  float e = q * (1. + 2.4 * .085) - r;                  // where the roll is now
  float k = (s - e) / r;
  vec3 col;
  if (k < 0. && s < e && abs(k) >= 1.) {
    col = B(vP);
    col *= 1. - .35 * exp((s - (e - r)) * 26.) * (1. - smoothstep(.9, 1., q));   // the roll's shadow on its own paper
    col *= 1. - .22 * (smoothstep(.06, 0., u) + smoothstep(.94, 1., u)) * (1. - smoothstep(.8, 1., uP));
  } else if (abs(k) < 1. && q > 0. && q < 1.) {
    float turn = asin(k) / PI + e * 7.;
    vec3 ink = party((i + floor(uSeed * 5.)) * .2 + .1);
    vec3 other = dot(ink, vec3(.33)) > .8 ? GOLD : PAPER;
    col = mix(ink, other, smoothstep(.60, .66, abs(fract(turn * 1.5) - .5) * 2.));
    float round_ = sqrt(1. - k * k);
    col *= .16 + .9 * round_;
    col += .28 * pow(max(0., 1. - abs(k + .3) * 1.9), 3.);
    col *= 1. - .3 * (smoothstep(.05, 0., u) + smoothstep(.95, 1., u));
  } else {
    col = A(vP);
    if (q > 0.) col *= 1. - .55 * exp(-(s - e - r) * 16.) * (1. - smoothstep(.9, 1., q));
  }
  o = vec4(col, 1.);
}` },

  // The clock strikes twelve. Each stroke turns over one hour of the picture.
  midnight: { seconds: 3.1, frag: `
void main() {
  vec2 v = (vP - .5) * vec2(uAsp, 1.);
  float rad = length(v), a = fract(atan(v.x, v.y) / TAU + 1.);
  float T = min(uP * 13.2, 12.), k = min(floor(T), 11.), f = clamp((T - k) / .62, 0., 1.);
  float back = 1. + 2.7 * pow(f - 1., 3.) + 1.7 * pow(f - 1., 2.);   // the hand overshoots each stroke and springs back
  float hand = T >= 12. ? 1. : (k + back) / 12.;
  float fadeOut = smoothstep(.91, 1., uP), face = smoothstep(0., .05, uP) * (1. - fadeOut);
  vec3 col;
  float px = .0014;
  if (a < hand) {
    float age = max(0., uP * 13.2 - floor(a * 12.) - .4);
    float fresh = exp(-age * 1.1) * (1. - fadeOut);
    col = B(.5 + (vP - .5) * (1. - .16 * fresh)) * mix(vec3(1.), vec3(1.28, 1.2, 1.), fresh);
  } else {
    col = A(vP) * (1. - .3 * face);
  }
  // hour marks, lit as the hand passes
  float near = abs(fract(a * 12. + .5) - .5) / 12. * TAU * rad;
  float hour = floor(a * 12. + .5);
  float struck = step(hour, hand * 12. + .02) * step(.5, hour);
  float quarter = 1. - step(.5, mod(hour, 3.));
  float mark = smoothstep(.0065 + .003 * quarter + px, .0065 + .003 * quarter, near) * smoothstep(.375 - .02 * quarter - px, .375 - .02 * quarter, rad) * smoothstep(.43 + px, .43, rad);
  // the hand, tapering, with light along it
  float da = (a - hand) * TAU, along = rad * cos(da), side = abs(rad * sin(da));
  float w = .0095 * smoothstep(.40, .12, along) + .002;
  float bar = smoothstep(w + px, w, side) * step(-.05, along) * smoothstep(.40 + px, .40, along);
  float cap = smoothstep(.021 + px, .021, rad);
  float ray = exp(-side * 120.) * step(0., along) * (1. - exp(-rad * 6.));
  float shade = (smoothstep(w + .02, w, side) * step(-.05, along) * step(along, .41) + smoothstep(.05, .02, rad)) * .5;
  col *= 1. - shade * face * .7;
  vec3 gold = GOLD * (.78 + .4 * smoothstep(0., w, side));
  col = mix(col, mix(PAPER * .85, GOLD * 1.1, struck), mark * face);
  col += GOLD * ray * .5 * face;
  col = mix(col, gold, max(bar, cap) * face);
  o = vec4(col, 1.);
}` },

  // Gold leaf catches along an edge, flares, and leaves the new photo behind it.
  goldleaf: { seconds: 2.6, frag: `
void main() {
  vec2 p = vP * vec2(uAsp, 1.);
  float th = h1(uSeed) * TAU;
  vec2 dir = vec2(cos(th), sin(th));
  float lean = dot(vP - .5, dir) / (abs(dir.x) + abs(dir.y)) + .5;
  float field = lean * .62 + .38 * (noise(p * 3. + uSeed * 30.) * .65 + noise(p * 9. + uSeed * 30.) * .35);
  float d = uP * 1.12 + .02 - field;                        // >0 once the edge has passed
  vec3 col;
  if (d < -.06) {
    col = A(vP) + GOLD * .32 * exp(d * 20.) * smoothstep(0., .1, uP);
  } else if (d > .20) {
    col = B(vP) + GOLD * .32 * exp(-(d - .10) * 16.);
  } else {
    // torn flakes: the nearest of a scatter of points
    vec2 g = p * 62., c = floor(g), id = c; float best = 9., next = 9.;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 n = c + vec2(x, y), at = n + .1 + .8 * vec2(h2(n + 1.7), h2(n + 9.2)) - g;
      float l = dot(at, at);
      if (l < best) { next = best; best = l; id = n; } else next = min(next, l);
    }
    float flake = h2(id + floor(uSeed * 90.)), in_ = d + (flake - .5) * .11;
    if (in_ <= 0.) col = A(vP) + GOLD * .32 * exp(d * 20.) * smoothstep(0., .1, uP);
    else {
      float leaf = 1. - smoothstep(.085, .10, in_);
      float shine = pow(.5 + .5 * sin(flake * 60. + uT * (4. + 5. * flake) + dot(p, vec2(9., 5.))), 4.);
      vec3 metal = mix(vec3(.50, .29, .05), GOLD, .25 + .75 * h2(id + 4.)) * (.72 + .28 * smoothstep(0., .22, sqrt(next) - sqrt(best))) + shine * vec3(.75, .66, .40);
      col = mix(B(vP) + GOLD * .32 * exp(-max(0., d - .10) * 16.), metal, leaf);
    }
  }
  // bigger glints that wink just behind the edge
  vec2 q = p * 15., qc = floor(q), qf = fract(q) - .5 - (vec2(h2(qc), h2(qc + 3.)) - .5) * .5;
  float band = smoothstep(-.02, .06, d) * smoothstep(.34, .10, d);
  float wink = pow(max(0., sin(uT * 5. + h2(qc + 8.) * TAU)), 6.) * step(.55, h2(qc + 5.));
  float star = max(0., 1. - 9. * abs(qf.x * qf.y) * 40.) * smoothstep(.45, 0., length(qf));
  col += star * wink * band * vec3(1., .93, .7) * 1.3 * (1. - smoothstep(.9, 1., uP));
  o = vec4(mix(col, B(vP), smoothstep(.94, 1., uP)), 1.);
}` },
};
for (const t of Object.values(TRANSITIONS)) t.frag = HEAD + FRAG + t.frag;

// The torn-up photo: one small quad per scrap, each on its own fall.
export const PIECES = {
  vert: HEAD + `
uniform vec2 uGrid;
out vec2 vAt, vUv; out float vLoose, vFace, vShine; flat out vec3 vPaper;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) - .5;
  float id = float(gl_InstanceID), a = h1(id + uSeed), b = h1(id * 1.31 + 7.), c = h1(id * 1.73 + 13.);
  vec2 cell = vec2(mod(id, uGrid.x), floor(id / uGrid.x)), mid = (cell + .5) / uGrid;
  vec2 from = vec2(.3 + .4 * h1(uSeed + 1.), .55);
  vec2 away = (mid - from) * vec2(uAsp, 1.);
  float t = max(0., (uP - .03 - .52 * length(away) / length(vec2(uAsp, 1.)) - .12 * a) / .56);
  vec2 v = away * (.5 + .7 * b) + (vec2(b, c) - .5) * .5;
  vec2 at = mid * vec2(uAsp, 1.) + v * t + vec2(.035 * sin(t * (6. + 5. * c) + a * TAU) * min(1., t * 3.), (.45 * a) * t - 1.85 * t * t);
  float flip = t * (5. + 9. * b) * (c > .5 ? 1. : -1.), spin = t * (b - .5) * 9.;
  vec2 size = vec2(uAsp, 1.) / uGrid * mix(1.02, .8, min(1., t * 2.));
  vec2 q = corner * size;
  q.y *= cos(flip);
  q = mat2(cos(spin), sin(spin), -sin(spin), cos(spin)) * q;
  gl_Position = vec4((at + q) / vec2(uAsp, 1.) * 2. - 1., 0., 1.);
  vAt = mid + corner * 1.02 / uGrid; vUv = corner * 2.; vLoose = min(1., t * 40.);
  vFace = cos(flip); vShine = pow(abs(cos(flip + .5)), 24.) * min(1., t * 6.);
  vPaper = party(a * 3.7);
}`,
  frag: HEAD + `
in vec2 vAt, vUv; in float vLoose, vFace, vShine; flat in vec3 vPaper;
out vec4 o;
void main() {
  vec3 col = vFace >= 0. ? A(vAt) : vPaper;
  col = col * mix(1., .55 + .45 * abs(vFace), vLoose) + vShine * .35;
  vec2 e = (1. - abs(vUv)) / max(fwidth(vUv), vec2(1e-5));   // soft edges, once it's loose
  float alpha = mix(1., clamp(min(e.x, e.y), 0., 1.), vLoose);
  o = vec4(col * alpha, alpha);
}`,
};
