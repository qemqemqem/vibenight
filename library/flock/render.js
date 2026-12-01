// WebGL2 renderer. Birds are instanced glowing streaks drawn additively into a
// trail buffer (half-float when the GPU allows) that fades a little every frame;
// the buffer is then tone-mapped over a dusk sky. Two trail textures ping-pong.

export const FLOATS = 8;   // per bird: x, y, vx, vy, r, g, b, intensity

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

const BIRD_VS = `#version 300 es
layout(location = 0) in vec2 corner;
layout(location = 1) in vec4 pv;
layout(location = 2) in vec4 col;
uniform vec2 res;
uniform float size;
uniform float stretch;
out vec2 q;
out vec4 c;
void main() {
  float sp = length(pv.zw);
  vec2 d = sp > 0.001 ? pv.zw / sp : vec2(1.0, 0.0);
  vec2 n = vec2(-d.y, d.x);
  float len = size * (2.0 + sp * stretch);
  float wid = size * 1.7;
  vec2 p = pv.xy + d * (corner.x * len) + n * (corner.y * wid);
  q = corner;
  c = col;
  vec2 clip = p / res * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

const BIRD_FS = `#version 300 es
precision mediump float;
in vec2 q;
in vec4 c;
out vec4 o;
void main() {
  float x = q.x, y = q.y;
  float head = exp(-((x - 0.45) * (x - 0.45) * 16.0 + y * y * 26.0));
  float body = exp(-(x * x * 2.0 + y * y * 34.0)) * smoothstep(-1.0, 0.3, x) * 0.55;
  float halo = exp(-(x * x * 1.3 + y * y * 3.2)) * 0.13;
  float a = (head + body + halo) * c.a;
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
    this.fade = program(gl, FULL_VS, FADE_FS);
    this.bird = program(gl, BIRD_VS, BIRD_FS);
    this.comp = program(gl, FULL_VS, COMP_FS);

    this.fullVao = gl.createVertexArray();
    this.birdVao = gl.createVertexArray();
    gl.bindVertexArray(this.birdVao);
    const corners = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.inst = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
    gl.bufferData(gl.ARRAY_BUFFER, cap * FLOATS * 4, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, FLOATS * 4, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, FLOATS * 4, 16);
    gl.vertexAttribDivisor(2, 1);
    gl.bindVertexArray(null);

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

  draw({ n, data, cssW, cssH, fade, size, stretch, exposure, top, bottom, time }) {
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
    if (n > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(this.bird.p);
      gl.uniform2f(this.bird.u.res, cssW, cssH);
      gl.uniform1f(this.bird.u.size, size);
      gl.uniform1f(this.bird.u.stretch, stretch);
      gl.bindVertexArray(this.birdVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, n * FLOATS);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      gl.disable(gl.BLEND);
    }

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
    gl.bindVertexArray(null);
  }
}
