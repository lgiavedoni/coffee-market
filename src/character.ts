// A procedural person: a joint hierarchy (hips → spine → chest → neck → head, shoulders → elbows,
// hips → knees → ankles) dressed in lathe-built clothes, animated by a speed-driven gait.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BAG_SIZE, bagGeometry } from './bags.ts';
import { logoPatchTexture } from './brand.ts';
import { surface } from './textures.ts';
import { angleDelta, clamp, damp, lerp } from './util.ts';

export interface Outfit {
  skin: number;
  hair: number;
  jacket: number;
  pants: number;
  boots: number;
  scarf?: number;
  /** beanie (small pompom), bobble (big pompom in `pompom` colour), cap (peaked), flatcap, earmuffs, headband. */
  hat?: 'beanie' | 'bobble' | 'cap' | 'flatcap' | 'earmuffs' | 'headband' | 'none';
  hatColor?: number;
  pompom?: number;
  apron?: number;
  height?: number;
  build?: number;
  basket?: boolean;
  cup?: boolean;
  /** Coat cut: hip-length jacket/sweater, knee-length coat, quilted puffer, hoodie. */
  coat?: 'jacket' | 'long' | 'puffer' | 'hoodie';
  /** Kept for older call sites: same as coat 'puffer'. */
  puffer?: boolean;
  longHair?: boolean;
  gloves?: number;
  glasses?: boolean;
  cane?: boolean;
  bag?: boolean;
  /** Backpack colour. */
  backpack?: number;
  headphones?: boolean;
  camera?: boolean;
  /** Embroidered commercetools logo on the chest. */
  patch?: boolean;
  shorts?: boolean;
  /** Child proportions: 0.68 of the height, a slightly larger head. */
  kid?: boolean;
}

/** Capsule-like limb hanging along -Y from its joint, tapering from r0 to r1. */
function limbGeometry(length: number, r0: number, r1: number, segments = 14): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 6;
  for (let i = 0; i <= steps; i++) {
    const a = -Math.PI / 2 + (i / steps) * (Math.PI / 2);
    pts.push(new THREE.Vector2(r1 * Math.cos(a) + 1e-4, -length + r1 * Math.sin(a)));
  }
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * (Math.PI / 2);
    pts.push(new THREE.Vector2(r0 * Math.cos(a) + 1e-4, r0 * Math.sin(a)));
  }
  return new THREE.LatheGeometry(pts, segments);
}

/** Torso from a radius profile, elliptical in section; optional puffer-jacket quilting. */
function torsoGeometry(profile: [number, number][], depth: number, quilt: boolean): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const [y0] = profile[0];
  const y1 = profile[profile.length - 1][0];
  const N = 40;
  for (let i = 0; i <= N; i++) {
    const y = lerp(y0, y1, i / N);
    let k = 0;
    while (k < profile.length - 2 && profile[k + 1][0] < y) k++;
    const [ya, ra] = profile[k];
    const [yb, rb] = profile[k + 1];
    const t = clamp((y - ya) / (yb - ya), 0, 1);
    let r = lerp(ra, rb, t * t * (3 - 2 * t));
    if (quilt && i > 1 && i < N - 4) r *= 1 + 0.035 * Math.abs(Math.sin(((y - y0) / 0.085) * Math.PI));
    pts.push(new THREE.Vector2(Math.max(1e-4, r), y));
  }
  const g = new THREE.LatheGeometry(pts, 28);
  g.scale(1, 1, depth);
  g.computeVertexNormals();
  return g;
}

let shared: { fabric: THREE.MeshStandardMaterial; smooth: THREE.MeshStandardMaterial } | undefined;
function sharedMaterials() {
  if (shared) return shared;
  const { knit } = getKit();
  shared = {
    fabric: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, normalMap: knit, normalScale: new THREE.Vector2(0.45, 0.45) }),
    smooth: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }),
  };
  return shared;
}

let kit: { knit: THREE.Texture; denim: THREE.Texture; wicker: THREE.MeshStandardMaterial } | undefined;
function getKit() {
  if (kit) return kit;
  const knit = surface({ size: 128, color: [1, 1, 1], roughness: [0.9, 1], weave: 10, bump: 3, seed: 2 }).normalMap;
  knit.wrapS = knit.wrapT = THREE.RepeatWrapping;
  knit.repeat.set(3, 3);
  const denim = surface({ size: 128, color: [1, 1, 1], roughness: [0.8, 0.95], weave: 22, bump: 1.5, seed: 4 }).normalMap;
  denim.wrapS = denim.wrapT = THREE.RepeatWrapping;
  denim.repeat.set(2, 4);
  const w = surface({ size: 128, color: [0.58, 0.42, 0.24], variation: 0.5, roughness: [0.7, 0.9], weave: 8, bump: 4, seed: 9 });
  for (const t of [w.map, w.normalMap, w.roughnessMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(4, 1);
  }
  const wicker = new THREE.MeshStandardMaterial({ map: w.map, normalMap: w.normalMap, roughnessMap: w.roughnessMap, side: THREE.DoubleSide });
  kit = { knit, denim, wicker };
  return kit;
}

const tmpV = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const upright = new THREE.Quaternion();

export class Character {
  readonly root = new THREE.Group();
  readonly hips = new THREE.Bone();
  readonly spine = new THREE.Bone();
  readonly chest = new THREE.Bone();
  readonly neck = new THREE.Bone();
  readonly head = new THREE.Bone();
  readonly arms: { shoulder: THREE.Bone; elbow: THREE.Bone; hand: THREE.Bone }[] = [];
  readonly legs: { hip: THREE.Bone; knee: THREE.Bone; ankle: THREE.Bone }[] = [];
  basket?: THREE.Group;
  private basketItems: THREE.Mesh[] = [];
  cup?: THREE.Group;
  /** Gait phase (radians) and smoothed speed (m/s). */
  phase = Math.random() * Math.PI * 2;
  speed = 0;
  private time = Math.random() * 100;
  private turnLean = 0;
  private lookYaw = 0;
  private lookPitch = 0;
  private wave = 0;
  private sip = 0;
  private scarfTail?: THREE.Mesh;
  onStep?: (side: 0 | 1, intensity: number) => void;
  readonly outfit: Outfit;

  constructor(outfit: Outfit) {
    this.outfit = outfit;
    const { knit, denim } = getKit();
    const puffer = outfit.coat === 'puffer' || !!outfit.puffer;
    const s = (outfit.height ?? 1) * (outfit.kid ? 0.68 : 1);
    const b = outfit.build ?? 1;
    const cache = new Map<string, THREE.MeshStandardMaterial>();
    const mat = (color: number, roughness: number, extra: THREE.MeshStandardMaterialParameters = {}) => {
      const k = `${color}|${roughness}|${Object.keys(extra).join(',')}`;
      let m = cache.get(k);
      if (!m) cache.set(k, (m = new THREE.MeshStandardMaterial({ color, roughness, ...extra })));
      return m;
    };
    const skin = mat(outfit.skin, 0.6);
    const jacket = mat(outfit.jacket, puffer ? 0.55 : 0.85, puffer ? {} : { normalMap: knit, normalScale: new THREE.Vector2(0.25, 0.25) });
    const dark = mat(0x1d1b22, 0.45);
    const pants = mat(outfit.pants, 0.85, { normalMap: denim, normalScale: new THREE.Vector2(0.4, 0.4) });
    const boots = mat(outfit.boots, 0.5);
    const hair = mat(outfit.hair, 0.7);
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, pos?: [number, number, number], rot?: [number, number, number], scale?: [number, number, number]) => {
      const mesh = new THREE.Mesh(geo, m);
      if (pos) mesh.position.set(...pos);
      if (rot) mesh.rotation.set(...rot);
      if (scale) mesh.scale.set(...scale);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };

    this.root.rotation.order = 'YXZ';
    this.root.scale.setScalar(s);
    this.root.add(this.hips);
    this.hips.position.y = 0.95;
    this.hips.add(this.spine);
    this.spine.position.y = 0.04;
    this.spine.add(this.chest);
    this.chest.position.y = 0.26;

    // Pelvis (trousers) and torso (jacket).
    add(this.hips, torsoGeometry([[-0.13, 0.125 * b], [-0.02, 0.14 * b], [0.06, 0.13 * b]], 0.64, false), pants);
    const torso = torsoGeometry(
      [[-0.21, 0.185 * b], [-0.05, 0.17 * b], [0.12, 0.172 * b], [0.3, 0.19 * b], [0.42, 0.175 * b], [0.47, 0.12], [0.5, 0.07]],
      0.66,
      puffer
    );
    add(this.spine, torso, jacket);
    // Hood folded at the back of the neck, a zip, and a darker hem band.
    add(this.spine, new THREE.TorusGeometry(0.1, 0.045, 10, 20, Math.PI * 1.15), jacket, [0, 0.47, -0.035], [Math.PI / 2 + 0.35, 0, Math.PI * 0.925], [1.15, 1, 1]);
    const trim = mat(new THREE.Color(outfit.jacket).multiplyScalar(0.55).getHex(), 0.7);
    add(this.spine, new THREE.BoxGeometry(0.012, 0.62, 0.01), trim, [0, 0.13, 0.66 * 0.18 * b + 0.004]);
    add(this.spine, torsoGeometry([[-0.215, 0.187 * b], [-0.17, 0.186 * b]], 0.665, false), trim);
    // Knee-length coat: a double-walled flared skirt on the hips, so the legs swing inside it.
    if (outfit.coat === 'long') {
      const top = 0.178 * b;
      const hem = 0.245 * b;
      const pts = [
        new THREE.Vector2(top, -0.06), new THREE.Vector2(top * 1.02, -0.16), new THREE.Vector2(hem * 0.97, -0.42), new THREE.Vector2(hem, -0.5),
        new THREE.Vector2(hem - 0.012, -0.505), new THREE.Vector2(hem * 0.97 - 0.012, -0.42), new THREE.Vector2(top * 1.02 - 0.012, -0.16), new THREE.Vector2(top - 0.012, -0.06),
      ].reverse();
      const skirt = new THREE.LatheGeometry(pts, 28);
      skirt.scale(1, 1, 0.82);
      add(this.hips, skirt, jacket);
      add(this.hips, new THREE.BoxGeometry(0.012, 0.42, 0.01), trim, [0, -0.28, hem * 0.82 + 0.003], [-0.1, 0, 0]);
    }
    if (outfit.apron) {
      const apron = add(this.spine, new THREE.CylinderGeometry(0.2 * b, 0.215 * b, 0.62, 24, 1, true, -1.05, 2.1), mat(outfit.apron, 0.9, { side: THREE.DoubleSide }), [0, 0.02, 0.012], undefined, [1, 1, 0.68]);
      apron.position.y = 0.0;
      add(this.spine, new THREE.TorusGeometry(0.17 * b, 0.008, 6, 30), mat(outfit.apron, 0.9), [0, 0.06, 0], [Math.PI / 2, 0, 0], [1, 0.67, 1]);
    }

    // Neck, head, face.
    this.chest.add(this.neck);
    this.neck.position.y = 0.26;
    add(this.neck, new THREE.CylinderGeometry(0.045, 0.05, 0.1, 12), skin, [0, 0.03, 0]);
    this.neck.add(this.head);
    this.head.position.y = 0.14;
    add(this.head, new THREE.SphereGeometry(0.1, 28, 22), skin, [0, 0, 0], undefined, [0.9, 1.12, 1.0]);
    add(this.head, new THREE.SphereGeometry(0.06, 16, 12), skin, [0, -0.058, 0.021], undefined, [1.1, 0.88, 1]); // jaw
    add(this.head, new THREE.SphereGeometry(0.016, 10, 8), skin, [0, -0.005, 0.1], undefined, [0.9, 1.2, 1.1]); // nose
    const eye = mat(0x1a1410, 0.25);
    for (const x of [-0.033, 0.033]) {
      add(this.head, new THREE.SphereGeometry(0.0125, 12, 10), eye, [x, 0.016, 0.086], undefined, [0.9, 1.15, 0.8]);
      add(this.head, new THREE.BoxGeometry(0.03, 0.006, 0.01), hair, [x, 0.043, 0.088], [0, 0, x > 0 ? -0.1 : 0.1]);
      add(this.head, new THREE.SphereGeometry(0.022, 10, 8), skin, [x * 2.75, 0.0, -0.005], undefined, [0.45, 1, 0.8]); // ears
    }
    // A small smile.
    add(this.head, new THREE.TorusGeometry(0.021, 0.0028, 6, 14, 1.9), mat(new THREE.Color(outfit.skin).multiplyScalar(0.42).getHex(), 0.7), [0, -0.029, 0.0925], [0.12, 0, Math.PI + (Math.PI - 1.9) / 2]);
    // Hair cap (back and sides), longer hair optional.
    // SphereGeometry phi: 0 → -x, π/2 → +z (face), π → +x, 3π/2 → -z (back).
    add(this.head, new THREE.SphereGeometry(0.106, 24, 10, 0, Math.PI * 2, 0, Math.PI * 0.36), hair, [0, 0.006, -0.004], undefined, [0.93, 1.13, 1.04]);
    add(this.head, new THREE.SphereGeometry(0.106, 24, 10, Math.PI * 0.95, Math.PI * 1.1, Math.PI * 0.3, Math.PI * 0.4), hair, [0, 0.006, -0.004], undefined, [0.93, 1.13, 1.04]);
    if (outfit.longHair) add(this.head, new THREE.CylinderGeometry(0.095, 0.08, 0.22, 16, 1, true, Math.PI * 0.55, Math.PI * 0.9), mat(outfit.hair, 0.75, { side: THREE.DoubleSide }), [0, -0.1, -0.01]);
    const hatColor = outfit.hatColor ?? 0xd9ccb4;
    if (outfit.hat === 'beanie' || outfit.hat === 'bobble') {
      const knitMat = mat(hatColor, 0.95, { normalMap: knit, normalScale: new THREE.Vector2(0.6, 0.6) });
      add(this.head, new THREE.SphereGeometry(0.112, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), knitMat, [0, 0.062, -0.006], [-0.1, 0, 0], [0.95, 1.08, 1.05]); // the brim sits above the eyebrows
      add(this.head, new THREE.CylinderGeometry(0.108, 0.108, 0.05, 24, 1, true), knitMat, [0, 0.07, -0.006], [-0.1, 0, 0], [0.96, 1, 1.06]).material = knitMat;
      const bobble = outfit.hat === 'bobble';
      const pom = bobble ? mat(outfit.pompom ?? hatColor, 0.95, { normalMap: knit, normalScale: new THREE.Vector2(0.6, 0.6) }) : knitMat;
      add(this.head, new THREE.SphereGeometry(bobble ? 0.058 : 0.038, 14, 10), pom, [0, bobble ? 0.205 : 0.19, -0.024]);
    } else if (outfit.hat === 'flatcap') {
      const capMat = mat(hatColor, 0.9, { normalMap: knit, normalScale: new THREE.Vector2(0.4, 0.4) });
      add(this.head, new THREE.SphereGeometry(0.114, 24, 10, 0, Math.PI * 2, 0, Math.PI * 0.36), capMat, [0, 0.03, -0.006], [0.12, 0, 0], [0.98, 0.78, 1.1]);
      add(this.head, new THREE.CylinderGeometry(0.082, 0.088, 0.012, 20, 1, false, -Math.PI / 2, Math.PI), capMat, [0, 0.052, 0.07], [0.22, 0, 0], [1, 1, 0.75]);
    } else if (outfit.hat === 'earmuffs') {
      const muff = mat(hatColor, 0.95, { normalMap: knit, normalScale: new THREE.Vector2(0.8, 0.8) });
      add(this.head, new THREE.TorusGeometry(0.112, 0.008, 6, 24, Math.PI), dark, [0, 0.0, -0.01], undefined, [0.95, 1.12, 1]);
      for (const x of [-0.098, 0.098]) add(this.head, new THREE.SphereGeometry(0.038, 12, 10), muff, [x, -0.005, -0.004], undefined, [0.6, 1, 1]);
    } else if (outfit.hat === 'headband') {
      add(this.head, new THREE.TorusGeometry(0.1, 0.014, 8, 28), mat(hatColor, 0.8), [0, 0.045, -0.004], [Math.PI / 2, 0, 0], [0.95, 1.07, 1]);
    } else if (outfit.hat === 'cap') {
      const capMat = mat(hatColor, 0.8);
      add(this.head, new THREE.SphereGeometry(0.11, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.45), capMat, [0, 0.03, 0], undefined, [0.96, 1.05, 1.05]);
      add(this.head, new THREE.CylinderGeometry(0.09, 0.09, 0.008, 20, 1, false, -Math.PI / 2, Math.PI), capMat, [0, 0.05, 0.06], [0.12, 0, 0], [1, 1, 0.9]);
    }
    if (outfit.headphones) {
      add(this.head, new THREE.TorusGeometry(0.116, 0.011, 6, 24, Math.PI), dark, [0, 0.0, -0.005], undefined, [0.95, 1.14, 1]);
      for (const x of [-0.1, 0.1]) add(this.head, new THREE.CylinderGeometry(0.034, 0.034, 0.03, 16), dark, [x, -0.005, -0.004], [0, 0, Math.PI / 2]);
    }
    if (outfit.glasses) {
      for (const x of [-0.033, 0.033]) add(this.head, new THREE.TorusGeometry(0.02, 0.0035, 6, 16), dark, [x, 0.02, 0.094]);
      add(this.head, new THREE.BoxGeometry(0.026, 0.004, 0.004), dark, [0, 0.022, 0.097]);
    }
    if (outfit.scarf !== undefined) {
      const scarf = mat(outfit.scarf, 0.95, { normalMap: knit, normalScale: new THREE.Vector2(0.7, 0.7) });
      add(this.chest, new THREE.TorusGeometry(0.075, 0.04, 10, 24), scarf, [0, 0.25, 0.005], [Math.PI / 2 - 0.15, 0, 0], [1, 0.85, 1]);
      this.scarfTail = add(this.chest, new THREE.BoxGeometry(0.075, 0.3, 0.025), scarf, [0.05, 0.1, 0.125], [0.12, 0, 0.05]);
      this.scarfTail.geometry.translate(0, -0.13, 0);
      this.scarfTail.position.y = 0.24;
    }

    // Arms (index 0 = left = +x, 1 = right = -x).
    for (const side of [1, -1]) {
      const shoulder = new THREE.Bone();
      shoulder.position.set(0.205 * side * b, 0.18, 0);
      this.chest.add(shoulder);
      add(shoulder, new THREE.SphereGeometry(0.058 * b, 14, 10), jacket, [-0.012 * side, -0.02, 0]);
      add(shoulder, limbGeometry(0.29, 0.06 * b, 0.05 * b), jacket);
      const elbow = new THREE.Bone();
      elbow.position.y = -0.29;
      shoulder.add(elbow);
      add(elbow, limbGeometry(0.24, 0.05 * b, 0.042 * b), jacket);
      add(elbow, new THREE.CylinderGeometry(0.046, 0.044, 0.04, 12), jacket, [0, -0.235, 0]); // cuff
      const hand = new THREE.Bone();
      hand.position.y = -0.255;
      elbow.add(hand);
      const glove = outfit.gloves !== undefined ? mat(outfit.gloves, 0.9, { normalMap: knit, normalScale: new THREE.Vector2(0.6, 0.6) }) : puffer ? mat(0x2a2a2e, 0.6) : skin;
      add(hand, new THREE.SphereGeometry(0.042, 12, 10), glove, [0, -0.05, 0.005], undefined, [0.72, 1.35, 1.05]);
      add(hand, new THREE.SphereGeometry(0.018, 8, 6), glove, [side * 0.028, -0.03, 0.02]); // thumb
      // A walking cane in the right hand, reaching the ground.
      if (side === -1 && outfit.cane) add(hand, new THREE.CylinderGeometry(0.012, 0.012, 0.86, 8), mat(0x4a2e1a, 0.5), [0, -0.46, 0.05], [0.05, 0, 0]);
      this.arms.push({ shoulder, elbow, hand });
    }
    // Legs.
    for (const side of [1, -1]) {
      const hip = new THREE.Bone();
      hip.position.set(0.085 * side * b, -0.03, 0);
      this.hips.add(hip);
      add(hip, limbGeometry(0.42, 0.07 * b, 0.056), pants);
      const knee = new THREE.Bone();
      knee.position.y = -0.42;
      hip.add(knee);
      add(knee, limbGeometry(0.4, 0.058, 0.046), outfit.shorts ? skin : pants);
      const ankle = new THREE.Bone();
      ankle.position.y = -0.42;
      knee.add(ankle);
      // Boot: shaft + rounded foot with a darker sole.
      add(ankle, new THREE.CylinderGeometry(0.056, 0.058, 0.13, 14), boots, [0, 0.02, 0]);
      const foot = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), boots);
      foot.scale.set(0.95, 0.75, 2.05);
      foot.position.set(0, -0.04, 0.055);
      foot.castShadow = true;
      ankle.add(foot);
      add(ankle, new THREE.BoxGeometry(0.105, 0.022, 0.26), mat(0x1b1612, 0.7), [0, -0.075, 0.05]);
      this.legs.push({ hip, knee, ankle });
    }

    // Things carried on the body.
    if (outfit.bag) {
      const leather = mat(0x6b4a2b, 0.55);
      add(this.hips, new THREE.BoxGeometry(0.24, 0.2, 0.07), leather, [-0.235 * b, -0.12, 0.02], [0, 0, 0.06]);
      for (const z of [1, -1]) add(this.spine, new THREE.BoxGeometry(0.022, 0.66, 0.008), mat(0x5a3a22, 0.6), [0.0, 0.17, z * (0.66 * 0.185 * b + 0.006)], [0, 0, -0.62]);
    }
    if (outfit.backpack !== undefined) {
      const pack = mat(outfit.backpack, 0.75);
      add(this.spine, new THREE.BoxGeometry(0.26, 0.34, 0.13), pack, [0, 0.24, -0.165 * b], [0.05, 0, 0]);
      for (const x of [-0.075, 0.075]) add(this.spine, new THREE.BoxGeometry(0.03, 0.34, 0.012), pack, [x * b, 0.28, 0.66 * 0.19 * b + 0.006], [-0.08, 0, 0]);
    }
    if (outfit.camera) {
      add(this.spine, new THREE.BoxGeometry(0.11, 0.075, 0.055), dark, [0, 0.14, 0.66 * 0.18 * b + 0.035]);
      add(this.spine, new THREE.CylinderGeometry(0.024, 0.026, 0.04, 14), mat(0x8a8f96, 0.3), [0, 0.14, 0.66 * 0.18 * b + 0.07], [Math.PI / 2, 0, 0]);
    }

    this.skin();
    if (outfit.kid) this.head.scale.setScalar(1.16);
    if (outfit.basket) this.buildBasket();
    if (outfit.cup) this.buildCup();
    if (outfit.patch) this.buildPatch();
    if (outfit.camera) this.buildFlash();
  }

  /** The embroidered logo on the chest: its own small mesh (it carries a texture). */
  private buildPatch() {
    const tex = logoPatchTexture();
    if (!tex) return;
    const patch = new THREE.Mesh(new THREE.PlaneGeometry(0.105, 0.03), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, transparent: true }));
    const b = this.outfit.build ?? 1;
    patch.position.set(-0.075 * b, 0.05, 0.66 * 0.19 * b * 1.03 + 0.008);
    patch.rotation.y = -0.18;
    this.chest.add(patch);
  }

  /** The tourist's camera flash: a tiny, very bright sphere the bloom turns into a burst. */
  flash?: THREE.Mesh;
  private buildFlash() {
    const b = this.outfit.build ?? 1;
    this.flash = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1).multiplyScalar(40) }));
    this.flash.position.set(0.035, 0.175, 0.66 * 0.18 * b + 0.07);
    this.flash.visible = false;
    this.spine.add(this.flash);
  }

  /**
   * Fold every rigid part into one SkinnedMesh (each vertex follows the joint it hangs from), grouped by
   * material: a person costs a handful of draw calls instead of dozens, which matters for shadow passes.
   */
  private skin() {
    this.root.updateMatrixWorld(true);
    const rootInv = this.root.matrixWorld.clone().invert();
    const bones: THREE.Bone[] = [];
    // Two shared materials for everybody: knitted/woven fabric (normal-mapped) and smooth (skin, leather,
    // nylon). Each part's colour goes into vertex colours.
    const byClass: Record<'fabric' | 'smooth', THREE.BufferGeometry[]> = { fabric: [], smooth: [] };
    const parts: THREE.Mesh[] = [];
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh && o !== this.scarfTail && o.parent instanceof THREE.Bone) parts.push(o);
    });
    const c = new THREE.Color();
    for (const m of parts) {
      const bone = m.parent as THREE.Bone;
      let bi = bones.indexOf(bone);
      if (bi < 0) bi = bones.push(bone) - 1;
      let g = m.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(rootInv, m.matrixWorld));
      if (g.index) g = g.toNonIndexed();
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      const n = g.attributes.position.count;
      const idx = new Uint16Array(n * 4);
      const w = new Float32Array(n * 4);
      const col = new Float32Array(n * 3);
      const mat = m.material as THREE.MeshStandardMaterial;
      c.copy(mat.color);
      for (let i = 0; i < n; i++) {
        idx[i * 4] = bi;
        w[i * 4] = 1;
        col[i * 3] = c.r;
        col[i * 3 + 1] = c.g;
        col[i * 3 + 2] = c.b;
      }
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(w, 4));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      byClass[mat.normalMap ? 'fabric' : 'smooth'].push(g);
      m.removeFromParent();
    }
    // Every joint is a bone even if nothing hangs from it directly.
    for (const b of [this.hips, this.spine, this.chest, this.neck, this.head, ...this.arms.flatMap((a) => [a.shoulder, a.elbow, a.hand]), ...this.legs.flatMap((l) => [l.hip, l.knee, l.ankle])])
      if (!bones.includes(b)) bones.push(b);
    const { fabric, smooth } = sharedMaterials();
    const geos: THREE.BufferGeometry[] = [];
    const mats: THREE.Material[] = [];
    if (byClass.fabric.length) geos.push(mergeGeometries(byClass.fabric, false)!), mats.push(fabric);
    if (byClass.smooth.length) geos.push(mergeGeometries(byClass.smooth, false)!), mats.push(smooth);
    const mesh = new THREE.SkinnedMesh(mergeGeometries(geos, true)!, mats);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.root.add(mesh);
    this.root.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(bones));
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.4);
  }

  private buildBasket() {
    const { wicker } = getKit();
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.13, 0.17, 24, 3, true), wicker);
    body.scale.set(1, 1, 0.72);
    body.castShadow = true;
    const bottom = new THREE.Mesh(new THREE.CircleGeometry(0.13, 24), wicker);
    bottom.rotation.x = -Math.PI / 2;
    bottom.position.y = -0.084;
    bottom.scale.set(1, 0.72, 1);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.012, 6, 32), wicker);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.085;
    rim.scale.set(1, 0.72, 1);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.011, 6, 24, Math.PI), wicker);
    handle.position.y = 0.085;
    handle.castShadow = true;
    g.add(body, bottom, rim, handle);
    // Hang from the left forearm by the top of the handle.
    g.position.set(0.0, -0.12, 0.03);
    this.arms[0].elbow.add(g);
    this.basket = g;
  }

  private buildCup() {
    const g = new THREE.Group();
    const cupMat = new THREE.MeshStandardMaterial({ color: 0xf1ede4, roughness: 0.5 });
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.03, 0.11, 18), cupMat);
    cup.castShadow = true;
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.0405, 0.035, 0.045, 18), new THREE.MeshStandardMaterial({ color: 0x8a5a33, roughness: 0.9 }));
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.012, 18), new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.6 }));
    lid.position.y = 0.06;
    g.add(cup, sleeve, lid);
    g.position.set(0, -0.08, 0.03);
    this.arms[1].hand.add(g);
    this.cup = g;
  }

  /** Put a small bag (with the product's front material) into the basket. Returns its world position. */
  addToBasket(materials: THREE.Material[]): THREE.Vector3 | undefined {
    if (!this.basket) return undefined;
    const i = this.basketItems.length;
    if (i >= 10) return this.basket.getWorldPosition(new THREE.Vector3());
    const m = new THREE.Mesh(bagGeometry(), materials);
    m.scale.setScalar(0.5);
    const col = i % 3;
    const row = Math.floor(i / 3);
    m.position.set((col - 1) * 0.085, -0.08 + row * 0.03, (row % 2 ? 0.02 : -0.02));
    m.rotation.set(-0.15 + row * 0.1, (col - 1) * 0.3, (col - 1) * -0.15);
    m.castShadow = true;
    this.basket.add(m);
    this.basketItems.push(m);
    return m.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, BAG_SIZE.h * 0.25, 0));
  }

  clearBasket() {
    for (const m of this.basketItems) m.removeFromParent();
    this.basketItems = [];
  }

  get basketCount() {
    return this.basketItems.length;
  }

  waveHello() {
    this.wave = 2.6;
  }

  /**
   * Advance the animation. `speed` is the ground speed in m/s, `turn` the yaw rate (rad/s),
   * `look` an optional world point to turn the head towards.
   */
  update(dt: number, speed: number, turn: number, look?: THREE.Vector3) {
    this.time += dt;
    this.speed = damp(this.speed, speed, 10, dt);
    const v = this.speed;
    const size = this.root.scale.x;
    const walk = clamp(v / (1.6 * size), 0, 1);
    const run = clamp((v - 2.0) / 2.4, 0, 1);
    const stride = lerp(1.35, 2.7, run) * size;
    const prev = this.phase;
    this.phase += (v / stride) * Math.PI * 2 * dt;
    // Footfalls: left at π/2, right at 3π/2 (heel strike when the leg is furthest forward).
    if (walk > 0.15 && this.onStep) {
      const a = Math.floor((prev - Math.PI / 2) / Math.PI);
      const b = Math.floor((this.phase - Math.PI / 2) / Math.PI);
      if (b > a) this.onStep((b & 1) as 0 | 1, lerp(0.6, 1, run));
    }
    const p = this.phase;
    const sp = Math.sin(p);
    const t = this.time;
    const idle = 1 - walk;

    // Legs.
    const thighAmp = 0.42 * walk + 0.32 * run;
    this.legs.forEach((leg, i) => {
      const ph = p + i * Math.PI;
      const fwd = Math.sin(ph); // + = leg forward
      const swing = Math.max(0, Math.cos(ph + 0.35)); // leg travelling forward → knee folds
      const thigh = -fwd * thighAmp - run * 0.18 * swing;
      const knee = walk * (0.08 + 0.62 * swing * (0.75 + 0.6 * run)) + run * 0.9 * swing + 0.04 * idle;
      leg.hip.rotation.x = thigh;
      leg.knee.rotation.x = knee;
      leg.ankle.rotation.x = -(thigh + knee) * 0.75 + walk * 0.25 * Math.max(0, -Math.sin(ph + 0.4)) - 0.02;
      leg.hip.rotation.z = (i ? -1 : 1) * 0.02 * idle;
    });

    // Pelvis: double-frequency bob, sway, twist; run lowers and adds bounce.
    const bob = walk * 0.022 * Math.cos(2 * p) + run * 0.05 * Math.abs(Math.sin(p)) - run * 0.05;
    this.hips.position.y = 0.95 + bob + idle * 0.004 * Math.sin(t * 1.3);
    this.hips.position.x = walk * 0.018 * sp * (1 - run) + idle * 0.01 * Math.sin(t * 0.45);
    this.hips.rotation.y = 0.14 * sp * walk;
    this.hips.rotation.z = -0.04 * Math.sin(p) * walk * (1 - run) + idle * 0.015 * Math.sin(t * 0.45);

    // Upper body: counter-twist, forward lean with speed, breathing, lean into turns.
    this.spine.rotation.y = -0.22 * sp * walk;
    this.spine.rotation.x = 0.04 * walk + 0.2 * run + idle * 0.015 * Math.sin(t * 1.7);
    this.chest.scale.set(1 + idle * 0.008 * Math.sin(t * 1.7), 1, 1 + idle * 0.01 * Math.sin(t * 1.7));
    this.turnLean = damp(this.turnLean, clamp(-turn * v * 0.035, -0.18, 0.18), 6, dt);
    this.root.rotation.z = this.turnLean;

    // Arms swing against the legs; elbows fold when running.
    this.wave = Math.max(0, this.wave - dt);
    const waving = clamp(this.wave, 0, 1) * clamp((2.6 - this.wave) * 4, 0, 1);
    this.sip = Math.max(0, this.sip - dt);
    if (this.outfit.cup && this.sip <= 0 && Math.random() < dt * 0.08) this.sip = 3;
    const sipping = Math.sin(clamp(this.sip / 3, 0, 1) * Math.PI);
    this.arms.forEach((arm, i) => {
      const side = i === 0 ? 1 : -1;
      const opposite = Math.sin(p + i * Math.PI);
      let swing = opposite * (0.38 * walk + 0.55 * run);
      let elbow = -(0.18 + 0.12 * walk + 1.25 * run);
      let abduct = side * (0.1 + 0.04 * idle * Math.sin(t * 1.7) + 0.06 * run);
      if (i === 0 && this.basket) {
        swing *= 0.25;
        elbow = -1.45;
        abduct = side * 0.16;
      }
      if (i === 1 && this.outfit.cane) {
        swing = opposite * 0.18 * walk;
        elbow = -0.25;
        abduct = side * 0.12;
      }
      if (i === 1 && this.outfit.cup) {
        swing *= 0.3;
        elbow = lerp(-1.15, -2.3, sipping);
        swing -= 0.25 * sipping;
      }
      if (i === 1 && waving > 0) {
        abduct = lerp(abduct, -2.5, waving);
        swing = lerp(swing, -0.3, waving);
        elbow = lerp(elbow, -0.5 + 0.35 * Math.sin(t * 12), waving);
      }
      arm.shoulder.rotation.set(swing, 0, abduct);
      arm.elbow.rotation.x = elbow;
      arm.hand.rotation.x = 0.1 * walk;
    });

    // Keep the basket hanging upright whatever the forearm does.
    if (this.basket) {
      this.basket.parent!.getWorldQuaternion(tmpQ);
      upright.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, this.root.rotation.y);
      this.basket.quaternion.copy(tmpQ.invert().multiply(upright));
      this.basket.rotation.z += Math.sin(p) * 0.08 * walk;
    }
    if (this.scarfTail) this.scarfTail.rotation.x = 0.12 + 0.3 * walk * (0.5 + 0.5 * run) + 0.05 * Math.sin(p * 2);

    // Head: look at a point of interest, otherwise ahead; slight nod while walking.
    let yaw = 0;
    let pitch = 0.04 * Math.sin(2 * p) * walk;
    if (look) {
      this.head.getWorldPosition(tmpV);
      const dx = look.x - tmpV.x;
      const dz = look.z - tmpV.z;
      const dist = Math.hypot(dx, dz);
      yaw = clamp(angleDelta(this.root.rotation.y, Math.atan2(dx, dz)), -1.1, 1.1);
      pitch += clamp(-Math.atan2(look.y - tmpV.y, dist), -0.5, 0.6);
    }
    this.lookYaw = damp(this.lookYaw, yaw, 5, dt);
    this.lookPitch = damp(this.lookPitch, pitch, 5, dt);
    this.neck.rotation.y = this.lookYaw * 0.35;
    this.head.rotation.y = this.lookYaw * 0.65;
    this.head.rotation.x = this.lookPitch;
  }
}
