// Shapes the market server sends to the browser. The server trims commercetools resources to these,
// so the browser never sees credentials or anything beyond what the shop needs.

export type Country = 'US' | 'DE';

export interface Market {
  country: Country;
  currency: 'USD' | 'EUR';
  locale: 'en-US' | 'de-DE';
  label: string;
}

export const MARKETS: Record<Country, Market> = {
  US: { country: 'US', currency: 'USD', locale: 'en-US', label: 'United States · USD' },
  DE: { country: 'DE', currency: 'EUR', locale: 'de-DE', label: 'Deutschland · EUR' },
};

export interface Money {
  centAmount: number;
  currencyCode: string;
  fractionDigits: number;
}

export interface CatalogVariant {
  sku: string;
  /** Pack size, e.g. "12 oz" (US) or "340 g" (DE). */
  size: string;
  weightOz?: number;
  /** The price commercetools selected for this market (price selection by currency and country). */
  price?: Money;
  /** Set when a product discount applies to the selected price. */
  discounted?: Money;
  image?: string;
}

export interface CatalogProduct {
  id: string;
  key?: string;
  name: string;
  description?: string;
  categoryId: string;
  roast?: string;
  grind?: string;
  organic?: boolean;
  kosher?: boolean;
  image?: string;
  variants: CatalogVariant[];
}

export interface CatalogCategory {
  id: string;
  key?: string;
  name: string;
  count: number;
}

export interface Catalog {
  project: string;
  market: Market;
  categories: CatalogCategory[];
  products: CatalogProduct[];
  fetchedAt: string;
}

export interface CartDiscountLine {
  name: string;
  amount: Money;
}

export interface CartLine {
  id: string;
  productId: string;
  name: string;
  sku: string;
  size: string;
  quantity: number;
  unitPrice: Money;
  /** Line total after line-level discounts. */
  total: Money;
  discounts: CartDiscountLine[];
  image?: string;
}

export interface CartView {
  id: string;
  version: number;
  country: Country;
  currency: string;
  itemCount: number;
  lines: CartLine[];
  /** Sum of the line totals (after line discounts, before cart-total discounts and shipping). */
  subtotal: Money;
  /** Discounts on the cart total (e.g. "10% off for All Orders"), named. */
  totalDiscounts: CartDiscountLine[];
  shipping?: { methodId?: string; name: string; price: Money };
  /** Present once commercetools has computed taxes for every line. */
  taxed?: { net: Money; gross: Money; tax: Money };
  total: Money;
  discountCodes: { id: string; code: string; state: string }[];
}

export interface ShippingOption {
  id: string;
  key: string;
  name: string;
  description?: string;
  price: Money;
  freeAbove?: Money;
}

export interface Address {
  firstName: string;
  lastName: string;
  streetName: string;
  streetNumber?: string;
  postalCode: string;
  city: string;
  state?: string;
}

export interface CheckoutRequest {
  email: string;
  shippingMethodId: string;
  address: Address;
}

export interface OrderView {
  id: string;
  orderNumber: string;
  createdAt: string;
  itemCount: number;
  total: Money;
  taxed?: { net: Money; gross: Money; tax: Money };
  shipping?: { name: string; price: Money };
  email?: string;
}

export interface ApiError {
  error: string;
  code?: string;
}

/** Prefix of every order the market creates (cleanup: `npm run market:cleanup`). */
export const ORDER_PREFIX = 'MKT-';
/** Prefix of the anonymousId of every cart the market creates; the server only touches these carts. */
export const CART_PREFIX = 'market-';
