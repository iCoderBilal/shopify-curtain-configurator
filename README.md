# Made-to-measure curtain configurator

A custom Shopify product page, built on Dawn 16.2.0, where customers enter a width, choose a drop and a
fabric, and see the price straight away. Prices come from metaobjects, and the amount shown is the amount
charged at checkout.

- **Store:** `curtain-configurator-demo.myshopify.com` (storefront password supplied with the submission)
- **Product page:** `/products/made-to-measure-curtains`

## What was added to Dawn

The first commit is Dawn exactly as Shopify ships it, so `git diff <first commit>` shows only this work.

| File | Purpose |
|---|---|
| `sections/curtain-configurator.liquid` | The product page. Reads the metaobjects, renders the first price, passes the rules to JavaScript as JSON |
| `snippets/curtain-swatches.liquid` | Accessible fabric swatches, one per theme editor block |
| `assets/curtain-configurator.js` | Pricing engine and cart integration. Vanilla ES6+, no dependencies |
| `assets/curtain-configurator.css` | Styles, built on Dawn's own colour and input variables |
| `templates/product.curtain.json` | Product template that uses the section |
| `snippets/curtain-config.liquid` | Pricing rules and variants as JSON, shared by the product page and the home page |
| `sections/curtain-hero.liquid`, `assets/curtain-quote.js` | Home page hero with a live price bar that passes the chosen size to the product page |
| `sections/curtain-fabrics.liquid`, `curtain-measure.liquid`, `curtain-prices.liquid` | Fabric photos, measuring guide, and a price list built from the real variant prices |
| `assets/curtain-sections.css`, `assets/store-design.css` | Styles for those sections, and store-wide refinements |
| `setup/` | Scripts that create the metaobjects, metafield, product, variants and photos |
| `tests/pricing.test.mjs` | Unit tests for the pricing rules |

Small edits to existing files:

- `config/settings_data.json`: cart type changed from notification to **drawer**; new colours, fonts and corner radii.
- `config/settings_schema.json`, `sections/header.liquid`, `sections/footer.liquid`, `sections/main-password-header.liquid`:
  a **Brand name** theme setting, shown when there is no logo image.
- `layout/theme.liquid`: loads `store-design.css`.
- `templates/index.json`, `sections/header-group.json`, `sections/footer-group.json`: new home page, header and footer content.
- `locales/en.default.json`: the configurator's text.
- `snippets/cart-drawer.liquid`, `sections/main-cart-items.liquid`, `sections/cart-notification-product.liquid`:
  made-to-measure lines show the exact width and drop instead of repeating the "Width range" and "Drop" options.

## Setup

Requires Node 20+ and Shopify CLI.

```sh
# 1. Create the store data
shopify store auth --store <store>.myshopify.com --scopes "read_products,write_products,read_metaobject_definitions,write_metaobject_definitions,read_metaobjects,write_metaobjects,read_publications,write_publications"
node setup/seed-store.mjs <store>.myshopify.com
node setup/add-product-media.mjs <store>.myshopify.com

# 2. Upload the theme as a draft
shopify theme push --unpublished --store <store>.myshopify.com
```

`node setup/seed-store.mjs <store>.myshopify.com --check` compares the store with the pricing rules without
changing anything.

## Pricing

```
Final price = base price + (drop index × price per drop tier)
```

The drop index starts at 0 and follows the order of the product's Drop option: 150 cm = 0, 200 cm = 1, 250 cm = 2.
The base price is per width tier, not per panel.

| Width | Panels (internal) | Base | Per drop | 150 cm | 200 cm | 250 cm |
|---|---|---|---|---|---|---|
| 50–120 cm | 1 | 50 | 10 | 50 | 60 | 70 |
| 121–240 cm | 2 | 100 | 20 | 100 | 120 | 140 |
| 241–360 cm | 3 | 150 | 30 | 150 | 180 | 210 |

Example: 180 × 200 cm = 100 + (1 × 20) = **120**. The assignment doesn't spell the formula out; this reading
reproduces its worked example.

### Data model

- **Metaobject** `curtain_pricing_tier`: `min_width`, `max_width`, `panels_required` (integers), `base_price`,
  `price_per_drop_tier` (decimals).
- **Product metafield** `custom.curtain_pricing_tiers`: list of references to those entries.
- **Product options** `Width range` (`50-120 cm`, …), `Drop`, `Fabric`: 3 × 3 × 4 = 36 variants.

The live configuration is exported in [docs/metaobject-export.json](docs/metaobject-export.json). Refresh it with
`node setup/export-metaobjects.mjs <store>.myshopify.com`.

## Technical decisions

**Pre-priced variants instead of Cart Transform.** The Ajax Cart API can't set a price, so a price that exists only in
JavaScript would not survive checkout. Every combination is therefore a real variant with a real price. This works on
every Shopify plan and gives each fabric its own stock status.

**Keeping both prices in step.** JavaScript calculates the price from the metaobjects and finds the matching variant. If
they ever disagree, the page shows the variant price, because that is what checkout charges, and logs a console
warning. Re-running `seed-store.mjs` recalculates the variant prices from the metaobjects.

**No layout shift.** Liquid renders the first price, so the page is right before JavaScript runs. Lines that change (price,
width message, cart error) have reserved heights, and digits are equal width.

**Hidden panel count.** The width option is named by its range, so variant titles at checkout never mention panels.

**Whole centimetres only.** A width such as 120.5 cm would fall between two tiers.

**No "Buy it now" button.** Shopify's accelerated checkout skips the cart call that attaches the measurements.

## Cart integration

1. The selected variant is posted to `/cart/add.js` with `Width`, `Drop` and `_fabric_panels`.
2. The same request asks for Dawn's cart sections (Section Rendering API), so the response already contains the new
   drawer and cart count.
3. Dawn's `cart-drawer` renders them and opens. No page reload.

The button shows a spinner and ignores further clicks while a request is running. Shopify's own message, for example when
a variant is out of stock, appears under the button. Dawn hides properties that start with an underscore, and so does
Shopify's checkout; the merchant sees `_fabric_panels` on the order.

## Theme editor

Under **Customize → Products → curtain**, merchants can add, remove and reorder fabric swatches, choose a colour or texture
image for each, and set the starting width and drop. A swatch must be named exactly like a Fabric option value. One that
isn't is hidden from customers and flagged in the editor.

## Tests

```sh
node --test tests/pricing.test.mjs
shopify theme check
```

## Known limitations

- Changing a tier in the admin doesn't update variant prices by itself. Re-run `seed-store.mjs`.
- `_fabric_panels` and `Width` are sent by the browser, so they can be altered, and the panel rules are readable in the
  page source. Hidden is not the same as secure: production should recalculate panels from the width on the order, for
  example in an `orders/create` webhook, and check that the width fits the variant's range.
- Liquid reads up to 250 variants per product, which is a ceiling on tiers × drops × fabrics.
- The configurator's text is in English only. Dawn's other language files don't contain it, which theme check reports as
  `MatchingTranslations`, as it already does for many of Dawn's own strings.
- Photos are free stock images that stand in for real product photography. See [docs/image-credits.md](docs/image-credits.md).
