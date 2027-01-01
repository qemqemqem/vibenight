// Small solid shapes, to be baked together into people, boats and trucks.
import * as THREE from 'three';

const V = (...a) => new THREE.Vector3(...a), UP = V(0, 1, 0);
export const detail = { round: 1 };   // how finely round things are made: 1 for close up
const sides = n => Math.max(4, Math.round(n * detail.round));
export const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
export const rod = (a, b, r0, r1 = r0, n = sides(12)) => { const d = V(...b).sub(V(...a)), l = d.length(); return new THREE.CylinderGeometry(r1, r0, l, n).translate(0, l / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize())).translate(...a); };
export const blob = (r, x, y, z, sx = 1, sy = 1, sz = 1) => new THREE.SphereGeometry(r, sides(16), sides(12)).scale(sx, sy, sz).translate(x, y, z);

// Bakes shapes into one mesh. add(shape, color, glow, …more numbers to keep with each corner, as `part`)
export function model() {
  const pos = [], nor = [], paint = [], part = [];
  const me = {
    add(g, color, glow = 0, ...more) {
      if (g.index) g = g.toNonIndexed();
      const n = g.attributes.position.count; pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array);
      for (let i = 0; i < n; i++) { paint.push(...color, glow); part.push(...more); }
      return me;
    },
    done(g = new THREE.BufferGeometry()) {
      const put = (name, list, size) => g.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
      put('position', pos, 3); put('normal', nor, 3); put('paint', paint, 4); if (part.length) put('part', part, 3);
      return g;
    },
  };
  return me;
}
