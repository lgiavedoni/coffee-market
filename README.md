# Winter Market

**A 3D winter market you can walk through, where the coffee on the shelves is a real commercetools store.**

### [▶ Play it at wintermarket.store](https://wintermarket.store)

It runs in the browser on a computer or a phone, with nothing to install.

![The entrance to the Winter Market: a snowy square at dusk with a lit tree, wooden stalls and string lights](docs/images/square.jpg)

## The idea

AI models have become remarkably good at creating 3D games. So we wanted to find out: **what would a game look like if it were connected to commercetools?**

This is the answer. You walk around a snowy square, stop at a coffee stall, pick up a bag and pay at the checkout. The coffees, prices, discounts, taxes and delivery options all come live from commercetools. Change a price there, and the tag on the stall changes within a minute.

| Pick a coffee | Pay at the checkout |
|---|---|
| ![The Roastery stall with a product card showing House Blend, its sizes and price](docs/images/coffee.jpg) | ![The checkout stall with delivery options, a discount, tax and the order total](docs/images/checkout.jpg) |

<img src="docs/images/phone.jpg" alt="The market on a phone, with a walking stick under the thumb" width="260" align="right">

**Things to try**

- Press **Take me there** and let the game walk you to the next stop
- Switch between the US and Germany, and watch prices, sizes and taxes change
- Walk into the four open shops and save something to your wishlist
- Find the winter runner, and collect all nine passport stamps

**Moving around:** `W A S D` to walk, mouse to look, `E` to pick up, `G` to be guided. On a phone, left thumb walks and right thumb looks.

> This is a demo. No payment is taken and nothing is shipped, but checking out does create a test order, so please don't enter real personal details.

<br clear="right">

## The model

Made with **Claude Opus 5.6** in [Claude Code](https://claude.com/claude-code). The first playable version was built with Claude Opus 5.5; Opus 5.6 then redesigned the look and the flow of the game. People gave the direction and the feedback, and the model wrote the code.

There are no 3D model files: the houses, stalls, people and coffee bags are all drawn by code.

## Make your own

Paste this prompt into Claude Code, or a similar coding tool, in an empty folder. It condenses what we learned over several rounds, so expect something similar rather than identical, and keep refining it from there. To connect the store you need a commercetools project with some products and an API client.

```text
Build a 3D winter market that runs in the browser, where the products are a real
commercetools store. I want to walk around, pick products from stalls and check out.

THE PLACE
- A snowy European square at dusk: cobblestones, old houses with lit windows, a big
  decorated tree in the middle, string lights, street lamps, falling snow.
- Wooden market stalls around the tree, plus one checkout stall.
- Warm light against a cold blue sky. Cosy and detailed, not cartoonish.
- About a dozen people: sellers behind the stalls, shoppers strolling, someone jogging.

THE PLAYER
- Third-person view, with a character seen from behind. WASD to walk, mouse to look
  around, E to pick something up. The camera must never go through walls.
- On phones: left thumb walks, right thumb looks, one button to interact.

THE STORE (everything live from commercetools, nothing hard-coded)
- One stall per product category, one bag on the counter per product.
- Draw the product name and price on the bags and price tags. Refresh them regularly,
  so a price changed in commercetools shows up in the game.
- Walking up to a product shows its name; E opens a card with the image, description,
  sizes, price and "Add to basket".
- Use a real commercetools cart: let commercetools calculate discounts, discount codes,
  shipping and tax. Never calculate prices in the browser.
- Checkout shows delivery options, address and total, then creates a real order.
  No payment.
- A switch between two markets (US in dollars, Germany in euros).

THE FLOW
- Always show one clear next step ("Pick a coffee", "Pay at the checkout") with a marker
  in the world and a "Take me there" button that walks the player there.
- A small passport with stamps for things to discover, and a minimap.

TECHNICAL
- TypeScript, Three.js and Vite, no game engine. Build all 3D objects and textures in
  code; no downloaded models.
- A small Node server holds the commercetools credentials and offers only the few
  actions the game needs. The credentials must never reach the browser or the repository.
- Aim for 60 fps on a normal laptop: merge static objects, limit shadows, and lower the
  quality automatically when it runs slowly.
- Read the commercetools settings from a .env file and include a .env.example.

HOW TO WORK
- First show me a short plan. Then build it in steps: the square, walking, the stalls
  with live products, basket and checkout, and finally people, sound and polish.
- After each step, run the game, take screenshots, look at them critically and fix what
  looks wrong before you continue.
- Use invented shop names unless I give you others.
```

## How it works

```mermaid
flowchart LR
  A["Game in the browser<br/>Three.js, TypeScript"] -->|"browse, basket, checkout"| B["Small server<br/>Node on Vercel"]
  B -->|"keeps the credentials"| C["commercetools<br/>products, carts, orders"]
```

| Part | How it was done |
|---|---|
| **3D world** | Three.js on WebGL 2. Geometry and textures are generated in code, and static objects are merged to keep drawing fast. |
| **Light and mood** | HDR rendering with ambient occlusion, bloom and film-style colour. Quality drops automatically if the frame rate does. |
| **People** | Each one is a single skinned mesh dressed from a set of clothes, with a walk cycle that follows their speed. |
| **Getting around** | Collision checks for the player and camera, and pathfinding around stalls and people for the guided walks. |
| **Products** | Stalls come from categories, bags from published products, and price tags from price selection by currency and country. Re-read every 45 seconds. |
| **Basket and orders** | A real commercetools cart. Discounts, codes, shipping and tax are read from it, and checkout turns it into an order numbered `MKT-…`. |
| **Security** | The server holds the credentials, touches only the market's own carts and refuses requests from other sites. |
| **Sound** | Footsteps, wind and crowd are synthesized in the browser, without audio files. |
| **Libraries** | Three.js is the only one the game needs to run. |

The products in the four walk-in shops are invented examples and don't come from commercetools. Setup, configuration and the full technical details are in the [developer guide](docs/DEVELOPMENT.md).

---

*Shop names in the square are used as examples only and don't imply endorsement. All trademarks belong to their owners.*
