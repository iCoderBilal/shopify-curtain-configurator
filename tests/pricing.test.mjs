// Run with: node --test tests/pricing.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

// Loads the real storefront script; only the browser globals it needs at load time are stubbed.
const source = readFileSync(new URL('../assets/curtain-configurator.js', import.meta.url), 'utf8');
const CurtainPricing = vm.runInNewContext(`${source}; CurtainPricing`, {
  HTMLElement: class {},
  customElements: { get: () => undefined, define: () => {} },
});

const tiers = [
  { min: 50, max: 120, panels: 1, basePrice: 5000, dropSurcharge: 1000 },
  { min: 121, max: 240, panels: 2, basePrice: 10000, dropSurcharge: 2000 },
  { min: 241, max: 360, panels: 3, basePrice: 15000, dropSurcharge: 3000 },
];
const parse = (value, badInput = false) => {
  const { width, error } = CurtainPricing.parseWidth({ value, badInput, min: 50, max: 360 });
  return { width, error };
};

test('tier boundaries give the right panel count', () => {
  const expected = { 50: 1, 120: 1, 121: 2, 240: 2, 241: 3, 360: 3 };
  for (const [width, panels] of Object.entries(expected)) {
    assert.equal(parse(width).error, null);
    assert.equal(CurtainPricing.findTier(tiers, Number(width)).panels, panels, `${width} cm`);
  }
});

test('price = base price + drop index x surcharge, for every tier and drop', () => {
  const expected = [
    [5000, 6000, 7000],
    [10000, 12000, 14000],
    [15000, 18000, 21000],
  ];
  tiers.forEach((tier, tierIndex) =>
    [0, 1, 2].forEach((dropIndex) =>
      assert.equal(CurtainPricing.calculate(tier, dropIndex), expected[tierIndex][dropIndex])
    )
  );
});

test('invalid widths are rejected with the right reason', () => {
  assert.equal(parse('').error, 'widthRequired');
  assert.equal(parse('  ').error, 'widthRequired');
  assert.equal(parse('', true).error, 'widthWhole');
  assert.equal(parse('120.5').error, 'widthWhole');
  assert.equal(parse('49').error, 'widthRange');
  assert.equal(parse('361').error, 'widthRange');
  assert.equal(parse('0').error, 'widthRange');
  assert.equal(parse('-100').error, 'widthRange');
});

test('a gap between tiers has no price', () => {
  assert.equal(CurtainPricing.findTier([tiers[0], tiers[2]], 180), null);
});

test('only an exact combination matches a variant', () => {
  const variants = [{ id: 1, widthRange: '121-240 cm', drop: '200 cm', fabric: 'Sage' }];
  const find = (fabric) =>
    CurtainPricing.findVariant(variants, { widthRange: '121-240 cm', drop: '200 cm', fabric });
  assert.equal(find('Sage').id, 1);
  assert.equal(find('Navy'), null);
});

test('money follows the shop format', () => {
  assert.equal(CurtainPricing.formatMoney(12000, '${{amount}}'), '$120.00');
  assert.equal(CurtainPricing.formatMoney(123456789, '${{ amount }} USD'), '$1,234,567.89 USD');
  assert.equal(CurtainPricing.formatMoney(123456, '{{amount_with_comma_separator}} €'), '1.234,56 €');
  assert.equal(CurtainPricing.formatMoney(12000, '<span class="money">Rs.{{amount_no_decimals}}</span>'), 'Rs.120');
});
