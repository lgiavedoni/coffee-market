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
export function bake(source: THREE.Object3D, into: THREE.Object3D, opts: { castShadow?: boolean; skip?: (o: THREE.Object3D) => boolean } = {}) {
  source.updateMatrixWorld(true);
  into.updateMatrixWorld(true);
  const toLocal = new THREE.Matrix4().copy(into.matrixWorld).invert();
  const buckets = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; cast: boolean }>();
  const done: THREE.Mesh[] = [];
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
      for (const [m, pg] of parts) {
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
