import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { toSite } from '../recipes/tools/build-site-data.mjs';
import { buildTerms, resolveIngredients } from '../frontend/src/lib/recipe-math.js';
import { buildIngredientIndex, indexName } from './ingredient-index.mjs';

const root = new URL('../recipes/one-pot-recipes/', import.meta.url);
const versions = fs.readdirSync(root).map((file, i) => {
	const recipe = toSite(JSON.parse(fs.readFileSync(new URL(file, root), 'utf8')));
	return { slug: recipe.slug, title: recipe.title, page: i * 2 + 4, lines: resolveIngredients(recipe) };
});
const index = buildIngredientIndex(versions);

test('every ingredient of every recipe is in the index, on the right page', () => {
	for (const { page, lines, slug } of versions)
		for (const term of buildTerms(lines).values()) {
			if (term.pantry) continue;
			const entry = index.find((item) => item.name === indexName(term.label));
			assert.ok(entry, `${slug}: ${term.label}`);
			assert.ok(term.confirmed ? entry.uses.some((use) => use.page === page) : entry.swaps.includes(page), `${slug}: ${term.label}`);
		}
	assert.equal(new Set(index.map((entry) => entry.name)).size, index.length);
});

test('a second version adds only what the first lacks', () => {
	const [first] = versions;
	const twice = buildIngredientIndex([first, { ...first, page: 99 }]);
	assert.ok(twice.every((entry) => entry.uses.every((use) => use.page !== 99) && !entry.swaps.includes(99)));
});

test('names sort under the word people look for', () => {
	assert.deepEqual(['Fresh basil', 'Mixed vegetables', 'Green beans', 'Sun-dried tomatoes'].map(indexName), ['Basil, fresh', 'Vegetables, mixed', 'Green beans', 'Tomatoes, sun-dried']);
});
