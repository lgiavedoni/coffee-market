// Static batching: bake a group of meshes that never move into one mesh per material (multi-material
// meshes are split by their geometry groups). Keeps draw calls, and shadow passes, cheap.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const KEEP = ['position', 'normal', 'uv'];

function prepared(mesh: THREE.Mesh, toLocal: THREE.Matrix4): THREE.BufferGeometry {
  let g = mesh.geometry.clone();
  g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(toLocal, mesh.matrixWorld));
  if (g.index) g = g.toNonIndexed();
  for (const k of Object.keys(g.attributes)) if (!KEEP.includes(k)) g.deleteAttribute(k);
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}

/** A key that is equal for materials that render the same (colours compared unclamped: some are HDR). */
function signature(m: THREE.Material): string {
  const a = m as THREE.MeshPhysicalMaterial & THREE.MeshBasicMaterial;
  const col = (c?: THREE.Color) => (c ? `${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)}` : '-');
  return [
    m.type,
    col(a.color),
    col(a.emissive),
    a.emissiveIntensity,
    a.roughness,
    a.metalness,
    a.clearcoat,
    a.clearcoatRoughness,
    a.transmission,
    a.map?.uuid,
    a.emissiveMap?.uuid,
    a.roughnessMap?.uuid,
    a.normalMap?.uuid,
    a.alphaMap?.uuid,
    m.transparent,
    m.opacity,
    m.side,
    m.toneMapped,
    m.depthWrite,
    m.blending,
    a.flatShading,
    a.envMapIntensity,
  ].join('|');
}

/** Vertices [start, start+count) of a non-indexed geometry as a new geometry. */
function slice(g: THREE.BufferGeometry, start: number, count: number): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const k of KEEP) {
    const a = g.attributes[k] as THREE.BufferAttribute;
    out.setAttribute(k, new THREE.BufferAttribute((a.array as Float32Array).slice(start * a.itemSize, (start + count) * a.itemSize), a.itemSize));
  }
  return out;
}

/**
 * Merge every static mesh under `source` into `into` (one mesh per material) and detach the originals.
 * `skip` keeps a mesh (and its subtree) out, e.g. things that animate or are picked with the mouse.
 */
export function bake(source: THREE.Object3D, into: THREE.Object3D, opts: { castShadow?: boolean; skip?: (o: THREE.Object3D) => boolean; dedupe?: boolean } = {}) {
  source.updateMatrixWorld(true);
  into.updateMatrixWorld(true);
  const toLocal = new THREE.Matrix4().copy(into.matrixWorld).invert();
  const buckets = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; cast: boolean }>();
  const done: THREE.Mesh[] = [];
  // With `dedupe`, materials that render the same share one bucket (the first one seen is kept).
  const same = new Map<string, THREE.Material>();
  const canonical = (m: THREE.Material) => {
    if (!opts.dedupe) return m;
    const k = signature(m);
    return same.get(k) ?? same.set(k, m).get(k)!;
  };
  const visit = (o: THREE.Object3D) => {
    if (opts.skip?.(o)) return;
    if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && !(o instanceof THREE.SkinnedMesh)) {
      const g = prepared(o, toLocal);
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const parts: [THREE.Material, THREE.BufferGeometry][] = [];
      if (Array.isArray(o.material) && g.groups.length) {
        for (const gr of g.groups) {
          const m = mats[gr.materialIndex ?? 0];
          if (m) parts.push([m, slice(g, gr.start, Math.min(gr.count, g.attributes.position.count - gr.start))]);
        }
      } else parts.push([mats[0], g]);
      for (const [m0, pg] of parts) {
        const m = canonical(m0);
        const b = buckets.get(m) ?? buckets.set(m, { geos: [], cast: false }).get(m)!;
        b.geos.push(pg);
        b.cast ||= o.castShadow;
      }
      done.push(o);
    }
    for (const c of [...o.children]) visit(c);
  };
  visit(source);
  for (const m of done) m.removeFromParent();
  for (const [material, { geos, cast }] of buckets) {
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = opts.castShadow ?? cast;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    into.add(mesh);
  }
}
