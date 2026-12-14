// Small shared helpers: seeded randomness, tileable noise, canvas → texture.
import * as THREE from 'three';

export function rng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A tileable fractal noise field (values 0..1), sampled with wrap-around bilinear filtering. */
export class NoiseField {
  readonly size: number;
  private data: Float32Array;
  constructor(size = 256, seed = 1, octaves = 5) {
    this.size = size;
    this.data = new Float32Array(size * size);
    const r = rng(seed);
    let amp = 1;
    let total = 0;
    for (let o = 0; o < octaves; o++) {
      const cells = 4 << o;
      const lattice = new Float32Array(cells * cells).map(() => r());
      const step = size / cells;
      for (let y = 0; y < size; y++) {
        const gy = y / step;
        const iy = Math.floor(gy);
        const fy = gy - iy;
        const sy = fy * fy * (3 - 2 * fy);
        const y0 = (iy % cells) * cells;
        const y1 = ((iy + 1) % cells) * cells;
        for (let x = 0; x < size; x++) {
          const gx = x / step;
          const ix = Math.floor(gx);
          const fx = gx - ix;
          const sx = fx * fx * (3 - 2 * fx);
          const x0 = ix % cells;
          const x1 = (ix + 1) % cells;
          const a = lattice[y0 + x0] + (lattice[y0 + x1] - lattice[y0 + x0]) * sx;
          const b = lattice[y1 + x0] + (lattice[y1 + x1] - lattice[y1 + x0]) * sx;
          this.data[y * size + x] += (a + (b - a) * sy) * amp;
        }
      }
      total += amp;
      amp *= 0.5;
    }
    for (let i = 0; i < this.data.length; i++) this.data[i] /= total;
  }
  /** Sample at (x, y) in field pixels; wraps. */
  at(x: number, y: number): number {
    const s = this.size;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const x0 = ((ix % s) + s) % s;
    const y0 = ((iy % s) + s) % s;
    const x1 = (x0 + 1) % s;
    const y1 = (y0 + 1) % s;
    const d = this.data;
    const a = d[y0 * s + x0] + (d[y0 * s + x1] - d[y0 * s + x0]) * fx;
    const b = d[y1 * s + x0] + (d[y1 * s + x1] - d[y1 * s + x0]) * fx;
    return a + (b - a) * fy;
  }
}

let shared: NoiseField | undefined;
export const noise = () => (shared ??= new NoiseField(256, 1234, 6));

export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: false })!];
}

export function texture(
  source: HTMLCanvasElement,
  opts: { srgb?: boolean; repeat?: [number, number]; aniso?: number; flipY?: boolean } = {}
): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(source);
  t.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  if (opts.repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...opts.repeat);
  }
  t.anisotropy = opts.aniso ?? 8;
  if (opts.flipY !== undefined) t.flipY = opts.flipY;
  t.needsUpdate = true;
  return t;
}

/** Tangent-space normal map from a tileable height field. */
export function normalFromHeight(height: Float32Array, w: number, h: number, strength: number): HTMLCanvasElement {
  const [c, ctx] = canvas(w, h);
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const l = height[y * w + ((x - 1 + w) % w)];
      const r = height[y * w + ((x + 1) % w)];
      const u = height[((y - 1 + h) % h) * w + x];
      const d = height[((y + 1) % h) * w + x];
      const nx = (l - r) * strength;
      const ny = (d - u) * strength;
      const len = Math.hypot(nx, ny, 1);
      const i = (y * w + x) * 4;
      img.data[i] = ((nx / len) * 0.5 + 0.5) * 255;
      img.data[i + 1] = ((ny / len) * 0.5 + 0.5) * 255;
      img.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Frame-rate independent exponential approach. */
export const damp = (a: number, b: number, rate: number, dt: number) => lerp(a, b, 1 - Math.exp(-rate * dt));
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function formatMoney(m: { centAmount: number; currencyCode: string; fractionDigits: number } | undefined, locale: string): string {
  if (!m) return '—';
  return new Intl.NumberFormat(locale, { style: 'currency', currency: m.currencyCode }).format(m.centAmount / 10 ** m.fractionDigits);
}
