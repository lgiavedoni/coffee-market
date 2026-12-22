// Walk-in stores on the ground floor of some houses around the plaza: a shopfront with automatic sliding
// glass doors, a lit interior and the store's products on display (src/product-models.ts). Everything is
// built in the house's local frame: the shopfront at z = 0 facing +z, the room behind it (z < 0).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { bake } from './merge.ts';
import { buildProductModel } from './product-models.ts';
import { DEMO_PRODUCTS, type DemoProduct, type StoreInfo } from './store-products.ts';
import { canvas, texture } from './util.ts';

export const GROUND_FLOOR = 4.2;

export interface StoreItem {
  product: DemoProduct;
  /** Local position of the product (focus point) and how close you must be to pick it up. */
  anchor: THREE.Vector3;
  reach: number;
  /** Radius of the focus ring drawn on the floor around it. */
  ring: number;
  object: THREE.Object3D;
}

export interface LocalBox {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  camera: boolean;
  /** False for a camera-only box (people walk through it). */
  solid?: boolean;
}

export interface BuiltStore {
  group: THREE.Group;
  items: StoreItem[];
  colliders: LocalBox[];
  circles: { x: number; z: number; r: number }[];
  doors: { left: THREE.Object3D; right: THREE.Object3D; center: THREE.Vector3; width: number };
  /** Ceiling positions for the two roaming interior lights. */
  lights: THREE.Vector3[];
  /** Something that spins (the car turntable). */
  spinner?: THREE.Object3D;
  /** Where the store's clerk stands (local), facing the door. */
  clerk: THREE.Vector3;
  width: number;
  depth: number;
}

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

function place(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, pos: [number, number, number], rot: [number, number, number] = [0, 0, 0], shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...pos);
  m.rotation.set(...rot);
  m.castShadow = shadow;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

/** The store's name on the back wall, in the market's shared sign style (no logo artwork). */
function wallSign(info: StoreInfo) {
  const [c, ctx] = canvas(1024, 256);
  ctx.clearRect(0, 0, 1024, 256);
  const dark = new THREE.Color(info.wall).getHSL({ h: 0, s: 0, l: 0 }).l < 0.4;
  ctx.fillStyle = dark ? '#f2ede4' : '#191741';
  ctx.font = `600 120px Archivo, 'Helvetica Neue', Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(info.name, 512, 112);
  ctx.font = `500 40px Archivo, 'Helvetica Neue', Arial, sans-serif`;
  ctx.globalAlpha = 0.7;
  ctx.fillText(info.tagline.toUpperCase().split('').join(' '), 512, 206);
  const t = texture(c);
  return new THREE.MeshBasicMaterial({ map: t, transparent: true, toneMapped: true, color: new THREE.Color(1, 1, 1).multiplyScalar(dark ? 1.6 : 1) });
}

/** Rows of small boxed goods on wall shelves, so the store looks stocked (one instanced mesh). */
function stockedShelf(parent: THREE.Object3D, x: number, z: number, length: number, yaw: number, colors: number[], seed: number) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = yaw;
  parent.add(g);
  const wood = new THREE.MeshStandardMaterial({ color: 0xf1ece4, roughness: 0.6 });
  place(g, box(length, 2.2, 0.06), wood, [0, 1.1, -0.2]);
  const levels = [0.55, 1.05, 1.55, 2.0];
  for (const y of levels) place(g, box(length, 0.03, 0.4), wood, [0, y, 0]);
  const per = Math.floor(length / 0.16);
  const n = per * levels.length;
  const goods = new THREE.InstancedMesh(new RoundedBoxGeometry(0.11, 0.17, 0.11, 2, 0.015), new THREE.MeshStandardMaterial({ roughness: 0.45 }), n);
  const m = new THREE.Matrix4();
  let i = 0;
  let r = seed;
  const rand = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  for (const y of levels)
    for (let k = 0; k < per; k++) {
      const h = 0.75 + rand() * 0.5;
      m.compose(new THREE.Vector3(-length / 2 + 0.09 + k * 0.16, y + 0.015 + 0.085 * h, (rand() - 0.5) * 0.06), new THREE.Quaternion(), new THREE.Vector3(1, h, 1));
      goods.setMatrixAt(i, m);
      goods.setColorAt(i, new THREE.Color(colors[Math.floor(rand() * colors.length)]));
      i++;
    }
  goods.castShadow = true;
  g.add(goods);
}

/** Build one walk-in store, `w` wide and `depth` deep, for `info`. */
export function buildStore(info: StoreInfo, w: number, depth: number): BuiltStore {
  const group = new THREE.Group();
  const H = GROUND_FLOOR;
  const t = 0.25; // wall thickness
  const wallMat = new THREE.MeshStandardMaterial({ color: info.wall, roughness: 0.85 });
  const floorMat = new THREE.MeshStandardMaterial({ color: info.floor, roughness: info.id === 'bmw' ? 0.18 : 0.55, metalness: info.id === 'bmw' ? 0.2 : 0 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x1b1b1f, roughness: 0.4, metalness: 0.6 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x9fb4c8, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.16, depthWrite: false, envMapIntensity: 1.6 });
  const colliders: LocalBox[] = [];
  const circles: { x: number; z: number; r: number }[] = [];

  // Shell: floor, ceiling, side and back walls.
  place(group, new THREE.PlaneGeometry(w - 2 * t, depth - t), floorMat, [0, 0.015, -depth / 2], [-Math.PI / 2, 0, 0], false);
  place(group, new THREE.PlaneGeometry(w - 2 * t, depth - t), new THREE.MeshStandardMaterial({ color: new THREE.Color(info.wall).multiplyScalar(0.8), roughness: 0.9 }), [0, H - 0.02, -depth / 2], [Math.PI / 2, 0, 0], false);
  for (const s of [-1, 1]) {
    place(group, box(t, H, depth), wallMat, [s * (w / 2 - t / 2), H / 2, -depth / 2]);
    colliders.push({ x: s * (w / 2 - t / 2), z: -depth / 2, w: t, d: depth, h: H, camera: true });
  }
  place(group, box(w, H, t), wallMat, [0, H / 2, -depth + t / 2]);
  colliders.push({ x: 0, z: -depth + t / 2, w, d: t, h: H, camera: true });

  // Ceiling light panels (emissive; bloom makes them glow).
  const panel = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.96, 0.9).multiplyScalar(1.5) });
  for (let z = -1.8; z > -depth + 1; z -= 2.6) for (const x of [-w * 0.24, w * 0.24]) place(group, box(1.4, 0.04, 0.5), panel, [x, H - 0.05, z], [0, 0, 0], false);

  // Shopfront: corner piers, a lintel, glass on both sides of the door, the door opening in the middle.
  const door = 2.4;
  const pier = 0.45;
  for (const s of [-1, 1]) {
    place(group, box(pier, H, 0.35), frameMat, [s * (w / 2 - pier / 2), H / 2, -0.17]);
    const glassW = w / 2 - pier - door / 2 - 0.1;
    place(group, box(glassW, 3.0, 0.03), glass, [s * (door / 2 + 0.1 + glassW / 2), 1.5, -0.1], [0, 0, 0], false);
    // Mullions and sill around the glass.
    place(group, box(0.08, 3.0, 0.12), frameMat, [s * (door / 2 + 0.05), 1.5, -0.12]);
    place(group, box(glassW + 0.1, 0.12, 0.3), frameMat, [s * (door / 2 + 0.1 + glassW / 2), 0.06, -0.12]);
    colliders.push({ x: s * (door / 2 + 0.1 + (w / 2 - door / 2 - 0.1) / 2), z: -0.15, w: w / 2 - door / 2 - 0.1, d: 0.4, h: H, camera: true });
  }
  place(group, box(w, H - 3.0, 0.35), frameMat, [0, 3.0 + (H - 3.0) / 2, -0.17]);
  // The doorway stops the camera (not people): from inside, the view stays in the store instead of
  // looking back through the lintel.
  colliders.push({ x: 0, z: -0.15, w: door, d: 0.3, h: H, camera: true, solid: false });

  // Automatic sliding doors.
  const doorPanel = () => {
    const g = new THREE.Group();
    place(g, box(door / 2, 2.9, 0.025), glass, [0, 1.45, 0], [0, 0, 0], false);
    place(g, box(door / 2, 0.06, 0.05), frameMat, [0, 2.9, 0]);
    place(g, box(door / 2, 0.06, 0.05), frameMat, [0, 0.03, 0]);
    place(g, box(0.04, 2.9, 0.05), frameMat, [door / 4 - 0.02, 1.45, 0]);
    place(g, box(0.04, 2.9, 0.05), frameMat, [-door / 4 + 0.02, 1.45, 0]);
    place(g, box(0.03, 0.5, 0.04), new THREE.MeshStandardMaterial({ color: 0xc0c4c8, metalness: 1, roughness: 0.2 }), [0, 1.1, 0.04]);
    group.add(g);
    return g;
  };
  const left = doorPanel();
  const right = doorPanel();
  left.position.set(-door / 4, 0, -0.06);
  right.position.set(door / 4, 0, -0.06);
  place(group, box(door + 0.2, 0.25, 0.3), frameMat, [0, 3.0 - 0.12, -0.12]);

  // The store's name on the back wall.
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.05), wallSign(info));
  sign.position.set(0, 3.1, -depth + t + 0.02);
  group.add(sign);
  const strip = place(group, box(w - 2 * t - 0.2, 0.05, 0.03), new THREE.MeshBasicMaterial({ color: new THREE.Color(info.accent).multiplyScalar(1.5) }), [0, 2.45, -depth + t + 0.02], [0, 0, 0], false);
  strip.castShadow = false;

  // Products and fixtures, per store.
  const items: StoreItem[] = [];
  const productsOf = DEMO_PRODUCTS.filter((p) => p.store === info.id);
  const product = (id: string) => productsOf.find((p) => p.model === id)!;
  const show = (id: string, x: number, y: number, z: number, yaw: number, opts: { reach?: number; ring?: number; anchorY?: number } = {}) => {
    const object = buildProductModel(id);
    object.position.set(x, y, z);
    object.rotation.y = yaw;
    group.add(object);
    items.push({ product: product(id), anchor: new THREE.Vector3(x, y + (opts.anchorY ?? 0.3), z), reach: opts.reach ?? 1.9, ring: opts.ring ?? 0.45, object });
    return object;
  };
  const plinth = (x: number, z: number, h: number, size = 0.55, color = 0x1d1c20) => {
    place(group, new RoundedBoxGeometry(size, h, size, 3, 0.02), new THREE.MeshStandardMaterial({ color, roughness: 0.4 }), [x, h / 2, z]);
    colliders.push({ x, z, w: size + 0.1, d: size + 0.1, h, camera: false });
  };
  const table = (x: number, z: number, wTop: number, dTop: number, color = 0xf3efe8) => {
    place(group, new RoundedBoxGeometry(wTop, 0.8, dTop, 3, 0.03), new THREE.MeshStandardMaterial({ color, roughness: 0.45 }), [x, 0.4, z]);
    colliders.push({ x, z, w: wTop + 0.1, d: dTop + 0.1, h: 0.8, camera: false });
  };
  let spinner: THREE.Object3D | undefined;

  if (info.id === 'bmw') {
    const turntable = new THREE.Group();
    turntable.position.set(0, 0, -depth * 0.6);
    group.add(turntable);
    place(turntable, new THREE.CylinderGeometry(3.0, 3.05, 0.14, 64), new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.15, metalness: 0.6 }), [0, 0.07, 0]);
    place(turntable, new THREE.TorusGeometry(3.02, 0.025, 8, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(info.accent).multiplyScalar(2.2) }), [0, 0.12, 0], [Math.PI / 2, 0, 0], false);
    const car = buildProductModel('bmw-electric-sedan');
    car.position.y = 0.14;
    turntable.add(car);
    spinner = turntable;
    items.push({ product: product('bmw-electric-sedan'), anchor: new THREE.Vector3(0, 0.9, -depth * 0.6), reach: 4.3, ring: 3.25, object: car });
    circles.push({ x: 0, z: -depth * 0.6, r: 3.1 });
    show('bmw-alloy-wheel', -w / 2 + 1.0, 0, -2.4, Math.PI / 2, { anchorY: 0.5 });
    colliders.push({ x: -w / 2 + 1.0, z: -2.4, w: 0.9, d: 0.9, h: 1, camera: false });
    show('bmw-kids-car', w / 2 - 1.3, 0, -2.2, -Math.PI / 2 - 0.5, { anchorY: 0.25, ring: 0.8 });
    colliders.push({ x: w / 2 - 1.3, z: -2.2, w: 1.0, d: 1.6, h: 0.6, camera: false });
  } else if (info.id === 'lululemon') {
    // A rail of leggings on the back wall, a mannequin in a hoodie, a bin of mats, bottles on a table.
    place(group, new THREE.CylinderGeometry(0.02, 0.02, 3.2, 10), frameMat, [0, 1.95, -depth + 0.75], [0, 0, Math.PI / 2]);
    show('lulu-leggings', 0, 0.88, -depth + 0.75, 0, { anchorY: 0.6, ring: 0.9 });
    colliders.push({ x: 0, z: -depth + 0.75, w: 3.4, d: 0.5, h: 2, camera: false });
    show('lulu-hoodie', -w / 2 + 1.6, 0, -depth * 0.5, 0.5, { anchorY: 1.2, ring: 0.5 });
    circles.push({ x: -w / 2 + 1.6, z: -depth * 0.5, r: 0.35 });
    show('lulu-yoga-mat', w / 2 - 1.5, 0, -depth * 0.48, 0, { anchorY: 0.5 });
    circles.push({ x: w / 2 - 1.5, z: -depth * 0.48, r: 0.35 });
    table(0, -2.6, 1.4, 0.7, 0xd9c7ab);
    show('lulu-bottle', 0, 0.8, -2.6, 0, { anchorY: 0.15, ring: 0.6 });
    // Folded stacks either side of the bottles.
    for (const [x, c] of [[-0.48, 0x26244a], [0.48, 0x8fa08a]] as const)
      for (let k = 0; k < 4; k++) place(group, new RoundedBoxGeometry(0.34, 0.06, 0.28, 2, 0.02), new THREE.MeshStandardMaterial({ color: new THREE.Color(c).offsetHSL(0, 0, k % 2 ? 0.05 : -0.02), roughness: 0.95 }), [x, 0.83 + k * 0.062, -2.6 + (k % 2) * 0.015]);
    stockedShelf(group, -w / 2 + t + 0.2, -depth * 0.78, 2.4, Math.PI / 2, [0x26244a, 0x4a5a35, 0x2b2b2e, 0xc8102e, 0xd9d2c5], 7);
    stockedShelf(group, w / 2 - t - 0.2, -depth * 0.78, 2.4, -Math.PI / 2, [0x26244a, 0x8fa08a, 0x2b2b2e, 0xe8c690], 11);
  } else if (info.id === 'sephora') {
    // Hero pieces on risers, larger than life so they read from the door; testers around them.
    const riser = (x: number, z: number, color: number) => place(group, new THREE.CylinderGeometry(0.26, 0.28, 0.12, 40), new THREE.MeshStandardMaterial({ color, roughness: 0.25, metalness: 0.2 }), [x, 0.86, z]);
    table(0, -depth * 0.45, 1.6, 0.9, 0xffffff);
    riser(0, -depth * 0.45, 0x111111);
    show('sephora-perfume', 0, 0.92, -depth * 0.45, -0.3, { anchorY: 0.25, ring: 0.7 }).scale.setScalar(2.2);
    for (const [dx, dz, c] of [[-0.55, 0.18, 0xd9607a], [0.55, 0.2, 0xc9a45c], [-0.45, -0.22, 0xf2d29a], [0.5, -0.2, 0x8c1d18]] as const)
      place(group, new RoundedBoxGeometry(0.09, 0.16, 0.09, 2, 0.02), new THREE.MeshStandardMaterial({ color: c, roughness: 0.3 }), [dx, 0.88, -depth * 0.45 + dz]);
    table(-w / 2 + 1.3, -depth * 0.72, 0.8, 1.6, 0x111111);
    riser(-w / 2 + 1.3, -depth * 0.72, 0xf2eee8);
    show('sephora-lipstick', -w / 2 + 1.3, 0.92, -depth * 0.72, Math.PI / 2, { anchorY: 0.2, ring: 0.7 }).scale.setScalar(1.9);
    table(w / 2 - 1.3, -depth * 0.72, 0.8, 1.6, 0x111111);
    riser(w / 2 - 1.3, -depth * 0.72, 0xf2eee8);
    show('sephora-serum', w / 2 - 1.3, 0.92, -depth * 0.72, -Math.PI / 2, { anchorY: 0.2, ring: 0.7 }).scale.setScalar(2.2);
    stockedShelf(group, -w / 2 + t + 0.2, -depth * 0.35, 2.6, Math.PI / 2, [0x111111, 0xc9a45c, 0xd9607a, 0xf2d29a, 0xffffff], 3);
    stockedShelf(group, w / 2 - t - 0.2, -depth * 0.35, 2.6, -Math.PI / 2, [0x111111, 0x8c1d18, 0xf2d29a, 0xe9e6e1], 5);
    stockedShelf(group, 0, -depth + t + 0.25, w - 1.6, 0, [0x111111, 0xc9a45c, 0xffffff, 0xd9607a, 0x8a4b12], 9);
  } else {
    // Bang & Olufsen: pieces on plinths, a pair of floor speakers on a rug.
    plinth(-w / 2 + 1.6, -depth * 0.35, 0.95);
    show('bo-headphones', -w / 2 + 1.6, 0.95, -depth * 0.35, 0.4, { anchorY: 0.2 });
    plinth(w / 2 - 1.6, -depth * 0.35, 0.95);
    show('bo-portable-speaker', w / 2 - 1.6, 0.95, -depth * 0.35, -0.4, { anchorY: 0.12 });
    place(group, new THREE.PlaneGeometry(3.6, 2.4), new THREE.MeshStandardMaterial({ color: 0x8a7a66, roughness: 1 }), [0, 0.02, -depth * 0.72], [-Math.PI / 2, 0, 0], false);
    show('bo-floor-speaker', -0.9, 0.02, -depth * 0.72, 0, { reach: 2.4, anchorY: 0.6, ring: 0.5 });
    const pair = buildProductModel('bo-floor-speaker');
    pair.position.set(0.9, 0.02, -depth * 0.72);
    group.add(pair);
    circles.push({ x: -0.9, z: -depth * 0.72, r: 0.25 }, { x: 0.9, z: -depth * 0.72, r: 0.25 });
    // Small spot pucks on the ceiling over each piece.
    const puck = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.9, 0.75).multiplyScalar(3) });
    for (const [x, z] of [[-w / 2 + 1.6, -depth * 0.35], [w / 2 - 1.6, -depth * 0.35], [0, -depth * 0.72]]) place(group, new THREE.CylinderGeometry(0.08, 0.08, 0.03, 16), puck, [x, H - 0.06, z], [0, 0, 0], false);
  }

  // Bake the static parts into a few meshes; the sliding doors and the turntable stay separate (they move).
  // Indoors nothing needs to cast the moonlight's shadow; identical materials are merged.
  bake(group, group, { skip: (o) => o === left || o === right || o === spinner, castShadow: false, dedupe: true });
  // The moving parts bake into themselves (they still move as one piece each).
  for (const part of [left, right, spinner]) if (part) bake(part, part, { castShadow: false, dedupe: true });
  group.userData.noBake = true;

  return {
    group,
    items,
    colliders,
    circles,
    doors: { left, right, center: new THREE.Vector3(0, 0, 0), width: door },
    lights: [new THREE.Vector3(0, H - 0.4, -depth * 0.3), new THREE.Vector3(0, H - 0.4, -depth * 0.72)],
    spinner,
    clerk: { bmw: new THREE.Vector3(3.6, 0, -4.4), lululemon: new THREE.Vector3(1.9, 0, -3.5), sephora: new THREE.Vector3(0, 0, -6.4), 'bang-olufsen': new THREE.Vector3(2.4, 0, -5.2) }[info.id],
    width: w,
    depth,
  };
}

/** A closed store's front: a lowered roller shutter with a holiday notice on it. */
let shutterMats: { face: THREE.Material; head: THREE.Material; notice: THREE.Material } | undefined;
const NOTICE: [number, number] = [1024, 500]; // canvas size, and so the notice's proportions
export function closedShutter(width = 2.6): THREE.Group {
  const g = new THREE.Group();
  // One set of materials for every shutter, so the houses' bake merges them all.
  shutterMats ??= {
    face: shutterFace(),
    head: new THREE.MeshStandardMaterial({ color: 0x5a5f66, roughness: 0.5, metalness: 0.6 }),
    notice: holidayNotice(),
  };
  const shutter = new THREE.Mesh(new THREE.BoxGeometry(width, 2.9, 0.06), shutterMats.face);
  shutter.position.set(0, 1.45, 0.03);
  shutter.castShadow = true;
  shutter.receiveShadow = true;
  const head = new THREE.Mesh(new THREE.BoxGeometry(width + 0.2, 0.32, 0.3), shutterMats.head);
  head.position.set(0, 3.06, 0.1);
  // The notice is its own panel (not part of the shutter's texture), so it keeps its proportions and
  // stays sharp on shutters of every width.
  const noticeW = Math.min(1.9, width - 0.2);
  const notice = new THREE.Mesh(new THREE.PlaneGeometry(noticeW, (noticeW * NOTICE[1]) / NOTICE[0]), shutterMats.notice);
  notice.position.set(0, 1.5, 0.075);
  notice.receiveShadow = true;
  g.add(shutter, head, notice);
  return g;
}

function shutterFace() {
  const [c, ctx] = canvas(256, 288);
  for (let y = 0; y < 288; y += 12) {
    ctx.fillStyle = y % 24 ? '#7d8288' : '#8f949a';
    ctx.fillRect(0, y, 256, 12);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(0, y + 10, 256, 2);
  }
  return new THREE.MeshStandardMaterial({ map: texture(c), roughness: 0.5, metalness: 0.6 });
}

/** The friendly sign on a closed shop: the shop is on holiday, the online shop is open. */
function holidayNotice() {
  const [W, H] = NOTICE;
  const [c, ctx] = canvas(W, H);
  ctx.fillStyle = '#f7f2ea';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#191741';
  ctx.lineWidth = 6;
  ctx.strokeRect(24, 24, W - 48, H - 48);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  /** One line of text, made smaller until it fits `max` pixels. */
  const line = (text: string, weight: number, size: number, y: number, color: string, max: number) => {
    do ctx.font = `${weight} ${size}px Archivo, Arial, sans-serif`;
    while (ctx.measureText(text).width > max && --size > 16);
    ctx.fillStyle = color;
    ctx.fillText(text, W / 2, y);
  };
  line('We are already', 800, 84, 106, '#191741', 680);
  line('in holidays.', 800, 84, 194, '#191741', 680);
  line('Come and visit', 700, 70, 308, '#4e4ed8', 680);
  line('our online shop.', 700, 70, 386, '#4e4ed8', 680);
  // A snowflake either side of the headline.
  ctx.strokeStyle = '#0bbfbf';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  for (const x of [120, W - 120]) {
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3;
      const [dx, dy] = [Math.cos(a), Math.sin(a)];
      ctx.beginPath();
      ctx.moveTo(x, 150);
      ctx.lineTo(x + dx * 42, 150 + dy * 42);
      // Two small branches on each arm.
      for (const s of [-1, 1]) {
        const b = a + (s * Math.PI) / 4;
        ctx.moveTo(x + dx * 24, 150 + dy * 24);
        ctx.lineTo(x + dx * 24 + Math.cos(b) * 14, 150 + dy * 24 + Math.sin(b) * 14);
      }
      ctx.stroke();
    }
  }
  // Paper, slightly self-lit so it reads like the lit shop windows at blue hour.
  const map = texture(c);
  return new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.35, roughness: 0.85 });
}
