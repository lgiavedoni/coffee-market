// Procedural 3D models of the store products (no model files). Each builder returns a group standing on
// y = 0, centred on x/z, in metres. The same models are rendered to PNG for the product cards.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { surface } from './textures.ts';

const std = (color: number, roughness = 0.5, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
const paint = (color: number) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.35, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.05 });
const glassMat = (tint = 0x0b0d12, opacity = 0.85) => new THREE.MeshPhysicalMaterial({ color: tint, roughness: 0.04, metalness: 0.2, clearcoat: 1, transparent: true, opacity });

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, pos: [number, number, number] = [0, 0, 0], rot: [number, number, number] = [0, 0, 0]) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...pos);
  m.rotation.set(...rot);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

let fabricNormal: THREE.Texture | undefined;
function fabric() {
  if (!fabricNormal) {
    fabricNormal = surface({ size: 128, color: [1, 1, 1], roughness: [0.8, 1], weave: 24, bump: 2, seed: 61 }).normalMap;
    fabricNormal.wrapS = fabricNormal.wrapT = THREE.RepeatWrapping;
    fabricNormal.repeat.set(4, 4);
  }
  return fabricNormal;
}
const cloth = (color: number) => std(color, 0.9, 0, { normalMap: fabric(), normalScale: new THREE.Vector2(0.5, 0.5) });

// ---- cars ------------------------------------------------------------------------------------------

function wheel(radius = 0.36, width = 0.25, rimColor = 0xc9ccd1) {
  const g = new THREE.Group();
  const tyre = mesh(new THREE.TorusGeometry(radius - 0.07, 0.085, 14, 36), std(0x111214, 0.85));
  tyre.scale.set(1, 1, width / 0.17);
  const rim = mesh(new THREE.CylinderGeometry(radius - 0.1, radius - 0.1, width * 0.7, 32), std(rimColor, 0.25, 0.9), [0, 0, 0], [Math.PI / 2, 0, 0]);
  const hub = mesh(new THREE.CylinderGeometry(0.05, 0.05, width * 0.8, 16), std(0x2a2c30, 0.3, 0.8), [0, 0, 0], [Math.PI / 2, 0, 0]);
  g.add(tyre, rim, hub);
  // Five spokes on the outer face, with dark gaps between them.
  const face = mesh(new THREE.CircleGeometry(radius - 0.1, 32), std(0x18191c, 0.5, 0.6), [0, 0, width * 0.36]);
  g.add(face);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const spoke = mesh(new THREE.BoxGeometry(0.06, radius - 0.12, 0.03), std(rimColor, 0.22, 0.95), [Math.sin(a) * (radius - 0.12) * 0.5, Math.cos(a) * (radius - 0.12) * 0.5, width * 0.37], [0, 0, -a]);
    g.add(spoke);
  }
  return g;
}

/** A four-door electric sedan (generic, no brand features). 4.8 m long, x forward. */
function sedan(color = 0x8d99a6, scale = 1) {
  const g = new THREE.Group();
  const body = new THREE.Shape(
    [[-2.4, 0.32], [-2.43, 0.6], [-2.25, 0.78], [-0.95, 0.93], [1.55, 0.98], [2.3, 0.9], [2.42, 0.62], [2.36, 0.32]].map(([x, y]) => new THREE.Vector2(x, y))
  );
  const bodyGeo = new THREE.ExtrudeGeometry(body, { depth: 1.62, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.08, bevelSegments: 4, curveSegments: 8 });
  bodyGeo.translate(0, 0, -0.81);
  g.add(mesh(bodyGeo, paint(color)));
  const cabin = new THREE.Shape([[-0.95, 0.9], [-0.32, 1.38], [0.85, 1.41], [1.55, 0.98]].map(([x, y]) => new THREE.Vector2(x, y)));
  const cabinGeo = new THREE.ExtrudeGeometry(cabin, { depth: 1.36, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 3 });
  cabinGeo.translate(0, 0, -0.68);
  g.add(mesh(cabinGeo, glassMat()));
  // Roof panel in body colour, pillars implied by the glass bevel.
  g.add(mesh(new RoundedBoxGeometry(1.05, 0.03, 1.28, 2, 0.015), paint(color), [0.26, 1.43, 0]));
  // Lights: a slim LED strip at each end.
  const head = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 0.95, 1).multiplyScalar(1.5) });
  const tail = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.05, 0.05).multiplyScalar(1.4) });
  for (const z of [-0.62, 0.62]) g.add(mesh(new THREE.BoxGeometry(0.06, 0.05, 0.42), head, [-2.5, 0.68, z]));
  g.add(mesh(new THREE.BoxGeometry(0.05, 0.05, 1.55), tail, [2.5, 0.8, 0]));
  // Dark lower sills and bumpers.
  g.add(mesh(new THREE.BoxGeometry(4.6, 0.12, 1.84), std(0x141518, 0.6), [0, 0.3, 0]));
  for (const [x, z] of [[-1.5, 0.84], [1.45, 0.84], [-1.5, -0.84], [1.45, -0.84]]) {
    const w = wheel();
    w.position.set(x, 0.36, z);
    if (z < 0) w.rotation.y = Math.PI;
    g.add(w);
  }
  g.scale.setScalar(scale);
  return g;
}

function alloyWheelDisplay() {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.08, 32), std(0x1c1d20, 0.35, 0.4), [0, 0.04, 0]));
  const w = wheel(0.42, 0.28, 0xd6d9de);
  w.position.set(0, 0.52, 0);
  w.rotation.y = 0.5;
  g.add(w);
  return g;
}

function kidsCar() {
  const g = sedan(0xb3121b, 0.3);
  return g;
}

// ---- apparel & sport -------------------------------------------------------------------------------

function leggings(color = 0x26244a) {
  const g = new THREE.Group();
  const mat = cloth(color);
  for (const s of [-1, 1]) {
    const pts = [new THREE.Vector2(0.075, 0), new THREE.Vector2(0.06, 0.32), new THREE.Vector2(0.075, 0.55), new THREE.Vector2(0.095, 0.82)];
    const leg = mesh(new THREE.LatheGeometry(pts, 20), mat, [s * 0.075, 0.05, 0], [0, 0, s * 0.03]);
    leg.scale.set(1, 1, 0.8);
    g.add(leg);
  }
  g.add(mesh(new THREE.CylinderGeometry(0.17, 0.165, 0.16, 24), mat, [0, 0.93, 0], [0, 0, 0], ));
  g.children[2].scale.set(1, 1, 0.72);
  // Hanger.
  const hanger = std(0x2b2b2e, 0.4, 0.6);
  g.add(mesh(new THREE.BoxGeometry(0.38, 0.02, 0.02), hanger, [0, 1.02, 0]));
  g.add(mesh(new THREE.TorusGeometry(0.035, 0.006, 6, 16, Math.PI * 1.4), hanger, [0, 1.08, 0]));
  return g;
}

function hoodieMannequin(color = 0x8fa08a) {
  const g = new THREE.Group();
  const stand = std(0x1d1d20, 0.35, 0.7);
  const form = std(0xece6da, 0.6);
  g.add(mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.04, 28), stand, [0, 0.02, 0]));
  g.add(mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.95, 10), stand, [0, 0.5, 0]));
  const mat = cloth(color);
  // Hoodie body: a slightly boxy torso with a kangaroo pocket and a ribbed hem.
  const torso = new THREE.LatheGeometry([0.175, 0.17, 0.172, 0.19, 0.195, 0.17, 0.1, 0.07].map((r, i, a) => new THREE.Vector2(r, (i / (a.length - 1)) * 0.64)), 28);
  const t = mesh(torso, mat, [0, 0.96, 0]);
  t.scale.set(1.08, 1, 0.74);
  g.add(t);
  g.add(mesh(new THREE.CylinderGeometry(0.178, 0.178, 0.05, 28), std(color, 0.95), [0, 0.985, 0], [0, 0, 0]));
  (g.children[g.children.length - 1] as THREE.Mesh).scale.set(1, 1, 0.65);
  g.add(mesh(new RoundedBoxGeometry(0.22, 0.11, 0.02, 2, 0.01), cloth(color), [0, 1.08, 0.112]));
  for (const x of [-0.035, 0.035]) g.add(mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.2, 6), std(0xe8e2d6, 0.8), [x, 1.42, 0.125]));
  // Sleeves hanging along the sides, cuffs at the hips.
  for (const s2 of [-1, 1]) {
    g.add(mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.56, 14), mat, [s2 * 0.215, 1.27, 0], [0, 0, s2 * 0.08]));
    g.add(mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.05, 14), std(color, 0.95), [s2 * 0.235, 0.98, 0], [0, 0, s2 * 0.08]));
  }
  // Mannequin neck and head, hood folded down behind the neck.
  g.add(mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.1, 16), form, [0, 1.63, 0]));
  const head = mesh(new THREE.SphereGeometry(0.095, 24, 18), form, [0, 1.76, 0]);
  head.scale.set(0.9, 1.12, 1);
  g.add(head);
  const hood = mesh(new THREE.TorusGeometry(0.1, 0.05, 10, 24, Math.PI * 1.2), mat, [0, 1.6, -0.03], [Math.PI / 2 + 0.5, 0, Math.PI * 0.9]);
  g.add(hood);
  g.add(mesh(new THREE.BoxGeometry(0.012, 0.5, 0.012), std(0xbfc2c6, 0.3, 0.9), [0, 1.3, 0.124]));
  return g;
}

function yogaMatBin() {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.3, 0.27, 0.55, 28, 1, true), std(0x8d7b66, 0.7, 0, { side: THREE.DoubleSide }), [0, 0.275, 0]));
  g.add(mesh(new THREE.CircleGeometry(0.27, 28), std(0x6d5d4c, 0.8), [0, 0.02, 0], [-Math.PI / 2, 0, 0]));
  const colors = [0x6359ff, 0x0bbfbf, 0xc8102e, 0x2f4f6f, 0xe8c690, 0x4a5a35];
  colors.forEach((c, i) => {
    const a = (i / colors.length) * Math.PI * 2;
    const mat = mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.66, 20), std(c, 0.85), [Math.cos(a) * 0.15, 0.55, Math.sin(a) * 0.15], [Math.sin(a) * 0.12, 0, -Math.cos(a) * 0.12]);
    g.add(mat);
  });
  return g;
}

function bottle(color = 0xc8102e) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.22, 24), std(color, 0.55, 0.2), [0, 0.11, 0]));
  g.add(mesh(new THREE.CylinderGeometry(0.03, 0.045, 0.03, 24), std(color, 0.55, 0.2), [0, 0.235, 0]));
  g.add(mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.04, 20), std(0x1c1c1f, 0.4, 0.3), [0, 0.27, 0]));
  return g;
}

function bottleTrio() {
  const g = new THREE.Group();
  [0xc8102e, 0x0bbfbf, 0x2b2b2e].forEach((c, i) => {
    const b = bottle(c);
    b.position.set((i - 1) * 0.12, 0, 0);
    g.add(b);
  });
  return g;
}

// ---- beauty ----------------------------------------------------------------------------------------

function perfume() {
  const g = new THREE.Group();
  g.add(mesh(new RoundedBoxGeometry(0.11, 0.13, 0.06, 4, 0.02), glassMat(0xf2d29a, 0.55), [0, 0.065, 0]));
  g.add(mesh(new RoundedBoxGeometry(0.085, 0.1, 0.04, 3, 0.015), std(0xc98a2b, 0.15, 0, { transparent: true, opacity: 0.85 }), [0, 0.06, 0]));
  g.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.02, 12), std(0xc9a45c, 0.2, 1), [0, 0.14, 0]));
  g.add(mesh(new RoundedBoxGeometry(0.05, 0.05, 0.05, 3, 0.01), std(0xc9a45c, 0.18, 1), [0, 0.17, 0]));
  return g;
}

function lipstickStand() {
  const g = new THREE.Group();
  g.add(mesh(new RoundedBoxGeometry(0.42, 0.06, 0.16, 3, 0.02), std(0x111111, 0.3, 0.2), [0, 0.03, 0]));
  const shades = [0x8c1d18, 0xb5302a, 0xd9607a, 0x6e1f22, 0xc8102e, 0xa35a4a];
  shades.forEach((c, i) => {
    const x = (i - 2.5) * 0.065;
    g.add(mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.06, 16), std(0xc9a45c, 0.2, 1), [x, 0.09, 0]));
    const bullet = mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.035, 16), std(c, 0.35), [x, 0.135, 0]);
    g.add(bullet);
    g.add(mesh(new THREE.SphereGeometry(0.011, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), std(c, 0.35), [x, 0.152, 0], [0.5, 0, 0]));
  });
  return g;
}

function serum() {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.03, 0.032, 0.1, 24), glassMat(0x8a4b12, 0.8), [0, 0.05, 0]));
  g.add(mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.025, 20), std(0x111111, 0.4), [0, 0.112, 0]));
  g.add(mesh(new THREE.SphereGeometry(0.02, 16, 12), std(0x111111, 0.5), [0, 0.14, 0], [0, 0, 0]));
  g.children[2].scale.set(1, 1.4, 1);
  return g;
}

// ---- sound -----------------------------------------------------------------------------------------

function headphonesOnStand() {
  const g = new THREE.Group();
  const alu = std(0xb9b4ab, 0.28, 0.9);
  const leather = std(0x3a2c22, 0.6);
  g.add(mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.02, 24), alu, [0, 0.01, 0]));
  g.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 10), alu, [0, 0.16, 0]));
  g.add(mesh(new THREE.TorusGeometry(0.095, 0.014, 10, 32, Math.PI), leather, [0, 0.3, 0]));
  for (const s of [-1, 1]) {
    g.add(mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.03, 28), alu, [s * 0.098, 0.24, 0], [0, 0, Math.PI / 2]));
    g.add(mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.022, 28), leather, [s * 0.075, 0.24, 0], [0, 0, Math.PI / 2]));
  }
  return g;
}

function floorSpeaker() {
  const g = new THREE.Group();
  const alu = std(0xc9c4bb, 0.25, 0.9);
  const grille = std(0x2b2a2c, 0.95, 0, { normalMap: fabric(), normalScale: new THREE.Vector2(0.8, 0.8) });
  g.add(mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.05, 32), alu, [0, 0.025, 0]));
  const body = new THREE.LatheGeometry([0.13, 0.15, 0.155, 0.14, 0.11, 0.08].map((r, i, a) => new THREE.Vector2(r, 0.05 + (i / (a.length - 1)) * 1.05)), 32);
  g.add(mesh(body, grille));
  g.add(mesh(new THREE.CylinderGeometry(0.085, 0.08, 0.06, 32), alu, [0, 1.13, 0]));
  return g;
}

function portableSpeaker() {
  const g = new THREE.Group();
  const alu = std(0xd8d2c6, 0.3, 0.85);
  g.add(mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 40), alu, [0, 0.11, 0], [Math.PI / 2, 0, 0]));
  g.add(mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.062, 40), std(0x3a3a3c, 0.9, 0, { normalMap: fabric(), normalScale: new THREE.Vector2(0.6, 0.6) }), [0, 0.11, 0.002], [Math.PI / 2, 0, 0]));
  g.add(mesh(new THREE.TorusGeometry(0.06, 0.008, 6, 20, Math.PI), std(0x6b4a2b, 0.6), [0, 0.215, 0]));
  return g;
}

const BUILDERS: Record<string, () => THREE.Group> = {
  'bmw-electric-sedan': () => sedan(),
  'bmw-alloy-wheel': alloyWheelDisplay,
  'bmw-kids-car': kidsCar,
  'lulu-leggings': () => {
    const g = new THREE.Group();
    [0x26244a, 0x4a5a35, 0x2b2b2e].forEach((c, i) => {
      const l = leggings(c);
      l.position.set((i - 1) * 0.42, 0, 0);
      g.add(l);
    });
    return g;
  },
  'lulu-hoodie': () => hoodieMannequin(),
  'lulu-yoga-mat': yogaMatBin,
  'lulu-bottle': bottleTrio,
  'sephora-perfume': perfume,
  'sephora-lipstick': lipstickStand,
  'sephora-serum': serum,
  'bo-headphones': headphonesOnStand,
  'bo-floor-speaker': floorSpeaker,
  'bo-portable-speaker': portableSpeaker,
};

export function buildProductModel(model: string): THREE.Group {
  const b = BUILDERS[model];
  if (!b) throw new Error(`No model for ${model}`);
  return b();
}
