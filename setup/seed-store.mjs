/**
 * Creates the store data the curtain configurator depends on:
 *   1. "Curtain Pricing Tier" metaobject definition + entries
 *   2. Product metafield custom.curtain_pricing_tiers
 *   3. "Made-to-Measure Curtains" product with one variant per
 *      width range x drop x fabric, priced from the metaobject entries
 *
 * Variant prices are always derived from the tiers stored in Shopify, so after
 * editing a tier in the admin, re-run this script to bring the prices in line.
 * Existing tier entries are left as they are.
 *
 * Usage:
 *   shopify store auth --store <store>.myshopify.com --scopes "read_products,write_products,read_metaobject_definitions,write_metaobject_definitions,read_metaobjects,write_metaobjects,read_publications,write_publications"
 *   node setup/seed-store.mjs <store>.myshopify.com [--check]
 *
 * --check only reads: it reports what exists and changes nothing.
 */
import { createAdmin } from './admin.mjs';

const admin = createAdmin(process.argv[2]);
const checkOnly = process.argv.includes('--check');

const METAOBJECT_TYPE = 'curtain_pricing_tier';
const METAFIELD = { namespace: 'custom', key: 'curtain_pricing_tiers' };
const PRODUCT = { title: 'Made-to-Measure Curtains', handle: 'made-to-measure-curtains' };
const DROPS_CM = [150, 200, 250];
const FABRICS = ['Ivory', 'Sage', 'Navy', 'Charcoal'];
const DEFAULT_TIERS = [
  { min_width: 50, max_width: 120, panels_required: 1, base_price: '50.00', price_per_drop_tier: '10.00' },
  { min_width: 121, max_width: 240, panels_required: 2, base_price: '100.00', price_per_drop_tier: '20.00' },
  { min_width: 241, max_width: 360, panels_required: 3, base_price: '150.00', price_per_drop_tier: '30.00' },
];

function readState() {
  return admin(
    `query State($type: String!, $handle: String!) {
      shop { name currencyCode }
      metaobjectDefinitionByType(type: $type) { id name fieldDefinitions { key type { name } } }
      metaobjects(type: $type, first: 50) { nodes { id handle fields { key value } } }
      metafieldDefinitions(ownerType: PRODUCT, namespace: "${METAFIELD.namespace}", key: "${METAFIELD.key}", first: 1) {
        nodes { id name type { name } }
      }
      productByIdentifier(identifier: { handle: $handle }) {
        id title status
        resourcePublications(first: 20) { nodes { isPublished publication { name } } }
        options { name optionValues { name } }
        metafield(namespace: "${METAFIELD.namespace}", key: "${METAFIELD.key}") { value }
        variants(first: 100) {
          nodes { id title price availableForSale inventoryItem { tracked } selectedOptions { name value } }
        }
      }
      publications(first: 20) { nodes { id name } }
    }`,
    { type: METAOBJECT_TYPE, handle: PRODUCT.handle }
  );
}

const toTier = (entry) => {
  const field = Object.fromEntries(entry.fields.map(({ key, value }) => [key, value]));
  return {
    id: entry.id,
    min: Number(field.min_width),
    max: Number(field.max_width),
    panels: Number(field.panels_required),
    base: Number(field.base_price),
    perDrop: Number(field.price_per_drop_tier),
  };
};

const tiersFrom = (state) => state.metaobjects.nodes.map(toTier).sort((a, b) => a.min - b.min);
const widthLabel = (tier) => `${tier.min}-${tier.max} cm`;

/** Final price = base price + (drop tier index x price per drop tier) */
const priceFor = (tier, dropIndex) => (tier.base + dropIndex * tier.perDrop).toFixed(2);

const expectedVariants = (tiers) =>
  tiers.flatMap((tier) =>
    DROPS_CM.flatMap((drop, dropIndex) =>
      FABRICS.map((fabric) => ({
        title: `${widthLabel(tier)} / ${drop} cm / ${fabric}`,
        price: priceFor(tier, dropIndex),
        optionValues: [
          { optionName: 'Width range', name: widthLabel(tier) },
          { optionName: 'Drop', name: `${drop} cm` },
          { optionName: 'Fabric', name: fabric },
        ],
      }))
    )
  );

/** Compares what is stored in Shopify with the pricing rules. Returns the number of problems. */
function report(state) {
  const tiers = tiersFrom(state);
  const product = state.productByIdentifier;
  const problems = [];

  console.log(`Store: ${state.shop.name} (${state.shop.currencyCode})`);
  console.log(`Metaobject definition: ${state.metaobjectDefinitionByType?.name ?? 'missing'}`);
  console.log(`Metafield definition: ${state.metafieldDefinitions.nodes[0]?.type.name ?? 'missing'}`);
  console.log('Tiers:');
  console.table(tiers.map(({ id, ...tier }) => tier));

  if (!state.metaobjectDefinitionByType) problems.push('Metaobject definition is missing');
  if (!state.metafieldDefinitions.nodes.length) problems.push('Metafield definition is missing');
  if (!tiers.length) problems.push('No pricing tiers');

  if (!product) {
    problems.push('Product is missing');
  } else {
    const published = product.resourcePublications.nodes.some(
      ({ isPublished, publication }) => isPublished && publication.name === 'Online Store'
    );
    console.log(`Product: ${product.title} [${product.status}] ${published ? 'published' : 'not published'} on the Online Store`);
    if (!published) problems.push('Product is not published to the Online Store');
    const linked = JSON.parse(product.metafield?.value ?? '[]');
    console.log(`Linked tiers: ${linked.length} of ${tiers.length}`);
    if (tiers.some((tier) => !linked.includes(tier.id))) problems.push('Product is not linked to every tier');

    const actual = new Map(product.variants.nodes.map((variant) => [variant.title, variant]));
    const expected = expectedVariants(tiers);
    for (const { title, price } of expected) {
      const variant = actual.get(title);
      if (!variant) problems.push(`Missing variant: ${title}`);
      else if (Number(variant.price) !== Number(price)) problems.push(`${title}: price ${variant.price}, expected ${price}`);
      else if (!variant.availableForSale) problems.push(`${title}: not available for sale`);
    }
    console.log(`Variants: ${actual.size} in store, ${expected.length} expected`);
    if (actual.size !== expected.length) problems.push('Variant count does not match');
  }

  console.log(problems.length ? `\n${problems.length} problem(s):\n- ${problems.join('\n- ')}` : '\nAll checks passed.');
  return problems.length;
}

function seed() {
  let state = readState();

  if (!state.metaobjectDefinitionByType) {
    const field = (key, name, type) => ({ key, name, type, required: true });
    admin(
      `mutation CreateDefinition($definition: MetaobjectDefinitionCreateInput!) {
        metaobjectDefinitionCreate(definition: $definition) {
          metaobjectDefinition { id }
          userErrors { field message code }
        }
      }`,
      {
        definition: {
          name: 'Curtain Pricing Tier',
          type: METAOBJECT_TYPE,
          access: { storefront: 'PUBLIC_READ' },
          fieldDefinitions: [
            field('min_width', 'Min width (cm)', 'number_integer'),
            field('max_width', 'Max width (cm)', 'number_integer'),
            field('panels_required', 'Panels required', 'number_integer'),
            field('base_price', 'Base price', 'number_decimal'),
            field('price_per_drop_tier', 'Price per drop tier', 'number_decimal'),
          ],
        },
      }
    );
    console.log('Created metaobject definition');
  }

  if (!state.metaobjects.nodes.length) {
    for (const tier of DEFAULT_TIERS) {
      admin(
        `mutation UpsertTier($handle: MetaobjectHandleInput!, $metaobject: MetaobjectUpsertInput!) {
          metaobjectUpsert(handle: $handle, metaobject: $metaobject) {
            metaobject { id }
            userErrors { field message code }
          }
        }`,
        {
          handle: { type: METAOBJECT_TYPE, handle: `width-${tier.min_width}-${tier.max_width}` },
          metaobject: { fields: Object.entries(tier).map(([key, value]) => ({ key, value: String(value) })) },
        }
      );
      console.log(`Created tier ${tier.min_width}-${tier.max_width} cm`);
    }
  }

  state = readState();

  if (!state.metafieldDefinitions.nodes.length) {
    admin(
      `mutation CreateMetafield($definition: MetafieldDefinitionInput!) {
        metafieldDefinitionCreate(definition: $definition) {
          createdDefinition { id }
          userErrors { field message code }
        }
      }`,
      {
        definition: {
          name: 'Curtain pricing tiers',
          ...METAFIELD,
          ownerType: 'PRODUCT',
          type: 'list.metaobject_reference',
          validations: [{ name: 'metaobject_definition_id', value: state.metaobjectDefinitionByType.id }],
          access: { storefront: 'PUBLIC_READ' },
          pin: true,
        },
      }
    );
    console.log('Created product metafield definition');
  }

  const tiers = tiersFrom(state);
  const { productSet } = admin(
    `mutation SetProduct($input: ProductSetInput!, $identifier: ProductSetIdentifiers) {
      productSet(input: $input, identifier: $identifier, synchronous: true) {
        product { id }
        userErrors { field message code }
      }
    }`,
    {
      identifier: { handle: PRODUCT.handle },
      input: {
        ...PRODUCT,
        status: 'ACTIVE',
        productType: 'Curtains',
        descriptionHtml:
          '<p>Curtains made to your exact width. Enter your measurements, choose a fabric, and see your price straight away.</p>',
        productOptions: [
          { name: 'Width range', position: 1, values: tiers.map((tier) => ({ name: widthLabel(tier) })) },
          { name: 'Drop', position: 2, values: DROPS_CM.map((drop) => ({ name: `${drop} cm` })) },
          { name: 'Fabric', position: 3, values: FABRICS.map((name) => ({ name })) },
        ],
        variants: expectedVariants(tiers).map(({ price, optionValues }) => ({
          price,
          optionValues,
          inventoryItem: { tracked: false },
        })),
        metafields: [
          { ...METAFIELD, type: 'list.metaobject_reference', value: JSON.stringify(tiers.map((tier) => tier.id)) },
        ],
      },
    }
  );
  console.log('Saved product and variants');

  const onlineStore = state.publications.nodes.find(({ name }) => name === 'Online Store');
  if (!onlineStore) throw new Error('The Online Store sales channel was not found, so the product was not published.');
  admin(
    `mutation Publish($id: ID!, $input: [PublicationInput!]!) {
      publishablePublish(id: $id, input: $input) { userErrors { field message } }
    }`,
    { id: productSet.product.id, input: [{ publicationId: onlineStore.id }] }
  );
  console.log('Published product to the Online Store\n');
}

if (!checkOnly) seed();
process.exitCode = report(readState()) ? 1 : 0;
