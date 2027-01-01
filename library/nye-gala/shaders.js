// The night, in WGSL. Positions are in u (1u = 1% of a 16:9 stage's width), y down, from the window's top left.
// Two pictures are drawn: the BACK one goes behind the page (sky, city, wall, light), the FRONT one over it (the ball,
// sparks and glitter), so that a ball can land on a button and its light falls on the text.

const COMMON = /* wgsl */`
const TAU = 6.2831853; const PI = 3.1415927;
const GOLD = vec3f(1.0, 0.68, 0.26); const PALE = vec3f(1.0, 0.9, 0.72); const WHITE = vec3f(0.95, 0.97, 1.0);

struct Glow { at: vec4f, color: vec4f };               // at: x, y, power, reach
struct Globals {
  size: vec2f, px: f32, time: f32,                      // the target in pixels, pixels per u, seconds
  ball: vec4f,                                          // x, y, radius, light
  look: vec4f,                                          // the ball's spin, tilt, how gold it is, rows of tiles
  a: vec4f,                                             // stars, city, haze, lasers
  b: vec4f,                                             // spots, searchlights, rays, water
  c: vec4f,                                             // dim, flash, wash, exposure
  d: vec4f,                                             // horizon, wall, laser pattern, front (1) or back (0)
  laser: vec4f,                                         // the lasers' color, and where the ball's cord starts
  glows: array<Glow, 6>,
};
@group(0) @binding(0) var<uniform> G: Globals;

fn hash1(n: f32) -> f32 { return fract(sin(n * 127.1) * 43758.5453); }
fn hash2(p: vec2f) -> f32 { var q = fract(p * vec2f(123.34, 456.21)); q += dot(q, q + 45.32); return fract(q.x * q.y); }
fn hash22(p: vec2f) -> vec2f { let n = hash2(p); return vec2f(n, hash2(p + n + 17.7)); }
fn noise(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p); let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2f(1, 0)), w.x), mix(hash2(i + vec2f(0, 1)), hash2(i + vec2f(1, 1)), w.x), w.y);
}
fn rot(v: vec2f, a: f32) -> vec2f { let c = cos(a); let s = sin(a); return vec2f(c * v.x - s * v.y, s * v.x + c * v.y); }

struct VS { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn full(@builtin(vertex_index) i: u32) -> VS {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return VS(vec4f(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0), p);
}
fn clip(p: vec2f) -> vec4f { let q = p * G.px / G.size; return vec4f(q.x * 2.0 - 1.0, 1.0 - q.y * 2.0, 0.0, 1.0); }

// What a mirror tile sees: a dark room with a few hard lights in it.
fn room(r: vec3f, t: f32) -> vec3f {
  let warm = mix(WHITE, PALE, 0.5);
  var c = vec3f(0.012, 0.011, 0.016) + GOLD * 0.10 * exp(-pow((r.y + 0.12) * 4.5, 2.0));
  c += PALE * 1.3 * pow(noise(r.xy * 6.0 + r.z * 4.0 + 7.0), 9.0);
  let l0 = normalize(vec3f(-0.55, 0.62, 0.56)); let l1 = normalize(vec3f(0.72, 0.38, 0.58));
  let l2 = normalize(vec3f(sin(t * 0.5) * 0.9, -0.35, 0.6)); let l3 = normalize(vec3f(0.12, 0.95, 0.3));
  let l4 = normalize(vec3f(cos(t * 0.37) * 0.8, 0.2, -0.7));
  c += WHITE * 24.0 * pow(max(dot(r, l0), 0.0), 170.0) + warm * 0.22 * pow(max(dot(r, l0), 0.0), 9.0);
  c += PALE * 16.0 * pow(max(dot(r, l1), 0.0), 120.0) + GOLD * 0.2 * pow(max(dot(r, l1), 0.0), 8.0);
  c += GOLD * 9.0 * pow(max(dot(r, l2), 0.0), 70.0);
  c += PALE * 5.0 * pow(max(dot(r, l3), 0.0), 60.0);
  c += GOLD * 3.0 * pow(max(dot(r, l4), 0.0), 40.0);
  return c;
}
fn toBall(v: vec3f) -> vec3f { let q = vec3f(v.x, rot(v.yz, G.look.y)); let r = rot(q.xz, G.look.x); return vec3f(r.x, q.y, r.y); }
fn fromBall(v: vec3f) -> vec3f { let r = rot(v.xz, -G.look.x); let q = vec3f(r.x, v.y, r.y); return vec3f(q.x, rot(q.yz, -G.look.y)); }
struct Tile { n: vec3f, id: vec2f, uv: vec2f };
fn tileAt(q: vec3f) -> Tile {
  let rows = G.look.w; let v = (asin(clamp(q.y, -1.0, 1.0)) / PI + 0.5) * rows; let row = floor(v);
  let lat = ((row + 0.5) / rows - 0.5) * PI; let cols = max(3.0, floor(rows * 2.0 * cos(lat)));
  let w = (atan2(q.x, q.z) / TAU + 0.5) * cols; let col = floor(w); let lon = ((col + 0.5) / cols - 0.5) * TAU;
  let j = (hash22(vec2f(row, col) + 3.1) - 0.5) * 0.11;
  let n = normalize(vec3f(sin(lon) * cos(lat) + j.x, sin(lat) + j.y, cos(lon) * cos(lat)));
  return Tile(n, vec2f(row, col), vec2f(fract(w), fract(v)));
}
`;

export const BACK = COMMON + /* wgsl */`
fn stars(p: vec2f) -> vec3f {
  var c = vec3f(0);
  for (var k = 0; k < 3; k++) {
    let s = array(5.2, 2.6, 1.35)[k]; let g = p / s + f32(k) * 31.7; let id = floor(g); let h = hash22(id);
    let d = (fract(g) - 0.15 - h * 0.7) * s * G.px; let m = pow(hash2(id + 9.4), array(3.0, 5.0, 9.0)[k]) * array(1.9, 0.9, 0.5)[k];
    let tw = 0.62 + 0.38 * sin(G.time * (0.7 + h.x * 2.6) + h.y * TAU);
    let r = 0.65 + m * 0.75; let core = exp(-dot(d, d) / (r * r));
    let arm = select(0.0, 0.32 * (exp(-abs(d.x) * 0.34 - d.y * d.y * 1.4) + exp(-abs(d.y) * 0.34 - d.x * d.x * 1.4)), m > 1.0);
    c += mix(WHITE, PALE, h.y) * m * tw * (core * 2.2 + arm * tw);
  }
  return c;
}

struct Wall { c: vec3f, on: f32 };
// One row of towers: stepped tops, some with a spire, windows lit at random.
fn towers(p: vec2f, k: f32) -> Wall {
  let far = 1.0 - k; let w = mix(6.6, 4.1, far); let x = p.x / w + k * 17.3 + 4.0; let id = floor(x); let f = fract(x);
  let h = hash2(vec2f(id, k * 7.0 + 1.0)); let h2 = hash2(vec2f(id, k * 7.0 + 2.0)); let c = abs(f - 0.5) * 2.0;
  var top = mix(3.0, 6.5, far) + pow(h, 1.7) * mix(11.0, 14.5, far);
  top -= (step(0.62, c) + step(0.84, c)) * step(0.35, h2) * (1.0 + 1.6 * h);
  top += step(abs(f - 0.5) * w, 0.09) * step(0.72, h2) * (3.4 + 2.0 * h);
  let y = G.d.x - p.y; let on = smoothstep(-0.05, 0.05, top - y) * step(c, 0.955);
  if (on <= 0.0) { return Wall(vec3f(0), 0.0); }
  let cell = vec2f(mix(0.62, 0.42, far), mix(0.86, 0.6, far)); let g = vec2f(f * w, top - y) / cell; let wid = floor(g); let wf = fract(g);
  let lit = step(0.64 - 0.16 * h, hash2(wid + id * 13.0 + k * 91.0)); let body = step(0.14, abs(f - 0.5) * w);
  let pane = smoothstep(0.16, 0.26, wf.x) * smoothstep(0.84, 0.74, wf.x) * smoothstep(0.2, 0.3, wf.y) * smoothstep(0.8, 0.7, wf.y);
  let b = 0.16 + 1.1 * pow(hash2(wid * 1.7 + id), 4.0); let blink = 0.93 + 0.07 * sin(G.time * 2.0 + hash2(wid) * 80.0);
  var col = mix(vec3f(0.006, 0.006, 0.010), vec3f(0.016, 0.014, 0.020), far);
  col += mix(GOLD, PALE, hash2(wid + 5.0)) * lit * pane * b * blink * mix(0.85, 0.42, far) * step(0.7, g.y) * body;
  let edge = exp(-(top - y) * 9.0);                                  // the roofs catch the fireworks
  for (var i = 0; i < 6; i++) { let q = G.glows[i]; let d = distance(q.at.xy, p); col += q.color.rgb * q.at.z * (edge * 0.5 + 0.02) * exp(-d / 26.0); }
  col += GOLD * edge * 0.035;
  return Wall(col, on);
}

// Gold leaf fans on a black wall. You see them where light falls on them.
fn fans(p: vec2f) -> f32 {
  let s = 7.4; let q = p / s; var line = 0.0;
  for (var j = 2; j >= 0; j--) {
    let row = floor(q.y * 2.0) + f32(j); let off = 0.5 * fract(row * 0.5) * 2.0; let cx = floor(q.x + off) + 0.5 - off;
    let v = q - vec2f(cx, row * 0.5 + 0.5); let d = length(v);
    if (d < 0.5 && v.y <= 0.02) {
      let e = 1.0 / (s * G.px); let ring = abs(fract(d * 9.0 - 0.45) - 0.5) / 9.0; let a = abs(fract(atan2(v.x, -v.y) * 14.0 / PI) - 0.5) * d * 0.22;
      line = max(smoothstep(e * 1.6, e * 0.4, ring - 0.0028) * step(0.13, d), smoothstep(e * 1.5, e * 0.4, a - 0.0012) * step(0.38, d) * step(d, 0.44));
      break;
    }
  }
  return line;
}

fn lasers(p: vec2f, haze: f32) -> vec3f {
  if (G.a.w <= 0.001) { return vec3f(0); }
  var c = 0.0; let H = G.size.y / G.px; let W = G.size.x / G.px;
  for (var i = 0; i < 10; i++) {
    let f = f32(i); var o: vec2f; var a: f32;
    if (G.d.z < 0.5) {                                                // fans from the two bottom corners
      let left = i < 5; let k = f % 5.0; o = vec2f(select(W + 1.0, -1.0, left), H + 1.0);
      let sw = 0.16 + k * 0.17 + 0.13 * sin(G.time * 0.43 + k * 0.5 + select(1.7, 0.0, left)); a = select(-PI + sw, -sw, left);
    } else {                                                          // a vault: thin beams from wall to wall
      let up = f % 2.0; o = vec2f(-1.0, H * (0.06 + 0.1 * f)); a = select(0.42, -0.42, up > 0.5) * (0.5 + hash1(f) * 0.8) + 0.05 * sin(G.time * 0.31 + f * 1.9);
    }
    let dir = vec2f(cos(a), sin(a)); let v = p - o; let along = dot(v, dir); let d = abs(v.x * dir.y - v.y * dir.x);
    let on = step(0.0, along) * (0.72 + 0.28 * sin(G.time * (0.9 + hash1(f + 4.0)) + f * 2.0));
    c += on * (exp(-d * d / 0.0045) * 1.5 + exp(-d / 0.30) * 0.13 * (0.35 + haze)) * exp(-along * 0.006) * (0.5 + 0.8 * haze);
  }
  return G.laser.rgb * c * G.a.w;
}

@fragment fn back(v: VS) -> @location(0) vec4f {
  let p = v.uv * G.size / G.px; let t = G.time; let hz = G.d.x;
  let wet = G.a.y * G.b.w * step(hz, p.y); var q = p;                 // below the horizon: the city again, on black water
  if (wet > 0.0) { let deep = p.y - hz; q = vec2f(p.x + (noise(vec2f(p.x * 0.5, deep * 5.0 - t * 0.9)) - 0.5) * (0.3 + deep * 0.34), hz - deep * 1.15 - (noise(vec2f(p.x * 1.6, deep * 8.0 + t)) - 0.5) * 0.7); }
  let haze = mix(0.35, noise(q * 0.075 + vec2f(t * 0.05, -t * 0.02)) * 0.65 + noise(q * 0.21 - vec2f(t * 0.07, 0.0)) * 0.35, 0.85);
  let night = 1.0 - G.d.y;

  // the sky, and the glow of the city on it
  var c = mix(vec3f(0.0022, 0.0024, 0.0048), vec3f(0.010, 0.008, 0.012), smoothstep(0.0, 50.0, q.y)) * night;
  c += GOLD * 0.085 * G.a.y * exp(-max(hz - q.y, 0.0) / 9.0) * (0.6 + 0.6 * haze) * night;
  c += stars(q) * G.a.x * smoothstep(hz + 1.0, hz - 16.0, q.y + (1.0 - G.a.y) * -60.0);

  // light that falls through the air, or on the wall
  var light = vec3f(0);
  for (var i = 0; i < 6; i++) { let g = G.glows[i]; if (g.at.z > 0.001) { let d = distance(g.at.xy, q); light += g.color.rgb * g.at.z * (0.30 * exp(-d / g.at.w) + 0.03 * exp(-d / (g.at.w * 3.0))) * (0.6 + 0.6 * haze); } }
  var spots = vec3f(0); var rays = vec3f(0);
  let b = q - G.ball.xy; let r = length(b) + 0.001; let shine = G.ball.w;
  if (G.ball.z > 0.05 && shine > 0.001) {
    let tint = mix(PALE, GOLD, 0.25 + G.look.z * 0.6);
    let dir = b / r; let d1 = rot(dir, G.look.x * 0.32); let d2 = rot(dir, -G.look.x * 0.21);
    let n = noise(d1 * 5.0 + 8.0) * noise(d2 * 9.0 + 3.0); let ray = pow(n * 1.62, 3.6) + 0.55 * pow(noise(d1 * 26.0 + 40.0), 8.0);
    rays = tint * min(ray, 0.9) * G.b.z * shine * exp(-r / 21.0) * smoothstep(G.ball.z * 0.6, G.ball.z * 2.6, r) * (0.15 + 0.95 * haze) * 0.62;
    light += tint * shine * (0.13 * exp(-(r - G.ball.z) / 4.5) + 0.035 * exp(-r / 20.0));
    for (var k = 0; k < 2; k++) {                                     // each tile throws a spot at the wall
      let K = f32(k); let w = vec3f(rot(b, 0.10 - 0.24 * K), 40.0); let lat = atan2(w.y, length(w.xz)) / 0.098;
      let row = floor(lat); let lon = (atan2(w.x, w.z) + G.look.x * (0.42 - 0.95 * K) + K * 1.3) / 0.112 + 0.5 * (row % 2.0); let id = vec2f(floor(lon), row + 50.0 * K);
      let j = (hash22(id) - 0.5) * 0.42; let e = (vec2f(fract(lon), fract(lat)) - 0.5 - j) * vec2f(1.0, 1.0); let m = hash2(id + 4.4);
      let s = smoothstep(0.17 + 0.06 * m, 0.05, length(e)) * (0.18 + 0.95 * m * m) * (0.75 + 0.25 * sin(t * 3.0 + m * 40.0));
      spots += mix(GOLD, select(PALE, WHITE, k == 1), 0.45) * s * 0.30 / (1.0 + r * r / 1500.0);
    }
    spots *= G.b.x * shine;
  }
  for (var i = 0; i < 4; i++) {                                       // searchlights from behind the rooftops
    if (G.b.y <= 0.001) { break; }
    let f = f32(i); let o = vec2f((0.14 + 0.24 * f) * G.size.x / G.px, hz + 2.0); let a = -PI / 2.0 + 0.55 * sin(t * (0.11 + 0.035 * f) + f * 2.3);
    let dir = vec2f(cos(a), sin(a)); let w = q - o; let along = dot(w, dir); let d = abs(w.x * dir.y - w.y * dir.x); let wide = 0.35 + along * 0.055;
    light += PALE * G.b.y * step(0.0, along) * smoothstep(wide, wide * 0.25, d) * exp(-along / 30.0) * 0.16 * (0.4 + haze);
  }

  if (G.d.y > 0.001) {                                                // a black wall with gold leaf fans on it
    let leaf = fans(p); let amb = vec3f(0.0035, 0.003, 0.0045);
    let fall = light + spots * 1.9 + rays * 0.8 + 0.018 * PALE;
    c = mix(c, amb + fall * (vec3f(0.11, 0.10, 0.12) + GOLD * leaf * 0.95), G.d.y);
    c += rays * 0.35 * G.d.y;
  }
  c += (light * 0.55 + rays + spots * 0.30) * night * mix(1.0, G.a.z, 0.5);

  if (G.a.y > 0.001) { let f = towers(q, 0.0); c = mix(c, f.c + light * 0.10, f.on * G.a.y * night); let n = towers(q, 1.0); c = mix(c, n.c + light * 0.04, n.on * G.a.y * night); }
  c += lasers(q, haze);
  if (wet > 0.0) { let deep = (p.y - hz) / 20.0; c = c * mix(0.62, 0.22, clamp(deep, 0.0, 1.0)) * (0.75 + 0.5 * noise(vec2f(p.x * 0.35, p.y * 7.0 - t * 1.3))); }
  return vec4f(c * (1.0 + G.c.y), 1.0);
}
`;

export const FRONT = COMMON + /* wgsl */`
struct Quad { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) k: vec4f };
fn corner(i: u32) -> vec2f { return array(vec2f(-1, -1), vec2f(1, -1), vec2f(-1, 1), vec2f(-1, 1), vec2f(1, -1), vec2f(1, 1))[i]; }

// The ball's own light on the page: faint spots drifting over the text and buttons.
@fragment fn wash(v: VS) -> @location(0) vec4f {
  let b = v.uv * G.size / G.px - G.ball.xy; let w = vec3f(rot(b, 0.1), 46.0); let lat = atan2(w.y, length(w.xz)) / 0.085; let row = floor(lat);
  let lon = (atan2(w.x, w.z) + G.look.x * 0.42) / 0.10 + 0.5 * (row % 2.0); let id = vec2f(floor(lon), row); let m = hash2(id + 4.4);
  let s = smoothstep(0.17, 0.09, length(vec2f(fract(lon), fract(lat)) - 0.5 - (hash22(id) - 0.5) * 0.5)) * m * m * m;
  return vec4f(mix(WHITE, GOLD, 0.55) * s * 0.22 * G.c.z * G.ball.w, 0.0);
}

@vertex fn ballQuad(@builtin(vertex_index) i: u32) -> Quad {
  let c = corner(i); return Quad(clip(G.ball.xy + c * G.ball.z * 1.03), c * 1.03, vec4f(0));
}
@fragment fn ball(v: Quad) -> @location(0) vec4f {
  let d = length(v.uv); let aa = 1.2 / (G.ball.z * G.px); let on = smoothstep(1.0 + aa * 0.5, 1.0 - aa, d);
  if (on <= 0.0) { discard; }
  let q = v.uv / max(d, 1.0); let n = vec3f(q.x, -q.y, sqrt(max(0.0, 1.0 - dot(q, q))));
  let tile = tileAt(toBall(n)); let m = normalize(mix(fromBall(tile.n), n, 0.10)); let r = reflect(vec3f(0, 0, -1), m);
  let gap = 0.05 + 0.5 * aa * G.look.w / 3.0; let e = min(tile.uv, 1.0 - tile.uv);
  let grout = smoothstep(gap * 0.35, gap, min(e.x * 1.15, e.y)); let h = hash2(tile.id + 1.7);
  let tint = mix(vec3f(0.92, 0.95, 1.0), vec3f(1.0, 0.70, 0.27), G.look.z);
  var c = room(r, G.time) * tint * (0.72 + 0.5 * h); c /= 1.0 + 1.1 * max(c.r, max(c.g, c.b));     // no tile is brighter than the text
  c += tint * 0.5 * step(0.985, hash2(tile.id + floor(G.time * 2.6 + h * 9.0) * 0.37)) * G.ball.w;
  c *= mix(0.05, 1.0, grout) * (0.45 + 0.9 * G.ball.w) * mix(0.32, 1.0, pow(n.z, 0.55));
  c += tint * 0.16 * pow(1.0 - n.z, 4.0) * (0.3 + G.ball.w);
  return vec4f(c * on, on);
}
@vertex fn cordQuad(@builtin(vertex_index) i: u32) -> Quad {
  let c = corner(i); let y = mix(G.laser.w, G.ball.y - G.ball.z * 0.97, c.y * 0.5 + 0.5);
  return Quad(clip(vec2f(G.ball.x + c.x * 0.12, y)), c, vec4f(0));
}
@fragment fn cord(v: Quad) -> @location(0) vec4f { let a = smoothstep(1.0, 0.4, abs(v.uv.x)); return vec4f(GOLD * (0.05 + 0.22 * pow(1.0 - abs(v.uv.x + 0.25), 3.0)) * a, a); }

// Glints: tiles that catch a light flare up as little four-pointed stars.
@vertex fn glintQuad(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> Quad {
  let K = f32(k); let rate = 0.55 + hash1(K) * 0.9; let c = G.time * rate + hash1(K + 0.5) * 9.0; let n = floor(c);
  let z = 0.12 + 0.88 * hash1(K * 3.1 + n * 7.7); let a = TAU * hash1(K * 5.3 + n * 1.9); let s = sqrt(1.0 - z * z);
  let tile = tileAt(toBall(vec3f(s * cos(a), s * sin(a), z))); let m = fromBall(tile.n);
  let b = clamp(dot(room(reflect(vec3f(0, 0, -1), m), G.time), vec3f(0.3)), 0.0, 14.0);
  let power = pow(sin(PI * fract(c)), 2.0) * smoothstep(2.0, 9.0, b) * G.ball.w * step(0.0, m.z);
  let size = select(0.0, (0.55 + G.ball.z * 0.62) * (0.35 + 0.65 * hash1(K + 2.2)) * sqrt(power), power > 0.02);
  return Quad(clip(G.ball.xy + vec2f(m.x, -m.y) * G.ball.z + corner(i) * size), corner(i), vec4f(power, size, 0, 0));
}
@fragment fn glint(v: Quad) -> @location(0) vec4f {
  let p = abs(v.uv); let e = v.k.y * G.px; let fade = max(0.0, 1.0 - max(p.x, p.y)); let thin = max(1.0, e * 0.02);
  let star = exp(-p.y * e / thin) * exp(-p.x * 4.5) + exp(-p.x * e / thin) * exp(-p.y * 4.5); let halo = exp(-dot(p, p) * 26.0) * 0.5;
  return vec4f(mix(WHITE, mix(PALE, GOLD, 0.5), G.look.z) * (star + halo) * fade * v.k.x * 0.9, 0.0);
}
`;

const PARTICLE = /* wgsl */`
struct Particle { pos: vec2f, vel: vec2f, color: vec4f, age: f32, life: f32, size: f32, spin: f32, kind: f32, layer: f32, seed: f32, pad: f32 };
struct Event { at: vec4f, color: vec4f, how: vec4f, range: vec4f };  // at: x, y, vx, vy · how: speed, life, size, layer · range: start, count, kind, seed
`;
// kinds: 0 shell spark, 1 trail spark, 2 glitter, 3 confetti, 4 dust, 5 bubble, 6 willow spark
export const SIM = /* wgsl */`
const TAU = 6.2831853;
${PARTICLE}
struct Step { dt: f32, time: f32, events: f32, total: f32, list: array<Event, 24> };
@group(0) @binding(0) var<uniform> S: Step;
@group(0) @binding(1) var<storage, read_write> P: array<Particle>;
fn rnd(n: f32) -> f32 { return fract(sin(n * 91.3458 + 1.7) * 47453.5453); }
@compute @workgroup_size(64) fn advance(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x; if (i >= u32(S.total)) { return; }
  var p = P[i];
  for (var e = 0u; e < u32(S.events); e++) {
    let v = S.list[e]; let k = (i + u32(S.total) - u32(v.range.x)) % u32(S.total);
    if (k < u32(v.range.y)) {
      let s = v.range.w + f32(k) * 1.6180; let a = rnd(s) * TAU; let z = rnd(s + 0.31) * 2.0 - 1.0; let flat2 = sqrt(1.0 - z * z);
      let r = rnd(s + 0.77); let kind = v.range.z; var vel = vec2f(cos(a), sin(a)) * v.how.x;
      if (kind < 0.5 || kind > 5.5) { vel *= flat2 * (0.86 + 0.22 * r); } else { vel *= sqrt(r); }
      p.pos = v.at.xy; if (kind > 3.5 && kind < 5.5) { p.pos += vec2f(cos(a), sin(a)) * sqrt(r) * v.how.x; vel = vec2f(rnd(s + 2.1) - 0.5, rnd(s + 2.9) - 0.5) * 0.8; }
      p.vel = v.at.zw + vel; p.color = v.color; p.age = 0.0; p.life = v.how.y * (0.6 + 0.6 * rnd(s + 1.3)); p.size = v.how.z * (0.6 + 0.8 * rnd(s + 1.9));
      p.spin = (rnd(s + 2.3) - 0.5) * 2.0; p.kind = kind; p.layer = v.how.w; p.seed = rnd(s + 3.3);
    }
  }
  if (p.age < p.life) {
    let k = p.kind; let dt = S.dt; var drag = 1.5; var g = 4.2;                          // a shell: fast out, then it hangs
    if (k > 0.5 && k < 1.5) { drag = 2.2; g = 3.0; } else if (k > 5.5) { drag = 1.05; g = 4.8; }
    else if (k > 1.5 && k < 3.5) { drag = 1.7; g = 9.5; } else if (k > 3.5 && k < 4.5) { drag = 0.4; g = 0.02; } else if (k > 4.5) { drag = 1.2; g = -3.4; }
    p.vel *= exp(-drag * dt); p.vel.y += g * dt;
    if (k > 1.5 && k < 3.5) { p.vel.x += sin(S.time * (2.0 + 3.0 * p.seed) + p.seed * 40.0) * 7.0 * dt; }
    if (k > 3.5 && k < 5.5) { p.vel += vec2f(sin(S.time * 0.7 + p.seed * 50.0), cos(S.time * 0.5 + p.seed * 90.0) * 0.5) * 0.5 * dt; }
    p.pos += p.vel * dt; p.age += dt;
  }
  P[i] = p;
}`;

export const SPARKS = COMMON + PARTICLE + /* wgsl */`
@group(0) @binding(1) var<storage, read> P: array<Particle>;
struct Out { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) c: vec4f, @location(2) @interpolate(flat) kind: f32 };
@vertex fn sparkQuad(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> Out {
  let p = P[n]; let q = array(vec2f(-1, -1), vec2f(1, -1), vec2f(-1, 1), vec2f(-1, 1), vec2f(1, -1), vec2f(1, 1))[i];
  if (p.age >= p.life || p.life <= 0.0 || p.layer != G.d.w) { return Out(vec4f(2, 2, 2, 1), q, vec4f(0), 0.0); }
  let f = p.age / p.life; let speed = length(p.vel); let k = p.kind; var c = p.color; var at = q * p.size;
  if (k < 1.5 || k > 5.5) {
    let dir = select(vec2f(0, 1), p.vel / max(speed, 0.001), speed > 0.05); let tail = select(0.055, 0.13, k > 5.5);
    let long = q.x * (p.size + speed * tail); at = dir * long + vec2f(-dir.y, dir.x) * q.y * p.size;
    let tw = mix(1.0, step(0.45, fract(p.seed * 7.0 + G.time * (9.0 + 8.0 * p.seed))) * 1.8, smoothstep(0.45, 0.8, f) * step(k, 0.5));
    c = vec4f(mix(vec3f(1.0, 0.96, 0.88) * 1.5, c.rgb, smoothstep(0.0, 0.22, f)) * c.a * pow(1.0 - f, 1.25) * tw * 4.2, 0.0);
  } else if (k < 3.5) {
    let a = G.time * (4.0 + 7.0 * p.seed) * select(-1.0, 1.0, p.spin > 0.0) + p.seed * 60.0; let turn = cos(a);
    let flip = vec2f(q.x * max(abs(turn), 0.12), q.y * select(0.55, 0.7, k > 2.5)) * p.size; at = rot(flip, p.spin * 3.0 + G.time * p.spin * 1.6);
    let lit = 0.10 + 0.55 * abs(turn) + select(9.0, 3.0, k > 2.5) * pow(abs(cos(a + 0.6)), 26.0); let fade = smoothstep(1.0, 0.82, f);
    c = vec4f(c.rgb * lit * fade, fade);
  } else if (k < 4.5) {
    let tw = pow(0.5 + 0.5 * sin(G.time * (0.8 + 2.0 * p.seed) + p.seed * 70.0), 6.0); c = vec4f(c.rgb * c.a * (0.12 + 2.6 * tw) * sin(PI * f), 0.0);
  } else { c = vec4f(c.rgb * c.a * sin(PI * min(1.0, f * 1.05)), 0.0); }
  return Out(clip(p.pos + at), q, c, k);
}
@fragment fn spark(v: Out) -> @location(0) vec4f {
  if (v.kind > 1.5 && v.kind < 3.5) { return v.c; }
  let d = dot(v.uv, v.uv);
  if (v.kind > 4.5 && v.kind < 5.5) { let r = sqrt(d); return vec4f(v.c.rgb * (smoothstep(0.62, 0.86, r) * smoothstep(1.0, 0.9, r) + 1.6 * exp(-dot(v.uv - vec2f(-0.35, -0.4), v.uv - vec2f(-0.35, -0.4)) * 40.0)), 0.0); }
  return vec4f(v.c.rgb * (exp(-d * 5.5) - 0.004), 0.0);
}
`;

// Bloom, down a ladder of smaller pictures and back up, then film-like tones.
export const POST = /* wgsl */`
struct VS { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn full(@builtin(vertex_index) i: u32) -> VS { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); return VS(vec4f(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0), p); }
struct Mix { bloom: f32, exposure: f32, dim: f32, time: f32, front: f32, vignette: f32, pad: vec2f };
@group(0) @binding(0) var T: texture_2d<f32>; @group(0) @binding(1) var L: sampler;
@group(0) @binding(2) var B: texture_2d<f32>; @group(0) @binding(3) var<uniform> M: Mix;
fn tap(uv: vec2f, o: vec2f) -> vec4f { return textureSampleLevel(T, L, uv + o / vec2f(textureDimensions(T)), 0.0); }
fn soft(c: vec4f) -> vec4f { return vec4f(c.rgb / (1.0 + max(c.r, max(c.g, c.b)) * 0.12), c.a); }
@fragment fn first(v: VS) -> @location(0) vec4f {                       // the first step down also keeps single hot pixels from flickering
  let c = (soft(tap(v.uv, vec2f(-1, -1))) + soft(tap(v.uv, vec2f(1, -1))) + soft(tap(v.uv, vec2f(-1, 1))) + soft(tap(v.uv, vec2f(1, 1)))) * 0.25;
  let l = max(c.r, max(c.g, c.b)); return vec4f(c.rgb * smoothstep(0.10, 0.9, l), 0.0);
}
@fragment fn down(v: VS) -> @location(0) vec4f {
  return tap(v.uv, vec2f(0)) * 0.25 + (tap(v.uv, vec2f(-1, -1)) + tap(v.uv, vec2f(1, -1)) + tap(v.uv, vec2f(-1, 1)) + tap(v.uv, vec2f(1, 1))) * 0.125
    + (tap(v.uv, vec2f(-2, 0)) + tap(v.uv, vec2f(2, 0)) + tap(v.uv, vec2f(0, -2)) + tap(v.uv, vec2f(0, 2))) * 0.0625;
}
@fragment fn up(v: VS) -> @location(0) vec4f {
  let c = tap(v.uv, vec2f(0)) * 0.25 + (tap(v.uv, vec2f(-1, 0)) + tap(v.uv, vec2f(1, 0)) + tap(v.uv, vec2f(0, -1)) + tap(v.uv, vec2f(0, 1))) * 0.125
    + (tap(v.uv, vec2f(-1, -1)) + tap(v.uv, vec2f(1, -1)) + tap(v.uv, vec2f(-1, 1)) + tap(v.uv, vec2f(1, 1))) * 0.0625;
  return vec4f(c.rgb, 0.0);
}
fn film(x: vec3f) -> vec3f { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0), vec3f(1)); }
fn srgb(c: vec3f) -> vec3f { return select(1.055 * pow(max(c, vec3f(1e-5)), vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c < vec3f(0.0031308)); }
@fragment fn finish(v: VS) -> @location(0) vec4f {
  let s = textureSampleLevel(T, L, v.uv, 0.0); var c = (s.rgb + textureSampleLevel(B, L, v.uv, 0.0).rgb * M.bloom) * M.exposure;
  if (M.front > 0.5) { return vec4f(srgb(film(c)), s.a); }
  let q = v.uv - 0.5; c *= mix(1.0, smoothstep(0.95, 0.25, length(q * vec2f(1.0, 0.85))), M.vignette) * mix(1.0, 0.22, M.dim);
  let n = fract(sin(dot(floor(v.pos.xy), vec2f(12.9898, 78.233)) + M.time) * 43758.5453) - 0.5;   // grain hides the banding in near-black
  return vec4f(srgb(film(c)) + n * 0.011, 1.0);
}`;
