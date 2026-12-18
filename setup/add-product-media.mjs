/**
 * Uploads one photo per fabric from setup/product-images, links each photo to that fabric's
 * variants, and assigns the "curtain" product template.
 *
 * Usage: node setup/add-product-media.mjs <store>.myshopify.com [--replace]
 * Leaves existing photos alone unless --replace is given, which deletes them first.
 */
import { readFileSync } from 'node:fs';
import { createAdmin } from './admin.mjs';

const admin = createAdmin(process.argv[2]);
const HANDLE = 'made-to-measure-curtains';
const FABRICS = ['Ivory', 'Sage', 'Navy', 'Charcoal'];
const POLL_TIMEOUT_MS = 120_000;
const altFor = (fabric) => `Made-to-measure curtains in ${fabric}, hanging beside a window`;

const readProduct = () =>
  admin(
    `query Product($handle: String!) {
      productByIdentifier(identifier: { handle: $handle }) {
        id templateSuffix
        media(first: 20) { nodes { id alt status } }
        variants(first: 100) { nodes { id selectedOptions { name value } media(first: 1) { nodes { id } } } }
      }
    }`,
    { handle: HANDLE }
  ).productByIdentifier;

async function uploadPhotos(productId) {
  const photos = FABRICS.map((fabric) => {
    const filename = `curtains-${fabric.toLowerCase()}.jpg`;
    return { fabric, filename, bytes: readFileSync(new URL(`./product-images/${filename}`, import.meta.url)) };
  });

  const { stagedUploadsCreate } = admin(
    `mutation Stage($input: [StagedUploadInput!]!) {
      stagedUploadsCreate(input: $input) {
        stagedTargets { url resourceUrl parameters { name value } }
        userErrors { field message }
      }
    }`,
    {
      input: photos.map(({ filename, bytes }) => ({
        filename,
        mimeType: 'image/jpeg',
        resource: 'IMAGE',
        httpMethod: 'POST',
        fileSize: String(bytes.length),
      })),
    }
  );

  const media = await Promise.all(
    photos.map(async ({ fabric, filename, bytes }, index) => {
      const target = stagedUploadsCreate.stagedTargets[index];
      const form = new FormData();
      target.parameters.forEach(({ name, value }) => form.append(name, value));
      form.append('file', new Blob([bytes], { type: 'image/jpeg' }), filename);
      const response = await fetch(target.url, { method: 'POST', body: form });
      if (!response.ok) throw new Error(`Uploading ${filename} failed: ${response.status} ${await response.text()}`);
      return { originalSource: target.resourceUrl, alt: altFor(fabric), mediaContentType: 'IMAGE' };
    })
  );

  admin(
    `mutation AddMedia($product: ProductUpdateInput!, $media: [CreateMediaInput!]) {
      productUpdate(product: $product, media: $media) { product { id } userErrors { field message } }
    }`,
    { product: { id: productId }, media }
  );
  console.log(`Uploaded ${media.length} photos`);
}

let product = readProduct();
if (!product) throw new Error('Product not found. Run setup/seed-store.mjs first.');

if (product.templateSuffix !== 'curtain') {
  admin(
    `mutation Template($product: ProductUpdateInput!) {
      productUpdate(product: $product) { product { id } userErrors { field message } }
    }`,
    { product: { id: product.id, templateSuffix: 'curtain' } }
  );
  console.log('Assigned the curtain template');
}

if (process.argv.includes('--replace') && product.media.nodes.length) {
  admin(
    `mutation RemoveMedia($productId: ID!, $mediaIds: [ID!]!) {
      productDeleteMedia(productId: $productId, mediaIds: $mediaIds) {
        deletedMediaIds
        userErrors: mediaUserErrors { field message }
      }
    }`,
    { productId: product.id, mediaIds: product.media.nodes.map(({ id }) => id) }
  );
  console.log(`Removed ${product.media.nodes.length} old photos`);
  product = readProduct();
}

if (!product.media.nodes.length) await uploadPhotos(product.id);

// Shopify processes images in the background; variants can only use them once they are ready.
const deadline = Date.now() + POLL_TIMEOUT_MS;
do {
  product = readProduct();
  if (product.media.nodes.some(({ status }) => status === 'FAILED')) throw new Error('Shopify could not process a photo.');
  if (Date.now() > deadline) throw new Error('Photos are still processing. Run this script again in a minute.');
} while (!product.media.nodes.every(({ status }) => status === 'READY'));

const mediaByAlt = new Map(product.media.nodes.map(({ id, alt }) => [alt, id]));
const variants = product.variants.nodes
  .filter((variant) => !variant.media.nodes.length)
  .map((variant) => {
    const fabric = variant.selectedOptions.find(({ name }) => name === 'Fabric')?.value;
    return { id: variant.id, mediaId: mediaByAlt.get(altFor(fabric)) };
  })
  .filter(({ mediaId }) => mediaId);

if (variants.length) {
  admin(
    `mutation LinkMedia($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkUpdate(productId: $productId, variants: $variants) {
        productVariants { id }
        userErrors { field message }
      }
    }`,
    { productId: product.id, variants }
  );
}
console.log(`Linked photos to ${variants.length} variants`);
