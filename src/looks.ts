// Your look: the three avatars offered on the start screen (design "05b · You"), and the flat SVG
// figure used to preview any outfit in the interface (the same drawing as the design's Figure component).
import type { Outfit } from './character.ts';

export interface PlayerLook {
  id: string;
  name: string;
  outfit: Outfit;
}

export const PLAYER_LOOKS: PlayerLook[] = [
  {
    id: 'navy-parka',
    name: 'Navy parka',
    outfit: { skin: 0xe6b994, hair: 0x3a2617, jacket: 0x2f4f6f, coat: 'jacket', pants: 0x1f2633, boots: 0x5a3a22, scarf: 0xb5302a, hat: 'beanie', hatColor: 0xe9e2d2, basket: true },
  },
  {
    id: 'plum-puffer',
    name: 'Plum puffer',
    outfit: { skin: 0xc68a62, hair: 0x1a1512, jacket: 0x252566, coat: 'puffer', pants: 0x2a3442, boots: 0xf7f2ea, scarf: 0x0bbfbf, hat: 'beanie', hatColor: 0xf7f2ea, basket: true },
  },
  {
    id: 'earth-wool-coat',
    name: 'Earth wool coat',
    outfit: { skin: 0xf5d3bc, hair: 0x8a6a4a, longHair: true, jacket: 0xdedad4, coat: 'long', pants: 0x3d3d42, boots: 0x3a2618, scarf: 0x6359ff, hat: 'none', basket: true },
  },
];

const hex = (n: number | undefined, fallback: string) => (n === undefined ? fallback : `#${n.toString(16).padStart(6, '0')}`);

/** A 140×280 flat figure of an outfit, as SVG markup (all values are numbers from our own presets). */
export function figureSvg(o: Outfit, label: string): string {
  const skin = hex(o.skin, '#e0ac86');
  const hair = hex(o.hair, '#3d2a1c');
  const coat = hex(o.jacket, '#1f2f4a');
  const pants = hex(o.pants, '#1e2836');
  const boots = hex(o.boots, '#5a3a22');
  const hatColor = hex(o.hatColor, '#e9e2d2');
  const style = o.coat ?? (o.puffer ? 'puffer' : 'jacket');
  const legs = o.shorts ? skin : pants;
  const hands = o.gloves !== undefined ? hex(o.gloves, skin) : skin;
  const parts: string[] = ['<ellipse cx="70" cy="268" rx="36" ry="6" fill="#191741" opacity="0.16"/>'];
  if (o.longHair) parts.push(`<rect x="52" y="34" width="36" height="46" rx="14" fill="${hair}"/>`);
  parts.push(`<rect x="54" y="160" width="14" height="98" rx="6" fill="${legs}"/><rect x="72" y="160" width="14" height="98" rx="6" fill="${legs}"/>`);
  if (o.shorts) parts.push(`<rect x="52" y="156" width="36" height="44" rx="8" fill="${pants}"/>`);
  parts.push(`<rect x="49" y="246" width="21" height="14" rx="6" fill="${boots}"/><rect x="70" y="246" width="21" height="14" rx="6" fill="${boots}"/>`);
  if (style === 'hoodie') parts.push(`<path d="M50 76 Q70 58 90 76 L88 90 Q70 82 52 90 Z" fill="${coat}" opacity="0.85"/>`);
  if (style === 'long') parts.push(`<path d="M48 78 Q70 70 92 78 L103 216 Q70 224 37 216 Z" fill="${coat}"/><path d="M70 82 L70 214" stroke="#191741" stroke-opacity="0.25" stroke-width="2"/>`);
  else if (style === 'puffer')
    parts.push(`<path d="M44 78 Q70 68 96 78 L99 166 Q70 175 41 166 Z" fill="${coat}"/><path d="M43 102 Q70 108 97 102 M42 126 Q70 132 98 126 M42 150 Q70 156 98 150" stroke="#191741" stroke-opacity="0.2" stroke-width="2.5" fill="none"/>`);
  else parts.push(`<path d="M48 78 Q70 70 92 78 L96 168 Q70 175 44 168 Z" fill="${coat}"/><path d="M52 156 L88 156 L88 162 L52 162 Z" fill="#191741" opacity="0.15"/>`);
  if (o.apron !== undefined) parts.push(`<path d="M55 94 L85 94 L90 196 Q70 201 50 196 Z" fill="${hex(o.apron, '#3b2a1e')}"/>`);
  if (o.backpack !== undefined) parts.push(`<rect x="57" y="80" width="5" height="60" rx="2.5" fill="${hex(o.backpack, '#6359ff')}"/><rect x="78" y="80" width="5" height="60" rx="2.5" fill="${hex(o.backpack, '#6359ff')}"/>`);
  parts.push(`<rect x="33" y="82" width="15" height="74" rx="7.5" fill="${coat}" transform="rotate(8 40 84)"/><rect x="92" y="82" width="15" height="74" rx="7.5" fill="${coat}" transform="rotate(-8 100 84)"/>`);
  parts.push(`<circle cx="34" cy="158" r="7.5" fill="${hands}"/><circle cx="106" cy="158" r="7.5" fill="${hands}"/>`);
  if (o.basket) parts.push('<path d="M18 140 L50 140 L45 168 L23 168 Z" fill="#a57a48"/><path d="M20 148 L48 148 M21 156 L47 156" stroke="#7c5a32" stroke-width="2"/><path d="M22 140 Q34 118 46 140" stroke="#7c5a32" stroke-width="3" fill="none"/>');
  parts.push(`<rect x="64" y="62" width="12" height="14" rx="3" fill="${skin}"/>`);
  if (o.scarf !== undefined) {
    const scarf = hex(o.scarf, '#b5302a');
    parts.push(`<rect x="53" y="71" width="34" height="11" rx="5.5" fill="${scarf}"/><rect x="74" y="78" width="9" height="32" rx="3" fill="${scarf}"/>`);
  }
  parts.push(`<ellipse cx="70" cy="48" rx="16" ry="18" fill="${skin}"/><path d="M54 48 Q55 29 70 29 Q86 29 86 48 Q80 37 70 37 Q60 37 54 48 Z" fill="${hair}"/>`);
  parts.push('<circle cx="64" cy="51" r="1.9" fill="#191741"/><circle cx="76" cy="51" r="1.9" fill="#191741"/><path d="M66 59 Q70 61.5 74 59" stroke="#191741" stroke-opacity="0.55" stroke-width="1.3" fill="none"/>');
  if (o.hat === 'beanie' || o.hat === 'bobble')
    parts.push(`<path d="M53 45 Q54 23 70 23 Q86 23 87 45 Z" fill="${hatColor}"/><rect x="52" y="40" width="36" height="9" rx="4.5" fill="${hatColor}"/><rect x="52" y="40" width="36" height="9" rx="4.5" fill="#191741" opacity="0.14"/>`);
  if (o.hat === 'bobble') parts.push(`<circle cx="70" cy="20" r="7.5" fill="${hex(o.pompom, hatColor)}"/>`);
  if (o.hat === 'flatcap' || o.hat === 'cap') parts.push(`<path d="M53 42 Q56 28 70 28 Q84 28 88 39 L97 43 Q82 46 54 44 Z" fill="${hatColor}"/>`);
  const body = parts.join('');
  const g = o.kid ? `<g transform="translate(22.4 85) scale(0.68)">${body}</g>` : body;
  return `<svg viewBox="0 0 140 280" role="img" aria-label="${label.replace(/"/g, '')}">${g}</svg>`;
}
