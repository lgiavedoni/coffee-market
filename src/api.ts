// Browser side of the market API (server/server.ts). Every price, total and order comes from here.
import type { Address, CartView, Catalog, CheckoutRequest, Country, OrderView, ShippingOption } from '../shared/types.ts';

export class ApiError extends Error {
  code?: string;
  status: number;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'The market server is not reachable. Is `npm run dev` running?');
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, json.error ?? `Request failed (${res.status})`, json.code);
  return json as T;
}

export const api = {
  login: (password: string) => call<{ ok: boolean }>('POST', '/login', { password }),
  catalog: (country: Country, fresh = false) => call<Catalog>('GET', `/catalog?country=${country}${fresh ? '&fresh' : ''}`),
  createCart: (country: Country) => call<CartView>('POST', '/carts', { country }),
  cart: (id: string) => call<CartView>('GET', `/carts/${id}`),
  addLine: (id: string, sku: string, quantity: number) => call<CartView>('POST', `/carts/${id}/lines`, { sku, quantity }),
  setQuantity: (id: string, lineId: string, quantity: number) => call<CartView>('PATCH', `/carts/${id}/lines/${lineId}`, { quantity }),
  addCode: (id: string, code: string) => call<CartView>('POST', `/carts/${id}/codes`, { code }),
  removeCode: (id: string, codeId: string) => call<CartView>('DELETE', `/carts/${id}/codes/${codeId}`),
  shipping: (id: string) => call<ShippingOption[]>('GET', `/carts/${id}/shipping-methods`),
  setShipping: (id: string, methodId: string) => call<CartView>('PUT', `/carts/${id}/shipping-method`, { id: methodId }),
  setAddress: (id: string, address: Partial<Address>) => call<CartView>('PUT', `/carts/${id}/address`, { address }),
  checkout: (id: string, req: CheckoutRequest) => call<OrderView>('POST', `/carts/${id}/checkout`, req),
};
