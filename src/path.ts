// Walking routes for "Walk me there": A* over a half-metre grid of the plaza and the walk-in stores, built
// once from the colliders, then pulled straight so people don't walk in a staircase.
import * as THREE from 'three';
import type { Colliders } from './collision.ts';

const CELL = 0.5;
/** A little wider than the player (0.3 m), so routes keep clear of corners. */
const CLEARANCE = 0.38;

export class Walkways {
  private cols: number;
  private rows: number;
  private x0: number;
  private z0: number;
  private free: Uint8Array;

  constructor(colliders: Colliders) {
    const b = colliders.bounds;
    this.x0 = b.minX;
    this.z0 = b.minZ;
    this.cols = Math.floor((b.maxX - b.minX) / CELL);
    this.rows = Math.floor((b.maxZ - b.minZ) / CELL);
    this.free = new Uint8Array(this.cols * this.rows);
    const p = new THREE.Vector3();
    for (let j = 0; j < this.rows; j++)
      for (let i = 0; i < this.cols; i++) {
        p.set(this.x(i), 0, this.z(j));
        if (!colliders.resolve(p, CLEARANCE)) this.free[j * this.cols + i] = 1;
      }
  }

  private x(i: number) {
    return this.x0 + (i + 0.5) * CELL;
  }
  private z(j: number) {
    return this.z0 + (j + 0.5) * CELL;
  }
  private isFree(i: number, j: number) {
    return i >= 0 && j >= 0 && i < this.cols && j < this.rows && this.free[j * this.cols + i] === 1;
  }

  /** The free cell closest to a point, within `reach` metres. */
  private nearest(p: THREE.Vector3, reach: number): number | undefined {
    const ci = Math.floor((p.x - this.x0) / CELL);
    const cj = Math.floor((p.z - this.z0) / CELL);
    const n = Math.ceil(reach / CELL);
    let best: number | undefined;
    let bestD = reach;
    for (let j = cj - n; j <= cj + n; j++)
      for (let i = ci - n; i <= ci + n; i++) {
        if (!this.isFree(i, j)) continue;
        const d = Math.hypot(this.x(i) - p.x, this.z(j) - p.z);
        if (d < bestD) {
          bestD = d;
          best = j * this.cols + i;
        }
      }
    return best;
  }

  /** Is the straight line between two points walkable? */
  private clear(a: THREE.Vector3, b: THREE.Vector3) {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.15);
    for (let k = 1; k < n; k++) {
      const x = a.x + ((b.x - a.x) * k) / n;
      const z = a.z + ((b.z - a.z) * k) / n;
      if (!this.isFree(Math.floor((x - this.x0) / CELL), Math.floor((z - this.z0) / CELL))) return false;
    }
    return true;
  }

  /** Points to walk through from `from` to (as close as possible to) `to`, or undefined if there is no way. */
  route(from: THREE.Vector3, to: THREE.Vector3, reach = 2.5): THREE.Vector3[] | undefined {
    const start = this.nearest(from, 1.5);
    const goal = this.nearest(to, reach);
    if (start === undefined || goal === undefined) return undefined;
    const { cols } = this;
    const gi = goal % cols;
    const gj = Math.floor(goal / cols);
    const cost = new Map<number, number>([[start, 0]]);
    const came = new Map<number, number>();
    const closed = new Set<number>();
    const h = (c: number) => Math.hypot((c % cols) - gi, Math.floor(c / cols) - gj);
    // A binary heap of [estimate, cell].
    const heap: [number, number][] = [[h(start), start]];
    const push = (e: [number, number]) => {
      let k = heap.push(e) - 1;
      while (k > 0) {
        const up = (k - 1) >> 1;
        if (heap[up][0] <= heap[k][0]) break;
        [heap[up], heap[k]] = [heap[k], heap[up]];
        k = up;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        for (let k = 0; ; ) {
          const l = 2 * k + 1;
          let m = k;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (l + 1 < heap.length && heap[l + 1][0] < heap[m][0]) m = l + 1;
          if (m === k) break;
          [heap[m], heap[k]] = [heap[k], heap[m]];
          k = m;
        }
      }
      return top[1];
    };
    while (heap.length) {
      const c = pop();
      if (c === goal) break;
      if (closed.has(c)) continue;
      closed.add(c);
      const i = c % cols;
      const j = Math.floor(c / cols);
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          if ((!di && !dj) || !this.isFree(i + di, j + dj)) continue;
          if (di && dj && !(this.isFree(i + di, j) && this.isFree(i, j + dj))) continue; // no cutting corners
          const next = (j + dj) * cols + i + di;
          const g = cost.get(c)! + (di && dj ? Math.SQRT2 : 1);
          if (g >= (cost.get(next) ?? Infinity)) continue;
          cost.set(next, g);
          came.set(next, c);
          push([g + h(next), next]);
        }
    }
    if (goal !== start && !came.has(goal)) return undefined;
    const cells: THREE.Vector3[] = [];
    for (let c: number | undefined = goal; c !== undefined; c = came.get(c)) cells.unshift(new THREE.Vector3(this.x(c % cols), 0, this.z(Math.floor(c / cols))));
    // Pull the string: skip every point that can be reached in a straight line.
    const out: THREE.Vector3[] = [];
    let at = cells[0];
    for (let k = 1; k < cells.length; ) {
      let far = k;
      while (far + 1 < cells.length && this.clear(at, cells[far + 1])) far++;
      out.push(cells[far]);
      at = cells[far];
      k = far + 1;
    }
    return out.length ? out : [cells[cells.length - 1]];
  }
}
