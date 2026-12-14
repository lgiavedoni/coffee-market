// Client-side shop state: the market (country/currency), its catalog and its basket. The basket is a
// commercetools cart, created on the first add; its id is kept per market so a reload resumes it.
import { ApiError, api } from './api.ts';
import { MARKETS, type Address, type CartView, type Catalog, type CheckoutRequest, type Country, type Market, type OrderView, type ShippingOption } from '../shared/types.ts';

const key = (c: Country) => `coffee-market.cart.${c}`;

export class Store extends EventTarget {
  market: Market = MARKETS.US;
  catalog?: Catalog;
  cart?: CartView;
  shippingOptions?: ShippingOption[];
  lastOrder?: OrderView;

  private emit(type: 'catalog' | 'cart' | 'order') {
    this.dispatchEvent(new Event(type));
  }

  private catalogRequest = 0;

  /**
   * Load a market's catalog. The market only changes once its catalog has arrived (a failed switch leaves
   * everything as it was), and a response overtaken by a later request is dropped.
   */
  async loadCatalog(country: Country, fresh = false) {
    const request = ++this.catalogRequest;
    const catalog = await api.catalog(country, fresh);
    if (request !== this.catalogRequest) return this.catalog!;
    this.market = MARKETS[country];
    this.catalog = catalog;
    this.emit('catalog');
    return catalog;
  }

  /** Resume the basket of this market, if one was started earlier and is still open. */
  async restoreCart() {
    this.cart = undefined;
    this.shippingOptions = undefined;
    const id = localStorage.getItem(key(this.market.country));
    if (id) {
      try {
        this.cart = await api.cart(id);
      } catch (e) {
        if (e instanceof ApiError && (e.status === 404 || e.status === 409)) localStorage.removeItem(key(this.market.country));
        else throw e;
      }
    }
    this.emit('cart');
  }

  private async ensureCart(): Promise<CartView> {
    if (this.cart) return this.cart;
    const country = this.market.country;
    // A basket saved for this market that could not be restored earlier is tried again before a new one.
    const saved = localStorage.getItem(key(country));
    if (saved) {
      try {
        const cart = await api.cart(saved);
        if (this.market.country === country) this.cart = cart;
        return cart;
      } catch (e) {
        if (!(e instanceof ApiError && (e.status === 404 || e.status === 409))) throw e;
        localStorage.removeItem(key(country));
      }
    }
    const cart = await api.createCart(country);
    localStorage.setItem(key(country), cart.id);
    if (this.market.country === country) this.cart = cart;
    return cart;
  }

  /**
   * Run a cart operation. If the market changed while it was in flight, the result belongs to the old
   * market's basket: it is returned but not taken as the current basket.
   */
  private async withCart(fn: (id: string) => Promise<CartView>): Promise<CartView> {
    const country = this.market.country;
    const cart = await this.ensureCart();
    let result: CartView;
    try {
      result = await fn(cart.id);
    } catch (e) {
      // The cart was ordered or deleted elsewhere: start a new one and retry once.
      if (e instanceof ApiError && (e.code === 'CartNotFound' || e.code === 'CartNotActive')) {
        localStorage.removeItem(key(country));
        if (this.market.country === country) this.cart = undefined;
        const fresh = await this.ensureCart();
        result = await fn(fresh.id);
      } else throw e;
    }
    if (this.market.country !== country) return result;
    this.cart = result;
    this.emit('cart');
    return this.cart;
  }

  add(sku: string, quantity: number) {
    return this.withCart((id) => api.addLine(id, sku, quantity));
  }

  setQuantity(lineId: string, quantity: number) {
    return this.withCart((id) => api.setQuantity(id, lineId, quantity));
  }

  addCode(code: string) {
    return this.withCart((id) => api.addCode(id, code));
  }

  removeCode(codeId: string) {
    return this.withCart((id) => api.removeCode(id, codeId));
  }

  async loadShipping() {
    const cart = await this.ensureCart();
    this.shippingOptions = await api.shipping(cart.id);
    return this.shippingOptions;
  }

  setAddress(address: Partial<Address>) {
    return this.withCart((id) => api.setAddress(id, address));
  }

  setShipping(methodId: string) {
    return this.withCart((id) => api.setShipping(id, methodId));
  }

  async checkout(req: CheckoutRequest): Promise<OrderView> {
    const cart = await this.ensureCart();
    const order = await api.checkout(cart.id, req);
    localStorage.removeItem(key(this.market.country));
    this.cart = undefined;
    this.shippingOptions = undefined;
    this.lastOrder = order;
    this.emit('order');
    this.emit('cart');
    return order;
  }
}
