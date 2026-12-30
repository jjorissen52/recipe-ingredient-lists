// node --test recipes/tools/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { validateRecipe } from './validate.mjs';

const load = (slug) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../one-pot-recipes', `${slug}.json`), 'utf8'));
const cases = {
	'an ingredient no step uses': [(r) => { r.methods[0].steps[2].adds[1].add = [{ ingredient: 'olive-oil' }]; }, /garlic is never used/],
	'half an ingredient going missing': [(r) => { r.methods[0].steps[3].adds.at(-1).add = r.methods[0].steps[3].adds.at(-1).add.filter((a) => a.ingredient !== 'salt'); }, /salt portions add up to 0.5/],
	'a step using something not in the recipe': [(r) => { r.methods[0].steps[2].adds[0].add.push({ ingredient: 'saffron' }); }, /unknown ingredient saffron/],
	'a mix that is made but never used': [(r) => { for (const s of r.methods[0].steps) for (const a of s.adds) a.add = a.add.filter((x) => x.from !== 'mortar'); }, /mortar is filled but never combined/],
	'using a mix before it exists': [(r) => { r.methods[0].steps[0].adds = []; }, /before anything is in it/],
	'an unknown unit': [(r) => { r.ingredients[0].choices[0][0].unit = 'smidge'; }, /unknown unit/],
	'an upside-down range': [(r) => { r.ingredients[0].choices[0][0].amount = { min: 2, max: 1 }; }, /bad amount/],
	'two ingredients with one id': [(r) => { r.ingredients[1].id = r.ingredients[0].id; }, /duplicate ingredient id/],
	'a swap for a missing ingredient': [(r) => { r.variants[0].swaps[0].ingredient = 'nope'; }, /unknown ingredient nope/]
};

test('an untouched recipe passes', () => assert.deepEqual(validateRecipe(load('creamy-tortellini-soup')), []));
for (const [name, [breakIt, expected]] of Object.entries(cases))
	test(`catches ${name}`, () => {
		const r = load('creamy-tortellini-soup');
		breakIt(r);
		assert.match(validateRecipe(r).join('\n'), expected);
	});
