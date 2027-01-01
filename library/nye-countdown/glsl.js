// Shared by every shader: noise, and the colors of fire.
export const NOISE = /* glsl */`
precision highp float;
#define PI 3.14159265
float h11(float p){ p = fract(p*.1031); p *= p+33.33; p *= p+p; return fract(p); }
float h12(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q, q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float h13(vec3 p){ p = fract(p*.1031); p += dot(p, p.zyx+31.32); return fract((p.x+p.y)*p.z); }
vec3 h33(vec3 p){ p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p, p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
float noise(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(mix(h13(i), h13(i+vec3(1,0,0)), f.x), mix(h13(i+vec3(0,1,0)), h13(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(h13(i+vec3(0,0,1)), h13(i+vec3(1,0,1)), f.x), mix(h13(i+vec3(0,1,1)), h13(i+vec3(1,1,1)), f.x), f.y), f.z);
}
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(h12(i), h12(i+vec2(1,0)), f.x), mix(h12(i+vec2(0,1)), h12(i+vec2(1,1)), f.x), f.y);
}
const mat3 TURN = mat3(0.,.8,.6, -.8,.36,-.48, -.6,-.48,.64);
float fbm(vec3 p, int n){ float a = .5, s = 0.; for (int i = 0; i < n; i++) { s += a*noise(p); p = TURN*p*2.03+7.1; a *= .5; } return s; }
float fbm(vec2 p, int n){ float a = .5, s = 0.; for (int i = 0; i < n; i++) { s += a*noise(p); p = mat2(.8,.6,-.6,.8)*p*2.03+7.1; a *= .5; } return s; }
// heat 0..1 → deep red, orange, gold, white
vec3 fire(float h){ h = clamp(h, 0., 1.3); return vec3(3.4, 1.25, .28)*pow(vec3(h), vec3(1.1, 2.1, 3.6))*(1.+1.6*h*h); }
`;
// A pass that covers the screen.
export const FULL = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;
