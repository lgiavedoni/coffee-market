// Products sold in the open stores around the plaza. They are demo listings defined in code (not in
// commercetools yet), shaped so they can later be imported into a commercetools project: name,
// description, price per currency, and an image rendered from the 3D model (public/store-products/).
// The stores are brands commercetools lists publicly as customers; the products are generic items of
// the kind each sells, with no brand logos or trademarked product names.

export type StoreId = 'bmw' | 'lululemon' | 'sephora' | 'bang-olufsen';

export interface StoreInfo {
  id: StoreId;
  /** Name as commercetools writes it on its customer directory. */
  name: string;
  tagline: string;
  /** Interior palette. */
  floor: number;
  wall: number;
  accent: number;
  /** Interior light strength (dark rooms need more). */
  light?: number;
}

export interface DemoProduct {
  id: string;
  store: StoreId;
  name: string;
  description: string;
  /** Prices in cents per currency (demo values). */
  price: { USD: number; EUR: number };
  /** Which procedural model draws it (src/product-models.ts). */
  model: string;
  image: string;
}

export const STORES: Record<StoreId, StoreInfo> = {
  bmw: { id: 'bmw', name: 'BMW', tagline: 'Showroom', floor: 0x2a2b2f, wall: 0xdfe1e4, accent: 0x1c69d4 },
  lululemon: { id: 'lululemon', name: 'lululemon', tagline: 'Yoga & run', floor: 0xb89b78, wall: 0xf3efe8, accent: 0xc8102e },
  sephora: { id: 'sephora', name: 'Sephora', tagline: 'Beauty', floor: 0xe9e6e1, wall: 0xf7f5f2, accent: 0x111111 },
  'bang-olufsen': { id: 'bang-olufsen', name: 'Bang & Olufsen', tagline: 'Sound', floor: 0x6b4c34, wall: 0x2b2a2c, accent: 0xb08d57, light: 24 },
};

const p = (id: string, store: StoreId, name: string, description: string, usd: number, eur: number, model = id): DemoProduct => ({
  id,
  store,
  name,
  description,
  price: { USD: usd, EUR: eur },
  model,
  image: `/store-products/${id}.png`,
});

export const DEMO_PRODUCTS: DemoProduct[] = [
  p('bmw-electric-sedan', 'bmw', 'Electric touring sedan', 'Four-door electric sedan in mineral grey, on the showroom turntable.', 6_890_000, 6_490_000),
  p('bmw-alloy-wheel', 'bmw', '20-inch alloy wheel', 'Five-spoke forged wheel with a performance tyre.', 89_000, 84_000),
  p('bmw-kids-car', 'bmw', "Kids' electric ride-on", 'A small battery car with working lights, for drivers aged 3 to 6.', 34_900, 32_900),
  p('lulu-leggings', 'lululemon', 'High-rise yoga leggings', 'Buttery-soft leggings for yoga and studio days, in three colours.', 9_800, 10_800),
  p('lulu-hoodie', 'lululemon', 'Full-zip hoodie', 'Brushed cotton-blend hoodie with thumbholes.', 11_800, 12_800),
  p('lulu-yoga-mat', 'lululemon', '5 mm yoga mat', 'Grippy reversible mat that rolls up small.', 8_800, 9_800),
  p('lulu-bottle', 'lululemon', 'Insulated bottle, 710 ml', 'Keeps coffee hot for 12 hours and water cold for 24.', 3_800, 4_200),
  p('sephora-perfume', 'sephora', 'Eau de parfum, 50 ml', 'Warm amber and vanilla in a heavy glass bottle.', 9_500, 8_900),
  p('sephora-lipstick', 'sephora', 'Satin lipstick', 'Long-wear satin finish, in twelve shades.', 2_400, 2_200),
  p('sephora-serum', 'sephora', 'Hydrating face serum', 'Lightweight serum with hyaluronic acid, 30 ml.', 5_800, 5_400),
  p('bo-headphones', 'bang-olufsen', 'Wireless over-ear headphones', 'Noise-cancelling headphones in aluminium and leather.', 49_900, 49_900),
  p('bo-floor-speaker', 'bang-olufsen', 'Floor-standing speaker', 'A sculpted column speaker that fills a room.', 299_000, 299_000),
  p('bo-portable-speaker', 'bang-olufsen', 'Portable speaker', 'Round wireless speaker with a leather strap.', 24_900, 24_900),
];
