# Coffee Market: a walkable 3D store on commercetools

A winter coffee market in the browser. You walk a third-person character around a snowy plaza at blue hour, browse the stalls, pick up bags of coffee and pay at the checkout stall. Every shelf, label, price, basket total and order comes live from a commercetools project.

```sh
npm install
cp .env.example .env       # then fill in the commercetools API client (below)
npm run dev                # → http://127.0.0.1:5173
npm run cleanup            # delete the orders and carts the market created (add -- --dry-run to count)
```

Needs Node ≥ 22.18. Other scripts: `npm run build` · `npm start` (build, then serve everything on 127.0.0.1:5180) · `npm run typecheck` · `npm run build:vercel` · `npm run shots -- --steps steps.json` (headless play-test, below).

## Configuration

| Variable | What |
|---|---|
| `CTP_PROJECT_KEY`, `CTP_CLIENT_ID`, `CTP_CLIENT_SECRET`, `CTP_AUTH_URL`, `CTP_API_URL` | The commercetools API client. `CTP_SCOPES` is optional (the client's own scopes are used without it). |
| `MARKET_PASSWORD` | Optional. When set, the API only answers after this password was entered on the start screen (session cookie, 7 days). Not set on the public deployment. |
| `MARKET_SECRET` | Signs the session cookie (any long random string). |

The API client needs only these scopes: `view_published_products`, `view_categories`, `view_project_settings`, `view_shipping_methods`, `view_cart_discounts`, `view_discount_codes` and `manage_orders` (carts and orders). Locally the variables can sit in `.env` here, or in the parent folder's `.env` when the market is checked out inside the promo-prediction repo.

## Deploying to Vercel

`vercel.json` runs `npm run build:vercel`, which writes the [Build Output API](https://vercel.com/docs/build-output-api) layout: the game as static files and the whole API (`server/vercel.ts` → `server/api.ts`) as one Node function at `/api/*`. Set the variables above in the Vercel project (Production); pushes to `main` deploy to https://coffee-market-ct.vercel.app. The deployment is open (no `MARKET_PASSWORD`): anyone with the link can shop, and orders placed there are real orders in the project (`MKT-…`). Use an API client with only the scopes above, and set `MARKET_PASSWORD` again to close it.

## Controls

| Key | Action |
|---|---|
| W A S D / arrows | walk (camera-relative). Keep holding to speed up: walk, then a jog after about 1.5 s, then a run after about 4 s |
| Shift | sprint straight away |
| Mouse | look around: click the scene to capture the pointer (Esc releases), or drag |
| Wheel | zoom |
| E (or Enter) | at a bag: open the product card; with a card open: add to basket (the card then closes). At the till: pay. In a store: open the product card; again: save it to the wishlist |
| Tab | basket (and the wishlist) |
| G | walk to the next stop (any walking key stops the walk) |
| P | market passport |
| H | show all keys |
| M | sound on/off |

On a phone or tablet:

| Touch | Action |
|---|---|
| Left half: push the stick | walk; further is faster, and holding it at the rim runs. The stick appears under your thumb. Pushing sideways also brings the camera round, so one thumb is enough |
| Right half: drag | look around, also while walking |
| Round button, or the label over a product | what E does: **Look** at a product, **Pay** at the till, **Talk** to the runner |
| Tap a bag or a store product | open its card; tap beside an open card to put it away |
| **Take me there** (top) | walk to the next stop |
| Logo (top left) | passport, where the data comes from, sound on/off |

Touch screens and windows under 760 px get a one-row header and no minimap; product cards come up from the bottom on an upright phone.

With a mouse you can also hover over a bag and click it, and click a place on the map to walk there. With a card open, walking along the counter switches the card to the bag in front of you.

## What comes from commercetools

| In the game | commercetools |
|---|---|
| Stalls and their chalk signs | Categories that have products. A product in several categories goes to the one with the most products, so "Demo Category" gets no stall of its own. |
| Bags, labels, pack sizes | Published product projections: name, description, `Roast`, `Type`, `Weight`, `Organic`, variants |
| Price tags | Price selection (`priceCurrency` + `priceCountry`), including product discounts |
| Product card image | The variant image (the CDN sends no CORS headers, so it is used in HTML only; the 3D labels are drawn on canvases) |
| Basket | A real cart (`anonymousId` `market-…`, tax mode Platform, deleted after 7 days of inactivity). Totals, line discounts, cart discounts (e.g. "10% off for All Orders"), tax and shipping are all read from the cart. |
| Discount codes | `addDiscountCode`; the code's state (`MatchesCart`, `DoesNotMatchCart`) is shown as commercetools reports it |
| Delivery options | `GET /shipping-methods/matching-cart` (keyed methods only) |
| Order | `POST /orders` from the cart, number `MKT-YYYYMMDD-XXXXXX`. No payment is taken. |
| US · USD / DE · EUR switch | Locale, currency and country: names, sizes (oz/g), prices and tax change; each market keeps its own basket |

The catalog is re-read every 45 s, so a price changed in the Merchant Center shows up on the tags without a reload.

**Storefronts.** The shops around the plaza carry the names of brands commercetools lists publicly as customers (customer directory and customer stories on commercetools.com, read December 2026): Sephora, lululemon, BMW, John Lewis, Ulta Beauty, L.L.Bean, Bang & Olufsen, Specsavers, Chanel, Clarks, PetSmart, JD Sports, Panasonic, Five Below, REWE, Screwfix, Woolworths (`plazaStores` in `src/world.ts`). They are names in one shared sign style, not the brands' logos: showing customers' logos, or using this outside a demo, needs their and commercetools' approval.

**Walk-in stores (demo products).** Four of the shops are open: BMW, lululemon, Sephora and Bang & Olufsen (`openIds` in `src/world.ts`). Their sliding doors open when someone comes near, and you can walk in: a showroom car on a turntable, alloy wheel and kids' ride-on at BMW; leggings, hoodie, yoga mats and bottles at lululemon; perfume, lipstick and serum at Sephora; headphones and speakers at Bang & Olufsen. The other shops have their shutters down. **These products do not come from commercetools yet**: they are defined in `src/store-products.ts` (generic names, prices in USD and EUR cents) and modelled in `src/product-models.ts`; their card images, `public/store-products/*.png`, are renders of the same models (`npm run dev`, then `node --no-warnings tools/render-products.ts`, renders them through `studio.html`). They can't be bought; E saves them to a wishlist kept in the browser. To move them to commercetools, import them as products (one product type, a category per store, the image files) and read them from the catalog like the coffee.

**Game layer.** A line at the top left always names the next stop (the Roastery, a coffee, the till while the basket has something in it, then the open stores, the wishlist and the runner), with a marker over the place, a ring on the map and **Take me there** (G), which walks you around stalls and people (`path.ts`) and opens the checkout when the walk ends at the till. A market passport (P) with nine stamps: the Roastery, coffee in the basket, paying at the till, each walk-in store, a wishlist item and the winter runner. Stamps are kept in the browser. A minimap (bottom right) names the stalls and the till and shows the walk-in stores (violet until visited), the people and you.

**The commercetools Roastery.** The stall of the category with key `blends` (`HOUSE_BRAND_CATEGORY_KEY` in `src/brand.ts`) is the market's house brand: a plum sign with the commercetools logo and "ROASTERY", brand-coloured bulbs, a plum counter, and house-brand bags in three designs (plum, kraft with a cream label, yellow with a plum band) with plum price cards. Names, roast, sizes and prices still come from the catalog; the logos are `public/brand/*.svg`, the official files from the commercetools brand kit.

**Orders and Promo Prediction.** The forecast in this repo reads every order in the project. Orders placed in the market are real orders and count there too. They are easy to find (`MKT-` prefix), and `npm run cleanup` deletes them together with the market's carts.

## How it is built

- `server/`: zero-dependency Node code that holds the credentials (`ct.ts`) and exposes a narrow JSON API (`api.ts`): catalog, cart create/read, add line, change quantity, add/remove code, address, shipping options, checkout, plus the password login. It only touches carts whose `anonymousId` starts with `market-` and refuses cross-site browser requests. `server.ts` serves it locally on 127.0.0.1 (Vite proxies `/api` to it in development; `tools/dev.ts` starts both); `vercel.ts` is the same API as a Vercel function.
- `shared/types.ts`: the shapes the server sends; the browser never sees raw commercetools resources.
- `src/`: Three.js (WebGL 2) and TypeScript, no model or texture files:
  - `world.ts`: sky shader (afterglow, moon, stars, clouds), image-based light, wet cobblestones with large-scale variation, houses with procedural facades and lit windows, the entrance arch, street lamps (four cast shadows), festoon lights, the tree (drooping needle tiers with baked bulb glow), benches, tables, snow banks, GPU snowfall
  - `brand.ts`: the Roastery's sign, house-brand bag fronts and price cards, drawn with the logo
  - `stall.ts`, `bags.ts`: a chalet per category, one counter slot per product, labels and chalk price tags drawn from the product data; static parts are baked (`merge.ts`) to keep draw calls low
  - `character.ts`: procedural people (joint hierarchy dressed in lathe-built clothes) folded into one rigidly skinned mesh each; speed-driven walk/run cycle scaled to body size, head-look, carrying a basket that fills with the bags you buy. Wardrobe: jacket, knee-length coat, puffer, hoodie, apron, shorts; beanie, bobble hat, cap, flat cap, earmuffs, headband; scarf, mittens, glasses, headphones, cane, shoulder bag, backpack, camera, child size
  - `npcs.ts`: the people, dressed after the design board "05 · The people": staff by role (barista at the wooden stalls, crew with the embroidered logo at the Roastery, cashier at the till), named shoppers (the commuter, Grandpa Otto with his cane, the one bright shopper in brand colours, a child who follows her parent, the student, the tourist whose camera flashes, the winter runner who jogs laps and answers when you press E), a few anonymous shoppers in winter neutrals, and coffee drinkers at the tables
  - `looks.ts`: your three looks (Navy parka, Plum puffer, Earth wool coat), picked on the start screen and remembered, drawn there as flat figures
  - `controls.ts`: input, camera-relative movement with collisions, orbit camera that stays out of walls
  - `touch.ts`: walking stick, look-around, action button and taps for touch screens (fills the same input as keys and mouse)
  - `render.ts`: HDR → GTAO ambient occlusion → bloom → ACES filmic, vignette and grain; drops AO and resolution if frames run slow
  - `audio.ts`: synthesized crowd murmur, wind, footsteps on snow, cup clinks, basket and till sounds
  - `ui.ts`, `store.ts`, `api.ts`, `styles.css`: HUD, product card, basket, checkout and the client-side cart state. The interface follows the commercetools brand guidelines (commercetools.com/brand-guidelines): light Earth surfaces, Plum text, Violet for actions, Yellow and Teal as highlights, Archivo headlines and Roboto body (fonts in `public/fonts/`), the full logo, never the symbol alone

## Play-testing from the command line

`tools/shots.ts` drives headless Chrome through the page's debug hooks (`window.__market`: `teleport`, `view`, `freeCam`, `hold`, `press`, `walkTo`, `state`, `shot`) and saves screenshots, e.g.

```json
[{ "wait": 1500 }, { "teleport": [0.4, -9.9, 3.1416] }, { "view": [0.35, 0.18, 2.6] }, { "wait": 1000 },
 { "shot": "single-origin" }, { "press": "KeyE" }, { "wait": 1200 }, { "shot": "product-card" }]
```

Add `--phone` to run it as a phone (390×844 at 3x, or `--w`/`--h`) with real browser touch events: `finger`, `lift`, `cancel`, `tap` and `steer` (walks to a spot with a thumb on the stick). This is Chrome with a touch screen, not Safari on iOS.

`?autostart` skips the start screen. Steps that add to the basket or check out change data in commercetools, so run `npm run cleanup` afterwards.
