// The plaza at blue hour: sky, reflections, cobblestones, surrounding houses, street lamps, festoon
// lights, the tree, benches and tables, falling snow. Stalls are placed by main.ts from the catalog.
import * as THREE from 'three';
import type { Colliders } from './collision.ts';
import { bake } from './merge.ts';
import { GROUND_FLOOR, buildStore, closedShutter, type BuiltStore } from './storefronts.ts';
import { STORES, type DemoProduct, type StoreId, type StoreInfo } from './store-products.ts';
import { stallMaterials } from './stall.ts';
import { cobblestones, facade, pbr, surface, type FacadeSpec } from './textures.ts';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { canvas, noise, normalFromHeight, rng, texture } from './util.ts';

export const MOON_DIR = new THREE.Vector3(-0.35, 0.62, -0.7).normalize();
const SUNSET_DIR = new THREE.Vector3(0.9, -0.08, -0.45).normalize();

// ---- sky -----------------------------------------------------------------------------------------

const skyVertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww;
  }`;

const skyFragment = /* glsl */ `
  varying vec3 vDir;
  uniform vec3 uMoon;
  uniform vec3 uSunset;
  uniform float uTime;
  uniform float uStars;
  float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 x) {
    vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 zenith = vec3(0.006, 0.012, 0.035);
    vec3 mid = vec3(0.025, 0.045, 0.11);
    vec3 horizon = vec3(0.11, 0.1, 0.16);
    vec3 col = mix(horizon, mid, smoothstep(-0.02, 0.22, h));
    col = mix(col, zenith, smoothstep(0.18, 0.85, h));
    // Afterglow of the set sun, and the warm haze of the town near the horizon.
    vec2 dh = normalize(d.xz + 1e-5);
    float toward = max(dot(dh, normalize(uSunset.xz)), 0.0);
    col += vec3(0.55, 0.2, 0.08) * pow(toward, 4.0) * exp(-max(h, 0.0) * 10.0);
    col += vec3(0.12, 0.06, 0.03) * exp(-max(h, 0.0) * 14.0);
    // Moon and halo.
    float m = dot(d, uMoon);
    col += vec3(1.0, 0.96, 0.88) * smoothstep(0.99985, 0.99992, m) * 6.0;
    col += vec3(0.25, 0.3, 0.45) * pow(max(m, 0.0), 300.0) * 0.6 + vec3(0.08, 0.1, 0.16) * pow(max(m, 0.0), 18.0);
    // Stars, fading towards the horizon.
    vec3 sp = d * 260.0;
    vec3 cell = floor(sp);
    float r = hash(cell);
    float star = step(0.9975, r) * smoothstep(0.35, 0.0, length(fract(sp) - 0.5));
    col += vec3(0.8, 0.85, 1.0) * star * (0.6 + 0.4 * sin(uTime * (1.0 + r * 3.0) + r * 40.0)) * smoothstep(0.08, 0.4, h) * uStars;
    // Thin cloud banks catching the town's light from below.
    float c = fbm(vec3(d.xz / max(h + 0.15, 0.05) * 1.4, uTime * 0.01));
    float cover = smoothstep(0.5, 0.78, c) * smoothstep(0.0, 0.12, h) * (1.0 - smoothstep(0.5, 0.95, h));
    col = mix(col, vec3(0.07, 0.065, 0.085) + vec3(0.1, 0.05, 0.02) * (1.0 - h), cover * 0.75);
    col = mix(col, vec3(0.03, 0.03, 0.04), smoothstep(0.0, -0.15, h));
    gl_FragColor = vec4(col, 1.0);
  }`;

export function skyMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: skyVertex,
    fragmentShader: skyFragment,
    uniforms: { uMoon: { value: MOON_DIR }, uSunset: { value: SUNSET_DIR }, uTime: { value: 0 }, uStars: { value: 1 } },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
}

/** Image-based light: the sky plus warm blobs standing in for the market's lights. */
function environment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const envScene = new THREE.Scene();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMaterial());
  (sky.material as THREE.ShaderMaterial).uniforms.uStars.value = 0;
  envScene.add(sky);
  const warm = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.6, 0.3).multiplyScalar(3) });
  const r = rng(5);
  for (let i = 0; i < 26; i++) {
    const a = r() * Math.PI * 2;
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.6 + r() * 1.2, 12, 8), warm);
    b.position.set(Math.cos(a) * 14, 2 + r() * 6, Math.sin(a) * 14);
    envScene.add(b);
  }
  const ground = new THREE.Mesh(new THREE.CircleGeometry(48, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.05, 0.04, 0.035) }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.5;
  envScene.add(ground);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(envScene, 0.02).texture;
  pmrem.dispose();
  return env;
}

// ---- world ---------------------------------------------------------------------------------------

export interface World {
  scene: THREE.Scene;
  sky: THREE.Mesh;
  snow: THREE.Points;
  update(dt: number, camera: THREE.Camera): void;
  /** Positions in front of the counters and at tables that wandering shoppers walk between. */
  restSpots: THREE.Vector3[];
  tree: THREE.Object3D;
  lamps: THREE.Object3D[];
  /** Walk-in stores around the plaza, in world coordinates. */
  stores: WorldStore[];
}

export interface WorldStore {
  info: StoreInfo;
  built: BuiltStore;
  /** World positions: door centre (on the shopfront), a point just outside it, and the products. */
  door: THREE.Vector3;
  outside: THREE.Vector3;
  items: { product: DemoProduct; anchor: THREE.Vector3; reach: number; ring: number; object: THREE.Object3D }[];
  lights: THREE.Vector3[];
  yaw: number;
  /** Is a world point inside the store's room? */
  contains(p: THREE.Vector3): boolean;
}

export function buildWorld(renderer: THREE.WebGLRenderer, colliders: Colliders): World {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05070d);
  scene.fog = new THREE.FogExp2(new THREE.Color(0.035, 0.04, 0.062), 0.012);
  scene.environment = environment(renderer);
  scene.environmentIntensity = 0.85;

  const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 48, 24), skyMaterial());
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  scene.add(sky);

  // Blue-hour ambient and moonlight (the only shadow-casting light covering the whole plaza).
  scene.add(new THREE.HemisphereLight(new THREE.Color(0.32, 0.4, 0.62), new THREE.Color(0.2, 0.14, 0.11), 1.25));
  const moon = new THREE.DirectionalLight(new THREE.Color(0.62, 0.72, 1.0), 0.85);
  moon.position.copy(MOON_DIR).multiplyScalar(40);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  Object.assign(moon.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 100 });
  moon.shadow.bias = -0.0004;
  moon.shadow.normalBias = 0.03;
  moon.shadow.radius = 3;
  scene.add(moon, moon.target);

  // Ground: wet cobblestones, 3 m per texture tile, with a large-scale tint so the tiling doesn't show.
  const cobble = cobblestones(1024, 11);
  const groundMat = pbr(cobble, [56, 56], { color: 0xffffff, normalScale: new THREE.Vector2(1.1, 1.1) });
  const macro = surface({ size: 256, color: [1, 1, 1], variation: 0.9, scale: 2, roughness: [0, 1], seed: 77 }).map;
  macro.wrapS = macro.wrapT = THREE.RepeatWrapping;
  groundMat.onBeforeCompile = (shader) => {
    shader.uniforms.macroMap = { value: macro };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D macroMap;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         float macroV = texture2D(macroMap, vMapUv * 0.017).r;
         float macroW = texture2D(macroMap, vMapUv * 0.006 + 0.37).g;
         diffuseColor.rgb *= mix(0.7, 1.18, macroV) * mix(0.85, 1.08, macroW);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         roughnessFactor = clamp(roughnessFactor * mix(0.75, 1.25, texture2D(macroMap, vMapUv * 0.009 + 0.5).b), 0.06, 1.0);`
      );
  };
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Snow banked against the houses.
  const snowMaps = surface({ color: [0.88, 0.9, 0.95], variation: 0.1, roughness: [0.55, 0.85], bump: 5, scale: 5, sparkle: 0.003, seed: 41 });
  const snowMat = pbr(snowMaps, [8, 1]);
  const bank = (x: number, z: number, len: number, yaw: number) => {
    const g = new THREE.BoxGeometry(len, 0.5, 1.6, Math.ceil(len * 3), 1, 6);
    const p = g.attributes.position as THREE.BufferAttribute;
    const n = noise();
    for (let i = 0; i < p.count; i++) {
      const lz = Math.max(-1, Math.min(1, p.getZ(i) / 0.8)); // -1 wall side … +1 plaza side
      if (p.getY(i) > 0) {
        const hgt = 0.05 + 0.32 * (1 - (lz * 0.5 + 0.5) ** 1.6) * (0.6 + 0.8 * n.at(p.getX(i) * 9 + x, 3));
        p.setY(i, hgt);
      } else p.setY(i, -0.02);
    }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, snowMat);
    m.position.set(x, 0, z);
    m.rotation.y = yaw;
    m.receiveShadow = true;
    scene.add(m);
  };

  // ---- houses around the plaza -----------------------------------------------------------------
  const houses = new THREE.Group();
  const plasters = ['#c9a77c', '#b8644a', '#d8cba8', '#8fa08a', '#c48f5a', '#a9b4bd', '#d9b98c', '#9c6b54'];
  const trims = ['#efe6d2', '#e8dcc0', '#f3ecdc', '#ddd2bb'];
  const shutters = ['#3e5a4a', '#5b3426', '#2f4258', undefined];
  const shops = [
    { color: '#2d4a3a', name: 'Bäckerei', lit: true },
    { color: '#5a1f1a', name: 'Antiquariat', lit: true },
    { color: '#1f2f4a', name: 'Apotheke', lit: false },
    { color: '#3b2a1a', name: 'Rösterei 1902', lit: true },
    { color: '#4a3a1a', name: 'Café am Markt', lit: true },
  ];
  // Stores around the plaza belong to brands commercetools lists as customers (commercetools.com/
  // customers/directory, read December 2026). Names as commercetools writes them; no logo artwork.
  const fascia = ['#1f2f2a', '#26244a', '#3a1f1f', '#1d2733', '#2a2a2a', '#3b2a1a'];
  let fasciaIndex = 0;
  // Names marked with a store id are open: you can walk in (src/storefronts.ts); the others are closed.
  const openIds: Record<string, StoreId> = { BMW: 'bmw', lululemon: 'lululemon', Sephora: 'sephora', 'Bang & Olufsen': 'bang-olufsen' };
  const store = (name: string) => ({ color: fascia[fasciaIndex++ % fascia.length], name, lit: true, brand: true, open: openIds[name] });
  const plazaStores = {
    north: ['John Lewis', 'BMW', 'Ulta Beauty', 'lululemon', 'Chanel'].map(store),
    west: ['L.L.Bean', 'Bang & Olufsen', 'Specsavers', 'Clarks'].map(store),
    east: ['PetSmart', 'JD Sports', 'Sephora', 'Panasonic'].map(store),
    south: ['Five Below', 'REWE', 'Screwfix', 'Woolworths'].map(store),
  };
  const stores: WorldStore[] = [];
  const houseFronts: { x: number; z: number; len: number; yaw: number }[] = [];
  const roofSnow = stallMaterials().snow;
  const roofDark = new THREE.MeshStandardMaterial({ color: 0x2a2220, roughness: 0.8 });
  const r = rng(2024);
  let houseSeed = 1;
  type Shop = NonNullable<FacadeSpec['shop']>;
  /** `stores`: shops for the houses whose centre is within `visible` of the row's middle (the rest are hidden). */
  const row = (x0: number, x1: number, frontZ: number, yaw: number, queue: Shop[] = [], visible = Infinity) => {
    // Build along local x at local z = 0 (front facing +z), then rotate/translate.
    const g = new THREE.Group();
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    /** Row-local (x, z) → world (x, z): the row group is rotated by yaw around the origin. */
    const toWorld = (lx: number, lz: number) => new THREE.Vector3(lx * cos + (lz + frontZ) * sin, 0, -lx * sin + (lz + frontZ) * cos);
    let x = x0;
    // Neighbouring houses share one collider (no seams between them to squeeze through); a walk-in
    // store's own walls break the run.
    let run: [number, number] | undefined;
    const flush = () => {
      if (!run) return;
      const c = toWorld((run[0] + run[1]) / 2, -5);
      colliders.box(c.x, c.z, run[1] - run[0], 10, yaw, 20);
      run = undefined;
    };
    while (x < x1 - 0.5) {
      let w = 6.5 + r() * 4;
      // An open store needs room for its showroom.
      if (Math.abs(x + 5) < visible && queue[0]?.open && x1 - x >= 14) w = 10;
      if (x1 - x - w < 4) w = x1 - x;
      const cx = x + w / 2;
      x += w;
      const floors = 2 + Math.floor(r() * 3);
      const h = 4.2 + floors * 3.1 + 0.8;
      const depth = 10;
      const spec: FacadeSpec = {
        widthM: w,
        heightM: h,
        floors,
        bays: Math.max(2, Math.round(w / 2.6)),
        plaster: plasters[Math.floor(r() * plasters.length)],
        trim: trims[Math.floor(r() * trims.length)],
        shutters: shutters[Math.floor(r() * shutters.length)],
        shop: Math.abs(cx) < visible && queue.length ? queue.shift() : r() < 0.45 ? shops[Math.floor(r() * shops.length)] : undefined,
        seed: houseSeed++,
      };
      const f = facade(spec);
      const front = new THREE.MeshStandardMaterial({ map: f.map, emissiveMap: f.emissiveMap, emissive: 0xffffff, emissiveIntensity: 1.6, roughnessMap: f.roughnessMap, roughness: 1, metalness: 0 });
      const plain = new THREE.MeshStandardMaterial({ color: new THREE.Color(spec.plaster).multiplyScalar(0.7), roughness: 0.95 });
      const openId = spec.shop?.open;
      // A walk-in store keeps only the floors above its ground-floor room as a solid block.
      const base = openId ? GROUND_FLOOR : 0;
      const bodyGeo = new THREE.BoxGeometry(w, h - base, depth);
      // Faces: +x, -x, +y, -y, +z (front), -z. Two materials → three draw groups instead of six.
      bodyGeo.clearGroups();
      bodyGeo.addGroup(0, 24, 0);
      bodyGeo.addGroup(24, 6, 1);
      bodyGeo.addGroup(30, 6, 0);
      if (base) {
        // The facade texture spans the full height: map only its upper part onto the shorter block.
        const uv = bodyGeo.attributes.uv as THREE.BufferAttribute;
        const v0 = base / h;
        for (let k = 16; k < 20; k++) uv.setY(k, v0 + uv.getY(k) * (1 - v0));
      }
      const body = new THREE.Mesh(bodyGeo, [plain, front]);
      body.position.set(cx, base + (h - base) / 2, -depth / 2);
      body.receiveShadow = true;
      body.castShadow = true;
      g.add(body);
      if (openId) {
        flush();
        const info = STORES[openId];
        const built = buildStore(info, w, depth);
        built.group.position.set(cx, 0, 0);
        g.add(built.group);
        for (const b of built.colliders) {
          const c = toWorld(cx + b.x, b.z);
          colliders.box(c.x, c.z, b.w, b.d, yaw, b.h, b.camera, b.solid ?? true);
        }
        for (const c0 of built.circles) {
          const c = toWorld(cx + c0.x, c0.z);
          colliders.circle(c.x, c.z, c0.r, 1.5);
        }
        const room = { cx, w, depth };
        stores.push({
          info,
          built,
          door: toWorld(cx, 0),
          outside: toWorld(cx, 1.6),
          items: built.items.map((it) => {
            const a = toWorld(cx + it.anchor.x, it.anchor.z);
            a.y = it.anchor.y;
            return { product: it.product, anchor: a, reach: it.reach, ring: it.ring, object: it.object };
          }),
          lights: built.lights.map((l) => toWorld(cx + l.x, l.z).setY(l.y)),
          yaw,
          contains: (p) => {
            // World → row-local: undo the rotation, then the front-line offset.
            const lx = p.x * cos - p.z * sin;
            const lz = p.x * sin + p.z * cos - frontZ;
            return Math.abs(lx - room.cx) < room.w / 2 - 0.25 && lz < -0.15 && lz > -room.depth + 0.25;
          },
        });
        colliders.ceiling(toWorld(cx, -depth / 2), w, depth, yaw, GROUND_FLOOR - 0.3);
      } else {
        run = run ? [run[0], cx + w / 2] : [cx - w / 2, cx + w / 2];
        if (spec.shop?.brand) {
          const shutter = closedShutter(Math.min(2.8, w * 0.32));
          shutter.position.set(cx, 0, 0);
          g.add(shutter);
        }
        if (Math.abs(cx) < visible) houseFronts.push({ ...toWorld(cx, 0.8), len: w, yaw });
      }
      // Cornice ledges give the facade some relief.
      const ledge = new THREE.MeshStandardMaterial({ color: new THREE.Color(spec.trim).multiplyScalar(0.8), roughness: 0.8 });
      for (const ly of [h - 0.2, 4.0]) {
        const l = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 0.22, 0.35), ledge);
        l.position.set(cx, ly, 0.12);
        g.add(l);
      }
      // Gabled or hipped roof covered in snow.
      const ridge = 2.2 + r() * 1.4;
      const roofShape = new THREE.Shape([new THREE.Vector2(-depth / 2 - 0.4, 0), new THREE.Vector2(depth / 2 + 0.4, 0), new THREE.Vector2(0, ridge)]);
      const roofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: w + 0.3, bevelEnabled: false });
      roofGeo.translate(0, 0, -(w + 0.3) / 2);
      const roof = new THREE.Mesh(roofGeo, [roofSnow, roofDark]);
      roof.rotation.y = Math.PI / 2;
      roof.position.set(cx, h, -depth / 2);
      roof.castShadow = true;
      g.add(roof);
      if (r() < 0.6) {
        const ch = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.6, 0.6), plain);
        ch.position.set(cx + (r() - 0.5) * w * 0.6, h + ridge * 0.6, -depth / 2 - 1.5);
        g.add(ch);
      }
      // A canvas awning over some shop fronts.
      if (spec.shop && r() < 0.7) {
        const aw = new THREE.Mesh(
          new THREE.PlaneGeometry(w * 0.8, 1.3),
          new THREE.MeshStandardMaterial({ color: new THREE.Color(spec.shop.color).multiplyScalar(1.4), roughness: 0.9, side: THREE.DoubleSide })
        );
        aw.position.set(cx, 3.55, 0.55);
        aw.rotation.x = -1.1;
        aw.castShadow = true;
        g.add(aw);
      }
    }
    flush();
    g.rotation.y = yaw;
    // Move the row's front line to frontZ (in the rotated frame).
    g.position.copy(new THREE.Vector3(0, 0, frontZ).applyAxisAngle(THREE.Object3D.DEFAULT_UP, yaw));
    houses.add(g);
  };
  // North (front faces +z), south (faces -z), west (faces +x), east (faces -x). The south row leaves a
  // gap for the entrance street, which recedes into the fog behind the arch.
  const southWest = plazaStores.south.slice(0, 2);
  const southEast = plazaStores.south.slice(2);
  row(-32, 32, -19, 0, plazaStores.north, 21);
  row(-32, -3.2, -19.5, Math.PI, southWest, 21);
  row(3.2, 32, -19.5, Math.PI, southEast, 21);
  row(-19, 19, -22.5, Math.PI / 2, plazaStores.west);
  row(-19, 19, -22.5, -Math.PI / 2, plazaStores.east);
  // The side rows stop 0.5 m short of the south row: close those corners.
  for (const sx of [-1, 1]) colliders.box(sx * 27.5, 19.25, 10, 0.9, 0, 20);
  const unplaced = [...plazaStores.north, ...southWest, ...southEast, ...plazaStores.west, ...plazaStores.east];
  if (unplaced.length) console.warn(`No storefront left for: ${unplaced.map((x) => x.name).join(', ')}`);
  row(-52, -29.5, -3.2, Math.PI / 2);
  row(29.5, 52, -3.2, -Math.PI / 2);
  row(-9, 9, -52, Math.PI);
  scene.add(houses);
  // Walk-in stores bake themselves (their doors and turntable must keep moving).
  bake(houses, scene, { skip: (o) => !!o.userData.noBake, dedupe: true });
  houses.updateMatrixWorld(true);
  for (const st of stores) scene.attach(st.built.group); // keep them when the (now empty) row groups go
  scene.remove(houses);
  // Snow banked against the houses that face the plaza (not in front of a store's door).
  for (const f of houseFronts) {
    bank(f.x, f.z, f.len, f.yaw);
    colliders.box(f.x, f.z, f.len, 1.3, f.yaw, 0.4, false);
  }
  colliders.bounds = { minX: -33, maxX: 33, minZ: -30, maxZ: 19 };

  // Entrance arch over the gap in the south row.
  const iron = new THREE.MeshStandardMaterial({ color: 0x1c1c1f, roughness: 0.45, metalness: 0.85 });
  const arch = new THREE.Group();
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 4.6, 12), iron);
    post.position.set(s * 3, 2.3, 0);
    post.castShadow = true;
    arch.add(post);
  }
  const curve = new THREE.Mesh(new THREE.TorusGeometry(3, 0.07, 8, 40, Math.PI), iron);
  curve.position.y = 4.4;
  curve.scale.set(1, 0.35, 1);
  arch.add(curve);
  const [ac, actx] = canvas(1024, 192);
  actx.fillStyle = '#16120e';
  actx.fillRect(0, 0, 1024, 192);
  actx.strokeStyle = '#c9a45c';
  actx.lineWidth = 8;
  actx.strokeRect(10, 10, 1004, 172);
  actx.fillStyle = '#f0d9a0';
  actx.font = `700 96px 'Iowan Old Style', Georgia, serif`;
  actx.textAlign = 'center';
  actx.textBaseline = 'middle';
  actx.fillText('COFFEE MARKET', 512, 100);
  const archTex = texture(ac);
  const archSign = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.79, 0.08), [iron, iron, iron, iron, new THREE.MeshStandardMaterial({ map: archTex, emissive: 0xffffff, emissiveMap: archTex, emissiveIntensity: 0.6, roughness: 0.6 }), new THREE.MeshStandardMaterial({ map: archTex, emissive: 0xffffff, emissiveMap: archTex, emissiveIntensity: 0.6, roughness: 0.6 })]);
  archSign.position.set(0, 4.2, 0);
  arch.add(archSign);
  arch.position.set(0, 0, 18.6);
  scene.add(arch);
  colliders.box(0, 21, 6.4, 4, 0, 0.01, false); // street is off-limits; arch posts:
  colliders.circle(-3, 18.6, 0.2);
  colliders.circle(3, 18.6, 0.2);

  // ---- street lamps --------------------------------------------------------------------------------
  const lamps: THREE.Object3D[] = [];
  const lampGlass = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.55, 0.22).multiplyScalar(4) });
  const lampAt = (x: number, z: number, shadow: boolean) => {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.5, 12), iron);
    base.position.y = 0.25;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 3.6, 10), iron);
    pole.position.y = 2.2;
    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.13, 0.45, 6), lampGlass);
    lantern.position.y = 4.15;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.25, 6), iron);
    cap.position.y = 4.5;
    const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.14, 0.47, 6, 1, true), new THREE.MeshStandardMaterial({ color: 0x1c1c1f, wireframe: true }));
    cage.position.y = 4.15;
    for (const m of [base, pole, cap]) m.castShadow = true;
    g.add(base, pole, lantern, cap, cage);
    if (!shadow) {
      // Corner lamps only glow; the four central ones light the plaza and cast shadows.
      g.position.set(x, 0, z);
      scene.add(g);
      bake(g, g);
      colliders.circle(x, z, 0.25);
      lamps.push(g);
      return;
    }
    const light = new THREE.SpotLight(0xffae62, 95, 24, 1.25, 0.85, 2);
    light.position.set(0, 4.05, 0);
    light.target.position.set(0, 0, 0);
    {
      light.castShadow = true;
      light.shadow.mapSize.set(1024, 1024);
      light.shadow.bias = -0.0006;
      light.shadow.normalBias = 0.04;
      light.shadow.radius = 4;
      light.shadow.camera.near = 0.3;
      light.shadow.camera.far = 20;
    }
    g.add(light, light.target);
    g.position.set(x, 0, z);
    scene.add(g);
    bake(g, g);
    colliders.circle(x, z, 0.25);
    lamps.push(g);
  };
  lampAt(-6.2, -6.6, true);
  lampAt(6.2, -6.6, true);
  lampAt(-5.0, 5.0, true);
  lampAt(5.0, 5.0, true);
  lampAt(-17.5, -13.5, false);
  lampAt(17.5, -13.5, false);
  lampAt(-17.5, 13.8, false);
  lampAt(17.5, 13.8, false);

  // ---- festoon lights across the plaza -------------------------------------------------------------
  const bulbs: THREE.Matrix4[] = [];
  const bulbColors: THREE.Color[] = [];
  const wirePts: THREE.Vector3[][] = [];
  const festoon = (a: THREE.Vector3, b: THREE.Vector3, sag: number) => {
    const n = Math.round(a.distanceTo(b) / 0.75);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const p = a.clone().lerp(b, t);
      p.y -= sag * 4 * t * (1 - t);
      pts.push(p);
      if (i > 0 && i < n) {
        bulbs.push(new THREE.Matrix4().makeTranslation(p.x, p.y - 0.09, p.z));
        const k = 0.85 + r() * 0.3;
        bulbColors.push(new THREE.Color(1, 0.5 * k, 0.17 * k).multiplyScalar(2.6 + r() * 1.4));
      }
    }
    wirePts.push(pts);
  };
  const H = 7.2;
  for (const x of [-14, -7, 0, 7, 14]) festoon(new THREE.Vector3(x, H, -18.9), new THREE.Vector3(x * 0.6, H, 18.4), 2.0);
  for (const z of [-10, -2, 6, 13]) festoon(new THREE.Vector3(-22.3, H, z), new THREE.Vector3(22.3, H, z * 0.8), 2.2);
  const bulbGeo = new THREE.SphereGeometry(0.055, 10, 8);
  bulbGeo.scale(1, 1.3, 1);
  const bulbMesh = new THREE.InstancedMesh(bulbGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), bulbs.length);
  bulbs.forEach((m, i) => {
    bulbMesh.setMatrixAt(i, m);
    bulbMesh.setColorAt(i, bulbColors[i]);
  });
  scene.add(bulbMesh);
  const wireMat = new THREE.MeshStandardMaterial({ color: 0x0d0d0d, roughness: 0.6 });
  for (const pts of wirePts) scene.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 3, 0.008, 4), wireMat));

  // ---- the tree ----------------------------------------------------------------------------------------
  // Drooping tiers of jagged, needle-textured branches with snow on top; bulbs sit on the branch tips and
  // their warm light is baked into the needles (a per-vertex glow) instead of costing real lights.
  const tree = new THREE.Group();
  const [, nctx] = canvas(256, 256);
  nctx.fillStyle = '#808080';
  nctx.fillRect(0, 0, 256, 256);
  const nr = rng(17);
  for (let i = 0; i < 2600; i++) {
    const x = nr() * 256;
    const y = nr() * 256;
    const l = 6 + nr() * 10;
    const a = Math.PI / 2 + (nr() - 0.5) * 0.9;
    nctx.strokeStyle = `rgba(${nr() < 0.5 ? 255 : 0},${nr() < 0.5 ? 255 : 0},${nr() < 0.5 ? 255 : 0},0.5)`;
    nctx.lineWidth = 1 + nr();
    nctx.beginPath();
    nctx.moveTo(x, y);
    nctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    nctx.stroke();
  }
  const nh = new Float32Array(256 * 256);
  const nd = nctx.getImageData(0, 0, 256, 256).data;
  for (let i = 0; i < nh.length; i++) nh[i] = nd[i * 4] / 255;
  const needleNormal = texture(normalFromHeight(nh, 256, 256, 2.5), { srgb: false, repeat: [6, 2] });
  const needles = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, envMapIntensity: 0.35, normalMap: needleNormal, normalScale: new THREE.Vector2(1.2, 1.2), side: THREE.DoubleSide });
  needles.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.45, 0.14) * vGlow * 0.12;');
  };
  const treeH = 8.2;
  const tiers = 13;
  const n2 = noise();
  const radiusAt = (y: number) => Math.max(0.12, 2.75 * Math.pow(1 - (y - 0.8) / (treeH - 0.6), 1.05));
  const lightsN = 300;
  const bulbPos: THREE.Vector3[] = [];
  for (let i = 0; i < lightsN; i++) {
    const t = Math.pow(nr(), 0.8);
    const y = 1.0 + (1 - t) * (treeH - 1.6);
    const a = i * 2.39996 + nr() * 0.4;
    const rad = radiusAt(y) * (0.92 + nr() * 0.1) + 0.04;
    bulbPos.push(new THREE.Vector3(Math.cos(a) * rad, y - 0.08, Math.sin(a) * rad));
  }
  const treeGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    const base = 0.8 + t * (treeH - 1.9);
    const h = 1.5 - t * 0.6;
    const radius = radiusAt(base) * 1.04;
    const geo = new THREE.ConeGeometry(radius, h, 72, 4, true);
    geo.rotateY(nr() * Math.PI);
    const p = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(p.count * 3);
    const glow = new Float32Array(p.count);
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k);
      const y = p.getY(k);
      const z = p.getZ(k);
      const ang = Math.atan2(z, x);
      const rim = (h / 2 - y) / h; // 0 at the tip, 1 at the rim
      const tips = 0.5 + 0.5 * Math.sin(ang * (11 + (i % 3)) + i * 1.7);
      const jag = 1 + (0.2 * tips + 0.1 * (n2.at(ang * 40 + i * 20, y * 25) - 0.5)) * rim;
      const droop = rim * rim * (0.32 + 0.2 * tips);
      p.setXYZ(k, x * jag, y - droop + base + h / 2, z * jag);
      // Snow settles on the upper side of each tier, more towards the top of the tree.
      const snow = Math.max(0, n2.at(ang * 30 + i * 9, y * 9 + i) - 0.56) * 1.8 * (0.25 + 0.75 * (1 - rim)) * (0.5 + 0.5 * t);
      const g = 0.012 + 0.03 * n2.at(ang * 50, y * 40 + i) + 0.012 * tips;
      colors[k * 3] = g * 0.3 + snow * 0.75;
      colors[k * 3 + 1] = g + snow * 0.78;
      colors[k * 3 + 2] = g * 0.42 + snow * 0.85;
    }
    geo.computeVertexNormals();
    const tmp = new THREE.Vector3();
    for (let k = 0; k < p.count; k++) {
      tmp.fromBufferAttribute(p, k);
      let gsum = 0;
      for (const b of bulbPos) {
        const d2 = tmp.distanceToSquared(b);
        if (d2 < 1) gsum += Math.exp(-d2 / 0.06);
      }
      glow[k] = Math.min(1.4, gsum * 0.6) + 0.04;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('glow', new THREE.BufferAttribute(glow, 1));
    treeGeos.push(geo.toNonIndexed());
  }
  const foliage = new THREE.Mesh(mergeGeometries(treeGeos, false)!, needles);
  foliage.castShadow = true;
  foliage.receiveShadow = true;
  tree.add(foliage);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 1.4, 12), new THREE.MeshStandardMaterial({ color: 0x3a2618, roughness: 0.9 }));
  trunk.position.y = 0.7;
  tree.add(trunk);
  const treeBulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), lightsN);
  const mm = new THREE.Matrix4();
  bulbPos.forEach((b, i) => {
    mm.makeTranslation(b.x, b.y, b.z);
    treeBulbs.setMatrixAt(i, mm);
    treeBulbs.setColorAt(i, new THREE.Color(1, 0.6, 0.28).multiplyScalar(2.2 + nr() * 1.6));
  });
  tree.add(treeBulbs);
  const star = new THREE.Mesh(
    new THREE.ExtrudeGeometry(
      new THREE.Shape(Array.from({ length: 10 }, (_, i) => new THREE.Vector2(Math.sin((i * Math.PI) / 5) * (i % 2 ? 0.16 : 0.38), Math.cos((i * Math.PI) / 5) * (i % 2 ? 0.16 : 0.38)))),
      { depth: 0.08, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02 }
    ),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.72, 0.3).multiplyScalar(4) })
  );
  star.position.y = treeH + 0.55;
  tree.add(star);
  const treeLight = new THREE.PointLight(0xffb060, 10, 9, 2);
  treeLight.position.set(0, 2.6, 3.6);
  tree.add(treeLight);
  // Presents and a low fence.
  const ribbon = new THREE.MeshStandardMaterial({ color: 0xd8b45a, roughness: 0.35, metalness: 0.4 });
  const wraps = [0x8c1d18, 0x1f4a33, 0xe8e0d0, 0x1f2f4a, 0xb5522b];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + r() * 0.4;
    const s = 0.25 + r() * 0.25;
    const gift = new THREE.Mesh(new THREE.BoxGeometry(s, s * (0.7 + r() * 0.5), s), new THREE.MeshStandardMaterial({ color: wraps[i % wraps.length], roughness: 0.5 }));
    gift.position.set(Math.cos(a) * (1.35 + r() * 0.4), gift.geometry.parameters.height / 2, Math.sin(a) * (1.35 + r() * 0.4));
    gift.rotation.y = r() * 3;
    gift.castShadow = true;
    const band = new THREE.Mesh(new THREE.BoxGeometry(s * 1.02, gift.geometry.parameters.height * 1.02, s * 0.15), ribbon);
    gift.add(band);
    tree.add(gift);
  }
  const fenceMat = stallMaterials().trim;
  const fence = new THREE.Group();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const a2 = ((i + 1) / 16) * Math.PI * 2;
    const R = 2.75;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.6, 0.1), fenceMat);
    post.position.set(Math.cos(a) * R, 0.3, Math.sin(a) * R);
    fence.add(post);
    const len = 2 * R * Math.sin(Math.PI / 16);
    for (const y of [0.25, 0.5]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.06, 0.04), fenceMat);
      rail.position.set(((Math.cos(a) + Math.cos(a2)) / 2) * R, y, ((Math.sin(a) + Math.sin(a2)) / 2) * R);
      rail.rotation.y = -(a + a2) / 2 + Math.PI / 2;
      fence.add(rail);
    }
  }
  tree.add(fence);
  tree.position.set(0, 0, -1);
  scene.add(tree);
  // Bake the static parts of the tree (cones, trunk, presents, fence); bulbs and star stay separate.
  bake(tree, tree, { skip: (o) => o === star || o === treeBulbs || o === foliage });
  colliders.circle(0, -1, 2.85, 9, true);

  // ---- benches and standing tables -----------------------------------------------------------------
  const restSpots: THREE.Vector3[] = [];
  const wood = stallMaterials().top;
  const bench = (x: number, z: number, yaw: number) => {
    const g = new THREE.Group();
    for (let k = 0; k < 3; k++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.04, 0.12), wood);
      slat.position.set(0, 0.45, -0.14 + k * 0.14);
      g.add(slat);
    }
    for (let k = 0; k < 2; k++) {
      const back = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.1, 0.035), wood);
      back.position.set(0, 0.62 + k * 0.16, -0.25);
      back.rotation.x = -0.15;
      g.add(back);
    }
    for (const s of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.45, 0.5), iron);
      leg.position.set(s * 0.75, 0.225, -0.02);
      g.add(leg);
      const legB = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.45, 0.05), iron);
      legB.position.set(s * 0.75, 0.68, -0.27);
      g.add(legB);
    }
    // A cap of snow on the seat.
    const sn = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.03, 0.36), snowMat);
    sn.position.set(0, 0.485, 0);
    sn.scale.set(1, 1, 1);
    g.add(sn);
    g.position.set(x, 0, z);
    g.rotation.y = yaw;
    for (const c of g.children) c.castShadow = true;
    scene.add(g);
    bake(g, g);
    colliders.box(x, z, 1.9, 0.65, yaw, 0.9, false);
  };
  bench(-4.3, 3.3, Math.atan2(4.3, -4.3) + Math.PI);
  bench(4.3, 3.3, Math.atan2(-4.3, -4.3) + Math.PI);
  bench(-4.6, -5.3, Math.atan2(4.6, 4.3));
  bench(4.6, -5.3, Math.atan2(-4.6, 4.3));

  const table = (x: number, z: number) => {
    const g = new THREE.Group();
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.04, 24), wood);
    top.position.y = 1.08;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.06, 10), iron);
    stem.position.y = 0.53;
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.28, 0.04, 16), iron);
    foot.position.y = 0.02;
    const cupMat = stallMaterials().ceramic;
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.032, 0.09, 14), cupMat);
    cup.position.set(0.12, 1.145, 0.05);
    const snowTop = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.36, 0.02, 20), snowMat);
    snowTop.position.set(-0.05, 1.105, -0.04);
    g.add(top, stem, foot, cup, snowTop);
    for (const m of [top, stem, cup]) m.castShadow = true;
    g.position.set(x, 0, z);
    scene.add(g);
    bake(g, g);
    colliders.circle(x, z, 0.4, 1.1);
    restSpots.push(new THREE.Vector3(x + 0.65, 0, z), new THREE.Vector3(x - 0.65, 0, z));
  };
  table(-14.5, 6.5);
  table(14.5, 6.5);
  table(-3, 12.5);
  table(9.8, -9.5);
  table(-9.8, -9.5);

  // ---- falling snow ------------------------------------------------------------------------------------
  const flakes = 9000;
  const pos = new Float32Array(flakes * 3);
  const seed = new Float32Array(flakes);
  for (let i = 0; i < flakes; i++) {
    pos[i * 3] = r() * 50;
    pos[i * 3 + 1] = r() * 22;
    pos[i * 3 + 2] = r() * 50;
    seed[i] = r();
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  snowGeo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const snowShader = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uPx: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float seed;
      uniform float uTime; uniform vec3 uCam; uniform float uPx;
      varying float vAlpha; varying float vWarm;
      void main() {
        vec3 box = vec3(50.0, 22.0, 50.0);
        vec3 p = position;
        p.y -= uTime * (0.55 + seed * 0.5);
        p.x += sin(uTime * (0.4 + seed) + seed * 30.0) * 0.6 + uTime * 0.25;
        p.z += cos(uTime * (0.3 + seed * 0.7) + seed * 50.0) * 0.5;
        // Wrap the field around the camera.
        vec3 origin = uCam - box * 0.5;
        p = mod(p - origin, box) + origin;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = -mv.z;
        gl_PointSize = uPx * (0.018 + seed * 0.02) * 900.0 / d;
        vAlpha = smoothstep(0.4, 2.0, d) * (1.0 - smoothstep(18.0, 26.0, d)) * step(0.0, p.y);
        // No snow indoors: below the eaves, flakes behind the house fronts are hidden (the street gap in the
        // south row stays open).
        float behind = max(max(step(22.4, abs(p.x)), step(p.z, -18.9)), step(19.4, p.z) * step(3.2, abs(p.x)));
        vAlpha *= 1.0 - behind * step(p.y, 5.0);
        // Flakes near the lights catch warm light.
        vWarm = smoothstep(9.0, 3.0, p.y) * 0.5 + 0.2;
      }`,
    fragmentShader: /* glsl */ `
      varying float vAlpha; varying float vWarm;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.1, d) * vAlpha;
        if (a < 0.01) discard;
        vec3 cold = vec3(0.55, 0.62, 0.8);
        vec3 warm = vec3(1.0, 0.75, 0.5);
        gl_FragColor = vec4(mix(cold, warm, vWarm) * 0.9, a * 0.85);
      }`,
    transparent: true,
    depthWrite: false,
  });
  const snow = new THREE.Points(snowGeo, snowShader);
  snow.frustumCulled = false;
  scene.add(snow);

  const skyU = (sky.material as THREE.ShaderMaterial).uniforms;
  return {
    scene,
    sky,
    snow,
    tree,
    lamps,
    restSpots,
    stores,
    update(dt, camera) {
      skyU.uTime.value += dt;
      snowShader.uniforms.uTime.value += dt;
      snowShader.uniforms.uCam.value.copy(camera.position);
      snowShader.uniforms.uPx.value = renderer.getPixelRatio();
      star.rotation.y += dt * 0.4;
      sky.position.copy(camera.position);
    },
  };
}
