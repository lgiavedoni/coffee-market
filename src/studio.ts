// Product studio (development only): renders one store product model on a light background so
// tools/render-products.ts can save it as the product image. Open /studio.html?id=<product id>.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildProductModel } from './product-models.ts';
import { DEMO_PRODUCTS } from './store-products.ts';

const id = new URLSearchParams(location.search).get('id') ?? DEMO_PRODUCTS[0].id;
const product = DEMO_PRODUCTS.find((p) => p.id === id) ?? DEMO_PRODUCTS[0];
const canvas = document.querySelector<HTMLCanvasElement>('#studio')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(2);
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf7f2ea);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.9;

const model = buildProductModel(product.model);
const box = new THREE.Box3().setFromObject(model);
const size = box.getSize(new THREE.Vector3());
const centre = box.getCenter(new THREE.Vector3());
model.position.x -= centre.x;
model.position.z -= centre.z;
model.rotation.y = product.model === 'bmw-electric-sedan' || product.model === 'bmw-kids-car' ? Math.PI - 0.62 : -0.35;
scene.add(model);

const radius = Math.max(size.x, size.y, size.z) * 0.62;
const key = new THREE.DirectionalLight(0xffffff, 2.2);
key.position.set(radius * 3, radius * 5, radius * 4);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
const s = radius * 3;
Object.assign(key.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 0.01, far: radius * 20 });
key.shadow.radius = 6;
scene.add(key);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(radius * 30, radius * 30), new THREE.ShadowMaterial({ color: 0x191741, opacity: 0.16 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const aspect = window.innerWidth / window.innerHeight;
const camera = new THREE.PerspectiveCamera(30, aspect, 0.01, 200);
// Fit height with the vertical field of view and width with the horizontal one.
const vHalf = THREE.MathUtils.degToRad(15);
const hHalf = Math.atan(Math.tan(vHalf) * aspect);
const dist = Math.max(size.y * 0.62 / Math.tan(vHalf), (Math.max(size.x, size.z) * 0.55) / Math.tan(hHalf)) * 1.08 + Math.max(size.x, size.z) * 0.12;
camera.position.set(dist * 0.55, size.y * 0.5 + dist * 0.3, dist * 0.8);
camera.lookAt(0, size.y * 0.42, 0);
renderer.render(scene, camera);
Object.assign(window, { __market: { ready: true, state: () => ({ product: product.id }), shot: () => {} } });
