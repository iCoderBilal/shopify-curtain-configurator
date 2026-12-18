# Made-to-Measure Curtain Configurator

A Shopify product page, built on Dawn 16.2.0, where customers enter a width, choose a drop and a fabric, and see the price instantly.

- **Product page:** https://curtain-configurator-demo.myshopify.com/products/made-to-measure-curtains
- **Storefront password:** sent with the submission

## Setup

You need Node 20+ and Shopify CLI.

```sh
# 1. Give the CLI access to your store
shopify store auth --store <store>.myshopify.com --scopes "read_products,write_products,read_metaobject_definitions,write_metaobject_definitions,read_metaobjects,write_metaobjects,read_publications,write_publications"

# 2. Create the metaobjects, metafield, product, variants and photos
node setup/seed-store.mjs <store>.myshopify.com
node setup/add-product-media.mjs <store>.myshopify.com

# 3. Upload the theme as a draft
shopify theme push --unpublished --store <store>.myshopify.com
```

Run the pricing tests with `node --test tests/pricing.test.mjs`.

## Pricing calculation

```
Final price = base price + (drop index × price per drop tier)
```

Drop index: 150 cm = 0, 200 cm = 1, 250 cm = 2.

| Width | Panels | Base price | Price per drop tier |
|---|---|---|---|
| 50–120 cm | 1 | $50 | $10 |
| 121–240 cm | 2 | $100 | $20 |
| 241–360 cm | 3 | $150 | $30 |

**Example:** 180 × 200 cm = $100 + (1 × $20) = **$120**, using 2 panels.

These values come from the `Curtain Pricing Tier` metaobjects, linked to the product through `custom.curtain_pricing_tiers`. See the [export](docs/metaobject-export.json).

## Technical decisions

- **Real variants for real prices.** The Ajax Cart API can't set a custom price, so every width range, drop and fabric is a pre-priced variant (36 in total). JavaScript selects the right one, so checkout charges the price shown.
- **Hidden panel count.** Panels are sent as the private property `_fabric_panels`. Customers don't see it in the cart or checkout; the merchant sees it on the order.
- **Cart without a reload.** Items are added through `/cart/add.js`, and the same request refreshes Dawn's cart drawer with the Section Rendering API.
- **No layout shift.** Liquid renders the first price, and changing text has reserved space.
- **No libraries.** Vanilla ES6+ in a `<curtain-configurator>` custom element.

## Main files

| File | Purpose |
|---|---|
| `sections/curtain-configurator.liquid` | Product page section |
| `assets/curtain-configurator.js` | Pricing and cart logic |
| `snippets/curtain-swatches.liquid` | Fabric swatches |
| `snippets/curtain-config.liquid` | Passes metaobject data to JavaScript |
| `sections/curtain-hero.liquid` | Home page price bar |
| `setup/` | Store setup scripts |

## Known limitations

- After changing a pricing tier, run `seed-store.mjs` again to update the variant prices.
- `_fabric_panels` is hidden, not secure. In production, recalculate it from the width on the order.
- Photos are free stock images. See the [credits](docs/image-credits.md).
