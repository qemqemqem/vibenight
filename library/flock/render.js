// WebGL2 renderer. Birds are instanced glowing sprites, each species drawn as
// its own shape (starling streaks, finch sparks, swift shooting-stars), added
// into a trail buffer (half-float when the GPU allows) that fades a little every
// frame; the buffer is then tone-mapped over a dusk sky. Two trail textures
// ping-pong. The few big kites are drawn last, straight onto the screen with no
// trail, so their wing shapes stay crisp.

export const FLOATS = 10;
export const KITE_CAP = 64;   // most kites drawn in the crisp pass   // per bird: x, y, vx, vy, r, g, b, intensity, species, phase (0..1)

const FULL_VS = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));   // one big triangle
  uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FADE_FS = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D prev;
uniform float fade;
uniform float floorCut;
out vec4 o;
void main() { o = max(texture(prev, uv) * fade - floorCut, 0.0); }`;

// Each bird is a quad along its heading: q.x runs tail (-1) to head (+1), q.y
// across; px is the same point in pixels (kites are drawn in px).
const BIRD_VS = `#version 300 es
layout(location = 0) in vec2 corner;
layout(location = 1) in vec4 pv;
layout(location = 2) in vec4 col;
layout(location = 3) in vec2 kp;
uniform vec2 res;
uniform float size;
uniform float big;
uniform float stretch;
uniform float time;
out vec2 q;
out vec2 px;
out vec4 c;
out float beat;
out float unit;
out float len;
flat out int kind;
void main() {
  float sp = length(pv.zw);
  vec2 d = sp > 0.001 ? pv.zw / sp : vec2(1.0, 0.0);
  vec2 n = vec2(-d.y, d.x);
  int k = int(kp.x + 0.5);
  float ph = kp.y * 6.2832;
  float l, w, b = 0.0, u = size;
  if (k == 1) {            // finch: a small round spark that flickers with its wingbeat
    l = size * (1.1 + sp * stretch * 0.9); w = size * 1.1;
    b = sin(time * 27.0 + ph);
  } else if (k == 2) {     // swift: a bright head on a long thin streak
    l = size * (2.6 + sp * stretch * 3.2); w = size * 1.5;
  } else if (k == 3) {     // kite: broad wings, a few slow beats between long glides
    u = big;
    l = u * 27.0; w = u * 38.0;
    b = sin(time * 3.4 + ph) * smoothstep(0.5, 0.95, sin(time * 0.33 + ph * 3.0));
  } else {                 // starling: the glowing streak
    l = size * (2.0 + sp * stretch); w = size * 1.7;
  }
  vec2 p = pv.xy + d * (corner.x * l) + n * (corner.y * w);
  q = corner;
  px = corner * vec2(l, w);
  c = col;
  beat = b;
  unit = u;
  len = l;
  kind = k;
  vec2 clip = p / res * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

const BIRD_FS = `#version 300 es
precision highp float;
in vec2 q;
in vec2 px;
in vec4 c;
in float beat;
in float unit;
in float len;
flat in int kind;
out vec4 o;
float seg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
float line(float d, float w) { return exp(-(d * d) / (w * w)); }
// distance to a capsule from a (radius ra) to b (radius rb): < 0 inside
float cap(vec2 p, vec2 a, vec2 b, float ra, float rb) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - mix(ra, rb, h);
}
void main() {
  float x = q.x, y = q.y, a;
  if (kind == 1) {
    float r2 = x * x + y * y;
    a = (exp(-r2 * 7.0) + exp(-r2 * 1.6) * 0.16) * (0.8 + 0.2 * beat);
  } else if (kind == 2) {
    float head = exp(-((x - 0.78) * (x - 0.78) * 90.0 + y * y * 7.0));
    float tail = (x + 1.0) * 0.5;
    a = head + exp(-y * y * 9.0) * tail * tail * 0.6;
  } else if (kind == 3) {
    // a kite seen from below, in px at 1080p, head forward: broad tapering wings
    // bent at the wrist, a forked tail; softly filled with a bright rim
    vec2 m = vec2(px.x / unit, abs(px.y) / unit);
    float f = abs(beat);
    vec2 el = vec2(-1.0 + 1.5 * beat, 13.0 - 2.0 * f), wr = vec2(-3.5 + 2.5 * beat, 23.0 - 5.0 * f);
    vec2 tip = vec2(-12.0 + 4.0 * beat, 33.0 - 8.0 * f);
    float d = min(min(cap(m, vec2(3.0, 0.0), el, 4.6, 4.0), cap(m, el, wr, 4.0, 2.8)), cap(m, wr, tip, 2.8, 0.6));
    d = min(d, cap(m, vec2(10.0, 0.0), vec2(-10.0, 0.0), 2.8, 1.6));    // body
    d = min(d, cap(m, vec2(-9.0, 0.0), vec2(-20.0, 4.5), 1.9, 0.7));    // forked tail
    d = min(d, length(m - vec2(11.5, 0.0)) - 2.3);                      // head
    a = smoothstep(0.6, -1.2, d) * 0.3 + line(d, 0.9) * 0.75 + exp(-dot(m, m) / 260.0) * 0.06;
  } else {
    float head = exp(-((x - 0.45) * (x - 0.45) * 16.0 + y * y * 26.0));
    float body = exp(-(x * x * 2.0 + y * y * 34.0)) * smoothstep(-1.0, 0.3, x) * 0.55;
    float halo = exp(-(x * x * 1.3 + y * y * 3.2)) * 0.13;
    a = head + body + halo;
  }
  a *= c.a;
  o = vec4(c.rgb * a, a);
}`;

const COMP_FS = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D tex;
uniform float exposure;
uniform vec3 top;
uniform vec3 bottom;
uniform float time;
out vec4 o;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 light = texture(tex, uv).rgb;
  // Mostly hue-preserving tone map (scale by the brightest channel), so a dense
  // knot of red birds stays red; a little per-channel mapping gives it a hot core.
  float peak = max(max(light.r, light.g), light.b);
  vec3 keepHue = peak > 1e-4 ? light * ((1.0 - exp(-peak * exposure)) / peak) : vec3(0.0);
  vec3 mapped = mix(keepHue, vec3(1.0) - exp(-light * exposure), 0.3);
  vec3 sky = mix(bottom, top, smoothstep(0.0, 1.0, uv.y));
  vec2 v = uv - vec2(0.5, 0.42);
  sky *= 1.0 - dot(v, v) * 0.85;
  // a sparse twinkle of stars in the upper sky
  vec2 g = uv * vec2(320.0, 180.0);
  vec2 cell = floor(g);
  float h = hash(cell);
  float star = step(0.996, h) * smoothstep(0.4, 0.95, uv.y)
             * smoothstep(0.45, 0.0, length(fract(g) - 0.5))
             * (0.55 + 0.45 * sin(time * (0.7 + h * 2.0) + h * 50.0));
  vec3 col = sky + mapped + vec3(0.75, 0.8, 1.0) * star * 0.22;
  col += (hash(gl_FragCoord.xy + fract(time * 7.0) * 91.0) - 0.5) / 255.0;   // dither away banding
  o = vec4(col, 1.0);
}`;

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`flock shader: ${gl.getShaderInfoLog(s)}`);
  return s;
}

function program(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`flock program: ${gl.getProgramInfoLog(p)}`);
  const u = {};
  const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const name = gl.getActiveUniform(p, i).name;
    u[name] = gl.getUniformLocation(p, name);
  }
  return { p, u };
}

export class Renderer {
  constructor(canvas, cap) {
    const gl = canvas.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, stencil: false,
      preserveDrawingBuffer: false, powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('flock needs WebGL2, and this browser has none');
    this.gl = gl;
    this.canvas = canvas;
    this.half = !!gl.getExtension('EXT_color_buffer_float');   // render to RGBA16F
    // software GL (CI, a machine without drivers) draws every bird on the CPU: start light there
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    this.software = /swiftshader|llvmpipe|softpipe|software/i.test(name);
    this.fade = program(gl, FULL_VS, FADE_FS);
    this.bird = program(gl, BIRD_VS, BIRD_FS);
    this.comp = program(gl, FULL_VS, COMP_FS);

    this.fullVao = gl.createVertexArray();
    const corners = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    // one instanced quad per bird: the flock (into the trails) and the kites (on top)
    const instanced = count => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, corners);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, count * FLOATS * 4, gl.DYNAMIC_DRAW);
      [[1, 4, 0], [2, 4, 16], [3, 2, 32]].forEach(([loc, size, off]) => {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, FLOATS * 4, off);
        gl.vertexAttribDivisor(loc, 1);
      });
      gl.bindVertexArray(null);
      return { vao, buf };
    };
    this.flock = instanced(cap);
    this.kites = instanced(KITE_CAP);

    this.targets = [];
    this.cur = 0;
  }

  /** Size in device pixels. Recreates (and clears) the trail buffers. */
  resize(w, h) {
    const gl = this.gl;
    this.canvas.width = w;
    this.canvas.height = h;
    for (const t of this.targets) { gl.deleteFramebuffer(t.fb); gl.deleteTexture(t.tex); }
    this.targets = [0, 1].map(() => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      if (this.half) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error(`flock: trail buffer incomplete (0x${status.toString(16)})`);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return { tex, fb };
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  draw({ n, data, kn, kdata, cssW, cssH, fade, size, big, stretch, exposure, top, bottom, time }) {
    const gl = this.gl;
    const w = this.canvas.width, h = this.canvas.height;
    const prev = this.targets[this.cur], next = this.targets[1 - this.cur];
    this.cur = 1 - this.cur;

    // 1. fade last frame's light into this frame's buffer
    gl.bindFramebuffer(gl.FRAMEBUFFER, next.fb);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.useProgram(this.fade.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, prev.tex);
    gl.uniform1i(this.fade.u.prev, 0);
    gl.uniform1f(this.fade.u.fade, fade);
    gl.uniform1f(this.fade.u.floorCut, this.half ? 0.0004 : 1.5 / 255);
    gl.bindVertexArray(this.fullVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 2. birds, added on top
    gl.useProgram(this.bird.p);
    gl.uniform2f(this.bird.u.res, cssW, cssH);
    gl.uniform1f(this.bird.u.size, size);
    gl.uniform1f(this.bird.u.big, big);
    gl.uniform1f(this.bird.u.stretch, stretch);
    gl.uniform1f(this.bird.u.time, time);
    if (n > 0) this.instances(this.flock, data, n);

    // 3. tone-map over the sky, to the screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.comp.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, next.tex);
    gl.uniform1i(this.comp.u.tex, 0);
    gl.uniform1f(this.comp.u.exposure, exposure);
    gl.uniform3fv(this.comp.u.top, top);
    gl.uniform3fv(this.comp.u.bottom, bottom);
    gl.uniform1f(this.comp.u.time, time);
    gl.bindVertexArray(this.fullVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 4. the kites, crisp, straight onto the screen
    if (kn > 0) {
      gl.useProgram(this.bird.p);
      this.instances(this.kites, kdata, Math.min(kn, KITE_CAP));
    }
    gl.bindVertexArray(null);
  }

  instances({ vao, buf }, data, n) {
    const gl = this.gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, n * FLOATS);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.disable(gl.BLEND);
  }
}
