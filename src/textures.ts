// Procedural textures drawn on canvases: cobblestones, wood, plaster facades, burlap, wicker, snow,
// chalkboards. No image files are loaded for the scene.
import * as THREE from 'three';
import type { StoreId } from './store-products.ts';
import { canvas, normalFromHeight, noise, rng, smoothstep, texture } from './util.ts';

export interface PbrMaps {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}

/** Wet cobblestones laid in rows. One tile covers `meters` × `meters`. */
export function cobblestones(size = 1024, seed = 11): PbrMaps {
  const n = noise();
  const r = rng(seed);
  const rows = 8;
  const rowH = size / rows;
  type Stone = { x0: number; w: number; tint: [number, number, number]; lift: number; dy: number };
  const rowData: { offset: number; stones: Stone[] }[] = [];
  for (let i = 0; i < rows; i++) {
    const widths: number[] = [];
    let total = 0;
    while (total < size) {
      const w = rowH * (0.85 + r() * 0.8);
      widths.push(w);
      total += w;
    }
    const k = size / total;
    let x = 0;
    const stones = widths.map((w0) => {
      const w = w0 * k;
      const g = 0.34 + r() * 0.16;
      const warm = r() * 0.05;
      const s: Stone = { x0: x, w, tint: [g + warm, g + warm * 0.6, g - 0.01 + r() * 0.02], lift: 0.75 + r() * 0.25, dy: (r() - 0.5) * rowH * 0.06 };
      x += w;
      return s;
    });
    rowData.push({ offset: r() * size, stones });
  }

  const height = new Float32Array(size * size);
  const [cAlb, ctxA] = canvas(size, size);
  const [cRough, ctxR] = canvas(size, size);
  const alb = ctxA.createImageData(size, size);
  const rough = ctxR.createImageData(size, size);
  const gap = rowH * 0.04;
  const rad = rowH * 0.28;
  const bevel = rowH * 0.3;
  const sc = 256 / size;
  for (let y = 0; y < size; y++) {
    const ri = Math.floor(y / rowH);
    const row = rowData[ri];
    const ly = y - ri * rowH;
    for (let x = 0; x < size; x++) {
      const u = (((x - row.offset) % size) + size) % size;
      let s = row.stones[row.stones.length - 1];
      for (const st of row.stones) if (u < st.x0 + st.w) { s = st; break; }
      // Warp the rounded rectangle so stones look hand-cut.
      const wx = (n.at(x * sc * 3, y * sc * 3) - 0.5) * rowH * 0.22;
      const wy = (n.at(x * sc * 3 + 97, y * sc * 3 + 31) - 0.5) * rowH * 0.22;
      const px = u - s.x0 - s.w / 2 + wx;
      const py = ly - rowH / 2 - s.dy + wy;
      const hx = s.w / 2 - gap;
      const hy = rowH / 2 - gap;
      const qx = Math.abs(px) - (hx - rad);
      const qy = Math.abs(py) - (hy - rad);
      const sdf = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rad;
      const fine = n.at(x * sc * 14, y * sc * 14);
      const mid = n.at(x * sc * 5 + 50, y * sc * 5 + 20);
      const wet = smoothstep(0.42, 0.62, n.at(x * sc * 1.2 + 140, y * sc * 1.2 + 70)); // puddle-ish patches
      const inside = smoothstep(0, bevel, -sdf);
      const h = inside * s.lift * (0.9 + 0.1 * mid) + fine * 0.05;
      height[y * size + x] = h;
      const i = (y * size + x) * 4;
      const shade = 0.72 + 0.5 * mid + 0.25 * (fine - 0.5);
      const grout = [0.16, 0.145, 0.13];
      const dark = 1 - wet * 0.25;
      for (let c = 0; c < 3; c++) {
        const stone = s.tint[c] * shade * (0.82 + 0.18 * inside);
        const v = (grout[c] + (stone - grout[c]) * Math.min(1, inside * 1.6)) * dark;
        alb.data[i + c] = Math.min(255, Math.pow(v, 1 / 1.0) * 255);
      }
      alb.data[i + 3] = 255;
      // Stones semi-glossy (wet, worn), grout rough; puddle patches nearly mirror-like.
      const rv = inside > 0.5 ? 0.42 + 0.3 * mid - 0.22 * wet : 0.85 - 0.4 * wet;
      rough.data[i] = rough.data[i + 1] = rough.data[i + 2] = Math.max(0.08, rv) * 255;
      rough.data[i + 3] = 255;
    }
  }
  ctxA.putImageData(alb, 0, 0);
  ctxR.putImageData(rough, 0, 0);
  const nrm = normalFromHeight(height, size, size, 9);
  return {
    map: texture(cAlb, { repeat: [1, 1], aniso: 16 }),
    normalMap: texture(nrm, { srgb: false, repeat: [1, 1], aniso: 16 }),
    roughnessMap: texture(cRough, { srgb: false, repeat: [1, 1], aniso: 16 }),
  };
}

/** Vertical wooden planks (stall walls, counters). */
export function planks(opts: { size?: number; boards?: number; base: [number, number, number]; seed?: number; weathered?: number }): PbrMaps {
  const size = opts.size ?? 512;
  const boards = opts.boards ?? 6;
  const n = noise();
  const r = rng(opts.seed ?? 3);
  const bw = size / boards;
  const tints = Array.from({ length: boards }, () => 0.8 + r() * 0.35);
  const offs = Array.from({ length: boards }, () => r() * 256);
  const height = new Float32Array(size * size);
  const [cA, ctxA] = canvas(size, size);
  const [cR, ctxR] = canvas(size, size);
  const a = ctxA.createImageData(size, size);
  const ro = ctxR.createImageData(size, size);
  const weathered = opts.weathered ?? 0.3;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const b = Math.floor(x / bw);
      const lx = x - b * bw;
      const edge = Math.min(lx, bw - lx);
      const seam = smoothstep(0, 3, edge);
      const gx = (x / size) * 256;
      const gy = (y / size) * 256;
      const warp = n.at(gx * 0.6 + offs[b], gy * 0.08) * 18;
      const grain = Math.sin((lx + warp) * 0.55 + n.at(gx * 2 + offs[b], gy * 0.25) * 6) * 0.5 + 0.5;
      const knot = n.at(gx * 3 + offs[b], gy * 3);
      const wear = n.at(gx * 1.5 + 30, gy * 1.5 + 70);
      const t = tints[b] * (0.82 + 0.18 * grain) * (0.9 + 0.2 * knot) * (1 - weathered * 0.3 * wear);
      const i = (y * size + x) * 4;
      for (let c = 0; c < 3; c++) a.data[i + c] = Math.min(255, opts.base[c] * t * seam * 255 + (1 - seam) * 12);
      a.data[i + 3] = 255;
      const rv = 0.55 + 0.25 * grain + 0.15 * wear;
      ro.data[i] = ro.data[i + 1] = ro.data[i + 2] = Math.min(1, rv) * 255;
      ro.data[i + 3] = 255;
      height[y * size + x] = seam * (0.6 + 0.08 * grain);
    }
  }
  ctxA.putImageData(a, 0, 0);
  ctxR.putImageData(ro, 0, 0);
  return {
    map: texture(cA),
    normalMap: texture(normalFromHeight(height, size, size, 3), { srgb: false }),
    roughnessMap: texture(cR, { srgb: false }),
  };
}

/** Tiled noise-based surface (plaster, snow, burlap, fabric): albedo + normal + roughness. */
export function surface(opts: {
  size?: number;
  color: [number, number, number];
  variation?: number;
  scale?: number;
  roughness: [number, number];
  bump?: number;
  weave?: number;
  sparkle?: number;
  seed?: number;
}): PbrMaps {
  const size = opts.size ?? 256;
  const n = noise();
  const sc = 256 / size;
  const scale = opts.scale ?? 4;
  const off = (opts.seed ?? 0) * 37;
  const h = new Float32Array(size * size);
  const [cA, ctxA] = canvas(size, size);
  const [cR, ctxR] = canvas(size, size);
  const a = ctxA.createImageData(size, size);
  const ro = ctxR.createImageData(size, size);
  const r = rng(opts.seed ?? 5);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v1 = n.at(x * sc * scale + off, y * sc * scale + off);
      const v2 = n.at(x * sc * scale * 4 + 11 + off, y * sc * scale * 4 + 7);
      let v = v1 * 0.6 + v2 * 0.4;
      if (opts.weave) {
        const p = 2 * Math.PI * opts.weave;
        const wx = Math.sin((x / size) * p * 2);
        const wy = Math.sin((y / size) * p * 2);
        const over = ((Math.floor((x / size) * opts.weave * 2) + Math.floor((y / size) * opts.weave * 2)) & 1) === 0;
        v = v * 0.5 + 0.5 * (over ? Math.abs(wx) : Math.abs(wy));
      }
      h[y * size + x] = v;
      const i = (y * size + x) * 4;
      const k = 1 + (v - 0.5) * (opts.variation ?? 0.3) * 2;
      for (let c = 0; c < 3; c++) a.data[i + c] = Math.min(255, opts.color[c] * k * 255);
      a.data[i + 3] = 255;
      let rv = opts.roughness[0] + (opts.roughness[1] - opts.roughness[0]) * v2;
      if (opts.sparkle && r() < opts.sparkle) rv = 0.05;
      ro.data[i] = ro.data[i + 1] = ro.data[i + 2] = rv * 255;
      ro.data[i + 3] = 255;
    }
  }
  ctxA.putImageData(a, 0, 0);
  ctxR.putImageData(ro, 0, 0);
  return {
    map: texture(cA),
    normalMap: texture(normalFromHeight(h, size, size, opts.bump ?? 2), { srgb: false }),
    roughnessMap: texture(cR, { srgb: false }),
  };
}

export function pbr(maps: PbrMaps, repeat: [number, number], extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ ...extra });
  for (const key of ['map', 'normalMap', 'roughnessMap'] as const) {
    const t = maps[key].clone();
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
    t.needsUpdate = true;
    m[key] = t;
  }
  return m;
}

// ---- facades ------------------------------------------------------------------------------------

export interface FacadeSpec {
  widthM: number;
  heightM: number;
  floors: number;
  bays: number;
  plaster: string;
  trim: string;
  shutters?: string;
  /** Ground-floor shop sign. `brand`: a commercetools customer's store, in a lit sans-serif sign. */
  shop?: { color: string; name: string; lit: boolean; brand?: boolean; open?: StoreId };
  seed: number;
}

/** Albedo + emissive (lit windows) for a building front. 40 px per metre. */
export function facade(spec: FacadeSpec): { map: THREE.Texture; emissiveMap: THREE.Texture; roughnessMap: THREE.Texture } {
  const ppm = 40;
  const W = Math.round(spec.widthM * ppm);
  const H = Math.round(spec.heightM * ppm);
  const [cA, a] = canvas(W, H);
  const [cE, e] = canvas(W, H);
  const [cR, rr] = canvas(W, H);
  const r = rng(spec.seed);
  const n = noise();

  // Plaster with grime, slightly darker towards the ground.
  a.fillStyle = spec.plaster;
  a.fillRect(0, 0, W, H);
  const img = a.getImageData(0, 0, W, H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const v = n.at(x * 0.9 + spec.seed * 13, y * 0.9) * 0.6 + n.at(x * 4, y * 4) * 0.4;
      const streak = n.at(x * 3 + 7, y * 0.15) * 0.25;
      const k = 0.78 + v * 0.35 - streak * 0.35 - (y / H) * 0.08;
      const i = (y * W + x) * 4;
      img.data[i] *= k;
      img.data[i + 1] *= k;
      img.data[i + 2] *= k;
    }
  a.putImageData(img, 0, 0);
  e.fillStyle = '#000';
  e.fillRect(0, 0, W, H);
  rr.fillStyle = '#e0e0e0';
  rr.fillRect(0, 0, W, H);

  const groundH = 4.2 * ppm;
  const floorH = (H - groundH - 0.8 * ppm) / Math.max(1, spec.floors);
  const bayW = W / spec.bays;
  // Cornice and floor bands.
  a.fillStyle = spec.trim;
  a.fillRect(0, 0, W, 0.35 * ppm);
  a.fillRect(0, H - groundH - 0.25 * ppm, W, 0.25 * ppm);
  for (let f = 0; f < spec.floors; f++) {
    const y0 = 0.8 * ppm + f * floorH;
    for (let b = 0; b < spec.bays; b++) {
      const cx = b * bayW + bayW / 2;
      const ww = Math.min(bayW * 0.46, 1.2 * ppm);
      const wh = floorH * 0.56;
      const wx = cx - ww / 2;
      const wy = y0 + floorH * 0.2;
      // Frame and sill.
      a.fillStyle = spec.trim;
      a.fillRect(wx - 5, wy - 5, ww + 10, wh + 10);
      a.fillRect(wx - 9, wy + wh + 3, ww + 18, 6);
      const lit = r() < 0.42;
      const warm = ['#ffcf8a', '#ffd9a0', '#ffc070', '#fff0d0'][Math.floor(r() * 4)];
      if (lit) {
        const g = a.createLinearGradient(0, wy, 0, wy + wh);
        g.addColorStop(0, '#6a4a2a');
        g.addColorStop(1, '#3a2614');
        a.fillStyle = g;
        a.fillRect(wx, wy, ww, wh);
        const ge = e.createRadialGradient(cx, wy + wh * 0.55, 2, cx, wy + wh * 0.55, ww);
        ge.addColorStop(0, warm);
        ge.addColorStop(1, '#5a3510');
        e.fillStyle = ge;
        e.fillRect(wx, wy, ww, wh);
        // Curtains and a silhouette now and then.
        e.fillStyle = 'rgba(40,20,5,0.75)';
        e.fillRect(wx, wy, ww * 0.18, wh);
        e.fillRect(wx + ww * 0.82, wy, ww * 0.18, wh);
        if (r() < 0.3) {
          e.beginPath();
          e.ellipse(cx + (r() - 0.5) * ww * 0.3, wy + wh * 0.55, ww * 0.12, wh * 0.3, 0, 0, Math.PI * 2);
          e.fill();
        }
      } else {
        const g = a.createLinearGradient(wx, wy, wx + ww, wy + wh);
        g.addColorStop(0, '#1d2533');
        g.addColorStop(1, '#0c1018');
        a.fillStyle = g;
        a.fillRect(wx, wy, ww, wh);
        rr.fillStyle = '#202020';
        rr.fillRect(wx, wy, ww, wh);
      }
      // Muntins.
      a.fillStyle = spec.trim;
      e.fillStyle = '#000';
      for (const ctx of [a, e]) {
        ctx.fillStyle = ctx === a ? spec.trim : '#000';
        ctx.fillRect(cx - 2, wy, 4, wh);
        ctx.fillRect(wx, wy + wh * 0.4, ww, 4);
      }
      if (spec.shutters && r() < 0.75) {
        a.fillStyle = spec.shutters;
        for (const sx of [wx - ww * 0.5 - 6, wx + ww + 6]) {
          a.fillRect(sx, wy - 3, ww * 0.5, wh + 6);
          a.fillStyle = 'rgba(0,0,0,0.25)';
          for (let k = 0; k < wh; k += 7) a.fillRect(sx + 2, wy + k, ww * 0.5 - 4, 2);
          a.fillStyle = spec.shutters;
        }
      }
    }
  }

  // Ground floor: arcade of shop windows and doors.
  const gy = H - groundH;
  a.fillStyle = 'rgba(0,0,0,0.18)';
  a.fillRect(0, gy, W, groundH);
  for (let b = 0; b < spec.bays; b++) {
    const cx = b * bayW + bayW / 2;
    const ww = bayW * 0.72;
    const wh = groundH * 0.72;
    const wx = cx - ww / 2;
    const wy = H - wh;
    a.fillStyle = spec.trim;
    a.beginPath();
    a.roundRect(wx - 6, wy - 6, ww + 12, wh + 6, [ww / 2, ww / 2, 0, 0]);
    a.fill();
    const lit = spec.shop?.lit ? r() < 0.85 : r() < 0.35;
    a.fillStyle = lit ? '#5a3a1e' : '#141a24';
    a.beginPath();
    a.roundRect(wx, wy, ww, wh, [ww / 2 - 4, ww / 2 - 4, 0, 0]);
    a.fill();
    if (lit) {
      const ge = e.createLinearGradient(0, wy, 0, H);
      ge.addColorStop(0, '#ffb25a');
      ge.addColorStop(1, '#ffe2b0');
      e.fillStyle = ge;
      e.beginPath();
      e.roundRect(wx, wy, ww, wh, [ww / 2 - 4, ww / 2 - 4, 0, 0]);
      e.fill();
      // Shelves / goods silhouettes inside.
      e.fillStyle = 'rgba(60,30,10,0.7)';
      for (let k = 1; k < 4; k++) e.fillRect(wx + 4, wy + (wh * k) / 4, ww - 8, 4);
      for (let k = 0; k < 9; k++) e.fillRect(wx + 6 + r() * (ww - 20), wy + wh * (0.3 + 0.25 * Math.floor(r() * 3)) - 14, 8, 14);
    } else {
      rr.fillStyle = '#1a1a1a';
      rr.fillRect(wx, wy, ww, wh);
    }
    a.fillStyle = spec.trim;
    a.fillRect(cx - 2, wy, 4, wh);
  }
  if (spec.shop?.brand) {
    // Backlit letters on a painted fascia: the name only, in one shared typeface (not the brand's logo).
    const bx = W * 0.1;
    const bw = W * 0.8;
    const by = gy - 0.98 * ppm;
    const bh = 0.86 * ppm;
    a.fillStyle = spec.shop.color;
    a.fillRect(bx, by, bw, bh);
    a.strokeStyle = 'rgba(243,230,200,0.55)';
    a.lineWidth = 2;
    a.strokeRect(bx + 5, by + 5, bw - 10, bh - 10);
    const px = fitFont(a, spec.shop.name, `Archivo, 'Helvetica Neue', Arial, sans-serif`, 600, Math.round(0.5 * ppm), bw - 0.8 * ppm);
    for (const ctx of [a, e]) {
      ctx.font = `600 ${px}px Archivo, 'Helvetica Neue', Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = ctx === a ? '#f7f1e3' : 'rgba(255,236,200,0.85)';
      ctx.fillText(spec.shop.name, W / 2, by + bh / 2 + 1);
    }
  } else if (spec.shop) {
    a.fillStyle = spec.shop.color;
    a.fillRect(W * 0.12, gy - 0.9 * ppm, W * 0.76, 0.75 * ppm);
    a.fillStyle = '#f3e6c8';
    a.font = `600 ${Math.round(0.42 * ppm)}px Georgia, 'Times New Roman', serif`;
    a.textAlign = 'center';
    a.textBaseline = 'middle';
    a.fillText(spec.shop.name, W / 2, gy - 0.52 * ppm);
    if (spec.shop.lit) {
      e.fillStyle = 'rgba(255,220,160,0.35)';
      e.font = a.font;
      e.textAlign = 'center';
      e.textBaseline = 'middle';
      e.fillText(spec.shop.name, W / 2, gy - 0.52 * ppm);
    }
  }
  return { map: texture(cA), emissiveMap: texture(cE), roughnessMap: texture(cR, { srgb: false }) };
}

// ---- signs and labels --------------------------------------------------------------------------

export function chalkboard(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, frame = true) {
  const [c, ctx] = canvas(w, h);
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#1f2a24');
  g.addColorStop(1, '#151c19');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // Smudges of old chalk.
  const r = rng(w * 7 + h);
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = `rgba(255,255,255,${0.015 + r() * 0.03})`;
    ctx.beginPath();
    ctx.ellipse(r() * w, r() * h, 10 + r() * w * 0.15, 4 + r() * h * 0.1, r() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  if (frame) {
    const fw = Math.max(6, Math.round(Math.min(w, h) * 0.06));
    ctx.strokeStyle = '#6b4a2b';
    ctx.lineWidth = fw;
    ctx.strokeRect(fw / 2, fw / 2, w - fw, h - fw);
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(fw, fw, w - fw * 2, h - fw * 2);
  }
  ctx.save();
  draw(ctx, w, h);
  ctx.restore();
  return c;
}

export const CHALK_FONT = `'Chalkboard SE', 'Chalkduster', 'Marker Felt', 'Comic Sans MS', 'Segoe Print', cursive`;
export const SERIF_FONT = `'Iowan Old Style', 'Palatino', 'Georgia', serif`;

/** Chalk-like text: slightly rough edges from layered low-alpha strokes. */
export function chalkText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, px: number, color = '#f4f1e6', weight = 400) {
  ctx.font = `${weight} ${px}px ${CHALK_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.9;
  ctx.fillText(text, x, y);
  ctx.globalAlpha = 0.25;
  ctx.fillText(text, x + 1, y + 1);
  ctx.globalAlpha = 1;
}

/** Fit text into a width by shrinking the font size. */
export function fitFont(ctx: CanvasRenderingContext2D, text: string, family: string, weight: number, start: number, maxW: number): number {
  let px = start;
  for (; px > 8; px -= 1) {
    ctx.font = `${weight} ${px}px ${family}`;
    if (ctx.measureText(text).width <= maxW) break;
  }
  return px;
}

export function stripes(colors: string[], count = 8, w = 256, h = 64) {
  const [c, ctx] = canvas(w, h);
  const sw = w / count;
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colors[i % colors.length];
    ctx.fillRect(i * sw, 0, sw, h);
  }
  const img = ctx.getImageData(0, 0, w, h);
  const n = noise();
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = 0.86 + n.at(x * 3, y * 3) * 0.2 + ((x + y) % 3 === 0 ? -0.04 : 0);
      const i = (y * w + x) * 4;
      img.data[i] *= k;
      img.data[i + 1] *= k;
      img.data[i + 2] *= k;
    }
  ctx.putImageData(img, 0, 0);
  return texture(c);
}

export function sackPrint(text: string, color: string) {
  const [c, ctx] = canvas(512, 256);
  const n = noise();
  ctx.fillStyle = '#a5875c';
  ctx.fillRect(0, 0, 512, 256);
  const img = ctx.getImageData(0, 0, 512, 256);
  for (let y = 0; y < 256; y++)
    for (let x = 0; x < 512; x++) {
      const weave = ((x >> 1) + (y >> 1)) & 1 ? 0.92 : 1.05;
      const k = weave * (0.8 + n.at(x * 2, y * 2) * 0.35);
      const i = (y * 512 + x) * 4;
      img.data[i] *= k;
      img.data[i + 1] *= k;
      img.data[i + 2] *= k;
    }
  ctx.putImageData(img, 0, 0);
  ctx.globalAlpha = 0.75;
  ctx.fillStyle = color;
  ctx.font = `700 46px 'Courier New', monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 120);
  ctx.font = `700 22px 'Courier New', monospace`;
  ctx.fillText('★ PRODUCE OF ' + text + ' ★', 256, 168);
  ctx.globalAlpha = 1;
  return texture(c);
}
