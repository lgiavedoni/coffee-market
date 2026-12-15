// Ground-plane collision: the player and shoppers are circles; stalls, buildings and props are oriented
// boxes or cylinders. Boxes and cylinders also stop the camera from passing through them.
import * as THREE from 'three';

type Box = { kind: 'box'; x: number; z: number; hx: number; hz: number; c: number; s: number; h: number; camera: boolean; solid: boolean };
type Circle = { kind: 'circle'; x: number; z: number; r: number; h: number; camera: boolean };
export type Collider = Box | Circle;

export class Colliders {
  readonly list: Collider[] = [];
  bounds = { minX: -20, maxX: 20, minZ: -16.5, maxZ: 17 };
  private ceilings: { x: number; z: number; hx: number; hz: number; c: number; s: number; h: number }[] = [];

  /** A room's ceiling (for the camera): inside the w × d rectangle around `center`, nothing above `h`. */
  ceiling(center: THREE.Vector3, w: number, d: number, yaw: number, h: number) {
    this.ceilings.push({ x: center.x, z: center.z, hx: w / 2, hz: d / 2, c: Math.cos(yaw), s: Math.sin(yaw), h });
  }

  ceilingAt(x: number, z: number): number {
    let h = Infinity;
    for (const k of this.ceilings) {
      const rx = x - k.x;
      const rz = z - k.z;
      if (Math.abs(rx * k.c - rz * k.s) <= k.hx && Math.abs(rx * k.s + rz * k.c) <= k.hz) h = Math.min(h, k.h);
    }
    return h;
  }

  box(x: number, z: number, w: number, d: number, yaw = 0, h = 3, camera = true, solid = true) {
    this.list.push({ kind: 'box', x, z, hx: w / 2, hz: d / 2, c: Math.cos(yaw), s: Math.sin(yaw), h, camera, solid });
  }

  circle(x: number, z: number, r: number, h = 2, camera = false) {
    this.list.push({ kind: 'circle', x, z, r, h, camera });
  }

  /** Push a circle at `p` (x/z) out of every collider. Returns true if anything was hit. */
  resolve(p: THREE.Vector3, radius: number): boolean {
    let hit = false;
    for (let pass = 0; pass < 2; pass++) {
      for (const k of this.list) {
        if (k.kind === 'circle') {
          const dx = p.x - k.x;
          const dz = p.z - k.z;
          const d = Math.hypot(dx, dz);
          const min = k.r + radius;
          if (d < min) {
            const nx = d > 1e-5 ? dx / d : 1;
            const nz = d > 1e-5 ? dz / d : 0;
            p.x = k.x + nx * min;
            p.z = k.z + nz * min;
            hit = true;
          }
          continue;
        }
        // Camera-only boxes (an open doorway seen from inside) don't stop people.
        if (!k.solid) continue;
        // Into the box frame (yaw rotates local +z towards world +x).
        const rx = p.x - k.x;
        const rz = p.z - k.z;
        const lx = rx * k.c - rz * k.s;
        const lz = rx * k.s + rz * k.c;
        const cx = Math.max(-k.hx, Math.min(k.hx, lx));
        const cz = Math.max(-k.hz, Math.min(k.hz, lz));
        let dx = lx - cx;
        let dz = lz - cz;
        const d = Math.hypot(dx, dz);
        if (d >= radius) continue;
        let nlx: number;
        let nlz: number;
        if (d > 1e-5) {
          nlx = cx + (dx / d) * radius;
          nlz = cz + (dz / d) * radius;
        } else {
          // Centre inside the box: leave through the nearest face.
          const px = k.hx - Math.abs(lx);
          const pz = k.hz - Math.abs(lz);
          if (px < pz) {
            nlx = Math.sign(lx || 1) * (k.hx + radius);
            nlz = lz;
          } else {
            nlx = lx;
            nlz = Math.sign(lz || 1) * (k.hz + radius);
          }
        }
        dx = nlx;
        dz = nlz;
        p.x = k.x + dx * k.c + dz * k.s;
        p.z = k.z - dx * k.s + dz * k.c;
        hit = true;
      }
    }
    const b = this.bounds;
    if (p.x < b.minX + radius) (p.x = b.minX + radius), (hit = true);
    if (p.x > b.maxX - radius) (p.x = b.maxX - radius), (hit = true);
    if (p.z < b.minZ + radius) (p.z = b.minZ + radius), (hit = true);
    if (p.z > b.maxZ - radius) (p.z = b.maxZ - radius), (hit = true);
    return hit;
  }

  /**
   * Distance along a ray (unit `dir`) to the first camera-blocking collider, or `max`. `which` picks
   * solid colliders, the camera-only (soft) ones, or both.
   */
  raycast(o: THREE.Vector3, dir: THREE.Vector3, max: number, which: 'all' | 'solid' | 'soft' = 'all'): number {
    let best = max;
    for (const k of this.list) {
      if (!k.camera) continue;
      const solid = k.kind === 'circle' || k.solid;
      if ((which === 'solid' && !solid) || (which === 'soft' && solid)) continue;
      if (k.kind === 'box') {
        const rx = o.x - k.x;
        const rz = o.z - k.z;
        const ox = rx * k.c - rz * k.s;
        const oz = rx * k.s + rz * k.c;
        const dx = dir.x * k.c - dir.z * k.s;
        const dz = dir.x * k.s + dir.z * k.c;
        let t0 = 0;
        let t1 = best;
        const slab = (oo: number, d: number, lo: number, hi: number) => {
          if (Math.abs(d) < 1e-8) return oo >= lo && oo <= hi;
          let a = (lo - oo) / d;
          let b = (hi - oo) / d;
          if (a > b) [a, b] = [b, a];
          t0 = Math.max(t0, a);
          t1 = Math.min(t1, b);
          return t0 <= t1;
        };
        if (slab(ox, dx, -k.hx, k.hx) && slab(oz, dz, -k.hz, k.hz) && slab(o.y, dir.y, 0, k.h) && t0 > 0) best = Math.min(best, t0);
      } else {
        const ox = o.x - k.x;
        const oz = o.z - k.z;
        const a = dir.x * dir.x + dir.z * dir.z;
        const b = 2 * (ox * dir.x + oz * dir.z);
        const c = ox * ox + oz * oz - k.r * k.r;
        const disc = b * b - 4 * a * c;
        if (a < 1e-8 || disc < 0) continue;
        const t = (-b - Math.sqrt(disc)) / (2 * a);
        if (t > 0 && t < best && o.y + dir.y * t < k.h) best = t;
      }
    }
    return best;
  }
}
