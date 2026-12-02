// WebGL2 renderer: one full-screen pass turns the drop grid into glossy liquid.
// The drop texture is read twice: per cell (nearest) for each drop's colour and
// health, and smoothed (linear) as a height field whose slope lights the surface.
import { W, H, N, MAX_TEAMS } from './sim.js';

const VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uState;   // drops, nearest: r = team + 1, g = health, b = flash, a = 1 where a drop is
uniform sampler2D uOcc;     // the same texture, linear
uniform sampler2D uWall;    // smoothed rock height, linear
uniform vec2 uGrid;
uniform vec4 uRect;         // arena in device pixels: x, y (from the bottom), w, h
uniform vec3 uColors[${MAX_TEAMS}];
uniform float uGlow[${MAX_TEAMS}];
uniform float uTime;
out vec4 outColor;

float occ(vec2 uv) { return texture(uOcc, uv).a; }

void main() {
  vec2 q = (gl_FragCoord.xy - uRect.xy) / uRect.zw;
  if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) {
    outColor = vec4(0.020, 0.028, 0.050, 1.0);
    return;
  }
  vec2 inv = 1.0 / uGrid;
  vec2 g = vec2(q.x, 1.0 - q.y) * uGrid;   // grid cells, y down
  vec2 uv = g * inv;
  vec3 L = normalize(vec3(-0.45, -0.6, 0.72));

  // the pool floor: deep water with slow caustics
  vec3 col = mix(vec3(0.030, 0.068, 0.100), vec3(0.016, 0.034, 0.062), q.y * 0.6 + 0.2);
  float ca = sin(g.x * 0.31 + uTime * 0.55 + sin(g.y * 0.13)) * sin(g.y * 0.27 - uTime * 0.42 + sin(g.x * 0.11))
           + 0.5 * sin((g.x - g.y) * 0.12 + uTime * 0.7);
  col += vec3(0.006, 0.020, 0.024) * ca;

  // liquid height from four smoothed taps; their differences give the slope
  float a = occ(uv + vec2(-0.55, -0.55) * inv);
  float b = occ(uv + vec2( 0.55, -0.55) * inv);
  float c = occ(uv + vec2(-0.55,  0.55) * inv);
  float d = occ(uv + vec2( 0.55,  0.55) * inv);
  float h = (a + b + c + d) * 0.25;
  col *= 1.0 - 0.5 * smoothstep(0.02, 0.3, h);   // ink darkens the floor around it

  // colour: blend the four nearest drops, ignoring empty cells; each drop is also a round bead
  vec2 p = g - 0.5;
  ivec2 i0 = ivec2(floor(p));
  vec2 f = p - floor(p);
  ivec2 mx = ivec2(uGrid) - 1;
  vec3 tc = vec3(0.0);
  float ws = 0.0, hp = 0.0, fl = 0.0, glow = 0.0, bd = 9.0;
  vec2 bv = vec2(0.0);
  for (int k = 0; k < 4; k++) {
    ivec2 o = ivec2(k & 1, k >> 1);
    vec4 s = texelFetch(uState, clamp(i0 + o, ivec2(0), mx), 0);
    if (s.a > 0.5) {
      float w = (o.x == 1 ? f.x : 1.0 - f.x) * (o.y == 1 ? f.y : 1.0 - f.y) + 0.002;
      int t = clamp(int(s.r * 255.0 + 0.5) - 1, 0, ${MAX_TEAMS - 1});
      tc += w * uColors[t];
      glow += w * uGlow[t];
      hp += w * s.g; fl += w * s.b; ws += w;
      vec2 dv = f - vec2(o);
      float dl = dot(dv, dv);
      if (dl < bd) { bd = dl; bv = dv; }
    }
  }
  if (ws > 0.0) {
    tc /= ws; hp /= ws; fl /= ws; glow /= ws;
    float bead = smoothstep(0.58, 0.40, sqrt(bd));          // every drop is at least a round bead
    float m = max(smoothstep(0.17, 0.34, h), bead) * smoothstep(0.0, 0.04, ws);
    vec2 slope = vec2((b + d) - (a + c), (c + d) - (a + b));
    // slow, gentle swell across the deep parts of each tide
    float deep = smoothstep(0.55, 1.0, h);
    vec2 rip = vec2(sin(g.x * 0.23 + uTime * 1.3 + sin(g.y * 0.17 + uTime * 0.6)), sin(g.y * 0.21 - uTime * 1.1 + sin(g.x * 0.13 - uTime * 0.5)));
    vec3 ns = vec3(-slope * 1.5 + rip * 0.06 * deep, 1.0);
    vec3 nb = vec3(-bv * 1.7, 0.7);                         // a lone drop is lit like a little sphere
    vec3 n = normalize(mix(nb, ns, smoothstep(0.35, 0.75, h)));
    float diff = clamp(dot(n, L), 0.0, 1.0);
    float spec = pow(clamp(dot(n, normalize(L + vec3(0.0, 0.0, 1.0))), 0.0, 1.0), 30.0);
    float pulse = 0.5 + 0.5 * sin(uTime * 14.0 + g.x * 0.3 + g.y * 0.2);
    float flash = smoothstep(0.25, 1.0, fl);
    vec3 liq = tc * (0.45 + 0.65 * diff) * (0.6 + 0.4 * hp) * (0.9 + 0.8 * min(fl, 0.2));
    liq *= mix(1.2, 0.93, smoothstep(0.45, 1.0, h));      // a bright meniscus at the rim, deeper colour inside
    liq += tc * glow * (0.35 + 0.25 * pulse);              // surging tides glow
    liq += vec3(1.0) * (spec * 0.45 + flash * 0.8);        // highlights and conversion flashes
    col = mix(col, liq, m);
  }

  // rock: a bevelled plateau that casts a shadow down-right
  float wsh = texture(uWall, uv + vec2(-1.3, -1.5) * inv).r;
  float wh = texture(uWall, uv).r;
  col *= 1.0 - 0.55 * smoothstep(0.25, 0.6, wsh) * (1.0 - smoothstep(0.3, 0.42, wh));
  float wm = smoothstep(0.30, 0.42, wh);
  if (wm > 0.0) {
    float wx = texture(uWall, uv + vec2(inv.x, 0.0)).r - texture(uWall, uv - vec2(inv.x, 0.0)).r;
    float wy = texture(uWall, uv + vec2(0.0, inv.y)).r - texture(uWall, uv - vec2(0.0, inv.y)).r;
    vec3 wn = normalize(vec3(-wx * 3.0, -wy * 3.0, 1.0));
    float wd = clamp(dot(wn, L), 0.0, 1.0);
    float grain = fract(sin(dot(floor(g * 1.5), vec2(12.9898, 78.233))) * 43758.5453);
    vec3 rock = mix(vec3(0.085, 0.10, 0.15), vec3(0.17, 0.20, 0.27), smoothstep(0.4, 1.0, wh));
    rock *= 0.92 + 0.1 * grain;
    vec3 wc = rock * (0.4 + 0.95 * wd);
    wc += vec3(0.30, 0.55, 0.65) * 0.22 * (1.0 - smoothstep(0.36, 0.5, wh));   // wet rim
    col = mix(col, wc, wm);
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
    this.u = { grid: u('uGrid'), rect: u('uRect'), colors: u('uColors'), glow: u('uGlow'), time: u('uTime') };
    gl.uniform1i(u('uState'), 0);
    gl.uniform1i(u('uOcc'), 1);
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
  draw(world, rect, teams, time) {
    const gl = this.gl;
    const dpr = this.fit();
    world.fillTexture(this.state32);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.stateTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, this.stateBytes);
    gl.bindSampler(0, this.nearest);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.stateTex);
    gl.bindSampler(1, this.linear);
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
    gl.uniform1f(this.u.time, time);
    gl.uniform4f(this.u.rect, rect.x * dpr, this.canvas.height - (rect.y + rect.h) * dpr, rect.w * dpr, rect.h * dpr);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
