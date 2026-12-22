// HTML overlays: top bar (live source, market switch, basket), the side panel (product, basket,
// checkout, order confirmation), the floating "E" prompt and the pay-here marker, and toasts.
// Everything shown about money comes from the commercetools cart or price selection.
import type { CartView, CatalogProduct, CheckoutRequest, Country, Money, ShippingOption } from '../shared/types.ts';
import type { Store } from './store.ts';
import { DEMO_PRODUCTS, STORES, type DemoProduct } from './store-products.ts';
import { formatMoney } from './util.ts';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const ROAST_LEVEL: Record<string, number> = { light: 1, 'medium-light': 2, medium: 3, 'medium-dark': 4, dark: 5 };

export type PanelKind = 'product' | 'demo' | 'basket' | 'checkout' | 'order';

export interface UIHooks {
  onPanel(kind: PanelKind | undefined): void;
  onAdded(product: CatalogProduct, sku: string, quantity: number): void;
  onOrdered(): void;
  onMarket(country: Country): void;
  onError(): void;
  onWayToCheckout(): void;
  /** The order confirmation's button: on to the next stop. */
  onNext(): void;
  /** What the guide suggests next, for the confirmation. */
  nextStop(): string | undefined;
  onWish?(p: DemoProduct): void;
  onWished?(): void;
}

const ADDRESS: Record<Country, CheckoutRequest['address'] & { email: string }> = {
  US: { firstName: 'Alex', lastName: 'Rivera', streetName: 'Market Street', streetNumber: '12', postalCode: '10001', city: 'New York', state: 'NY', email: 'shopper@example.com' },
  DE: { firstName: 'Alex', lastName: 'Muster', streetName: 'Marktplatz', streetNumber: '3', postalCode: '10115', city: 'Berlin', email: 'shopper@example.com' },
};

/** Esc on a keyboard, a cross under a finger. `.keys` shows with a keyboard, `.taps` on touch screens. */
const CLOSE = '<button class="close" aria-label="Close"><span class="keys">Esc</span><span class="taps" aria-hidden="true">✕</span></button>';

export class UI {
  private panel = $('#panel');
  private promptEl = $('#prompt');
  private promptHalf = 0;
  private markerEl = $('#marker');
  kind?: PanelKind;
  productOpen?: CatalogProduct;
  private selectedSku?: string;
  private qty = 1;
  private busy = false;
  private form: CheckoutRequest['address'] & { email: string } = { ...ADDRESS.US };
  private formCountry: Country = 'US';
  private checkoutError = '';
  private codeError = '';
  private store: Store;
  private hooks: UIHooks;

  constructor(store: Store, hooks: UIHooks) {
    this.store = store;
    this.hooks = hooks;
    $('#basketBtn').addEventListener('click', () => (this.kind === 'basket' ? this.close() : this.showBasket()));
    for (const b of document.querySelectorAll<HTMLButtonElement>('#marketSwitch button'))
      b.addEventListener('click', () => hooks.onMarket(b.dataset.country as Country));
    store.addEventListener('cart', () => {
      this.renderTop();
      if (this.kind === 'basket') this.showBasket();
      if (this.kind === 'checkout' && store.cart) this.refreshCheckout();
    });
    store.addEventListener('catalog', () => {
      this.renderTop();
      // Only a market switch resets the address (the periodic price refresh must not wipe a typed form).
      if (this.formCountry !== store.market.country) {
        this.formCountry = store.market.country;
        this.form = { ...ADDRESS[store.market.country] };
      }
    });
  }

  private money(m: Money | undefined) {
    return formatMoney(m, this.store.market.locale);
  }

  renderTop() {
    const s = this.store;
    const live = $('#live');
    if (s.catalog) {
      live.className = 'live on';
      const t = new Date(s.catalog.fetchedAt).toLocaleTimeString(s.market.locale, { hour: '2-digit', minute: '2-digit' });
      $('#liveText').textContent = `Live from commercetools · ${t}`;
      live.title = `${s.catalog.project} · ${s.catalog.products.length} products · prices ${s.market.currency}/${s.market.country} read at ${t}`;
    }
    for (const b of document.querySelectorAll<HTMLButtonElement>('#marketSwitch button')) b.classList.toggle('on', b.dataset.country === s.market.country);
    const count = s.cart?.itemCount ?? 0;
    $('#basketCount').textContent = String(count);
    $('#basketTotal').textContent = count ? this.money(s.cart!.total) : '';
  }

  setLiveError(msg: string) {
    $('#live').className = 'live err';
    $('#liveText').textContent = msg;
  }

  bumpBasket() {
    const b = $('#basketBtn');
    b.classList.remove('bump');
    void b.offsetWidth;
    b.classList.add('bump');
  }

  toast(html: string, bad = false, ms = 3800) {
    const t = document.createElement('div');
    t.className = `toast${bad ? ' bad' : ''}`;
    t.innerHTML = html;
    $('#toasts').append(t);
    setTimeout(() => t.remove(), ms);
    while ($('#toasts').children.length > 3) $('#toasts').firstElementChild!.remove();
  }

  private error(e: unknown) {
    this.hooks.onError();
    const msg = e instanceof Error ? e.message : String(e);
    this.toast(esc(msg), true, 5200);
    return msg;
  }

  // ---- prompt & marker ----------------------------------------------------------------------------

  setPrompt(x: number | null, y = 0, name = '', sub = '') {
    if (x === null) {
      this.promptEl.classList.add('hidden');
      return;
    }
    this.promptEl.classList.remove('hidden');
    const n = this.promptEl.querySelector('.prompt-name')!;
    const s = this.promptEl.querySelector('.prompt-sub')!;
    if (n.textContent !== name || s.textContent !== sub) {
      n.textContent = name;
      s.textContent = sub;
      this.promptHalf = this.promptEl.offsetWidth / 2;
    }
    // Keep the whole label on screen (it matters on a narrow phone).
    const edge = this.promptHalf + 8;
    this.promptEl.style.left = `${Math.max(edge, Math.min(Math.max(edge, window.innerWidth - edge), x))}px`;
    this.promptEl.style.top = `${y}px`;
  }

  private markerText = '';
  private markerHalf = 0;

  setMarker(x: number | null, y = 0, edge = false, text = '') {
    if (x === null) {
      this.markerEl.classList.add('hidden');
      return;
    }
    this.markerEl.classList.remove('hidden');
    if (text !== this.markerText) {
      this.markerText = text;
      this.markerEl.querySelector('span')!.textContent = text;
      this.markerHalf = 0;
    }
    this.markerHalf ||= this.markerEl.offsetWidth && this.markerEl.offsetWidth / 2 + 22; // 0 while hidden; room for the arrow
    x = Math.max(this.markerHalf, Math.min(window.innerWidth - this.markerHalf, x));
    this.markerEl.classList.toggle('edge', edge && x > window.innerWidth / 2);
    this.markerEl.classList.toggle('edge-left', edge && x <= window.innerWidth / 2);
    this.markerEl.style.left = `${x}px`;
    this.markerEl.style.top = `${y}px`;
  }

  // ---- panel ----------------------------------------------------------------------------------------

  private open(kind: PanelKind, html: string) {
    const changed = this.kind !== kind;
    this.kind = kind;
    this.panel.dataset.kind = kind;
    this.panel.innerHTML = html;
    this.panel.classList.remove('hidden');
    if (!changed) this.panel.style.animation = 'none';
    else this.panel.style.animation = '';
    this.panel.querySelector('.close')?.addEventListener('click', () => this.close());
    if (changed) this.hooks.onPanel(kind);
  }

  /** Drop a pending address sync (closing the checkout, switching market). */
  cancelSync() {
    clearTimeout(this.syncTimer);
    this.syncTimer = undefined;
  }

  close() {
    this.cancelSync();
    if (!this.kind) return;
    this.kind = undefined;
    this.productOpen = undefined;
    this.demoOpen = undefined;
    this.panel.classList.add('hidden');
    this.panel.innerHTML = '';
    this.hooks.onPanel(undefined);
  }

  private productLabel = '';
  private detailsOpen = false;

  showProduct(product: CatalogProduct, label: string) {
    if (this.productOpen?.id !== product.id) {
      this.selectedSku = product.variants[0].sku;
      this.qty = 1;
    }
    this.productOpen = product;
    this.productLabel = label;
    this.renderProduct();
  }

  private renderProduct() {
    const p = this.productOpen!;
    const m = this.store.market;
    const v = p.variants.find((x) => x.sku === this.selectedSku) ?? p.variants[0];
    const unit = v.discounted ?? v.price;
    const total = unit ? { ...unit, centAmount: unit.centAmount * this.qty } : undefined;
    const chips = [p.grind && esc(p.grind), p.organic && `<span class="chip good">${m.locale === 'de-DE' ? 'Bio' : 'Organic'}</span>`, p.kosher && 'Kosher']
      .filter(Boolean)
      .map((c) => (String(c).startsWith('<span') ? c : `<span class="chip">${c}</span>`))
      .join('');
    // Roast as on the Roastery's bags: five dots.
    const level = ROAST_LEVEL[(p.roast ?? '').toLowerCase()];
    const roast = p.roast
      ? `<div class="roast">${level ? `<span class="beans" aria-hidden="true">${[1, 2, 3, 4, 5].map((i) => `<i${i <= level ? ' class="on"' : ''}></i>`).join('')}</span>` : ''}${esc(p.roast)} roast</div>`
      : '';
    // The quantity sits next to the button, so it never scrolls out of sight.
    const compact = document.body.classList.contains('compact');
    const qty = `<div class="qty"><button data-q="-1" aria-label="Less">−</button><span>${this.qty}</span><button data-q="1" aria-label="More">+</button></div>`;
    this.open(
      'product',
      `<div class="panel-head"><span class="eyebrow">${esc(this.productLabel)}</span>${CLOSE}</div>
       <div class="panel-body">
         ${p.image ? `<img class="product-img" src="${esc(p.image)}" alt="" referrerpolicy="no-referrer">` : ''}
         <h2>${esc(p.name)}</h2>
         ${p.description ? `<p class="desc">${esc(p.description)}</p>` : ''}
         <div class="facts">${roast}<div class="chips">${chips}</div></div>
         <div class="variants" role="radiogroup" aria-label="Pack size">
           ${p.variants
             .map(
               (x, i) => `<label class="variant${x.sku === v.sku ? ' on' : ''}">
                 <input type="radio" name="v" value="${esc(x.sku)}" ${x.sku === v.sku ? 'checked' : ''}>
                 <span class="size">${esc(x.size)}${p.variants.length > 1 && i < 2 ? `<kbd class="keys">${i + 1}</kbd>` : ''}</span>
                 <span class="price">${x.discounted ? `<s>${this.money(x.price)}</s>${this.money(x.discounted)}` : this.money(x.price)}</span>
               </label>`
             )
             .join('')}
         </div>
         <details class="source"${this.detailsOpen ? ' open' : ''}><summary>From commercetools</summary>Price selected for ${m.currency} · ${m.country}, SKU <code>${esc(v.sku)}</code>. Cart discounts apply in the basket.</details>
       </div>
       <div class="panel-foot">
         <div class="buy">${qty}<button class="primary" id="addBtn" ${this.busy || !unit ? 'disabled' : ''}>${compact ? '' : '<kbd class="keys">E</kbd>'}${this.busy ? 'Adding…' : `Add to basket · ${this.money(total)}`}</button></div>
       </div>`
    );
    this.panel.querySelector('details')!.addEventListener('toggle', (e) => (this.detailsOpen = (e.target as HTMLDetailsElement).open));
    for (const r of this.panel.querySelectorAll<HTMLInputElement>('input[name=v]'))
      r.addEventListener('change', () => {
        this.selectedSku = r.value;
        this.renderProduct();
      });
    for (const b of this.panel.querySelectorAll<HTMLButtonElement>('[data-q]'))
      b.addEventListener('click', () => {
        this.qty = Math.max(1, Math.min(20, this.qty + Number(b.dataset.q)));
        this.renderProduct();
      });
    $('#addBtn').addEventListener('click', () => this.addOpenProduct());
  }

  /** Keyboard: pick pack size n (0-based) of the open product. */
  selectVariant(n: number) {
    const p = this.productOpen;
    if (!p || !p.variants[n]) return;
    this.selectedSku = p.variants[n].sku;
    this.renderProduct();
  }

  async addOpenProduct() {
    const p = this.productOpen;
    if (!p || this.busy) return;
    const sku = this.selectedSku ?? p.variants[0].sku;
    const qty = this.qty;
    this.busy = true;
    this.renderProduct();
    let added = false;
    try {
      const cart = await this.store.add(sku, qty);
      const v = p.variants.find((x) => x.sku === sku)!;
      this.toast(`Added <b>${qty} × ${esc(p.name)}</b> ${esc(v.size)} <span class="muted">· basket ${this.money(cart.total)}</span>`);
      this.hooks.onAdded(p, sku, qty);
      this.bumpBasket();
      added = true;
      this.qty = 1;
    } catch (e) {
      this.error(e);
    } finally {
      this.busy = false;
      // Added: the card closes (the toast, the flying bag and the basket count confirm it). Failed: it
      // stays open so the shopper can try again.
      if (this.kind === 'product' && this.productOpen?.id === p.id) {
        if (added) this.close();
        else this.renderProduct();
      }
    }
  }

  private linesHtml(cart: CartView, editable: boolean) {
    return cart.lines
      .map(
        (l) => `<div class="line">
          ${l.image ? `<img src="${esc(l.image)}" alt="" referrerpolicy="no-referrer">` : '<span></span>'}
          <div>
            <div class="name">${esc(l.name)}</div>
            <div class="meta">${esc(l.size)} · ${this.money(l.unitPrice)} each</div>
            ${l.discounts.map((d) => `<div class="disc">− ${this.money(d.amount)} ${esc(d.name)}</div>`).join('')}
            ${editable ? `<div class="qty"><button data-line="${l.id}" data-q="${l.quantity - 1}" aria-label="Less">−</button><span>${l.quantity}</span><button data-line="${l.id}" data-q="${l.quantity + 1}" aria-label="More">+</button></div>` : `<div class="meta">Qty ${l.quantity}</div>`}
          </div>
          <div class="amt">${this.money(l.total)}</div>
        </div>`
      )
      .join('');
  }

  private totalsHtml(cart: CartView, final: boolean) {
    const rows = [`<div class="row"><span>Items</span><span>${this.money(cart.subtotal)}</span></div>`];
    for (const d of cart.totalDiscounts) rows.push(`<div class="row good"><span>${esc(d.name)}</span><span>− ${this.money(d.amount)}</span></div>`);
    if (cart.shipping) rows.push(`<div class="row"><span>${esc(cart.shipping.name)}</span><span>${cart.shipping.price.centAmount ? this.money(cart.shipping.price) : 'Free'}</span></div>`);
    else if (final) rows.push(`<div class="row muted"><span>Delivery</span><span>choose below</span></div>`);
    if (cart.taxed) {
      const incl = this.store.market.country === 'DE';
      rows.push(`<div class="row muted"><span>${incl ? 'incl. VAT' : 'Sales tax'}</span><span>${this.money(cart.taxed.tax)}</span></div>`);
    }
    rows.push(`<div class="row grand"><span>Total</span><span>${this.money(cart.total)}</span></div>`);
    return `<div class="totals">${rows.join('')}</div>`;
  }

  private bindQty() {
    for (const b of this.panel.querySelectorAll<HTMLButtonElement>('[data-line]'))
      b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          await this.store.setQuantity(b.dataset.line!, Number(b.dataset.q));
        } catch (e) {
          this.error(e);
        }
      });
  }

  // ---- store products (demo, defined in code) ------------------------------------------------------

  demoOpen?: DemoProduct;
  private wishlist = new Set<string>(JSON.parse(localStorage.getItem('coffee-market.wishlist') ?? '[]') as string[]);

  private demoPrice(p: DemoProduct) {
    const cur = this.store.market.currency;
    return this.money({ centAmount: p.price[cur], currencyCode: cur, fractionDigits: 2 });
  }

  /** A product from one of the walk-in stores: shown with a demo price, can be saved to the wishlist. */
  showDemoProduct(p: DemoProduct, storeName: string) {
    this.demoOpen = p;
    const saved = this.wishlist.has(p.id);
    this.open(
      'demo',
      `<div class="panel-head"><span class="eyebrow">${esc(storeName)} · store</span>${CLOSE}</div>
       <div class="panel-body">
         <img class="product-img" src="${esc(p.image)}" alt="" style="object-fit: contain">
         <h2>${esc(p.name)}</h2>
         <p class="desc">${esc(p.description)}</p>
         <div class="big-price">${this.demoPrice(p)}</div>
         <p class="demo-note">Demo product, defined in the game: it is not in commercetools yet, so it can't be ordered. Save it to your wishlist for now.</p>
       </div>
       <div class="panel-foot">
         <button class="primary" id="wishBtn"><kbd class="keys">E</kbd>${saved ? 'Saved to wishlist ✓' : 'Save to wishlist'}</button>
       </div>`
    );
    $('#wishBtn').addEventListener('click', () => this.toggleWish());
  }

  toggleWish() {
    const p = this.demoOpen;
    if (!p) return;
    const store = this.panel.querySelector('.eyebrow')?.textContent?.replace(/ · store$/, '') ?? '';
    if (this.wishlist.has(p.id)) this.wishlist.delete(p.id);
    else {
      this.wishlist.add(p.id);
      this.toast(`Saved <b>${esc(p.name)}</b> to your wishlist`);
      this.hooks.onWish?.(p);
      this.hooks.onWished?.();
    }
    localStorage.setItem('coffee-market.wishlist', JSON.stringify([...this.wishlist]));
    if (this.kind === 'demo') this.showDemoProduct(p, store);
  }

  private wishlistHtml() {
    const items = DEMO_PRODUCTS.filter((p) => this.wishlist.has(p.id));
    if (!items.length) return '';
    return `<h3>Wishlist · from the stores</h3>${items
      .map((p) => `<div class="wish"><img src="${esc(p.image)}" alt=""><div><div style="font-weight:700">${esc(p.name)}</div><div class="muted" style="font-size:12px">${esc(STORES[p.store].name)} · not in commercetools yet</div></div><div style="font-weight:700">${this.demoPrice(p)}</div></div>`)
      .join('')}`;
  }

  showBasket() {
    const cart = this.store.cart;
    const body =
      (cart && cart.lines.length
        ? `${this.linesHtml(cart, true)}<h3>Summary</h3>${this.totalsHtml(cart, false)}
           <p class="source">Totals, discounts and tax are calculated by commercetools for cart <code>${esc(cart.id.slice(0, 8))}…</code> (${esc(cart.currency)}, ${esc(cart.country)}).</p>`
        : `<div class="empty">Your basket is empty.<br>Walk up to a stall and <span class="keys">press <kbd>E</kbd> on</span><span class="taps">tap</span> a bag of coffee.</div>`) + this.wishlistHtml();
    this.open(
      'basket',
      `<div class="panel-head"><span class="eyebrow">Basket · ${esc(this.store.market.label)}</span>${CLOSE}</div>
       <div class="panel-body">${body}</div>
       ${cart && cart.lines.length ? `<div class="panel-foot stack"><button class="primary" id="wayBtn">Walk me to the checkout · ${this.money(cart.total)}</button></div>` : ''}`
    );
    this.bindQty();
    this.panel.querySelector('#wayBtn')?.addEventListener('click', () => {
      this.close();
      this.hooks.onWayToCheckout();
    });
  }

  async showCheckout() {
    const cart = this.store.cart;
    this.checkoutError = '';
    this.codeError = '';
    if (!cart || !cart.lines.length) {
      this.open('checkout', `<div class="panel-head"><span class="eyebrow">Checkout</span>${CLOSE}</div><div class="panel-body"><div class="empty">Nothing to pay for yet.<br>Pick some coffee at the stalls first.</div></div>`);
      return;
    }
    this.renderCheckout();
    try {
      // The form's address goes onto the cart first: US sales tax depends on the state, so the total
      // shown here is the total the order will have.
      await this.store.setAddress(this.addressFromForm());
      const options = await this.store.loadShipping();
      // Preselect the cheapest delivery so tax and totals are complete from the start.
      if (!this.store.cart?.shipping && options[0]) await this.store.setShipping(options[0].id);
      else this.refreshCheckout();
    } catch (e) {
      this.checkoutError = this.error(e);
      this.refreshCheckout();
    }
  }

  private addressFromForm() {
    const { email: _email, ...address } = this.form;
    return address;
  }

  private syncTimer?: number;
  private syncing?: Promise<unknown>;

  /** The panel shell and the form are rendered once; cart-dependent parts refresh in place. */
  private renderCheckout() {
    const m = this.store.market;
    const f = this.form;
    const field = (k: keyof typeof f, label: string, type = 'text') =>
      `<div class="field"><label for="f-${k}">${label}</label><input id="f-${k}" data-k="${k}" type="${type}" value="${esc(f[k] ?? '')}" autocomplete="off"></div>`;
    this.open(
      'checkout',
      `<div class="panel-head"><span class="eyebrow">Checkout · ${esc(m.label)}</span>${CLOSE}</div>
       <div class="panel-body">
         <h2>Pay at the checkout</h2>
         <div id="co-lines"></div>
         <h3>Delivery</h3>
         <div class="stack" id="co-ship"></div>
         <h3>Deliver to</h3>
         <div class="address" id="co-address"><div id="co-address-text"></div><button type="button" class="ghost" id="addressBtn">Change</button></div>
         <div class="stack hidden" id="co-form">
           <div class="grid2">${field('firstName', 'First name')}${field('lastName', 'Last name')}</div>
           <div class="grid3">${field('streetName', 'Street')}${field('streetNumber', 'No.')}</div>
           <div class="${m.country === 'US' ? 'grid3' : 'grid2'}">${field('city', 'City')}${m.country === 'US' ? field('state', 'State') : field('postalCode', 'Postal code')}</div>
           ${m.country === 'US' ? field('postalCode', 'ZIP code') : ''}
           ${field('email', 'Email', 'email')}
         </div>
         <h3>Discount code</h3>
         <div class="code-row field"><input id="codeInput" placeholder="Enter code" aria-label="Discount code" maxlength="100"><button id="codeBtn">Apply</button></div>
         <div id="co-codes"></div>
         <div id="co-totals"></div>
       </div>
       <div class="panel-foot">
         <button class="primary" id="payBtn"></button>
         <p class="fine" style="text-align:center;margin-top:10px">Demo store: creates a real order in commercetools (<code>MKT-…</code>). No payment is taken.</p>
       </div>`
    );
    // The demo address is filled in already: show it as one line, with the fields a click away.
    $('#co-address-text').innerHTML = `<b>${esc(f.firstName)} ${esc(f.lastName)}</b><br>${m.country === 'US' ? `${esc(f.streetNumber)} ${esc(f.streetName)}, ${esc(f.city)}, ${esc(f.state)} ${esc(f.postalCode)}` : `${esc(f.streetName)} ${esc(f.streetNumber)}, ${esc(f.postalCode)} ${esc(f.city)}`}<br><span class="muted">${esc(f.email)}</span>`;
    $('#addressBtn').addEventListener('click', () => {
      $('#co-address').classList.add('hidden');
      $('#co-form').classList.remove('hidden');
      $('#co-form input').focus();
    });
    for (const i of this.panel.querySelectorAll<HTMLInputElement>('input[data-k]'))
      i.addEventListener('input', () => {
        (this.form as unknown as Record<string, string>)[i.dataset.k!] = i.value;
        if (i.dataset.k === 'email') return;
        clearTimeout(this.syncTimer);
        this.syncTimer = window.setTimeout(() => {
          this.syncing = this.store.setAddress(this.addressFromForm()).catch(() => {});
        }, 700);
      });
    const code = $<HTMLInputElement>('#codeInput');
    const apply = async () => {
      if (!code.value.trim()) return;
      try {
        this.codeError = '';
        const before = this.store.cart?.total.centAmount ?? 0;
        const after = await this.store.addCode(code.value);
        const typed = code.value.trim().toLowerCase();
        const st = after.discountCodes.find((d) => d.code.toLowerCase() === typed);
        code.value = '';
        if (st && st.state !== 'MatchesCart') this.toast(`Code <b>${esc(st.code)}</b> exists, but commercetools says it does not apply to this basket (${esc(st.state)}).`, true);
        else this.toast(`Code applied: total ${this.money({ ...after.total, centAmount: before })} → <b>${this.money(after.total)}</b>`);
      } catch (e) {
        this.codeError = this.error(e);
        this.refreshCheckout();
      }
    };
    $('#codeBtn').addEventListener('click', apply);
    code.addEventListener('keydown', (e) => e.key === 'Enter' && apply());
    $('#co-codes').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-code]');
      if (b) this.store.removeCode(b.dataset.code!).catch((err) => this.error(err));
    });
    $('#co-ship').addEventListener('change', (e) => {
      const r = e.target as HTMLInputElement;
      if (r.name === 'ship') this.store.setShipping(r.value).catch((err) => this.error(err));
    });
    $('#payBtn').addEventListener('click', () => this.placeOrder());
    this.refreshCheckout();
  }

  private refreshCheckout() {
    const cart = this.store.cart;
    if (!cart || this.kind !== 'checkout' || !document.getElementById('co-lines')) return;
    const ship = this.store.shippingOptions;
    const selected = cart.shipping?.methodId;
    $('#co-lines').innerHTML = this.linesHtml(cart, false);
    $('#co-codes').innerHTML =
      cart.discountCodes
        .map((d) => `<span class="code-chip${d.state === 'MatchesCart' ? '' : ' no'}" title="${esc(d.state)}">${esc(d.code)} · ${d.state === 'MatchesCart' ? 'applied' : 'does not apply to this basket'}<button data-code="${d.id}" aria-label="Remove">×</button></span>`)
        .join('') + (this.codeError ? `<div class="error">${esc(this.codeError)}</div>` : '');
    $('#co-ship').innerHTML = ship
      ? ship
          .map((o: ShippingOption) => {
            const on = o.id === selected;
            // The selected method shows what commercetools charges for this basket (free-above applied).
            const p = on && cart.shipping ? cart.shipping.price : o.price;
            return `<label class="ship${on ? ' on' : ''}"><input type="radio" name="ship" value="${o.id}" ${on ? 'checked' : ''}>
              <span class="grow"><div class="t">${esc(o.name)}</div><div class="d">${esc(o.description ?? '')}</div></span>
              <span class="t">${p.centAmount ? this.money(p) : 'Free'}</span></label>`;
          })
          .join('')
      : '<div class="muted">Asking commercetools which delivery methods match this basket…</div>';
    $('#co-totals').innerHTML = this.totalsHtml(cart, true) + (this.checkoutError ? `<div class="error">${esc(this.checkoutError)}</div>` : '');
    const pay = $<HTMLButtonElement>('#payBtn');
    pay.disabled = this.busy || !cart.shipping;
    pay.textContent = this.busy ? 'Placing order…' : `Place order · ${this.money(cart.total)}`;
  }

  private async placeOrder() {
    const cart = this.store.cart;
    if (!cart || this.busy) return;
    const methodId = cart.shipping?.methodId ?? this.store.shippingOptions?.[0]?.id;
    if (!methodId) return;
    this.busy = true;
    this.checkoutError = '';
    this.refreshCheckout();
    // The order sends the form's address itself; an address sync already on its way must land first.
    this.cancelSync();
    await this.syncing;
    try {
      const order = await this.store.checkout({ email: this.form.email, shippingMethodId: methodId, address: this.addressFromForm() });
      this.busy = false;
      this.hooks.onOrdered();
      const next = this.hooks.nextStop();
      const lines = cart.lines.map((l) => `<div class="row"><span>${l.quantity} × ${esc(l.name)} <span class="muted">${esc(l.size)}</span></span><span>${this.money(l.total)}</span></div>`).join('') + cart.totalDiscounts.map((d) => `<div class="row good"><span>${esc(d.name)}</span><span>− ${this.money(d.amount)}</span></div>`).join('');
      this.open(
        'order',
        `<div class="panel-head"><span class="eyebrow">Order placed</span>${CLOSE}</div>
         <div class="panel-body">
           <h2>Thank you!</h2>
           <p class="desc">Your order was created in commercetools.</p>
           <div class="receipt">
             <div class="order-no">${esc(order.orderNumber)}</div>
             ${lines}
             <div class="totals">
               ${order.shipping ? `<div class="row"><span>${esc(order.shipping.name)}</span><span>${order.shipping.price.centAmount ? this.money(order.shipping.price) : 'Free'}</span></div>` : ''}
               ${order.taxed ? `<div class="row muted"><span>${m(this.store.market.country)}</span><span>${this.money(order.taxed.tax)}</span></div>` : ''}
               <div class="row grand"><span>Total</span><span>${this.money(order.total)}</span></div>
             </div>
           </div>
           <p class="source">Order id <code>${esc(order.id)}</code> · ${esc(new Date(order.createdAt).toLocaleString(this.store.market.locale))} · confirmation to ${esc(order.email ?? '')} (not sent: demo).</p>
         </div>
         <div class="panel-foot stack">
           ${next ? `<button class="primary" id="nextBtn">Next stop: ${esc(next)}</button>` : ''}
           <button class="${next ? 'ghost wide' : 'primary'}" id="againBtn">Keep shopping</button>
         </div>`
      );
      $('#againBtn').addEventListener('click', () => this.close());
      this.panel.querySelector('#nextBtn')?.addEventListener('click', () => {
        this.close();
        this.hooks.onNext();
      });
    } catch (e) {
      this.busy = false;
      this.checkoutError = this.error(e);
      this.refreshCheckout();
    }
    function m(c: Country) {
      return c === 'DE' ? 'incl. VAT' : 'Sales tax';
    }
  }

  isTyping() {
    const a = document.activeElement;
    return a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement;
  }
}
