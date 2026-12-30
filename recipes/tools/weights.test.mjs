import test from 'node:test';
import assert from 'node:assert/strict';
import { labelWeight, scaleIngredientLine, buildIngredientTerms, buildShoppingSummary } from '../../frontend/src/lib/ingredients.js';

const list = (...lines) => buildShoppingSummary([{ terms: buildIngredientTerms(lines), scale: 1 }]).main;

test('plain ounces are labelled as weight', () => {
	assert.equal(labelWeight('8 oz thinly sliced mushrooms'), '8 oz (weight) thinly sliced mushrooms');
	assert.equal(labelWeight('10 to 14 ounces of marinara sauce'), '10 to 14 ounces (weight) of marinara sauce');
	assert.equal(labelWeight('2 cups chopped mushrooms (or about 4-5 oz.)'), '2 cups chopped mushrooms (or about 4-5 oz by weight)');
	assert.equal(labelWeight(scaleIngredientLine('7 ounces firm tofu', 2)), '14 ounces (weight) firm tofu');
});

test('cans, fluid ounces and labelled weights are left alone', () => {
	for (const line of ['15 ounce can chickpeas', '16 fl oz stock', '8 oz (weight) tofu', '1 cup water']) assert.equal(labelWeight(line), line);
});

test('fluid ounces count as volume when shopping, never as weight', () => {
	assert.equal(list('16 fl oz mushrooms')[0].amount, '2 cups');
	assert.equal(list('16 oz mushrooms')[0].amount, '16 oz (weight)');
});
