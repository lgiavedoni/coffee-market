// A wooden market stall (chalet) for one category: counter with one slot per product (hero bag you can
// pick up, a stack behind it, a chalk price tag in front), shelves, a pitched snowy roof with a lit sign.
import * as THREE from 'three';
import { bake } from './merge.ts';
import { BAG_STYLES, bagGeometry, bagMaterials, drawBagFront, drawPriceTag, type BagStyle } from './bags.ts';
import { BRAND, HOUSE_STYLES, brandBulbColor, drawHouseBagFront, drawHousePriceTag, roasterySign } from './brand.ts';
import type { CatalogProduct, Market } from '../shared/types.ts';
import { CHALK_FONT, SERIF_FONT, chalkboard, chalkText, fitFont, pbr, planks, sackPrint, surface, stripes, type PbrMaps } from './textures.ts';
import { hashString, rng, texture } from './util.ts';

export interface Slot {
  product: CatalogProduct;
  hero: THREE.Mesh;
  /** Every bag of this product on the stall (highlighted together). */
  bags: THREE.Mesh[];
  tag: THREE.Mesh;
  frontMaterials: THREE.Material[];
  /** Label of the larger pack on the riser, if the product has one. */
  bigMaterials?: THREE.Material[];
  stall: Stall;
  /** House-brand design (0 plum, 1 kraft, 2 yellow) on the Roastery; undefined elsewhere. */
  house?: number;
  /** World position of the hero bag (for focus/prompt). */
  anchor: THREE.Vector3;
  style: BagStyle;
}

export interface Stall {
  group: THREE.Group;
  kind: 'shop' | 'checkout';
  categoryId?: string;
  title: string;
  /** The commercetools Roastery (house brand). */
  brand?: boolean;
  width: number;
  depth: number;
  slots: Slot[];
  sign: { mesh: THREE.Mesh; redraw: (title: string, subtitle: string) => void };
  vendorSpot: THREE.Object3D;
  /** In front of the counter, where a shopper stands. */
  browseSpot: THREE.Object3D;
  register?: THREE.Object3D;
  light: THREE.SpotLight;
}

let shared: {
  wall: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  top: THREE.MeshStandardMaterial;
  floor: THREE.MeshStandardMaterial;
  roof: THREE.MeshStandardMaterial;
  snow: THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial;
  glass: THREE.MeshPhysicalMaterial;
  beans: THREE.MeshStandardMaterial;
  ceramic: THREE.MeshStandardMaterial;
  bulb: THREE.MeshBasicMaterial;
  wallMaps: PbrMaps;
} | undefined;

export function stallMaterials() {
  if (shared) return shared;
  const wallMaps = planks({ base: [0.55, 0.36, 0.22], boards: 6, seed: 3, weathered: 0.4 });
  const trimMaps = planks({ base: [0.33, 0.2, 0.12], boards: 4, seed: 8 });
  const topMaps = planks({ base: [0.42, 0.26, 0.15], boards: 3, seed: 5, weathered: 0.1 });
  const roofMaps = planks({ base: [0.22, 0.16, 0.12], boards: 10, seed: 13, weathered: 0.6 });
  const snowMaps = surface({ color: [0.92, 0.94, 0.98], variation: 0.08, roughness: [0.6, 0.85], bump: 6, scale: 6, sparkle: 0.004, seed: 21 });
  const beansMaps = surface({ size: 128, color: [0.22, 0.12, 0.06], variation: 0.6, roughness: [0.25, 0.5], bump: 10, scale: 28, seed: 31 });
  shared = {
    wallMaps,
    wall: pbr(wallMaps, [1, 1]),
    trim: pbr(trimMaps, [1, 1]),
    top: pbr(topMaps, [2, 1], { roughness: 1 }),
    floor: pbr(trimMaps, [2, 2]),
    roof: pbr(roofMaps, [3, 1]),
    snow: pbr(snowMaps, [2, 2], { color: 0xffffff }),
    metal: new THREE.MeshStandardMaterial({ color: 0x2b2b2e, roughness: 0.45, metalness: 0.8 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, transmission: 0, transparent: true, opacity: 0.25, metalness: 0, clearcoat: 1 }),
    beans: pbr(beansMaps, [2, 2]),
    ceramic: new THREE.MeshStandardMaterial({ color: 0xf0ece4, roughness: 0.35 }),
    bulb: new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.52, 0.2).multiplyScalar(3.2) }),
  };
  return shared;
}

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

/** Sign board drawn in chalk: category name and a small subtitle. */
function signCanvas(title: string, subtitle: string, w = 1024, h = 220) {
  return chalkboard(w, h, (ctx) => {
    const px = fitFont(ctx, title, CHALK_FONT, 700, 120, w - 260);
    chalkText(ctx, title, w / 2, h * 0.46, px, '#fbf6e8', 700);
    ctx.font = `400 34px ${CHALK_FONT}`;
    ctx.fillStyle = '#e8c690';
    ctx.globalAlpha = 0.9;
    ctx.fillText(subtitle, w / 2, h * 0.82);
    ctx.globalAlpha = 1;
    // Coffee bean doodles.
    for (const x of [90, w - 90]) {
      ctx.save();
      ctx.translate(x, h / 2);
      ctx.rotate(x < w / 2 ? -0.5 : 0.5);
      ctx.strokeStyle = '#e8c690';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.ellipse(0, 0, 34, 50, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -46);
      ctx.bezierCurveTo(-16, -12, 16, 12, 0, 46);
      ctx.stroke();
      ctx.restore();
    }
  });
}

function stringOfBulbs(from: THREE.Vector3, to: THREE.Vector3, sag: number, spacing: number, mat: THREE.Material, parent: THREE.Object3D, color?: (i: number) => [number, number, number]) {
  const len = from.distanceTo(to);
  const n = Math.max(2, Math.round(len / spacing));
  const geo = new THREE.SphereGeometry(0.035, 8, 6);
  const mesh = new THREE.InstancedMesh(geo, color ? new THREE.MeshBasicMaterial({ color: 0xffffff }) : mat, n + 1);
  if (color) for (let i = 0; i <= n; i++) mesh.setColorAt(i, new THREE.Color(...color(i)).multiplyScalar(3.2));
  const m = new THREE.Matrix4();
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = from.clone().lerp(to, t);
    p.y -= sag * 4 * t * (1 - t);
    pts.push(p.clone());
    m.makeTranslation(p.x, p.y - 0.05, p.z);
    mesh.setMatrixAt(i, m);
  }
  parent.add(mesh);
  const wire = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n * 2, 0.006, 4), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 }));
  parent.add(wire);
}

export interface StallOptions {
  kind: 'shop' | 'checkout';
  title: string;
  subtitle: string;
  categoryId?: string;
  products: CatalogProduct[];
  market: Market;
  styleIndex: number;
  width?: number;
  awning?: string[];
  /** Make this the commercetools Roastery: branded sign, bulbs, counter, and house-brand bags. */
  brand?: boolean;
}

export function buildStall(opts: StallOptions): Stall {
  const mats = stallMaterials();
  const D = 2.4;
  const slotW = 0.78;
  const W = opts.width ?? Math.max(4.2, opts.products.length * slotW + 0.9);
  const group = new THREE.Group();
  const statics = new THREE.Group();
  group.add(statics);
  const put = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    statics.add(m);
    return m;
  };
  const wallTex = (w: number, h: number) => {
    const g = box(w, h, 0.08);
    // Scale UVs so planks keep a constant size (≈ 0.18 m per board).
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / 1.1), uv.getY(i) * (h / 1.1));
    return g;
  };

  // Floor, back and side walls.
  put(box(W, 0.1, D), mats.floor, 0, 0.05, 0);
  put(wallTex(W, 2.75), mats.wall, 0, 1.375, -D / 2 + 0.04);
  for (const s of [-1, 1]) put(wallTex(D, 2.75), mats.wall, s * (W / 2 - 0.04), 1.375, 0, 0, Math.PI / 2, 0);
  // Corner posts.
  for (const s of [-1, 1]) {
    put(box(0.14, 2.8, 0.14), mats.trim, s * (W / 2 - 0.07), 1.4, D / 2 - 0.07);
    put(box(0.14, 2.8, 0.14), mats.trim, s * (W / 2 - 0.07), 1.4, -D / 2 + 0.07);
  }
  // Counter: front panel, top, rear riser.
  const counterZ = D / 2 - 0.36;
  const brandPaint = opts.brand ? new THREE.MeshStandardMaterial({ color: BRAND.plum, roughness: 0.55 }) : undefined;
  put(wallTex(W - 0.2, 0.98), brandPaint ?? mats.wall, 0, 0.49, D / 2 - 0.06);
  if (opts.brand) put(box(W - 0.18, 0.045, 0.02), new THREE.MeshStandardMaterial({ color: BRAND.yellow, roughness: 0.4, emissive: BRAND.yellow, emissiveIntensity: 0.15 }), 0, 0.955, D / 2 - 0.015);
  put(box(W - 0.2, 0.98, 0.6), mats.trim, 0, 0.49, counterZ - 0.02);
  put(box(W - 0.08, 0.05, 0.8), mats.top, 0, 1.005, counterZ + 0.02);
  put(box(W - 0.6, 0.12, 0.26), mats.top, 0, 1.09, counterZ - 0.22);
  // Back shelves.
  for (const y of [1.55, 2.02]) {
    put(box(W - 0.4, 0.035, 0.3), mats.top, 0, y, -D / 2 + 0.23);
    for (const s of [-1, 1]) put(box(0.03, 0.12, 0.26), mats.metal, s * (W / 2 - 0.5), y - 0.07, -D / 2 + 0.2);
  }
  // Fascia sign board above the opening.
  const fasciaY = 2.47;
  put(box(W + 0.2, 0.5, 0.06), brandPaint ?? mats.trim, 0, fasciaY, D / 2 + 0.03);
  // Pitched roof with snow.
  const eaveY = 2.75;
  const ridgeY = 3.55;
  const run = D / 2 + 0.55;
  const slope = Math.atan2(ridgeY - eaveY, run);
  const L = Math.hypot(run, ridgeY - eaveY);
  for (const s of [-1, 1]) {
    const rg = box(W + 0.7, 0.07, L + 0.05);
    const uv = rg.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (W / 2), uv.getY(i));
    put(rg, mats.roof, 0, (eaveY + ridgeY) / 2, (s * run) / 2, s * slope, 0, 0);
    const sg = new THREE.BoxGeometry(W + 0.62, 0.12, L - 0.02, 24, 1, 6);
    const p = sg.attributes.position as THREE.BufferAttribute;
    const r = rng(hashString(opts.title) + s);
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setY(i, p.getY(i) + (r() - 0.3) * 0.035);
    sg.computeVertexNormals();
    const snowY = (eaveY + ridgeY) / 2 + 0.09 / Math.cos(slope);
    put(sg, mats.snow, 0, snowY, (s * run) / 2, s * slope, 0, 0);
  }
  // Gables (triangles) front and back.
  const tri = new THREE.Shape([new THREE.Vector2(-W / 2, 0), new THREE.Vector2(W / 2, 0), new THREE.Vector2(0, ridgeY - eaveY + 0.02)].map((v) => v));
  const triGeo = new THREE.ShapeGeometry(tri);
  for (const s of [-1, 1]) put(triGeo, mats.wall, 0, eaveY - 0.02, s * (D / 2 - 0.02), 0, s > 0 ? 0 : Math.PI, 0);

  // Sign.
  const drawSign = (title: string, subtitle: string) => (opts.brand ? roasterySign(`${title} · ${subtitle}`) : signCanvas(title, subtitle));
  const signTex = texture(drawSign(opts.title, opts.subtitle));
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.9, emissive: 0xffffff, emissiveMap: signTex, emissiveIntensity: 0.22 });
  const signW = Math.min(W - 0.3, 4.2);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(signW, signW * (220 / 1024)), signMat);
  sign.position.set(0, fasciaY, D / 2 + 0.065);
  group.add(sign);
  const redraw = (title: string, subtitle: string) => {
    signMat.map!.image = drawSign(title, subtitle);
    signMat.map!.needsUpdate = true;
    signMat.emissiveMap = signMat.map;
  };

  // Striped awning over the opening (checkout).
  if (opts.awning) {
    const aw = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.2, 0.9, 1, 1), new THREE.MeshStandardMaterial({ map: stripes(opts.awning, 14), roughness: 0.9, side: THREE.DoubleSide }));
    aw.position.set(0, 2.3, D / 2 + 0.4);
    aw.rotation.x = -1.2;
    aw.castShadow = true;
    group.add(aw);
    const valance = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.2, 0.16), aw.material);
    valance.position.set(0, 2.06, D / 2 + 0.83);
    group.add(valance);
  }

  // Bulbs along the front eave and under the fascia.
  stringOfBulbs(new THREE.Vector3(-W / 2 - 0.3, eaveY - 0.02, run - 0.02), new THREE.Vector3(W / 2 + 0.3, eaveY - 0.02, run - 0.02), 0.14, 0.26, mats.bulb, group, opts.brand ? brandBulbColor : undefined);

  // Warm lamp hidden under the fascia, washing the counter and the shelves behind it.
  const light = new THREE.SpotLight(0xffb36a, 8 + W * 1.5, 7, Math.min(1.4, Math.atan2(W / 2 + 0.3, 1.1)), 0.9, 1.6);
  light.position.set(0, 2.15, D / 2 - 0.25);
  light.target.position.set(0, 0.6, D / 2 - 0.6);
  group.add(light, light.target);

  // Product slots.
  const slots: Slot[] = [];
  const stall: Stall = {
    group,
    kind: opts.kind,
    categoryId: opts.categoryId,
    title: opts.title,
    width: W,
    depth: D,
    brand: opts.brand,
    slots,
    sign: { mesh: sign, redraw },
    vendorSpot: new THREE.Object3D(),
    browseSpot: new THREE.Object3D(),
    light,
  };
  stall.vendorSpot.position.set(0, 0.1, -0.42);
  stall.browseSpot.position.set(0, 0, D / 2 + 1.1);
  group.add(stall.vendorSpot, stall.browseSpot);

  const decor = new THREE.Group();
  group.add(decor);
  const topY = 1.03;
  const style = BAG_STYLES[opts.styleIndex % BAG_STYLES.length];
  const n = opts.products.length;
  const startX = (-(n - 1) * slotW) / 2;
  const r = rng(hashString(opts.title));
  opts.products.forEach((product, i) => {
    const x = startX + i * slotW;
    // The Roastery cycles through the three house-brand designs; other stalls use their category style.
    const house = opts.brand ? i % 3 : undefined;
    const bagStyle = house === undefined ? style : HOUSE_STYLES[house];
    const front = (size: string) => (house === undefined ? drawBagFront(product, size, style, opts.market) : drawHouseBagFront(product, size, house, opts.market));
    const materials = bagMaterials(front(product.variants[0].size), bagStyle);
    const bags: THREE.Mesh[] = [];
    const bag = (bx: number, by: number, bz: number, scale = 1, yaw = 0, mats2 = materials, hero = false) => {
      const m = new THREE.Mesh(bagGeometry(), mats2);
      m.position.set(bx, by, bz);
      m.rotation.y = yaw;
      m.scale.setScalar(scale);
      m.receiveShadow = true;
      // Only the front bag stays a separate object (mouse picking); the rest is baked per stall.
      (hero ? group : decor).add(m);
      if (hero) bags.push(m);
      return m;
    };
    const hero = bag(x, topY, counterZ + 0.16, 1, (r() - 0.5) * 0.12, materials, true);
    bag(x - 0.13, topY, counterZ - 0.06, 0.95, 0.15 + r() * 0.1);
    bag(x + 0.12, topY, counterZ - 0.08, 0.95, -0.12 - r() * 0.1);
    // Larger pack on the riser if the product has one.
    let bigMaterials: THREE.Material[] | undefined;
    if (product.variants.length > 1) {
      bigMaterials = bagMaterials(front(product.variants[1].size), bagStyle);
      bag(x, topY + 0.115, counterZ - 0.24, 1.32, (r() - 0.5) * 0.1, bigMaterials);
    }
    // Price tag on a little easel in front of the hero bag.
    const tagTex = texture(house === undefined ? drawPriceTag(product, opts.market) : drawHousePriceTag(product, opts.market));
    const tagMat = new THREE.MeshStandardMaterial({ map: tagTex, roughness: 0.85, emissive: 0xffffff, emissiveMap: tagTex, emissiveIntensity: 0.12 });
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.1625), tagMat);
    tag.position.set(x + 0.02, topY + 0.085, counterZ + 0.36);
    tag.rotation.x = -0.35;
    group.add(tag);
    const easel = new THREE.Mesh(box(0.27, 0.172, 0.012), brandPaint ?? mats.trim);
    easel.position.set(0, 0, -0.008);
    tag.add(easel);
    slots.push({ product, hero, bags, tag, frontMaterials: materials, bigMaterials, stall, house, anchor: new THREE.Vector3(), style: bagStyle });
  });

  // Shelf decoration: jars of beans, cups, more bags.
  const shelfItems = (y: number) => {
    const count = Math.floor((W - 0.6) / 0.34);
    for (let k = 0; k < count; k++) {
      const x = -W / 2 + 0.45 + k * 0.34 + (r() - 0.5) * 0.05;
      const pick = r();
      if (pick < 0.45 && opts.products.length) {
        const p = opts.products[Math.floor(r() * opts.products.length)];
        const slot = slots.find((s) => s.product.id === p.id);
        if (slot) {
          const m = new THREE.Mesh(bagGeometry(), slot.frontMaterials);
          m.position.set(x, y + 0.018, -D / 2 + 0.24);
          m.rotation.y = (r() - 0.5) * 0.3;
          m.scale.setScalar(0.9);
          decor.add(m);
        }
      } else if (pick < 0.8) {
        const jar = new THREE.Group();
        const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.22, 20), mats.glass);
        const beans = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.16, 16), mats.beans);
        beans.position.y = -0.025;
        const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.078, 0.03, 20), mats.metal);
        lid.position.y = 0.12;
        jar.add(beans, glass, lid);
        jar.position.set(x, y + 0.13, -D / 2 + 0.24);
        statics.add(jar);
      } else {
        for (let c = 0; c < 2; c++) {
          const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.035, 0.085, 16), mats.ceramic);
          cup.position.set(x + (c - 0.5) * 0.11, y + 0.06, -D / 2 + 0.24);
          statics.add(cup);
        }
      }
    }
  };
  shelfItems(1.57);
  shelfItems(2.04);

  // Checkout: a till, card terminal and paper bags instead of products.
  if (opts.kind === 'checkout') {
    const till = new THREE.Group();
    const body = new THREE.Mesh(box(0.42, 0.16, 0.4), new THREE.MeshStandardMaterial({ color: 0x8c1d18, roughness: 0.35, metalness: 0.2 }));
    body.position.y = 0.08;
    const drawer = new THREE.Mesh(box(0.38, 0.06, 0.06), mats.metal);
    drawer.position.set(0, 0.04, 0.21);
    const screen = new THREE.Mesh(box(0.3, 0.2, 0.03), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: new THREE.Color(0.4, 0.9, 0.6), emissiveIntensity: 0.6, roughness: 0.2 }));
    screen.position.set(0, 0.3, -0.1);
    screen.rotation.x = -0.35;
    const keys = new THREE.Mesh(box(0.3, 0.03, 0.18), new THREE.MeshStandardMaterial({ color: 0xd9c9a3, roughness: 0.6 }));
    keys.position.set(0, 0.175, 0.07);
    keys.rotation.x = 0.25;
    for (const m of [body, drawer, screen, keys]) m.castShadow = true;
    till.add(body, drawer, screen, keys);
    till.position.set(-0.6, topY, counterZ + 0.02);
    till.rotation.y = 0.15;
    group.add(till);
    const terminal = new THREE.Mesh(box(0.09, 0.03, 0.17), new THREE.MeshStandardMaterial({ color: 0x1d1d1f, roughness: 0.4 }));
    terminal.position.set(0.15, topY + 0.015, counterZ + 0.2);
    terminal.rotation.y = -0.3;
    statics.add(terminal);
    const paper = new THREE.MeshStandardMaterial({ color: 0xb08a5c, roughness: 0.95 });
    for (let k = 0; k < 3; k++) {
      const pb = new THREE.Mesh(box(0.3, 0.38, 0.16), paper);
      pb.position.set(0.85 + k * 0.33, topY + 0.19, counterZ - 0.05);
      pb.rotation.y = (r() - 0.5) * 0.2;
      statics.add(pb);
    }
    stall.register = till;
  }

  // Burlap sacks of green coffee and a crate beside shop stalls.
  if (opts.kind === 'shop') {
    const origins = ['COLOMBIA', 'ETHIOPIA', 'BRASIL', 'KENYA', 'SUMATRA', 'GUATEMALA'];
    for (const side of [-1, 1]) {
      const n = 1 + Math.floor(r() * 2);
      for (let k = 0; k < n; k++) {
        const sack = new THREE.Mesh(sackGeometry(r), sackMaterial(origins[Math.floor(r() * origins.length)]));
        sack.position.set(side * (W / 2 + 0.38 + k * 0.05), 0, D / 2 - 0.35 - k * 0.62);
        sack.rotation.y = side * 1.3 + (r() - 0.5) * 0.6;
        sack.castShadow = true;
        statics.add(sack);
      }
      if (r() < 0.6) {
        const crate = new THREE.Mesh(box(0.55, 0.38, 0.4), mats.trim);
        crate.position.set(side * (W / 2 + 0.4), 0.19, -D / 2 + 0.5);
        crate.rotation.y = (r() - 0.5) * 0.3;
        crate.castShadow = true;
        statics.add(crate);
        const beans = new THREE.Mesh(box(0.5, 0.04, 0.35), mats.beans);
        beans.position.set(0, 0.17, 0);
        crate.add(beans);
      }
    }
  }
  bake(statics, group);
  group.remove(statics);
  bake(decor, group, { castShadow: false });
  group.remove(decor);
  return stall;
}

/** A filled burlap sack: a squashed, lumpy sphere with a flat bottom and a gathered top. */
function sackGeometry(r: () => number) {
  const g = new THREE.SphereGeometry(0.3, 24, 18);
  const p = g.attributes.position as THREE.BufferAttribute;
  const lump = r() * 10;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    const y = Math.max(-0.2, p.getY(i));
    const t = (p.getY(i) + 0.3) / 0.6; // 0 bottom → 1 top
    const neck = t > 0.8 ? 1 - (t - 0.8) * 3.2 : 1;
    const bump = 1 + 0.05 * Math.sin(x * 23 + lump) * Math.sin(z * 19 + lump) + 0.04 * Math.sin(y * 17);
    p.setXYZ(i, x * neck * bump * 0.95, y * 1.1 + 0.22, z * neck * bump * 0.78);
  }
  g.computeVertexNormals();
  return g;
}

const sackMats = new Map<string, THREE.MeshStandardMaterial>();
function sackMaterial(origin: string) {
  let m = sackMats.get(origin);
  if (!m) sackMats.set(origin, (m = new THREE.MeshStandardMaterial({ map: sackPrint(origin, '#2b1d12'), roughness: 0.95 })));
  return m;
}

/** Re-render labels and price tags after a market switch (names and prices change). */
export function relabel(slot: Slot, product: CatalogProduct, market: Market) {
  slot.product = product;
  const draw = (size: string) => (slot.house === undefined ? drawBagFront(product, size, slot.style, market) : drawHouseBagFront(product, size, slot.house, market));
  const front = draw(product.variants[0].size);
  const frontMat = slot.frontMaterials[1] as THREE.MeshStandardMaterial;
  frontMat.map!.image = front;
  frontMat.map!.needsUpdate = true;
  if (slot.bigMaterials && product.variants[1]) {
    const big = slot.bigMaterials[1] as THREE.MeshStandardMaterial;
    big.map!.image = draw(product.variants[1].size);
    big.map!.needsUpdate = true;
  }
  const tagMat = slot.tag.material as THREE.MeshStandardMaterial;
  tagMat.map!.image = slot.house === undefined ? drawPriceTag(product, market) : drawHousePriceTag(product, market);
  tagMat.map!.needsUpdate = true;
}

export { SERIF_FONT };
