// Coffee bags: one deformed-box geometry shared by every bag; the front of each carries a label drawn
// from the product's commercetools data (name, roast, grind, pack size). Price tags are separate cards.
import * as THREE from 'three';
import type { CatalogProduct, Market, Money } from '../shared/types.ts';
import { CHALK_FONT, SERIF_FONT, chalkboard, fitFont } from './textures.ts';
import { canvas, formatMoney, hashString, noise, rng, texture } from './util.ts';

export interface BagStyle {
  paper: [number, number, number];
  label: string;
  ink: string;
  accent: string;
  matte: number;
}

export const BAG_STYLES: BagStyle[] = [
  { paper: [0.62, 0.45, 0.29], label: '#f3ead6', ink: '#2c1d12', accent: '#b5522b', matte: 0.85 }, // kraft
  { paper: [0.07, 0.07, 0.075], label: '#e9dcc0', ink: '#1a1410', accent: '#c59a45', matte: 0.6 }, // black + gold
  { paper: [0.36, 0.08, 0.07], label: '#f2e6d3', ink: '#2b0e0a', accent: '#8a1d16', matte: 0.7 }, // oxblood
  { paper: [0.22, 0.33, 0.27], label: '#f1eadb', ink: '#1c2a22', accent: '#3f6b55', matte: 0.75 }, // sage
  { paper: [0.18, 0.24, 0.38], label: '#efe8da', ink: '#141c2c', accent: '#35507f', matte: 0.75 }, // indigo
];

/** 12 oz bag, slightly larger than life so it reads from a third-person camera. */
export const BAG_SIZE = { w: 0.2, h: 0.31, d: 0.11 };

let geometry: THREE.BufferGeometry | undefined;

export function bagGeometry(): THREE.BufferGeometry {
  if (geometry) return geometry;
  const { w, h, d } = BAG_SIZE;
  const g = new THREE.BoxGeometry(1, 1, 1, 8, 14, 4);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const ty = y + 0.5; // 0 bottom → 1 top
    // Pillowed front/back, flat gusset at the bottom, sealed (flat, slightly flared) top.
    const top = THREE.MathUtils.smoothstep(ty, 0.68, 0.9);
    const pillow = 1 + 0.18 * (1 - (2 * x) ** 2) * Math.sin(Math.PI * Math.min(1, ty * 1.1));
    const depth = THREE.MathUtils.lerp(pillow, 0.1, top);
    const flare = 1 + 0.06 * top;
    let yy = y;
    // Crimped top edge.
    if (ty > 0.97) yy += 0.012 * Math.sin(x * 60);
    // Slight sag of the shoulders where the bag narrows.
    yy -= 0.025 * top * (2 * x) ** 2;
    p.setXYZ(i, x * w * flare, (yy + 0.5) * h, z * d * depth);
  }
  g.computeVertexNormals();
  // Two draw groups instead of six: every side (material 0), then the front (material 1).
  const index = g.index!.array;
  const front = g.groups[4];
  const rest: number[] = [];
  const face: number[] = [];
  g.groups.forEach((gr, i) => {
    const dst = i === 4 ? face : rest;
    for (let k = gr.start; k < gr.start + gr.count; k++) dst.push(index[k]);
  });
  g.setIndex([...rest, ...face]);
  g.clearGroups();
  g.addGroup(0, rest.length, 0);
  g.addGroup(rest.length, front.count, 1);
  geometry = g;
  return g;
}

const ROAST_LEVEL: Record<string, number> = { light: 1, 'medium-light': 2, medium: 3, 'medium-dark': 4, dark: 5 };

export function paperBase(ctx: CanvasRenderingContext2D, W: number, H: number, style: BagStyle, seed: number) {
  const img = ctx.createImageData(W, H);
  const n = noise();
  const off = seed % 200;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const fib = n.at(x * 2.4 + off, y * 0.6) * 0.6 + n.at(x * 7, y * 7 + off) * 0.4;
      const crease = Math.exp(-(((x / W - 0.5) * 7) ** 2)) * 0.06; // fold down the middle
      const edge = Math.min(x, W - x) / W < 0.04 ? -0.12 : 0;
      const k = 0.84 + fib * 0.3 + crease + edge;
      const i = (y * W + x) * 4;
      img.data[i] = Math.min(255, style.paper[0] * k * 255);
      img.data[i + 1] = Math.min(255, style.paper[1] * k * 255);
      img.data[i + 2] = Math.min(255, style.paper[2] * k * 255);
      img.data[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  // Sealed top band with a tin tie.
  const topY = H * 0.13;
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(0, 0, W, topY);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  for (let x = 0; x < W; x += 6) ctx.fillRect(x, 0, 2, topY * 0.7);
  ctx.fillStyle = style.paper[0] < 0.2 ? '#b08a3e' : '#2a2420';
  ctx.fillRect(W * 0.06, topY * 0.78, W * 0.88, 6);
}

/** Front of a bag: paper, label with the product name, roast scale, grind and pack size. */
export function drawBagFront(product: CatalogProduct, sizeLabel: string, style: BagStyle, market: Market): HTMLCanvasElement {
  const W = 320;
  const H = 496;
  const [c, ctx] = canvas(W, H);
  paperBase(ctx, W, H, style, hashString(product.id));
  const lx = W * 0.12;
  const lw = W * 0.76;
  const ly = H * 0.3;
  const lh = H * 0.5;
  ctx.fillStyle = style.label;
  ctx.shadowColor = 'rgba(0,0,0,0.25)';
  ctx.shadowBlur = 6;
  ctx.beginPath();
  ctx.roundRect(lx, ly, lw, lh, 10);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = style.accent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(lx + 7, ly + 7, lw - 14, lh - 14, 7);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = style.accent;
  ctx.font = `700 15px ${SERIF_FONT}`;
  ctx.fillText('C O F F E E   M A R K E T', W / 2, ly + 30);
  // Name, on up to two lines.
  ctx.fillStyle = style.ink;
  const words = product.name.split(' ');
  const lines: string[] = [];
  if (words.length > 1 && product.name.length > 13) {
    const mid = Math.ceil(words.length / 2);
    lines.push(words.slice(0, mid).join(' '), words.slice(mid).join(' '));
  } else lines.push(product.name);
  const px = Math.min(...lines.map((l) => fitFont(ctx, l, SERIF_FONT, 700, 44, lw - 34)));
  ctx.font = `700 ${px}px ${SERIF_FONT}`;
  lines.forEach((l, i) => ctx.fillText(l, W / 2, ly + 88 + (i - (lines.length - 1) / 2) * px * 1.05));

  // Roast scale.
  const level = ROAST_LEVEL[(product.roast ?? '').toLowerCase()] ?? 3;
  const dotsY = ly + lh * 0.66;
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    ctx.arc(W / 2 + (i - 2) * 22, dotsY, 7, 0, Math.PI * 2);
    ctx.fillStyle = i < level ? style.accent : 'rgba(0,0,0,0.12)';
    ctx.fill();
  }
  ctx.fillStyle = style.ink;
  ctx.font = `600 15px ${SERIF_FONT}`;
  const roastWord = market.locale === 'de-DE' ? 'RÖSTUNG' : 'ROAST';
  ctx.fillText(`${(product.roast ?? 'Medium').toUpperCase()} ${roastWord}`, W / 2, dotsY + 24);
  ctx.font = `500 14px ${SERIF_FONT}`;
  ctx.fillText(`${(product.grind ?? '').toUpperCase()} · ${sizeLabel}`, W / 2, ly + lh - 24);

  if (product.organic) {
    ctx.save();
    ctx.translate(W * 0.78, H * 0.88);
    ctx.rotate(-0.25);
    ctx.strokeStyle = '#2f6b3a';
    ctx.fillStyle = '#2f6b3a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.font = `700 11px ${SERIF_FONT}`;
    ctx.fillText(market.locale === 'de-DE' ? 'BIO' : 'ORGANIC', 0, 1);
    ctx.restore();
  }
  return c;
}

const sideMaterials = new Map<BagStyle, THREE.MeshStandardMaterial>();

export function bagMaterials(front: HTMLCanvasElement, style: BagStyle): THREE.Material[] {
  let sideMat = sideMaterials.get(style);
  if (!sideMat) {
    const [side, sctx] = canvas(64, 128);
    paperBase(sctx, 64, 128, style, 7);
    sideMat = new THREE.MeshStandardMaterial({ map: texture(side), roughness: style.matte });
    sideMaterials.set(style, sideMat);
  }
  const frontMat = new THREE.MeshStandardMaterial({ map: texture(front), roughness: style.matte, emissive: new THREE.Color(0xffb060), emissiveIntensity: 0 });
  // bagGeometry groups: 0 = sides/back/top/bottom, 1 = front.
  return [sideMat, frontMat];
}

export function priceText(price: Money | undefined, market: Market) {
  return formatMoney(price, market.locale);
}

/** Small framed chalkboard card with the commercetools price for the market. */
export function drawPriceTag(product: CatalogProduct, market: Market): HTMLCanvasElement {
  const v = product.variants[0];
  return chalkboard(320, 200, (ctx, w) => {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f4f1e6';
    const name = product.name;
    const px = fitFont(ctx, name, CHALK_FONT, 400, 30, w - 40);
    ctx.font = `400 ${px}px ${CHALK_FONT}`;
    ctx.globalAlpha = 0.85;
    ctx.fillText(name, w / 2, 48);
    ctx.globalAlpha = 1;
    const now = v.discounted ?? v.price;
    ctx.font = `700 64px ${CHALK_FONT}`;
    ctx.fillStyle = v.discounted ? '#ffd27a' : '#fbf8ee';
    ctx.fillText(priceText(now, market), w / 2, 112);
    if (v.discounted) {
      ctx.font = `400 26px ${CHALK_FONT}`;
      ctx.fillStyle = '#cfc8b8';
      const was = priceText(v.price, market);
      ctx.fillText(was, w / 2, 160);
      const tw = ctx.measureText(was).width;
      ctx.strokeStyle = '#e66';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(w / 2 - tw / 2 - 4, 162);
      ctx.lineTo(w / 2 + tw / 2 + 4, 156);
      ctx.stroke();
    } else {
      ctx.font = `400 24px ${CHALK_FONT}`;
      ctx.fillStyle = '#cfc8b8';
      const more = product.variants.length > 1 ? ` · ${product.variants[1].size} ${priceText(product.variants[1].discounted ?? product.variants[1].price, market)}` : '';
      ctx.fillText(`${v.size}${more}`, w / 2, 162);
    }
  });
}

/** A loose bag for decoration (shelves, basket); picks a style deterministically. */
export function styleFor(key: string): BagStyle {
  return BAG_STYLES[hashString(key) % BAG_STYLES.length];
}

export function randomTilt(seed: number) {
  const r = rng(seed);
  return { yaw: (r() - 0.5) * 0.22, roll: (r() - 0.5) * 0.05 };
}
