/**
 * Saves the store's pricing configuration to docs/metaobject-export.json: the metaobject definition,
 * its entries, the product metafield definition, and the entries linked to the product. Read only.
 *
 * Usage: node setup/export-metaobjects.mjs <store>.myshopify.com
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createAdmin } from './admin.mjs';

const admin = createAdmin(process.argv[2]);

const data = admin(`query Export {
  metaobjectDefinitionByType(type: "curtain_pricing_tier") {
    id name type
    access { storefront }
    fieldDefinitions { key name required type { name } }
  }
  metaobjects(type: "curtain_pricing_tier", first: 50) {
    nodes { id handle fields { key type value } }
  }
  metafieldDefinitions(ownerType: PRODUCT, namespace: "custom", key: "curtain_pricing_tiers", first: 1) {
    nodes { id name namespace key ownerType type { name } access { storefront } validations { name value } }
  }
  productByIdentifier(identifier: { handle: "made-to-measure-curtains" }) {
    id title handle
    metafield(namespace: "custom", key: "curtain_pricing_tiers") {
      type
      references(first: 50) { nodes { ... on Metaobject { id handle } } }
    }
  }
}`);

const product = data.productByIdentifier;
if (!data.metaobjectDefinitionByType || !data.metafieldDefinitions.nodes.length || !product?.metafield) {
  throw new Error('The pricing setup is incomplete. Run setup/seed-store.mjs first.');
}

const minWidth = ({ fields }) => Number(fields.find(({ key }) => key === 'min_width').value);
const output = {
  metaobjectDefinition: data.metaobjectDefinitionByType,
  metaobjects: data.metaobjects.nodes.sort((a, b) => minWidth(a) - minWidth(b)),
  productMetafieldDefinition: data.metafieldDefinitions.nodes[0],
  product: {
    id: product.id,
    title: product.title,
    handle: product.handle,
    'custom.curtain_pricing_tiers': product.metafield.references.nodes,
  },
};

const docs = new URL('../docs/', import.meta.url);
mkdirSync(docs, { recursive: true });
writeFileSync(new URL('metaobject-export.json', docs), `${JSON.stringify(output, null, 2)}\n`);
console.log(`Exported ${output.metaobjects.length} tiers to docs/metaobject-export.json`);
