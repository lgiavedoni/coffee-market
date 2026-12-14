// Delete what the coffee market created in commercetools: orders numbered MKT-… and carts whose
// anonymousId starts with "market-". Market orders would otherwise count in Promo Prediction's order
// history (the forecast reads every order).
//
//   npm run cleanup            add -- --dry-run to only count
import { ct } from './ct.ts';
import { CART_PREFIX, ORDER_PREFIX } from '../shared/types.ts';

const dry = process.argv.includes('--dry-run');
// Range predicates select a string prefix ("MKT-" ≤ x < "MKT.").
const after = (prefix: string) => prefix.slice(0, -1) + String.fromCharCode(prefix.charCodeAt(prefix.length - 1) + 1);

const orders = await ct.all('orders', { where: `orderNumber >= "${ORDER_PREFIX}" and orderNumber < "${after(ORDER_PREFIX)}"` });
const carts = await ct.all('carts', { where: `anonymousId >= "${CART_PREFIX}" and anonymousId < "${after(CART_PREFIX)}"` });
console.log(`${orders.length} market orders (${ORDER_PREFIX}…), ${carts.length} market carts (${CART_PREFIX}…)`);
if (dry) process.exit(0);

for (const o of orders) await ct.del(`/orders/${o.id}?version=${o.version}`);
for (const c of carts) {
  try {
    await ct.del(`/carts/${c.id}?version=${c.version}`);
  } catch (e) {
    console.log(`cart ${c.id}: ${e instanceof Error ? e.message : e}`);
  }
}
console.log('done');
