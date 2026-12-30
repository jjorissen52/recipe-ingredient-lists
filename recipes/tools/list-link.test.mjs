import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toSite } from './build-site-data.mjs';
import { buildRecipeIndex, buildShoppingSummary, shoppingText } from '../../frontend/src/lib/recipe-math.js';
import {
	addSaved, daysOld, listQuery, loadPlan, loadSaved, loadTicks, makeEntry, readListQuery, removeSaved, resolveEntry, sameEntry, savePlan, snapshot, toggleTick
} from '../../frontend/src/lib/plan-store.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../one-pot-recipes');
const index = buildRecipeIndex(fs.readdirSync(dir).map((f) => toSite(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))));
const boxes = new Map();
globalThis.window = { localStorage: { getItem: (k) => boxes.get(k) ?? null, setItem: (k, v) => boxes.set(k, v) } };
const find = (slug) => index.find((r) => r.id.endsWith(`/${slug}`));
const list = (entries) => shoppingText(buildShoppingSummary(entries.map((e) => resolveEntry(index, e))));

test('every recipe, version, method and swap survives a trip through a link', () => {
	for (const recipe of index) for (const v of recipe.variants) for (const p of recipe.preparations) {
		const entry = makeEntry(recipe, v.id, p.id);
		entry.servings = 7;
		for (const line of recipe.ingredients) if (line.choices?.length > 1) entry.choices[line.id] = line.choices.length - 1;
		savePlan(index, [entry]);
		const back = readListQuery(index, `?${listQuery(loadSaved())}`);
		assert.equal(back.missing, 0);
		assert.deepEqual(back.entries, [entry]);
	}
});

test('a link with several recipes gives the same shopping list', () => {
	const all = index.map((r) => makeEntry(r));
	savePlan(index, all);
	const back = readListQuery(index, `?${listQuery(loadSaved())}`);
	assert.equal(list(back.entries), list(all));
});

test('a short handwritten link works, and an unknown recipe is counted', () => {
	const { entries, missing } = readListQuery(index, '?r=one-pot-recipes/kali-mirch-beans&r=one-pot-recipes/nope&r=one-pot-recipes/vegan-french-onion-soup:method=stovetop');
	assert.equal(missing, 1);
	assert.deepEqual(entries.map((e) => [index[e.idx].slug, e.prepId]), [['kali-mirch-beans', 'default'], ['vegan-french-onion-soup', 'stovetop']]);
});

test('scanning recipes one at a time builds one list, and undo puts it back', () => {
	boxes.clear();
	const [a, b] = ['kali-mirch-beans', 'marry-me-tofu'].map((slug) => {
		const { idx, ...entry } = makeEntry(find(slug));
		return { id: index[idx].id, ...entry };
	});
	addSaved(a);
	const undo = snapshot();
	addSaved(b);
	addSaved({ ...a, servings: 8 });
	assert.deepEqual(loadSaved().map((e) => [e.id, e.servings]), [[a.id, 8], [b.id, b.servings]]);
	assert.ok(!sameEntry(loadSaved()[0], a));
	assert.equal(loadPlan(index).length, 2);
	undo();
	assert.deepEqual(loadSaved(), [a]);
	removeSaved(a.id);
	assert.deepEqual(loadSaved(), []);
});

test('an old list asks first, and a new one forgets old ticks', () => {
	boxes.clear();
	const entry = { id: index[0].id, servings: 4, choices: {} };
	addSaved(entry);
	assert.equal(daysOld(), '');
	assert.ok(daysOld(Date.now() + 3 * 864e5));
	boxes.set('recipe-index:shop:v1', JSON.stringify(toggleTick({}, { key: 'onion', amount: '1' })));
	addSaved({ ...entry, id: index[1].id }, true);
	assert.equal(loadSaved().length, 1);
	assert.deepEqual(loadTicks(), {});
});
