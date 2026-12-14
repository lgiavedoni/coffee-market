// commercetools operations behind the market: catalog with price selection, carts, shipping, orders.
// Uses the repo's Node client (src/ct.ts, client credentials from ./.env). Everything the browser gets
// is trimmed to the shapes in shared/types.ts.
import { randomUUID } from 'node:crypto';
import { CtHttpError, ct } from './ct.ts';
import {
  CART_PREFIX,
  MARKETS,
  ORDER_PREFIX,
  type Address,
  type CartDiscountLine,
  type CartView,
  type Catalog,
  type CatalogProduct,
  type CheckoutRequest,
  type Country,
  type Money,
  type OrderView,
  type ShippingOption,
} from '../shared/types.ts';

export class ShopError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function marketOf(country: unknown) {
  const m = MARKETS[String(country ?? 'US').toUpperCase() as Country];
  if (!m) throw new ShopError(400, 'Unknown market');
  return m;
}

const loc = (v: Record<string, string> | undefined, locale: string): string | undefined =>
  v ? (v[locale] ?? v['en-US'] ?? Object.values(v)[0]) : undefined;

const money = (m: any): Money => ({
  centAmount: m.centAmount,
  currencyCode: m.currencyCode,
  fractionDigits: m.fractionDigits ?? 2,
});

function sizeLabel(weightOz: number | undefined, sku: string, locale: string): string {
  if (weightOz === undefined) return sku.endsWith('2lb') ? '2 lb' : '1 bag';
  if (locale === 'de-DE') return `${Math.round(weightOz * 28.3495)} g`;
  return weightOz >= 16 && weightOz % 16 === 0 ? `${weightOz / 16} lb` : `${weightOz} oz`;
}

const attr = (variant: any, name: string) => variant.attributes?.find((a: any) => a.name === name)?.value;

// ---- catalog -------------------------------------------------------------------------------------

let projectName: string | undefined;
const catalogCache = new Map<Country, { at: number; catalog: Catalog }>();
const CATALOG_TTL = 30_000;

/**
 * Published products with the price commercetools selects for the market (currency + country), and the
 * categories that get a stall. A product in several categories goes to the one with the most products,
 * so "Demo Category" (whose products are all also elsewhere) gets no stall of its own.
 */
export async function catalog(country: Country, fresh = false): Promise<Catalog> {
  const hit = catalogCache.get(country);
  if (hit && !fresh && Date.now() - hit.at < CATALOG_TTL) return hit.catalog;
  const market = MARKETS[country];
  const [project, products, categories] = await Promise.all([
    projectName ? Promise.resolve({ name: projectName }) : ct.get<{ name: string }>(''),
    ct.all('product-projections', { staged: 'false', priceCurrency: market.currency, priceCountry: market.country }),
    ct.all('categories'),
  ]);
  projectName = project.name;

  const counts = new Map<string, number>();
  for (const p of products) for (const c of p.categories) counts.set(c.id, (counts.get(c.id) ?? 0) + 1);
  const catById = new Map(categories.map((c: any) => [c.id, c]));
  const order = (id: string) => Number(catById.get(id)?.orderHint ?? 1);

  const out: CatalogProduct[] = [];
  for (const p of products) {
    if (!p.categories.length) continue;
    const categoryId = [...p.categories]
      .map((c: any) => c.id as string)
      .sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || order(a) - order(b))[0];
    const variants = [p.masterVariant, ...p.variants]
      .filter((v: any) => v.sku && v.price)
      .map((v: any) => ({
        sku: v.sku as string,
        size: sizeLabel(attr(v, 'Weight'), v.sku, market.locale),
        weightOz: attr(v, 'Weight'),
        price: money(v.price.value),
        discounted: v.price.discounted ? money(v.price.discounted.value) : undefined,
        image: v.images?.[0]?.url,
      }))
      .sort((a, b) => (a.weightOz ?? 0) - (b.weightOz ?? 0));
    if (!variants.length) continue; // no price in this market: not sold here
    const mv = p.masterVariant;
    out.push({
      id: p.id,
      key: p.key,
      name: loc(p.name, market.locale) ?? p.id,
      description: loc(p.description, market.locale),
      categoryId,
      roast: attr(mv, 'Roast'),
      grind: attr(mv, 'Type'),
      organic: attr(mv, 'Organic'),
      kosher: attr(mv, 'Kosher'),
      image: mv.images?.[0]?.url,
      variants,
    });
  }

  const assigned = new Map<string, number>();
  for (const p of out) assigned.set(p.categoryId, (assigned.get(p.categoryId) ?? 0) + 1);
  const cats = [...assigned.entries()]
    .map(([id, count]) => ({ id, key: catById.get(id)?.key, name: loc(catById.get(id)?.name, market.locale) ?? 'Coffee', count }))
    .sort((a, b) => order(a.id) - order(b.id));
  out.sort((a, b) => a.name.localeCompare(b.name));

  const result: Catalog = { project: projectName ?? ct.projectKey(), market, categories: cats, products: out, fetchedAt: new Date().toISOString() };
  catalogCache.set(country, { at: Date.now(), catalog: result });
  return result;
}

// ---- carts -----------------------------------------------------------------------------------------

const productLookup = new Map<string, { image?: string }>();

function view(cart: any): CartView {
  const locale = MARKETS[cart.country as Country]?.locale ?? 'en-US';
  const names = new Map<string, string>();
  const discountName = (ref: any) => names.get(ref.id) ?? loc(ref.obj?.name, locale) ?? 'Discount';
  for (const l of cart.lineItems)
    for (const d of l.discountedPricePerQuantity)
      for (const inc of d.discountedPrice.includedDiscounts)
        if (inc.discount.obj) names.set(inc.discount.id, loc(inc.discount.obj.name, locale) ?? 'Discount');
  for (const inc of cart.discountOnTotalPrice?.includedDiscounts ?? [])
    if (inc.discount.obj) names.set(inc.discount.id, loc(inc.discount.obj.name, locale) ?? 'Discount');

  const lines = cart.lineItems.map((l: any) => {
    const per = new Map<string, number>();
    for (const d of l.discountedPricePerQuantity)
      for (const inc of d.discountedPrice.includedDiscounts)
        per.set(inc.discount.id, (per.get(inc.discount.id) ?? 0) + inc.discountedAmount.centAmount * d.quantity);
    const discounts: CartDiscountLine[] = [...per.entries()].map(([id, cents]) => ({
      name: discountName({ id }),
      amount: { centAmount: cents, currencyCode: cart.totalPrice.currencyCode, fractionDigits: cart.totalPrice.fractionDigits },
    }));
    return {
      id: l.id,
      productId: l.productId,
      name: loc(l.name, locale) ?? l.variant.sku,
      sku: l.variant.sku,
      size: sizeLabel(attr(l.variant, 'Weight'), l.variant.sku, locale),
      quantity: l.quantity,
      unitPrice: money(l.price.value),
      total: money(l.totalPrice),
      discounts,
      image: l.variant.images?.[0]?.url ?? productLookup.get(l.productId)?.image,
    };
  });
  const cur = { currencyCode: cart.totalPrice.currencyCode, fractionDigits: cart.totalPrice.fractionDigits };
  const subtotal = lines.reduce((s: number, l: any) => s + l.total.centAmount, 0);
  const totalDiscounts: CartDiscountLine[] = (cart.discountOnTotalPrice?.includedDiscounts ?? []).map((inc: any) => ({
    name: discountName(inc.discount),
    amount: money(inc.discountedAmount),
  }));
  const t = cart.taxedPrice;
  return {
    id: cart.id,
    version: cart.version,
    country: cart.country,
    currency: cart.totalPrice.currencyCode,
    itemCount: cart.lineItems.reduce((s: number, l: any) => s + l.quantity, 0),
    lines,
    subtotal: { centAmount: subtotal, ...cur },
    totalDiscounts,
    shipping: cart.shippingInfo
      ? { methodId: cart.shippingInfo.shippingMethod?.id, name: cart.shippingInfo.shippingMethodName, price: money(cart.shippingInfo.discountedPrice?.value ?? cart.shippingInfo.price) }
      : undefined,
    taxed: t ? { net: money(t.totalNet), gross: money(t.totalGross), tax: money(t.totalTax ?? { centAmount: t.totalGross.centAmount - t.totalNet.centAmount, ...cur }) } : undefined,
    total: money(t?.totalGross ?? cart.totalPrice),
    discountCodes: cart.discountCodes.map((d: any) => ({ id: d.discountCode.id, code: d.discountCode.obj?.code ?? '', state: d.state })),
  };
}

// Expanding the discounts gives their names (e.g. "10% off for All Orders") without extra requests.
const EXPAND = [
  'lineItems[*].discountedPricePerQuantity[*].discountedPrice.includedDiscounts[*].discount',
  'discountOnTotalPrice.includedDiscounts[*].discount',
  'discountCodes[*].discountCode',
]
  .map((e) => `expand=${encodeURIComponent(e)}`)
  .join('&');

async function loadCart(id: string): Promise<any> {
  if (!UUID.test(id)) throw new ShopError(404, 'Cart not found');
  let cart: any;
  try {
    cart = await ct.get(`/carts/${id}?${EXPAND}`);
  } catch (e) {
    if (e instanceof CtHttpError && e.status === 404) throw new ShopError(404, 'Cart not found', 'CartNotFound');
    throw e;
  }
  // The server holds a manage_project key: only ever touch carts this market created.
  if (!String(cart.anonymousId ?? '').startsWith(CART_PREFIX)) throw new ShopError(404, 'Cart not found', 'CartNotFound');
  if (cart.cartState !== 'Active') throw new ShopError(409, 'This basket has already been checked out', 'CartNotActive');
  return cart;
}

/** Apply update actions, retrying once on a version conflict. */
async function update(id: string, actions: (cart: any) => unknown[]): Promise<CartView> {
  for (let attempt = 0; ; attempt++) {
    const cart = await loadCart(id);
    try {
      const updated = await ct.post(`/carts/${id}?${EXPAND}`, { version: cart.version, actions: actions(cart) });
      return view(updated);
    } catch (e) {
      if (e instanceof CtHttpError && e.status === 409 && attempt < 2) continue;
      throw translate(e);
    }
  }
}

function translate(e: unknown): unknown {
  if (!(e instanceof CtHttpError)) return e;
  const body = e.body as any;
  const err = body?.errors?.[0];
  const code: string | undefined = err?.code;
  const messages: Record<string, string> = {
    DiscountCodeNonApplicable: 'That code does not exist or cannot be used right now.',
    MatchingPriceNotFound: 'This coffee has no price in this market.',
    InvalidItemShippingDetails: 'Shipping details are incomplete.',
    MissingTaxRateForCountry: 'No tax rate is configured for this address.',
  };
  return new ShopError(e.status >= 500 ? 502 : 400, (code && messages[code]) || err?.message || body?.message || 'commercetools rejected the request', code);
}

export async function createCart(country: Country): Promise<CartView> {
  const market = MARKETS[country];
  try {
    const cart = await ct.post(`/carts?${EXPAND}`, {
      currency: market.currency,
      country: market.country,
      locale: market.locale,
      anonymousId: `${CART_PREFIX}${randomUUID()}`,
      // A country-only address lets commercetools pick the tax rate from the first line onwards.
      shippingAddress: { country: market.country },
      taxMode: 'Platform',
      deleteDaysAfterLastModification: 7,
    });
    return view(cart);
  } catch (e) {
    throw translate(e);
  }
}

export async function getCart(id: string): Promise<CartView> {
  return view(await loadCart(id));
}

/** Any non-empty SKU or code commercetools could hold; values travel as JSON, so nothing needs escaping. */
const token = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : undefined);
const clampQty = (q: unknown) => {
  const n = Math.round(Number(q));
  if (!Number.isFinite(n) || n < 0 || n > 50) throw new ShopError(400, 'Quantity must be between 0 and 50');
  return n;
};

export async function addLine(id: string, sku: unknown, quantity: unknown): Promise<CartView> {
  const s = token(sku, 256);
  if (!s) throw new ShopError(400, 'Unknown product');
  const qty = clampQty(quantity);
  if (qty < 1) throw new ShopError(400, 'Quantity must be at least 1');
  return update(id, () => [{ action: 'addLineItem', sku: s, quantity: qty }]);
}

export async function setLineQuantity(id: string, lineId: string, quantity: unknown): Promise<CartView> {
  const qty = clampQty(quantity);
  return update(id, (cart) => {
    if (!cart.lineItems.some((l: any) => l.id === lineId)) throw new ShopError(404, 'That item is no longer in the basket');
    return [{ action: 'changeLineItemQuantity', lineItemId: lineId, quantity: qty }];
  });
}

export async function addCode(id: string, code: unknown): Promise<CartView> {
  // Codes are matched exactly by commercetools: send them as typed (trimmed), never re-cased.
  const c = token(code, 100);
  if (!c) throw new ShopError(400, 'Enter a discount code');
  try {
    return await update(id, () => [{ action: 'addDiscountCode', code: c }]);
  } catch (e) {
    // Most codes are created in capitals; "holiday25" should still find HOLIDAY25.
    if (e instanceof ShopError && e.code === 'DiscountCodeNonApplicable' && c !== c.toUpperCase())
      return update(id, () => [{ action: 'addDiscountCode', code: c.toUpperCase() }]);
    throw e;
  }
}

export async function removeCode(id: string, codeId: string): Promise<CartView> {
  if (!UUID.test(codeId)) throw new ShopError(400, 'Unknown code');
  return update(id, () => [{ action: 'removeDiscountCode', discountCode: { typeId: 'discount-code', id: codeId } }]);
}

/** Shipping methods commercetools matches to the cart (zone + currency), with the rate that applies. */
export async function shippingOptions(id: string): Promise<ShippingOption[]> {
  const cart = await loadCart(id);
  const res = await ct.get(`/shipping-methods/matching-cart?cartId=${cart.id}`);
  const locale = MARKETS[cart.country as Country]?.locale ?? 'en-US';
  const out: ShippingOption[] = [];
  for (const m of res.results) {
    if (!m.key) continue; // keyed methods only: the project also has leftover test methods
    const rate = m.zoneRates.flatMap((z: any) => z.shippingRates).find((r: any) => r.isMatching);
    if (!rate) continue;
    out.push({
      id: m.id,
      key: m.key,
      name: loc(m.localizedName, locale) ?? m.name,
      description: loc(m.localizedDescription, locale) ?? m.description,
      price: money(rate.price),
      freeAbove: rate.freeAbove ? money(rate.freeAbove) : undefined,
    });
  }
  return out.sort((a, b) => a.price.centAmount - b.price.centAmount);
}

export async function setShipping(id: string, methodId: unknown): Promise<CartView> {
  if (typeof methodId !== 'string' || !UUID.test(methodId)) throw new ShopError(400, 'Choose a delivery option');
  return update(id, () => [{ action: 'setShippingMethod', shippingMethod: { typeId: 'shipping-method', id: methodId } }]);
}

const text = (v: unknown, name: string, max = 80, required = true): string | undefined => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) {
    if (required) throw new ShopError(400, `${name} is required`);
    return undefined;
  }
  if (s.length > max) throw new ShopError(400, `${name} is too long`);
  return s;
};

function orderNumber(): string {
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  return `${ORDER_PREFIX}${ymd}-${randomUUID().slice(0, 6).toUpperCase()}`;
}

function address(a: Partial<Address> | undefined, country: string, required: boolean, email?: string) {
  a ??= {};
  return {
    firstName: text(a.firstName, 'First name', 80, required),
    lastName: text(a.lastName, 'Last name', 80, required),
    streetName: text(a.streetName, 'Street', 80, required),
    streetNumber: text(a.streetNumber, 'Number', 20, false),
    postalCode: text(a.postalCode, 'Postal code', 20, required),
    city: text(a.city, 'City', 80, required),
    // US sales tax depends on the state (the project has a rate per state).
    state: country === 'US' ? text(a.state, 'State', 2, false)?.toUpperCase() : undefined,
    country,
    email,
  };
}

/**
 * Delivery address on the cart while the shopper fills in the form, so tax (US: by state) and the total
 * shown are what the order will charge. Fields may still be incomplete here.
 */
export async function setAddress(id: string, a: unknown): Promise<CartView> {
  return update(id, (cart) => [{ action: 'setShippingAddress', address: address(a as Partial<Address>, cart.country, false) }]);
}

/** Address, delivery and email on the cart, then an order from it. No payment is taken. */
export async function checkout(id: string, req: CheckoutRequest): Promise<OrderView> {
  const email = text(req?.email, 'Email', 120)!;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ShopError(400, 'Enter a valid email');
  const cartView = await update(id, (cart) => {
    if (!cart.lineItems.length) throw new ShopError(400, 'The basket is empty');
    const addr = address(req?.address, cart.country, true, email);
    return [
      { action: 'setShippingAddress', address: addr },
      { action: 'setBillingAddress', address: addr },
      { action: 'setCustomerEmail', email },
      { action: 'setShippingMethod', shippingMethod: { typeId: 'shipping-method', id: text(req?.shippingMethodId, 'Delivery option', 40) } },
    ];
  });
  // Create the order; if something touched the cart in between (version conflict), retry once with the
  // cart as it is now, re-checking it is still ours and still open.
  const number = orderNumber();
  let order: any;
  for (let attempt = 0; ; attempt++) {
    const version = attempt === 0 ? cartView.version : (await loadCart(id)).version;
    try {
      order = await ct.post('/orders', { id: cartView.id, version, orderNumber: number });
      break;
    } catch (e) {
      if (e instanceof CtHttpError && e.status === 409 && attempt === 0) continue;
      throw translate(e);
    }
  }
  // The order exists from here on: building the reply must not turn it into an error.
  const t = order.taxedPrice;
  const cur = { currencyCode: order.totalPrice.currencyCode, fractionDigits: order.totalPrice.fractionDigits ?? 2 };
  const ship = order.shippingInfo;
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    createdAt: order.createdAt,
    itemCount: order.lineItems.reduce((s: number, l: any) => s + l.quantity, 0),
    total: money(t?.totalGross ?? order.totalPrice),
    taxed: t
      ? { net: money(t.totalNet), gross: money(t.totalGross), tax: money(t.totalTax ?? { centAmount: t.totalGross.centAmount - t.totalNet.centAmount, ...cur }) }
      : undefined,
    shipping: ship ? { name: ship.shippingMethodName, price: money(ship.discountedPrice?.value ?? ship.price) } : undefined,
    email: order.customerEmail,
  };
}

/** Remember product images so cart lines can show them (line item variants carry them too; this is a fallback). */
export function rememberImages(c: Catalog) {
  for (const p of c.products) productLookup.set(p.id, { image: p.image });
}
