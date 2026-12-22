// Coffee Market: load the catalog from commercetools, build a stall per category, and let the player
// walk the plaza, pick coffee into a commercetools cart and pay at the checkout stall.
import * as THREE from 'three';
import type { Catalog, CatalogCategory, Country } from '../shared/types.ts';
import { Sound } from './audio.ts';
import { Character } from './character.ts';
import { Colliders } from './collision.ts';
import { CameraRig, Input, Player, RUN } from './controls.ts';
import { TouchControls } from './touch.ts';
import { Crowd } from './npcs.ts';
import { PLAYER_LOOKS, figureSvg } from './looks.ts';
import { Renderer } from './render.ts';
import { buildStall, relabel, type Slot, type Stall } from './stall.ts';
import { Store } from './store.ts';
import { ApiError, api } from './api.ts';
import { UI } from './ui.ts';
import { damp, formatMoney, smoothstep } from './util.ts';
import { buildWorld, type WorldStore } from './world.ts';
import { Guide, Minimap, Passport } from './hud.ts';
import { Walkways } from './path.ts';
import { HOUSE_BRAND_CATEGORY_KEY, loadBrand } from './brand.ts';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

// ---- loading screen --------------------------------------------------------------------------------
const steps = $('#loadingSteps');
function step(text: string, state: 'done' | 'err' | '' = '') {
  const li = document.createElement('li');
  li.textContent = text;
  li.className = state;
  steps.append(li);
  return (t?: string, s: 'done' | 'err' | '' = 'done') => {
    if (t) li.textContent = t;
    li.className = s;
  };
}

// ---- stall layout -------------------------------------------------------------------------------------
/** Stall positions around the tree, biggest category first; the checkout always sits south-west. */
const SLOTS: { x: number; z: number }[] = [
  { x: 0, z: -12.6 },
  { x: -14.2, z: -3.5 },
  { x: 14.2, z: -3.5 },
  { x: 10.2, z: 9.2 },
  { x: -14.2, z: -13.5 },
  { x: 14.2, z: -13.5 },
];
const CHECKOUT = { x: -10.2, z: 9.2 };
const CENTER = new THREE.Vector3(0, 0, -1);
const yawToCenter = (x: number, z: number) => {
  const a = Math.atan2(CENTER.x - x, CENTER.z - z);
  return Math.round(a / (Math.PI / 4)) * (Math.PI / 4);
};

function subtitle(cat: CatalogCategory, catalog: Catalog) {
  const prices = catalog.products
    .filter((p) => p.categoryId === cat.id)
    .map((p) => p.variants[0].discounted ?? p.variants[0].price)
    .filter((p): p is NonNullable<typeof p> => !!p);
  const min = prices.sort((a, b) => a.centAmount - b.centAmount)[0];
  const de = catalog.market.locale === 'de-DE';
  return `${cat.count} ${de ? 'Sorten' : cat.count === 1 ? 'coffee' : 'coffees'} · ${de ? 'ab' : 'from'} ${formatMoney(min, catalog.market.locale)}`;
}

/** Show the password field on the start card and resolve once the server accepted the password. */
function unlock(): Promise<void> {
  const form = $<HTMLFormElement>('#lockForm');
  const input = $<HTMLInputElement>('#lockInput');
  const error = $('#lockError');
  form.classList.remove('hidden');
  input.focus();
  return new Promise((resolve) => {
    form.onsubmit = async (e) => {
      e.preventDefault();
      error.textContent = '';
      try {
        await api.login(input.value);
        form.classList.add('hidden');
        resolve();
      } catch (err) {
        error.textContent = err instanceof Error ? err.message : String(err);
        input.select();
      }
    };
  });
}

async function boot() {
  const autostart = new URLSearchParams(location.search).has('autostart');
  document.body.classList.toggle('intro', !autostart);
  const canvas = $<HTMLCanvasElement>('#scene');
  const store = new Store();
  const country = (localStorage.getItem('coffee-market.country') as Country | null) ?? 'US';

  const s1 = step('Reading products, categories and prices from commercetools…');
  let catalog: Catalog;
  for (;;) {
    try {
      catalog = await store.loadCatalog(country === 'DE' ? 'DE' : 'US');
      s1(`${catalog.project}: ${catalog.products.length} coffees in ${catalog.categories.length} categories, prices for ${catalog.market.currency}/${catalog.market.country}`);
      break;
    } catch (e) {
      // The deployed market is behind a password: ask for it, then try again.
      if (e instanceof ApiError && e.status === 401) {
        s1('This market is private: enter the password to open it', '');
        await unlock();
        s1('Reading products, categories and prices from commercetools…', '');
        continue;
      }
      s1(`Could not load the catalog: ${e instanceof Error ? e.message : e}`, 'err');
      $('#enter').textContent = 'Retry';
      $<HTMLButtonElement>('#enter').disabled = false;
      $('#enter').onclick = () => location.reload();
      return;
    }
  }
  const s2 = step('Checking for a basket from an earlier visit…');
  try {
    await store.restoreCart();
    s2(store.cart?.itemCount ? `Basket restored: ${store.cart.itemCount} item${store.cart.itemCount === 1 ? '' : 's'}, ${formatMoney(store.cart.total, store.market.locale)}` : 'No open basket: a new commercetools cart starts with your first coffee');
  } catch {
    s2('Basket could not be restored; starting fresh', 'done');
  }
  const s3 = step('Building the market: stalls, labels and price tags…');
  await loadBrand().catch(() => undefined);
  await nextFrame();

  // ---- scene ----------------------------------------------------------------------------------------
  const glRenderer = Renderer.create(canvas);
  const colliders = new Colliders();
  const world = buildWorld(glRenderer, colliders);
  const scene = world.scene;
  const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.05, 900);
  const renderer = new Renderer(canvas, scene, camera, glRenderer);

  const stalls: Stall[] = [];
  const slots: Slot[] = [];
  // One stall per category, biggest first. With more categories than places, the smallest ones share
  // the last stall rather than being built on top of another.
  const byCategory = [...catalog.categories].sort((a, b) => b.count - a.count);
  const groups: CatalogCategory[][] = byCategory.length <= SLOTS.length
    ? byCategory.map((c) => [c])
    : [...byCategory.slice(0, SLOTS.length - 1).map((c) => [c]), byCategory.slice(SLOTS.length - 1)];
  groups.forEach((group, i) => {
    const cat: CatalogCategory = group.length === 1 ? group[0] : { ...group[0], name: group.map((g) => g.name).join(' · '), count: group.reduce((n, g) => n + g.count, 0) };
    const ids = new Set(group.map((g) => g.id));
    const pos = SLOTS[i];
    const stall = buildStall({
      kind: 'shop',
      title: cat.name,
      subtitle: subtitle(cat, catalog),
      categoryId: cat.id,
      products: catalog.products.filter((p) => ids.has(p.categoryId)),
      market: catalog.market,
      styleIndex: catalog.categories.indexOf(cat),
      brand: cat.key === HOUSE_BRAND_CATEGORY_KEY,
    });
    const yaw = yawToCenter(pos.x, pos.z);
    stall.group.position.set(pos.x, 0, pos.z);
    stall.group.rotation.y = yaw;
    scene.add(stall.group);
    colliders.box(pos.x, pos.z, stall.width + 0.2, stall.depth + 0.25, yaw, 3.6);
    stalls.push(stall);
  });
  const checkout = buildStall({
    kind: 'checkout',
    title: catalog.market.locale === 'de-DE' ? 'Kasse' : 'Checkout',
    subtitle: catalog.market.locale === 'de-DE' ? 'Hier bezahlen' : 'Pay here',
    products: [],
    market: catalog.market,
    styleIndex: 0,
    width: 4.6,
    awning: ['#8c1d18', '#efe6d2'],
  });
  const cy = yawToCenter(CHECKOUT.x, CHECKOUT.z);
  checkout.group.position.set(CHECKOUT.x, 0, CHECKOUT.z);
  checkout.group.rotation.y = cy;
  scene.add(checkout.group);
  colliders.box(CHECKOUT.x, CHECKOUT.z, checkout.width + 0.2, checkout.depth + 0.25, cy, 3.6);
  stalls.push(checkout);
  scene.updateMatrixWorld(true);
  for (const st of stalls)
    for (const sl of st.slots) {
      sl.hero.getWorldPosition(sl.anchor);
      slots.push(sl);
    }
  const registerPos = checkout.register!.getWorldPosition(new THREE.Vector3());
  const checkoutFront = checkout.browseSpot.getWorldPosition(new THREE.Vector3());

  // ---- people ---------------------------------------------------------------------------------------
  const crowd = new Crowd();
  scene.add(crowd.group);
  // Staff by role: barista at the wooden stalls, crew at the Roastery, cashier at the till.
  stalls.forEach((st, i) => crowd.addVendor(st.categoryId ?? 'checkout', st.vendorSpot, st.kind === 'checkout' ? 'cashier' : st.brand ? 'roastery' : 'barista', 31 + i * 7));
  for (const st of stalls) {
    const counter = st.group.localToWorld(new THREE.Vector3(0, 1.1, st.depth / 2 - 0.3));
    const front = st.browseSpot.getWorldPosition(new THREE.Vector3());
    for (const off of [-1, 1]) crowd.addSpot(st.group.localToWorld(new THREE.Vector3(off * st.width * 0.25, 0, st.depth / 2 + 1.0)), counter);
    crowd.addSpot(front, counter);
  }
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    const p = new THREE.Vector3(Math.cos(a) * 4.2, 0, -1 + Math.sin(a) * 4.2);
    crowd.addSpot(p, new THREE.Vector3(0, 3, -1));
  }
  world.restSpots.forEach((p, i) => i % 2 === 0 && crowd.addSpot(p, p.clone().add(new THREE.Vector3(-0.65, 1.1, 0))));
  crowd.addSipper(world.restSpots[1], world.restSpots[1].clone().add(new THREE.Vector3(0.65, 0, 0)), 801);
  crowd.addSipper(world.restSpots[6], world.restSpots[6].clone().add(new THREE.Vector3(0.65, 0, 0)), 802);
  // A clerk in every walk-in store; shoppers also stop to look in the store windows.
  scene.updateMatrixWorld(true);
  world.stores.forEach((ws, i) => {
    const spot = new THREE.Object3D();
    spot.position.copy(ws.built.group.localToWorld(ws.built.clerk.clone()));
    spot.rotation.y = ws.yaw;
    crowd.addVendor(`store-${ws.info.id}`, spot, 'clerk', 71 + i * 13);
    colliders.circle(spot.position.x, spot.position.z, 0.3);
    const off = new THREE.Vector3(Math.cos(ws.yaw), 0, -Math.sin(ws.yaw)).multiplyScalar(2.4);
    crowd.addSpot(ws.outside.clone().add(off).addScaledVector(new THREE.Vector3(Math.sin(ws.yaw), 0, Math.cos(ws.yaw)), 0.6), ws.door.clone().add(off).setY(1.4));
  });
  crowd.populate(colliders);

  // Two lights travel with you between the walk-in stores (a fixed number of lights: no shader rebuilds).
  const storeLights = [0, 1].map(() => {
    const l = new THREE.PointLight(0xfff0dc, 11, 10, 2);
    scene.add(l);
    return l;
  });

  // You: one of the three looks offered on the start screen (remembered between visits).
  const savedLook = PLAYER_LOOKS.findIndex((l) => l.id === localStorage.getItem('coffee-market.look'));
  let lookIndex = savedLook >= 0 ? savedLook : 0;
  const sound = new Sound();
  const dress = (i: number) => {
    const c = new Character({ ...PLAYER_LOOKS[i].outfit, basket: true });
    c.onStep = (side, k) => sound.step(k * 0.9, side ? 0.12 : -0.12);
    return c;
  };
  let me = dress(lookIndex);
  scene.add(me.root);
  const player = new Player(me);
  const input = new Input(canvas);
  const rig = new CameraRig(camera);
  rig.snap(player.pos);
  // Small or touch screens: a one-row header without the map; the passport, the live line and the sound
  // switch go into a menu behind the logo.
  const menu = $('#menu');
  const menuBtn = $('#menuBtn');
  const showMenu = (on: boolean) => {
    menu.classList.toggle('hidden', !on);
    menuBtn.setAttribute('aria-expanded', String(on));
  };
  let compact = false;
  const layout = () => {
    const want = input.touch || window.innerWidth < 760;
    if (want === compact) return;
    compact = want;
    document.body.classList.toggle('compact', compact);
    if (compact) menu.prepend($('#passport'), $('#live'));
    else {
      $('.brand').insertBefore($('#live'), menuBtn);
      $('#guide').append($('#passport'));
      showMenu(false);
    }
  };
  window.addEventListener('resize', layout);
  menuBtn.addEventListener('click', () => {
    if (menu.classList.contains('hidden')) ui.close();
    showMenu(menu.classList.contains('hidden'));
  });
  const setMuted = (muted: boolean) => {
    sound.setMuted(muted);
    $('#soundBtn').setAttribute('aria-pressed', String(!muted));
    $('#soundBtn .state').textContent = muted ? 'Off' : 'On';
  };
  $('#soundBtn').addEventListener('click', () => {
    sound.start();
    setMuted(!sound.muted);
  });
  const touch = new TouchControls(canvas, input, {
    onEnable: layout,
    onTap: (x, y) => tapAt(x, y),
    onAction: () => interact(),
  });
  layout();

  const waiting = store.cart?.itemCount ?? 0;
  s3(`${slots.length} coffees at ${stalls.length - 1} stalls, priced live from commercetools`);

  // ---- basket visuals follow the commercetools cart ---------------------------------------------------
  const slotByProduct = new Map(slots.map((s) => [s.product.id, s]));
  let pendingFly = 0;
  const syncBasket = () => {
    if (pendingFly > 0) return;
    const want: THREE.Material[][] = [];
    for (const l of store.cart?.lines ?? []) {
      const s = slotByProduct.get(l.productId);
      for (let q = 0; q < l.quantity && want.length < 10; q++) want.push(s ? s.frontMaterials : slots[0].frontMaterials);
    }
    if (want.length === me.basketCount) return;
    me.clearBasket();
    for (const m of want) me.addToBasket(m);
  };
  store.addEventListener('cart', syncBasket);
  syncBasket();

  const flyers: { mesh: THREE.Mesh; from: THREE.Vector3; t: number; materials: THREE.Material[] }[] = [];

  // ---- UI -----------------------------------------------------------------------------------------------
  let switching = false;
  let relock = false;
  const panelShift = new THREE.Vector2();
  const ui = new UI(store, {
    onPanel(kind) {
      // The product card keeps mouse-look (E adds, 1/2 pick a size; Esc frees the mouse). Basket and
      // checkout need the mouse; when they close, mouse-look comes back if it was on before.
      document.body.classList.toggle('panel-open', !!kind);
      // The picture moves over so what you look at stays in the middle of what the panel leaves free.
      if (kind) {
        const p = $('#panel').getBoundingClientRect();
        const sheet = p.width > window.innerWidth * 0.8;
        panelShift.set(sheet ? 0 : (window.innerWidth - p.left) / 2 / window.innerWidth, sheet ? (p.height / 2 / window.innerHeight) * 0.8 : 0);
      } else panelShift.set(0, 0);
      if (kind) showMenu(false);
      // Opened by hand on the way there: arriving must not open it again over what was typed.
      if (kind === 'checkout' && player.autoTarget) player.autoTarget = undefined;
      if (kind && kind !== 'product' && kind !== 'demo') {
        if (input.locked) relock = true;
        input.unlock();
      } else if (!kind && relock) {
        relock = false;
        input.lock();
      }
    },
    onAdded(product, _sku, qty) {
      sound.pop();
      const slot = slotByProduct.get(product.id);
      if (!slot) return;
      crowd.wave(slot.stall.categoryId ?? '');
      for (let i = 0; i < Math.min(qty, 3); i++) {
        const mesh = new THREE.Mesh(slot.hero.geometry, slot.frontMaterials);
        mesh.castShadow = true;
        scene.add(mesh);
        pendingFly++;
        flyers.push({ mesh, from: slot.anchor.clone(), t: -i * 0.15, materials: slot.frontMaterials });
      }
    },
    onOrdered() {
      sound.chime();
      crowd.wave('checkout');
      me.clearBasket();
      passport.stamp('order');
    },
    onWish(p) {
      sound.pop();
      crowd.wave(`store-${p.store}`);
      passport.stamp('wish');
    },
    onError() {
      sound.error();
    },
    async onMarket(c) {
      if (switching || c === store.market.country) return;
      switching = true;
      ui.close();
      ui.cancelSync();
      try {
        const next = await store.loadCatalog(c);
        applyCatalog(next);
        await store.restoreCart();
        localStorage.setItem('coffee-market.country', c);
        ui.toast(`Market switched to <b>${next.market.label}</b>: names and prices from commercetools for ${next.market.locale}.`);
      } catch (e) {
        ui.toast(`Could not switch market: ${e instanceof Error ? e.message : e}`, true);
      } finally {
        switching = false;
      }
    },
    onWayToCheckout() {
      heading = 'Pay at the checkout';
      walkTo(checkoutFront, registerPos, () => void ui.showCheckout());
    },
    onNext: () => goNext(),
    nextStop: () => nextStop()?.title,
  });
  ui.renderTop();

  /** Relabel bags, tags and signs from a (re)loaded catalog. */
  const applyCatalog = (next: Catalog) => {
    const products = new Map(next.products.map((p) => [p.id, p]));
    for (const s of slots) {
      const p = products.get(s.product.id);
      for (const b of s.bags) b.visible = !!p;
      s.tag.visible = !!p;
      if (p && JSON.stringify(p) !== JSON.stringify(s.product)) relabel(s, p, next.market);
    }
    for (const st of stalls) {
      const cat = next.categories.find((c) => c.id === st.categoryId);
      if (cat) {
        st.title = cat.name;
        st.sign.redraw(cat.name, subtitle(cat, next));
      }
      else if (st.kind === 'checkout') st.sign.redraw(next.market.locale === 'de-DE' ? 'Kasse' : 'Checkout', next.market.locale === 'de-DE' ? 'Hier bezahlen' : 'Pay here');
    }
    slotByProduct.clear();
    for (const s of slots) slotByProduct.set(s.product.id, s);
  };
  // Prices are live: re-read the catalog now and then and update any tag that changed.
  setInterval(async () => {
    if (switching || document.hidden) return;
    try {
      const before = JSON.stringify(store.catalog?.products);
      const country = store.market.country;
      const next = await store.loadCatalog(country, true);
      // A market switch while this was in flight wins: drop the old market's prices.
      if (switching || next.market.country !== store.market.country || next.market.country !== country) return;
      if (JSON.stringify(next.products) !== before) {
        applyCatalog(next);
        ui.toast('Prices updated from commercetools.');
      }
    } catch {
      /* keep the last catalog */
    }
  }, 45_000);

  // ---- focus: which bag (or the till) the player is facing --------------------------------------------
  type StoreFocusItem = WorldStore['items'][number];
  type Focus = { kind: 'slot'; slot: Slot } | { kind: 'till' } | { kind: 'demo'; item: StoreFocusItem; store: WorldStore };
  let focus: Focus | undefined;
  let hover: Slot | undefined;
  /** Size of the 3D view in CSS pixels, as last set by the renderer. */
  const viewVec = new THREE.Vector2();
  const viewSize = () => glRenderer.getSize(viewVec);
  const project = (v: THREE.Vector3) => {
    const p = v.clone().project(camera);
    const { width, height } = viewSize();
    return { x: (p.x * 0.5 + 0.5) * width, y: (-p.y * 0.5 + 0.5) * height, behind: p.z > 1 };
  };
  const raycaster = new THREE.Raycaster();
  const mouse = new THREE.Vector2();
  const bagMeshes = slots.flatMap((s) => s.bags.map((b) => [b, s] as const));
  let downAt: [number, number] | undefined;
  canvas.addEventListener('mousedown', (e) => (downAt = [e.clientX, e.clientY]));
  /** The bag on the counter under a point of the screen (CSS pixels). */
  const bagAt = (x: number, y: number) => {
    const { width, height } = viewSize();
    mouse.set((x / width) * 2 - 1, -(y / height) * 2 + 1);
    raycaster.setFromCamera(mouse, camera);
    // Only bags on the counter in front of you: hidden ones (not sold in this market) and far ones
    // (their card would close again at once) can't be picked.
    const pickable = bagMeshes.filter(([b, s]) => b.visible && s.anchor.distanceTo(player.pos) < 3.2);
    const hits = raycaster.intersectObjects(pickable.map(([b]) => b), false);
    return hits[0] ? pickable.find(([b]) => b === hits[0].object)?.[1] : undefined;
  };
  canvas.addEventListener('mousemove', (e) => {
    if (input.locked) return;
    hover = bagAt(e.clientX, e.clientY);
    canvas.style.cursor = hover ? 'pointer' : '';
  });
  canvas.addEventListener('click', (e) => {
    sound.start();
    const moved = downAt ? Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) : 0;
    if (moved > 5) return;
    if (hover && !input.locked) {
      openProduct(hover);
      return;
    }
    if (!ui.kind) input.lock();
  });

  const openProduct = (slot: Slot) => {
    ui.showProduct(slot.product, slot.stall.brand ? `commercetools Roastery · ${slot.stall.title}` : `${slot.stall.title} stall`);
  };

  /** A finger tap on the 3D view: opens the bag, store product or till under it; anywhere else puts an open card away. */
  const tapAt = (x: number, y: number) => {
    sound.start();
    showMenu(false);
    const bag = bagAt(x, y);
    if (bag) return openProduct(bag);
    const near = (p: THREE.Vector3, reach: number) => {
      if (Math.hypot(p.x - player.pos.x, p.z - player.pos.z) > reach) return Infinity;
      const at = project(p);
      return at.behind ? Infinity : Math.hypot(at.x - x, at.y - y);
    };
    let best = 70; // px: fingers are not precise
    let open: (() => void) | undefined;
    for (const ws of world.stores)
      for (const it of ws.items) {
        const d = near(it.anchor, it.reach);
        if (d < best) {
          best = d;
          open = () => ui.showDemoProduct(it.product, ws.info.name);
        }
      }
    if (near(registerPos, 2.6) < best) open = () => void ui.showCheckout();
    if (open) return open();
    if (ui.kind !== 'checkout') ui.close(); // a half-filled checkout only closes with its cross
  };

  const computeFocus = (): Focus | undefined => {
    const f = player.forward();
    let best: Focus | undefined;
    let bestScore = Infinity;
    for (const s of slots) {
      if (!s.hero.visible) continue;
      const dx = s.anchor.x - player.pos.x;
      const dz = s.anchor.z - player.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 1.9) continue;
      const dot = (dx * f.x + dz * f.z) / d;
      if (dot < 0.15) continue;
      const score = d * (1.7 - dot);
      if (score < bestScore) {
        bestScore = score;
        best = { kind: 'slot', slot: s };
      }
    }
    // Products in the walk-in stores (big ones, like the car, can be picked from further away).
    for (const ws of world.stores)
      for (const it of ws.items) {
        const dx = it.anchor.x - player.pos.x;
        const dz = it.anchor.z - player.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > it.reach) continue;
        const dot = (dx * f.x + dz * f.z) / Math.max(d, 1e-3);
        if (dot < 0.2) continue;
        const score = (d / it.reach) * 1.9 * (1.7 - dot);
        if (score < bestScore) {
          bestScore = score;
          best = { kind: 'demo', item: it, store: ws };
        }
      }
    const tdx = registerPos.x - player.pos.x;
    const tdz = registerPos.z - player.pos.z;
    const td = Math.hypot(tdx, tdz);
    if (td < 2.6 && (tdx * f.x + tdz * f.z) / td > 0.1) {
      const score = td * 0.8;
      if (score < bestScore) best = { kind: 'till' };
    }
    return best;
  };

  let highlighted: Slot | undefined;
  const highlight = (s: Slot | undefined, t: number) => {
    if (highlighted && highlighted !== s) {
      (highlighted.frontMaterials[1] as THREE.MeshStandardMaterial).emissiveIntensity = 0;
      if (highlighted.bigMaterials) (highlighted.bigMaterials[1] as THREE.MeshStandardMaterial).emissiveIntensity = 0;
    }
    highlighted = s;
    if (s) {
      const k = 0.16 + 0.08 * Math.sin(t * 5);
      (s.frontMaterials[1] as THREE.MeshStandardMaterial).emissiveIntensity = k;
      if (s.bigMaterials) (s.bigMaterials[1] as THREE.MeshStandardMaterial).emissiveIntensity = k;
    }
  };

  const interact = () => {
    sound.start();
    // The checkout and its confirmation take keys for their own buttons and fields.
    if (ui.kind === 'checkout' || ui.kind === 'order') return;
    if (ui.kind === 'product' && ui.productOpen && !(focus?.kind === 'slot' && focus.slot.product.id !== ui.productOpen.id)) {
      void ui.addOpenProduct();
      return;
    }
    if (ui.kind === 'demo' && ui.demoOpen && !(focus?.kind === 'demo' && focus.item.product.id !== ui.demoOpen.id)) {
      ui.toggleWish();
      return;
    }
    if (focus?.kind === 'slot') openProduct(focus.slot);
    else if (focus?.kind === 'demo') ui.showDemoProduct(focus.item.product, focus.store.info.name);
    else if (focus?.kind === 'till') void ui.showCheckout();
    else if (crowd.runnerNear(player.pos, 2.6)) {
      ui.toast('<b>“Cold brew, obviously.”</b> <span class="muted">· the winter runner</span>');
      passport.stamp('runner');
    }
  };

  // ---- walk-in stores, passport, minimap -------------------------------------------------------------
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.39, 0.35, 1).multiplyScalar(2.5), transparent: true, opacity: 0.8, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.visible = false;
  scene.add(ring);
  const roasteryFront = stalls.find((st) => st.brand)?.browseSpot.getWorldPosition(new THREE.Vector3());
  const passport = new Passport([
    { id: 'roastery', label: 'Visit the commercetools Roastery' },
    { id: 'basket', label: 'Put coffee in your basket' },
    { id: 'order', label: 'Pay at the checkout' },
    ...world.stores.map((ws) => ({ id: `store-${ws.info.id}`, label: `Walk into ${ws.info.name}` })),
    { id: 'wish', label: 'Save something to your wishlist' },
    { id: 'runner', label: 'Say hi to the winter runner' },
  ]);
  passport.onStamp = (st, n, total) => {
    sound.pop();
    guide.stamped(st.label);
    if (n === total) {
      ui.toast('<b>Passport complete!</b> You found everything in the market.', false, 6000);
      sound.chime();
    }
  };
  const togglePassport = () => (compact ? showMenu(menu.classList.contains('hidden')) : guide.toggle());
  const guide = new Guide(() => goNext(), togglePassport);

  // ---- where to next: one suggestion at a time, and the walk there -------------------------------------
  const walkways = new Walkways(colliders);
  interface Stop {
    id: string;
    title: string;
    /** On the marker over the place. */
    name: string;
    /** Where to stand, what to face, and where the marker floats. */
    at: THREE.Vector3;
    face: THREE.Vector3;
    mark: THREE.Vector3;
    /** How far from `at` is still fine to stand (big things can't be walked up to). */
    reach?: number;
    done?: () => void;
  }
  const flat = (a: THREE.Vector3, b: THREE.Vector3) => Math.hypot(a.x - b.x, a.z - b.z);
  const closest = <T,>(list: T[], at: (x: T) => THREE.Vector3) => [...list].sort((a, b) => flat(at(a), player.pos) - flat(at(b), player.pos))[0];
  const stallStop = (st: Stall, id: string, title: string, name: string): Stop => {
    const p = st.group.position;
    return { id, title, name, at: st.browseSpot.getWorldPosition(new THREE.Vector3()), face: p.clone(), mark: p.clone().setY(4) };
  };
  const roastery = stalls.find((st) => st.brand);
  const nextStop = (): Stop | undefined => {
    const open = passport.open.map((s) => s.id);
    // Coffee in the basket: the till is next (after a look at the Roastery on the very first round).
    if (store.cart?.itemCount)
      return { id: 'till', title: 'Pay at the checkout', name: 'Pay here', at: checkoutFront, face: registerPos, mark: registerPos.clone().setY(registerPos.y + 2.3), done: () => void ui.showCheckout() };
    if (roastery && open.includes('roastery')) return stallStop(roastery, 'roastery', 'Visit the commercetools Roastery', 'Roastery');
    if (open.includes('basket') || open.includes('order')) {
      const st = closest(stalls.filter((x) => x.slots.some((s) => s.hero.visible)), (x) => x.group.position);
      return st && stallStop(st, `coffee-${st.title}`, 'Pick a coffee', st.brand ? 'Roastery' : st.title);
    }
    const stores = world.stores.filter((ws) => open.includes(`store-${ws.info.id}`));
    if (stores.length) {
      const ws = closest(stores, (x) => x.door);
      const inward = new THREE.Vector3(-Math.sin(ws.yaw), 0, -Math.cos(ws.yaw));
      return { id: ws.info.id, title: `Walk into ${ws.info.name}`, name: ws.info.name, at: ws.door.clone().addScaledVector(inward, 1.6), face: ws.door.clone().addScaledVector(inward, 6), mark: ws.door.clone().setY(3.2) };
    }
    if (open.includes('wish')) {
      const all = world.stores.flatMap((ws) => ws.items.map((it) => ({ ws, it })));
      const { ws, it } = closest(all, (x) => x.it.anchor);
      return { id: 'wish', title: 'Save something to your wishlist', name: ws.info.name, at: it.anchor, reach: Math.max(2.5, it.reach), face: it.anchor, mark: it.anchor.clone().setY(it.anchor.y + 0.9) };
    }
    const runner = open.includes('runner') && crowd.shoppers.find((s) => s.kind === 'runner');
    if (runner) return { id: 'runner', title: 'Say hi to the winter runner', name: 'Winter runner', at: runner.pos, face: runner.pos, mark: runner.pos.clone().setY(2.3) };
    return undefined;
  };

  /** Walk there around stalls and people; tries another way twice when someone blocks the path. */
  const walkTo = (at: THREE.Vector3, face?: THREE.Vector3, done?: () => void, reach?: number, tries = 2) => {
    const route = walkways.route(player.pos, at, reach);
    if (!route) return ui.toast("There's no way to walk there.");
    player.follow(route, { face, done, blocked: () => (tries > 0 ? walkTo(at, face, done, reach, tries - 1) : ui.toast('Someone is in the way. Try again in a moment.')) });
  };
  /** What the walk under way is for (the next stop can change before you arrive). */
  let heading: string | undefined;
  const goNext = () => {
    if (intro > 0 || ui.kind === 'checkout') return;
    if (player.guided) return void (player.autoTarget = undefined);
    const stop = nextStop();
    if (!stop) return;
    ui.close();
    showMenu(false);
    heading = stop.title;
    walkTo((stop.id === 'runner' && crowd.runnerMeet(player.pos, RUN * 0.8)) || stop.at.clone(), stop.face.clone(), stop.done, stop.reach);
  };

  const help = $('#help');
  const toggleHelp = () => {
    const on = help.classList.toggle('open');
    $('#helpBtn').setAttribute('aria-expanded', String(on));
    $('#helpBtn span').textContent = on ? 'fewer' : 'all keys';
  };
  $('#helpBtn').addEventListener('click', () => {
    $('#helpBtn').blur();
    toggleHelp();
  });
  /** The basics step back once you have walked a bit and opened a card. */
  let walked = 0;
  let opened = false;
  store.addEventListener('cart', () => {
    if (store.cart?.itemCount) passport.stamp('basket');
  });
  const mapLabel = (st: Stall) => (st.kind === 'checkout' ? 'Checkout' : st.brand ? 'Roastery' : st.title.length > 14 ? `${st.title.slice(0, 13)}…` : st.title);
  const minimap = new Minimap(
    stalls.map((st) => {
      const p = st.group.position;
      return { x: p.x, z: p.z, w: st.width, d: st.depth, yaw: st.group.rotation.y, kind: st.kind === 'checkout' ? 'checkout' : st.brand ? 'roastery' : 'shop', get label() { return mapLabel(st); } }; // the title follows the market
    }),
    world.stores.map((ws) => ({ id: ws.info.id, name: ws.info.name, door: ws.door, yaw: ws.yaw, width: ws.built.width, depth: ws.built.depth }))
  );
  minimap.onPick = (p) => {
    if (ui.kind === 'checkout') return;
    heading = 'Walking there';
    walkTo(p);
  };
  for (const ws of world.stores) if (passport.has(`store-${ws.info.id}`)) minimap.visited.add(ws.info.id);

  const updateStores = (dt: number) => {
    let nearest: WorldStore | undefined;
    let nearestD = Infinity;
    for (const ws of world.stores) {
      const d = Math.hypot(ws.door.x - player.pos.x, ws.door.z - player.pos.z);
      const inside = ws.contains(player.pos);
      // Doors slide open when someone is near.
      const near = inside || d < 3.6 || crowd.positions().some((p) => Math.hypot(ws.door.x - p.x, ws.door.z - p.z) < 2.2);
      const doors = ws.built.doors;
      const open = Math.max(0, Math.min(1, ((doors.left.userData.open as number) ?? 0) + (near ? dt * 2.5 : -dt * 1.6)));
      doors.left.userData.open = open;
      const slide = open * open * (3 - 2 * open) * (doors.width / 2 - 0.05);
      doors.left.position.x = -doors.width / 4 - slide;
      doors.right.position.x = doors.width / 4 + slide;
      if (ws.built.spinner) ws.built.spinner.rotation.y += dt * 0.25;
      const score = inside ? -1 : d;
      if (score < nearestD) {
        nearestD = score;
        nearest = ws;
      }
      if (inside) {
        passport.stamp(`store-${ws.info.id}`);
        minimap.visited.add(ws.info.id);
      }
    }
    // Full strength near the door or inside, off by 9 m: the hand-over between two stores happens dark.
    const fade = nearest ? Math.min(1, Math.max(0, 1 - (Math.max(0, nearestD) - 5) / 4)) : 0;
    if (nearest)
      storeLights.forEach((l, i) => {
        if (intro > 0.5) return;
        l.position.copy(nearest!.lights[i]);
        l.intensity = (nearest!.info.light ?? 11) * fade;
      });
    if (roasteryFront && Math.hypot(roasteryFront.x - player.pos.x, roasteryFront.z - player.pos.z) < 2.5) passport.stamp('roastery');
  };

  // ---- loop ---------------------------------------------------------------------------------------------
  const clock = new THREE.Clock();
  let elapsed = 0;
  let fps = 60;
  /** 1 on the start screen (the camera faces you, the tree behind), easing to 0 once you walk in. */
  let intro = autostart ? 0 : 1;
  let entering = false;
  let settle = 0;
  const shift = new THREE.Vector2();
  const introPos = new THREE.Vector3();
  const introQuat = new THREE.Quaternion();
  const introMatrix = new THREE.Matrix4();
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (intro) {
    input.enabled = false;
    player.yaw = 0.15;
  }
  /** Start screen: a slow drift in front of your character, lit by the two lights that later go to the stores. */
  const introView = (dt: number) => {
    if (entering) intro = Math.max(0, intro - dt / 1.6);
    const k = smoothstep(0, 1, intro);
    const sway = still ? 0 : Math.sin(elapsed * 0.25);
    const eye = introPos.set(player.pos.x + 0.35 + sway * 0.3, 1.45, player.pos.z + 3.3);
    introMatrix.lookAt(eye, new THREE.Vector3(player.pos.x, 1.12, player.pos.z), THREE.Object3D.DEFAULT_UP);
    introQuat.setFromRotationMatrix(introMatrix);
    camera.position.lerp(eye, k);
    camera.quaternion.slerp(introQuat, k);
    storeLights[0].position.set(player.pos.x + 1.6, 2.3, player.pos.z + 2.2);
    storeLights[1].position.set(player.pos.x - 1.8, 2.2, player.pos.z - 1.4);
    storeLights[0].intensity = 9 * k;
    storeLights[1].intensity = 12 * k;
  };
  /** Slide the picture aside for a panel (or the start card) without turning the camera. */
  const slide = (dt: number) => {
    const { width: w, height: h } = viewSize();
    if (intro > 0 && !entering) {
      const c = $('#loading .loading-card').getBoundingClientRect();
      const sheet = c.width > w * 0.7;
      shift.set(sheet ? 0 : -(c.right / 2 / w) * 0.9, sheet ? ((h - c.top) / 2 / h) * 0.95 : 0);
    } else {
      shift.x = damp(shift.x, panelShift.x, 6, dt);
      shift.y = damp(shift.y, panelShift.y, 6, dt);
    }
    if (Math.abs(shift.x) + Math.abs(shift.y) > 0.0005) camera.setViewOffset(w, h, shift.x * w, shift.y * h, w, h);
    else if (camera.view?.enabled) camera.clearViewOffset();
  };

  const frame = () => {
    const dt = Math.min(0.05, clock.getDelta());
    elapsed += dt;
    fps = fps * 0.95 + (1 / Math.max(dt, 1e-3)) * 0.05;

    for (const code of input.pressed()) {
      if (ui.isTyping() || intro > 0) continue;
      if (code === 'KeyE' || code === 'Enter') interact();
      else if (code === 'Tab') ui.kind === 'basket' ? ui.close() : ui.showBasket();
      else if (code === 'Escape') ui.close();
      else if (code === 'KeyM') setMuted(!sound.muted);
      else if (code === 'KeyP') togglePassport();
      else if (code === 'KeyG') goNext();
      else if (code === 'KeyH') toggleHelp();
      else if ((code === 'Digit1' || code === 'Digit2') && ui.kind === 'product') ui.selectVariant(code === 'Digit1' ? 0 : 1);
    }

    player.update(dt, input, rig.yaw, colliders, crowd.positions());
    focus = computeFocus();
    me.update(dt, player.speed, player.turnRate, focus?.kind === 'slot' ? focus.slot.anchor : focus?.kind === 'till' ? registerPos : focus?.kind === 'demo' ? focus.item.anchor : undefined);
    crowd.update(dt, player.pos, colliders);
    rig.speed = player.speed;
    rig.looking = touch.looking;
    // On a guided walk the camera stays behind you, then settles over your shoulder at the end.
    settle = player.guided ? 1.4 : player.speed > 0.3 ? 0 : Math.max(0, settle - dt);
    rig.follow = settle > 0 && intro === 0 ? player.yaw + (player.autoTarget ? 0 : 0.42) : undefined;
    rig.shoulder = focus ? (compact ? 0.35 : 0.85) : 0;
    slide(dt);
    rig.update(dt, input, player.pos, colliders);
    camera.updateMatrixWorld();
    crowd.clearView(camera.position, player.pos);
    updateStores(dt);
    if (intro > 0) {
      introView(dt);
      camera.updateMatrixWorld();
    }
    if (walked < 6) walked += player.speed * dt;
    else if (opened) help.classList.add('quiet');
    opened ||= !!ui.kind;
    world.update(dt, camera);
    sound.update(dt);

    // Walking along a counter with a product open: the card follows the bag in front of you.
    if (ui.kind === 'product' && ui.productOpen && player.speed > 0.2 && focus?.kind === 'slot' && focus.slot.product.id !== ui.productOpen.id)
      openProduct(focus.slot);
    // Close the panel when walking away from what it is about.
    if (ui.kind === 'product' && ui.productOpen) {
      const s = slotByProduct.get(ui.productOpen.id);
      if (s && s.anchor.distanceTo(player.pos) > 3.4) ui.close();
    }
    if ((ui.kind === 'checkout' || ui.kind === 'order') && registerPos.distanceTo(player.pos) > 5 && !ui.isTyping()) ui.close();
    if (ui.kind === 'demo' && ui.demoOpen) {
      const it = world.stores.flatMap((w) => w.items).find((x) => x.product.id === ui.demoOpen!.id);
      if (it && Math.hypot(it.anchor.x - player.pos.x, it.anchor.z - player.pos.z) > it.reach + 1.5) ui.close();
      else if (player.speed > 0.2 && focus?.kind === 'demo' && focus.item.product.id !== ui.demoOpen.id) ui.showDemoProduct(focus.item.product, focus.store.info.name);
    }

    // Bags flying into the basket.
    for (let i = flyers.length - 1; i >= 0; i--) {
      const f = flyers[i];
      f.t += dt / 0.55;
      const t = Math.max(0, f.t);
      const to = me.basket ? me.basket.getWorldPosition(new THREE.Vector3()) : player.pos.clone().setY(1);
      const p = f.from.clone().lerp(to, t);
      p.y += Math.sin(Math.PI * t) * 0.6;
      f.mesh.position.copy(p);
      f.mesh.rotation.set(t * 4, t * 6, 0);
      f.mesh.scale.setScalar(1 - 0.5 * t);
      if (f.t >= 1) {
        scene.remove(f.mesh);
        flyers.splice(i, 1);
        pendingFly--;
        if (pendingFly === 0) syncBasket();
      }
    }

    const focusSlot = hover && !input.locked ? hover : focus?.kind === 'slot' ? focus.slot : undefined;
    highlight(focusSlot, elapsed);
    // Prompt above the focused bag or the till.
    if (!ui.kind || ui.kind === 'basket') {
      if (focusSlot) {
        const v = focusSlot.product.variants[0];
        const at = project(focusSlot.anchor.clone().add(new THREE.Vector3(0, 0.48, 0)));
        ui.setPrompt(at.behind ? null : at.x, at.y, focusSlot.product.name, `${v.size} · ${formatMoney(v.discounted ?? v.price, store.market.locale)}${focusSlot.product.variants.length > 1 ? ` · ${focusSlot.product.variants.length} sizes` : ''}`);
      } else if (focus?.kind === 'demo') {
        const at = project(focus.item.anchor.clone().add(new THREE.Vector3(0, 0.55, 0)));
        const cur = store.market.currency;
        ui.setPrompt(at.behind ? null : at.x, at.y, focus.item.product.name, `${focus.store.info.name} · ${formatMoney({ centAmount: focus.item.product.price[cur], currencyCode: cur, fractionDigits: 2 }, store.market.locale)} · demo`);
      } else if (focus?.kind === 'till') {
        const at = project(registerPos.clone().add(new THREE.Vector3(0, 0.6, 0)));
        const c = store.cart;
        ui.setPrompt(at.behind ? null : at.x, at.y, c?.itemCount ? 'Pay at the checkout' : 'Checkout', c?.itemCount ? `${c.itemCount} item${c.itemCount === 1 ? '' : 's'} · ${formatMoney(c.total, store.market.locale)}` : 'Your basket is empty');
      } else {
        const runner = crowd.runnerNear(player.pos, 2.6);
        const at = runner && project(runner.pos.clone().setY(2.05));
        ui.setPrompt(at && !at.behind ? at.x : null, at?.y, 'The winter runner', 'Say hi');
      }
    } else ui.setPrompt(null);
    // The next stop: the line top left, a marker over the place (pinned to the side when off screen) and
    // a ring on the map.
    const stop = nextStop();
    const away = stop ? flat(stop.mark, player.pos) : 0;
    const walking = player.guided && intro === 0;
    if (!walking) heading = undefined;
    guide.set((walking && heading) || (stop?.title ?? 'You found everything'), walking ? 'walking' : !stop ? 'done' : away < 3.2 ? 'here' : 'go');
    minimap.target = stop?.mark;
    if (stop && !ui.kind && !focus && away > 2.5) {
      const at = project(stop.mark);
      const { width: w, height: h } = viewSize();
      const text = `${stop.name} · ${Math.round(away)} m`;
      const off = at.behind || at.x < 0 || at.x > w || at.y < 0;
      if (off) {
        const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
        ui.setMarker(stop.mark.clone().sub(camera.position).dot(right) > 0 ? w : 0, h * 0.5, true, text);
      } else ui.setMarker(at.x, Math.min(h - 80, Math.max(140, at.y)), false, text);
    } else ui.setMarker(null);

    // The focus ring under a store product.
    if (focus?.kind === 'demo') {
      ring.visible = true;
      ring.position.set(focus.item.anchor.x, 0.035, focus.item.anchor.z);
      ring.scale.setScalar(focus.item.ring);
      (ring.material as THREE.MeshBasicMaterial).opacity = 0.55 + 0.3 * Math.sin(elapsed * 5);
    } else ring.visible = false;
    if (!compact) minimap.update(player.pos, player.yaw, crowd.positions());
    if (input.touch)
      touch.setAction(ui.kind || !focus ? (!ui.kind && crowd.runnerNear(player.pos, 2.6) ? 'Talk' : '') : focus.kind === 'till' ? 'Pay' : 'Look');

    renderer.render(dt);
    requestAnimationFrame(frame);
  };

  // ---- debug / test hooks (used by tools/shots.ts) -------------------------------------------------------
  const keyTimers = new Map<string, number>();
  Object.assign(window, {
    __market: {
      ready: true,
      state: () => ({
        pos: player.pos.toArray().map((v) => +v.toFixed(2)),
        yaw: +player.yaw.toFixed(2),
        camYaw: +rig.yaw.toFixed(2),
        speed: +player.speed.toFixed(2),
        focus: focus?.kind === 'slot' ? focus.slot.product.name : focus?.kind,
        panel: ui.kind,
        cart: store.cart && { id: store.cart.id, items: store.cart.itemCount, total: store.cart.total, codes: store.cart.discountCodes },
        lastOrder: store.lastOrder?.orderNumber,
        market: store.market.country,
        fps: Math.round(fps),
        quality: renderer.quality,
        drawCalls: glRenderer.info.render.calls,
        triangles: glRenderer.info.render.triangles,
      }),
      teleport(x: number, z: number, yaw = player.yaw) {
        player.pos.set(x, 0, z);
        player.vel.set(0, 0, 0);
        player.yaw = yaw;
        colliders.resolve(player.pos, 0.3);
        rig.snap(player.pos);
      },
      view(yaw: number, pitch: number, dist: number) {
        rig.manual = false;
        rig.yaw = yaw;
        rig.pitch = pitch;
        (rig as unknown as { zoom: number }).zoom = dist;
        rig.distance = dist;
      },
      freeCam(px: number, py: number, pz: number, tx: number, ty: number, tz: number) {
        rig.manual = true;
        camera.position.set(px, py, pz);
        camera.lookAt(tx, ty, tz);
      },
      hold(code: string, ms: number) {
        input.keys.add(code);
        clearTimeout(keyTimers.get(code));
        keyTimers.set(code, window.setTimeout(() => input.keys.delete(code), ms));
      },
      press(code: string) {
        window.dispatchEvent(new KeyboardEvent('keydown', { code }));
        window.dispatchEvent(new KeyboardEvent('keyup', { code }));
      },
      walkTo(x: number, z: number) {
        player.autoTarget = new THREE.Vector3(x, 0, z);
      },
      slots: () => slots.map((s) => ({ name: s.product.name, stall: s.stall.title, x: +s.anchor.x.toFixed(2), z: +s.anchor.z.toFixed(2) })),
      stalls: () => stalls.map((s) => ({ title: s.title, front: s.browseSpot.getWorldPosition(new THREE.Vector3()).toArray().map((v) => +v.toFixed(2)) })),
      shot(on: boolean) {
        document.body.classList.toggle('shot', on);
      },
      quality: (q: 'high' | 'medium' | 'low') => renderer.setQuality(q),
      ui,
      store,
      crowd,
      colliders,
      shops: () => world.stores.map((ws) => ({ id: ws.info.id, door: ws.door.toArray().map((v) => +v.toFixed(2)), outside: ws.outside.toArray().map((v) => +v.toFixed(2)), yaw: +ws.yaw.toFixed(3), inside: ws.contains(player.pos) })),
      passport: () => passport,
      scene,
      camera,
      gl: glRenderer,
      renderer,
      THREE,
    },
  });

  // ---- enter ----------------------------------------------------------------------------------------------
  await nextFrame();
  renderer.render(0.016); // compile shaders behind the loading card
  // Look picker: three tiles drawn from the outfits; picking one re-dresses your character.
  const looksEl = $('#looks');
  const renderLooks = () => {
    looksEl.innerHTML = PLAYER_LOOKS.map(
      (l, i) => `<button class="look${i === lookIndex ? ' on' : ''}" data-i="${i}" aria-pressed="${i === lookIndex}"><span class="look-crop">${figureSvg(l.outfit, l.name)}</span><span>${l.name}</span></button>`
    ).join('');
    for (const b of looksEl.querySelectorAll<HTMLButtonElement>('button'))
      b.addEventListener('click', () => {
        const i = Number(b.dataset.i);
        if (i === lookIndex) return;
        lookIndex = i;
        localStorage.setItem('coffee-market.look', PLAYER_LOOKS[i].id);
        scene.remove(me.root);
        me = dress(i);
        scene.add(me.root);
        player.character = me;
        me.root.position.copy(player.pos);
        me.root.rotation.y = player.yaw;
        syncBasket();
        renderLooks();
      });
  };
  renderLooks();
  // The product photos are large and few: have them ready before the first card opens.
  for (const src of [...new Set(catalog.products.map((p) => p.image))].slice(0, 12)) {
    if (!src) continue;
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.src = src;
  }
  document.body.classList.add('ready');
  if (autostart) $('#loading').remove();
  else {
    const enter = $<HTMLButtonElement>('#enter');
    enter.disabled = false;
    enter.textContent = waiting ? `Back to the market · ${waiting} in your basket` : 'Enter the commercetools market';
    enter.focus();
    enter.onclick = () => {
      if (entering) return;
      entering = true;
      sound.start();
      if (still) intro = 0.001;
      player.turnTo(new THREE.Vector3(0, 0, -1));
      input.enabled = true;
      document.body.classList.remove('intro');
      $('#loading').classList.add('gone');
      setTimeout(() => $('#loading').remove(), 900);
      input.lock();
    };
  }
  requestAnimationFrame(frame);
}

boot().catch((e) => {
  console.error(e);
  step(`Something went wrong: ${e instanceof Error ? e.message : e}`, 'err');
});
