// WebGL2 renderer: one full-screen pass draws the drop grid as stippled ink.
// Every drop is its own round dot, sized and lit by its health, on a plain dark
// floor; rock is a flat slab with a crisp rim. One texel fetch per pixel for the
// drop, three linear taps for the rock, so software GL (CI) keeps up.
import { W, H, N, MAX_TEAMS } from './sim.js';

const VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uState;   // drops, nearest: r = team + 1, g = health, b = flash or a faint per-drop shade, a = 1 where a drop is
uniform sampler2D uWall;    // smoothed rock height, linear
uniform vec2 uGrid;
uniform vec4 uRect;         // arena in device pixels: x, y (from the bottom), w, h
uniform vec3 uColors[${MAX_TEAMS}];
uniform float uGlow[${MAX_TEAMS}];
out vec4 outColor;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void main() {
  vec2 q = (gl_FragCoord.xy - uRect.xy) / uRect.zw;
  if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) {
    outColor = vec4(0.006, 0.007, 0.012, 1.0);
    return;
  }
  vec2 g = vec2(q.x, 1.0 - q.y) * uGrid;   // grid cells, y down
  vec2 inv = 1.0 / uGrid;
  vec2 uv = g * inv;
  float px = uGrid.x / uRect.z;             // one device pixel, in cells

  // a plain, nearly black floor
  vec3 col = vec3(0.016, 0.018, 0.026);

  // the drop in this cell, if any: a round dot, nudged off the grid a little so it reads hand-stippled
  vec2 cell = floor(g);
  vec4 s = texelFetch(uState, ivec2(cell), 0);
  if (s.a > 0.5) {
    int t = clamp(int(s.r * 255.0 + 0.5) - 1, 0, ${MAX_TEAMS - 1});
    float hp = s.g;
    float flash = smoothstep(0.2, 1.0, s.b);
    float shade = s.b < 0.2 ? s.b * 6.0 : 0.5;          // the faint per-drop shade, 0..1
    float glow = uGlow[t];
    vec2 jit = (vec2(hash(cell), hash(cell + 17.3)) - 0.5) * 0.17;
    float r = 0.25 + 0.12 * hp + 0.04 * (shade - 0.5) + 0.04 * glow + 0.06 * flash;   // ≤ 0.43 + jitter stays inside the cell
    float d = length(g - cell - 0.5 - jit);
    float aa = max(px * 0.7, 0.04);
    float disc = 1.0 - smoothstep(r - aa, r + aa, d);
    vec3 ink = uColors[t] * (0.62 + 0.38 * hp) * (0.9 + 0.2 * shade) * (1.0 + 0.3 * glow);
    ink *= 1.08 - 0.25 * smoothstep(0.0, r, d);          // a touch brighter at the heart of the dot
    ink = mix(ink, vec3(1.0), flash * 0.75);
    col = mix(col + uColors[t] * 0.035, ink, disc);       // the faintest tint between dots, so a tide still reads as one
  }

  // rock: a flat slab with a crisp, light rim
  float wh = texture(uWall, uv).r;
  float ew = max(fwidth(wh), 0.004);
  float wm = smoothstep(0.36 - ew, 0.36 + ew, wh);
  if (wm > 0.0) {
    float wx = texture(uWall, uv + inv).r - texture(uWall, uv - inv).r;
    vec3 rock = mix(vec3(0.15, 0.17, 0.22), vec3(0.20, 0.23, 0.29), smoothstep(0.45, 1.0, wh));
    rock *= 1.0 + 0.25 * clamp(wx * 4.0, -1.0, 1.0);    // a hint of light from the top left
    float rim = 1.0 - smoothstep(0.0, 3.0 * ew + 0.05, wh - 0.36);
    rock = mix(rock, vec3(0.52, 0.58, 0.68), rim * 0.8);
    col = mix(col, rock, wm);
  }
  outColor = vec4(col, 1.0);
}`;

export class Renderer {
  constructor() {
    const canvas = document.createElement('canvas');
    Object.assign(canvas.style, { position: 'fixed', inset: '0', width: '100vw', height: '100vh', display: 'block' });
    document.body.appendChild(canvas);
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('Ink Tide needs WebGL2');
    this.canvas = canvas;
    this.gl = gl;
    this.quality = 1;     // render resolution multiplier, lowered when frames are slow

    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`shader: ${gl.getShaderInfoLog(s)}`);
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`link: ${gl.getProgramInfoLog(prog)}`);
    this.prog = prog;
    gl.useProgram(prog);
    const u = name => gl.getUniformLocation(prog, name);
    this.u = { grid: u('uGrid'), rect: u('uRect'), colors: u('uColors'), glow: u('uGlow') };
    gl.uniform1i(u('uState'), 0);
    gl.uniform1i(u('uWall'), 2);
    gl.uniform2f(this.u.grid, W, H);
    this.vao = gl.createVertexArray();

    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const tex = (internal, format) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, internal, W, H);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      return t;
    };
    this.stateTex = tex(gl.RGBA8);
    this.wallTex = tex(gl.R8);
    const sampler = filter => {
      const s = gl.createSampler();
      gl.samplerParameteri(s, gl.TEXTURE_MIN_FILTER, filter);
      gl.samplerParameteri(s, gl.TEXTURE_MAG_FILTER, filter);
      gl.samplerParameteri(s, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.samplerParameteri(s, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return s;
    };
    this.nearest = sampler(gl.NEAREST);
    this.linear = sampler(gl.LINEAR);
    this.stateBytes = new Uint8Array(N * 4);
    this.state32 = new Uint32Array(this.stateBytes.buffer);
    this.colors = new Float32Array(MAX_TEAMS * 3);
    this.glow = new Float32Array(MAX_TEAMS);
  }

  setWalls(heightU8) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.wallTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RED, gl.UNSIGNED_BYTE, heightU8);
  }

  fit() {
    const dpr = Math.min(2, window.devicePixelRatio || 1) * this.quality;
    const w = Math.max(1, Math.round(innerWidth * dpr)), h = Math.max(1, Math.round(innerHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    return dpr;
  }

  /** rect: the arena in CSS px { x, y, w, h }; teams: [{ slot, rgb, glow }]. */
  draw(world, rect, teams) {
    const gl = this.gl;
    const dpr = this.fit();
    world.fillTexture(this.state32);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.stateTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, this.stateBytes);
    gl.bindSampler(0, this.nearest);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.wallTex);
    gl.bindSampler(2, this.linear);

    for (const t of teams) {
      this.colors.set(t.rgb, t.slot * 3);
      this.glow[t.slot] = t.glow;
    }
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.prog);
    gl.uniform3fv(this.u.colors, this.colors);
    gl.uniform1fv(this.u.glow, this.glow);
    gl.uniform4f(this.u.rect, rect.x * dpr, this.canvas.height - (rect.y + rect.h) * dpr, rect.w * dpr, rect.h * dpr);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
