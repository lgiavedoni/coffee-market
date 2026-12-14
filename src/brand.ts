// The commercetools house brand: one stall (the Roastery) gets a branded sign, brand-coloured bulbs, and
// house-brand bags in three designs (plum, kraft with a cream label, yellow with a plum band), all drawn on
// canvases from the product data, with the logo drawn in. The logos are served from public/brand/.
import * as THREE from 'three';
import type { CatalogProduct, Market } from '../shared/types.ts';
import { paperBase, priceText, type BagStyle } from './bags.ts';
import { fitFont } from './textures.ts';
import { canvas } from './util.ts';

export const BRAND = {
  plum: '#191741',
  violet: '#6359FF',
  teal: '#0BBFBF',
  yellow: '#FFC806',
  lavender: '#C2C2FF',
  earth: '#F7F2EA',
  muted: '#4F4F99',
};

/** The category whose stall becomes the commercetools Roastery (the market's own blends). */
export const HOUSE_BRAND_CATEGORY_KEY = 'blends';

const FONT = `Archivo, 'Helvetica Neue', Arial, sans-serif`;
const LOGO_RATIO = 373 / 104;

let logos: { white: HTMLImageElement; color: HTMLImageElement } | undefined;

async function image(src: string) {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
}

/** Load both logo variants and the brand font before any canvas is drawn. */
export async function loadBrand() {
  const [white, color] = await Promise.all([image('/brand/ct-logo-white.svg'), image('/brand/ct-logo.svg')]);
  logos = { white, color };
  await Promise.all(['800 40px Archivo', '600 20px Archivo', '500 20px Archivo'].map((f) => document.fonts.load(f).catch(() => [])));
}

function drawLogo(ctx: CanvasRenderingContext2D, kind: 'white' | 'color', cx: number, cy: number, width: number) {
  const img = logos?.[kind];
  const h = width / LOGO_RATIO;
  if (img) ctx.drawImage(img, cx - width / 2, cy - h / 2, width, h);
  else {
    ctx.fillStyle = kind === 'white' ? '#ffffff' : BRAND.plum;
    ctx.font = `700 ${Math.round(h * 0.6)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('commercetools', cx, cy);
  }
}

/** Paper colours of the three designs (sides of the bag use these). */
export const HOUSE_STYLES: BagStyle[] = [
  { paper: [0.098, 0.09, 0.255], label: BRAND.plum, ink: '#ffffff', accent: BRAND.yellow, matte: 0.55 },
  { paper: [0.62, 0.45, 0.29], label: BRAND.earth, ink: BRAND.plum, accent: BRAND.violet, matte: 0.85 },
  { paper: [0.86, 0.66, 0.03], label: BRAND.plum, ink: BRAND.plum, accent: BRAND.plum, matte: 0.6 },
];

const ROAST_LEVEL: Record<string, number> = { light: 1, 'medium-light': 2, medium: 3, 'medium-dark': 4, dark: 5 };

function nameLines(ctx: CanvasRenderingContext2D, name: string, maxW: number, start: number) {
  const words = name.split(' ');
  const lines = words.length > 1 && name.length > 11 ? [words.slice(0, Math.ceil(words.length / 2)).join(' '), words.slice(Math.ceil(words.length / 2)).join(' ')] : [name];
  const px = Math.min(...lines.map((l) => fitFont(ctx, l, FONT, 800, start, maxW)));
  return { lines, px };
}

function roastDots(ctx: CanvasRenderingContext2D, roast: string | undefined, cx: number, y: number, on: string, off: string) {
  const level = ROAST_LEVEL[(roast ?? '').toLowerCase()] ?? 3;
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    ctx.arc(cx + (i - 2) * 24, y, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = i < level ? on : off;
    ctx.fill();
  }
}

/** Front of a house-brand bag in design `variant` (0 plum, 1 kraft, 2 yellow). Same 320×496 layout as bags.ts. */
export function drawHouseBagFront(product: CatalogProduct, size: string, variant: number, market: Market): HTMLCanvasElement {
  const W = 320;
  const H = 496;
  const [c, ctx] = canvas(W, H);
  const style = HOUSE_STYLES[variant % 3];
  paperBase(ctx, W, H, style, 11 + variant);
  const roastWord = market.locale === 'de-DE' ? 'RÖSTUNG' : 'ROAST';
  const meta = `${(product.roast ?? 'Medium').toUpperCase()} ${roastWord} · ${size.toUpperCase()}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (variant % 3 === 0) {
    // Plum: white logo, yellow rule, white name, yellow roast dots.
    drawLogo(ctx, 'white', W / 2, 160, 190);
    ctx.fillStyle = BRAND.yellow;
    ctx.fillRect(W / 2 - 34, 208, 68, 5);
    const { lines, px } = nameLines(ctx, product.name, W - 70, 46);
    ctx.font = `800 ${px}px ${FONT}`;
    ctx.fillStyle = '#ffffff';
    lines.forEach((l, i) => ctx.fillText(l, W / 2, 268 + (i - (lines.length - 1) / 2) * px * 1.08));
    roastDots(ctx, product.roast, W / 2, 340, BRAND.yellow, BRAND.muted);
    ctx.font = `600 15px ${FONT}`;
    ctx.fillStyle = BRAND.lavender;
    ctx.fillText(meta, W / 2, 380);
  } else if (variant % 3 === 1) {
    // Kraft with a cream label carrying the colour logo.
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.roundRect(36, 146, W - 72, 260, 14);
    ctx.fill();
    ctx.fillStyle = BRAND.earth;
    ctx.beginPath();
    ctx.roundRect(34, 142, W - 68, 260, 14);
    ctx.fill();
    drawLogo(ctx, 'color', W / 2, 186, 170);
    const { lines, px } = nameLines(ctx, product.name, W - 100, 40);
    ctx.font = `800 ${px}px ${FONT}`;
    ctx.fillStyle = BRAND.plum;
    lines.forEach((l, i) => ctx.fillText(l, W / 2, 262 + (i - (lines.length - 1) / 2) * px * 1.08));
    roastDots(ctx, product.roast, W / 2, 330, BRAND.violet, 'rgba(25,23,65,0.14)');
    ctx.font = `600 14px ${FONT}`;
    ctx.fillStyle = BRAND.muted;
    ctx.fillText(meta, W / 2, 368);
  } else {
    // Yellow with a plum band across, logo in the band.
    ctx.fillStyle = BRAND.plum;
    ctx.fillRect(0, 140, W, 72);
    drawLogo(ctx, 'white', W / 2, 176, 180);
    const { lines, px } = nameLines(ctx, product.name, W - 70, 44);
    ctx.font = `800 ${px}px ${FONT}`;
    ctx.fillStyle = BRAND.plum;
    lines.forEach((l, i) => ctx.fillText(l, W / 2, 282 + (i - (lines.length - 1) / 2) * px * 1.08));
    roastDots(ctx, product.roast, W / 2, 350, BRAND.plum, 'rgba(25,23,65,0.22)');
    ctx.font = `600 15px ${FONT}`;
    ctx.fillStyle = BRAND.plum;
    ctx.fillText(meta, W / 2, 390);
  }
  return c;
}

/** The Roastery's sign: logo | ROASTERY over the category line, on plum with a yellow border. */
export function roasterySign(subtitle: string, w = 1024, h = 220): HTMLCanvasElement {
  const [c, ctx] = canvas(w, h);
  ctx.fillStyle = BRAND.plum;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = BRAND.yellow;
  ctx.lineWidth = 10;
  ctx.strokeRect(9, 9, w - 18, h - 18);
  drawLogo(ctx, 'white', 268, h / 2 + 12, 320);
  ctx.fillStyle = BRAND.muted;
  ctx.fillRect(492, 62, 3, h - 104);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = BRAND.yellow;
  ctx.font = `800 66px ${FONT}`;
  ctx.letterSpacing = '16px';
  ctx.fillText('ROASTERY', 760, 116);
  ctx.letterSpacing = '0px';
  const px = fitFont(ctx, subtitle, FONT, 500, 28, 440);
  ctx.font = `500 ${px}px ${FONT}`;
  ctx.fillStyle = BRAND.lavender;
  ctx.fillText(subtitle, 760, 176);
  return c;
}

/** Price card for house-brand bags: plum with a yellow edge, price in yellow. */
export function drawHousePriceTag(product: CatalogProduct, market: Market): HTMLCanvasElement {
  const [c, ctx] = canvas(320, 200);
  const v = product.variants[0];
  ctx.fillStyle = BRAND.plum;
  ctx.fillRect(0, 0, 320, 200);
  ctx.strokeStyle = BRAND.yellow;
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 312, 192);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const px = fitFont(ctx, product.name, FONT, 600, 28, 270);
  ctx.font = `600 ${px}px ${FONT}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(product.name, 160, 48);
  ctx.font = `800 60px ${FONT}`;
  ctx.fillStyle = BRAND.yellow;
  ctx.fillText(priceText(v.discounted ?? v.price, market), 160, 110);
  ctx.font = `500 22px ${FONT}`;
  ctx.fillStyle = BRAND.lavender;
  if (v.discounted) {
    const was = priceText(v.price, market);
    ctx.fillText(was, 160, 160);
    const tw = ctx.measureText(was).width;
    ctx.strokeStyle = BRAND.lavender;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(160 - tw / 2 - 4, 160);
    ctx.lineTo(160 + tw / 2 + 4, 160);
    ctx.stroke();
  } else {
    const more = product.variants.length > 1 ? ` · ${product.variants[1].size} ${priceText(product.variants[1].discounted ?? product.variants[1].price, market)}` : '';
    ctx.fillText(`${v.size}${more}`, 160, 160);
  }
  return c;
}

/** Bulb colours along the Roastery's eave: mostly warm white, every third one a brand colour. */
export function brandBulbColor(i: number): [number, number, number] {
  if (i % 3 !== 2) return [1, 0.52, 0.2];
  return ([[0.39, 0.35, 1], [0.04, 0.75, 0.75], [1, 0.78, 0.02]] as [number, number, number][])[Math.floor(i / 3) % 3];
}

let patchTexture: THREE.CanvasTexture | undefined;

/** The logo as an embroidered chest patch (white wordmark, transparent around it), for the Roastery crew. */
export function logoPatchTexture(): THREE.CanvasTexture | undefined {
  if (patchTexture) return patchTexture;
  if (!logos) return undefined;
  const [c, ctx] = canvas(512, 146);
  drawLogo(ctx, 'white', 256, 73, 500);
  patchTexture = new THREE.CanvasTexture(c);
  patchTexture.colorSpace = THREE.SRGBColorSpace;
  patchTexture.anisotropy = 8;
  return patchTexture;
}
