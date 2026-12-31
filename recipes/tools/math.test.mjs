// Runs the site's math over every recipe, in every version, not just a sample.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { toSite } from './build-site-data.mjs';
import {
	buildRecipeIndex, cookIn, buildShoppingSummary, buildTerms, findAmounts, describeIncrease, getLooseTips, getMatches, getRecipeImpact, getSharedBowls, getRecipePreparations, getUses, markSteps, isGlutenFree,
	labelWeight, readAmount, resolveIngredients, scaleSteps, scaleText, searchRecipesByHave, shoppingText, getCookware, getRecipeVariants, getMethodGroups, getMethodPickers, suitsDiet, versionForDiet, getBestVersions } from '../../frontend/src/lib/recipe-math.js';
import { formatMinutes, getMethodTime } from '../../frontend/src/lib/format.js';
import { aisleFor, OTHER_AISLE } from '../../frontend/src/lib/aisles.js';

const dir = path.join(import.meta.dirname, '../one-pot-recipes');
const source = fs.readdirSync(dir).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
const recipes = source.map(toSite);
const index = buildRecipeIndex(recipes);
const versions = source.flatMap((raw, i) =>
	raw.methods.flatMap((method) => getRecipeVariants(recipes[i]).map((variant) => ({
		raw, recipe: recipes[i], method, variant, name: `${raw.slug} / ${method.id} / ${variant.id}`,
		at: (extra) => resolveIngredients(recipes[i], { variantId: variant.id, prepId: method.id, ...extra })
	}))));
const pick = (slug, options) => {
	const recipe = index.find((r) => r.slug === slug);
	return { ...recipe, terms: buildTerms(resolveIngredients(recipe, options)) };
};
const shop = (...selected) => {
	const { main, pantry } = buildShoppingSummary(selected);
	return Object.fromEntries([...main, ...pantry].map((x) => [x.key, x]));
};

test('every ingredient a version uses reaches the shopping list, and nothing else does', () => {
	for (const v of versions) {
		const used = new Set(v.method.steps.flatMap((s) => s.adds.flatMap((a) => a.add.map((t) => t.ingredient))));
		const expected = new Set();
		for (const x of v.raw.ingredients) {
			if (x.madeFrom || v.method.overrides?.[x.id]?.omit || (x.fromSteps && !used.has(x.id))) continue;
			const swap = v.variant.swaps[x.id];
			for (const i of swap ? swap.choices?.[0] ?? swap.items : x.choices[0]) if (i.item !== 'water') expected.add(i.item);
		}
		const got = shop({ title: 'x', terms: buildTerms(v.at()) });
		assert.deepEqual(Object.keys(got).sort(), [...expected].sort(), v.name);
	}
});

test('doubling servings doubles every amount in every version and choice', () => {
	for (const v of versions) {
		const once = v.at();
		const twice = v.at({ scale: 2 });
		once.forEach((line, n) => line.options.forEach((items, c) => items.forEach((x, i) => {
			const y = twice[n].options[c][i];
			assert.equal(y.amount?.min, x.amount ? x.amount.min * 2 : undefined, `${v.name} ${line.id}`);
			assert.equal(y.amount?.max, x.amount ? x.amount.max * 2 : undefined, `${v.name} ${line.id}`);
		})));
	}
});

test('the amounts we add up are the amounts the recipe says', () => {
	const silent = [];
	for (const v of versions) for (const line of v.at()) {
		const items = line.items.filter((x) => x.amount);
		if (!items.length || line.madeFrom) continue;
		const text = v.method.overrides?.[line.id]?.text
			?? v.variant.swaps[line.id]?.text
			?? v.raw.ingredients.find((x) => x.id === line.id).text;
		const found = findAmounts(text, items).map((f) => f.item);
		for (const x of items) if (!found.some((y) => y.unit === x.unit && y.amount.min === x.amount.min && y.amount.max === x.amount.max)) silent.push(`${v.raw.slug} ${line.id}: ${text}`);
	}
	assert.deepEqual([...new Set(silent)], []);
});

test('scaling changes the words on every line that has an amount', () => {
	for (const v of versions) {
		const once = v.at();
		v.at({ scale: 3 }).forEach((line, i) => {
			if (!line.items.some((x) => x.amount)) return;
			assert.notEqual(line.display, once[i].display, `${v.name}: ${line.display}`);
			assert.doesNotMatch(line.display, /NaN|undefined|null|Infinity/, v.name);
		});
	}
});

test('no list entry anywhere is garbled', () => {
	for (const scale of [1, 0.5, 1.5, 3]) for (const v of versions) {
		const text = shoppingText(buildShoppingSummary([{ title: 'x', terms: buildTerms(v.at({ scale })) }]));
		assert.doesNotMatch(text, /NaN|undefined|null|Infinity|\[object|: $|\d\.\d{2,}/m, `${v.name}\n${text}`);
	}
});

test('cooking everything at once buys the sum of each recipe', () => {
	const totals = new Map();
	for (const { terms } of index) for (const [key, term] of terms) if (term.confirmed) for (const { item } of term.uses)
		if (item.unit === 'oz' && !item.can) totals.set(key, (totals.get(key) || 0) + item.amount.max);
	const all = shop(...index);
	for (const [key, oz] of totals) {
		const shown = Number(all[key].amount.match(/([\d.]+) oz/)[1]);
		assert.ok(Math.abs(shown - oz) < 0.11, `${key}: ${all[key].amount} should be ${oz}`);
	}
});

test('scaling leaves pan, slice and time numbers alone', () => {
	const tofu = [{ item: 'tofu', amount: { min: 14, max: 14 }, unit: 'oz' }];
	assert.equal(scaleText('14 ounces tofu (pressed for 15 minutes, cut into 1/4 inch slices)', tofu, 2), '28 oz tofu (pressed for 15 minutes, cut into 1/4 inch slices)');
	const beans = [{ item: 'chickpeas', amount: { min: 15, max: 15 }, unit: 'oz' }, { item: 'chickpeas', amount: { min: 1.25, max: 1.25 }, unit: 'cup' }];
	assert.equal(scaleText('15 ounce can chickpeas (or 1 1/4 cup cooked)', beans, 2), '2 × 15 ounce can chickpeas (or 2 1/2 cups cooked)');
	assert.equal(scaleText('a generous pinch of salt', [{ item: 'salt', amount: { min: 1, max: 1 }, unit: 'pinch' }], 2), '2 pinches of salt');
	assert.equal(scaleText('4 garlic cloves', [{ item: 'garlic', amount: { min: 4, max: 4 }, unit: 'clove' }], 1.5), '6 garlic cloves');
});

test('scaled spoons become measures you can scoop', () => {
	const tsp = (n) => scaleText('1 teaspoon cumin', [{ item: 'cumin', amount: { min: 1, max: 1 }, unit: 'tsp' }], n);
	assert.equal(tsp(3), '1 tbsp cumin');
	assert.equal(tsp(6), '2 tbsp cumin');
	assert.equal(tsp(12), '1/4 cup cumin');
	assert.equal(tsp(15), '1/4 cup + 1 tbsp cumin');
	assert.equal(tsp(0.5), '1/2 tsp cumin');
	assert.equal(tsp(48), '1 cup cumin');
});

test('plain ounces are weight, fluid ounces are volume', () => {
	assert.equal(labelWeight('8 oz thinly sliced mushrooms'), '8 oz (weight) thinly sliced mushrooms');
	assert.equal(labelWeight('2 cups mushrooms (or about 4-5 oz.)'), '2 cups mushrooms (or about 4-5 oz by weight)');
	for (const line of ['15 ounce can chickpeas', '16 fl oz stock', '8 oz (weight) tofu']) assert.equal(labelWeight(line), line);
	const of = (unit) => shop({ title: 'x', terms: buildTerms([{ id: 'a', text: '', selected: 0, items: [{ item: 'broth', amount: { min: 16, max: 16 }, unit }], options: [] }]) }).broth.amount;
	assert.equal(of('fl oz'), '2 cups');
	assert.equal(of('oz'), '16 oz (weight)');
});

test('choices, swaps and methods change the list together', () => {
	const soup = 'creamy-tortellini-soup';
	assert.equal(shop(pick(soup))['pasta sauce'].amount, '8 oz (weight)');
	const puree = shop(pick(soup, { choices: { 'tomato-puree': 1 }, scale: 2 }));
	assert.equal(puree['tomato puree'].amount, '16 oz (weight)');
	assert.equal(puree['pasta sauce'], undefined);
	const stroganoff = shop(pick('vegan-mushroom-stroganoff', { prepId: 'no-pasta', variantId: 'gluten-free' }));
	assert.equal(stroganoff.stock.amount, '1 cup');
	assert.ok(!Object.keys(stroganoff).some((key) => /pasta/.test(key)));
	assert.ok(stroganoff.tamari && !stroganoff['soy sauce']);
});

test('two recipes add up and overlap', () => {
	const pair = [pick('creamy-tortellini-soup'), pick('vegan-pesto-skillet-lasagna')];
	const garlic = pair.flatMap((r) => r.terms.get('garlic').uses).reduce((n, u) => n + u.item.amount.max, 0);
	assert.equal(shop(...pair).garlic.amount, `${garlic} cloves`);
	assert.equal(buildShoppingSummary(pair).main.find((item) => item.key === 'garlic').split.length, 2);
	for (const match of getMatches(index, pair)) {
		const now = Object.keys(shop(...pair)).filter((k) => !['salt', 'oil', 'black pepper', 'sugar'].includes(k)).length;
		const then = Object.keys(shop(...pair, match.recipe)).filter((k) => !['salt', 'oil', 'black pepper', 'sugar'].includes(k)).length;
		assert.equal(then - now, getRecipeImpact(match.recipe, pair).newCount, match.recipe.slug);
	}
});

test('using up what you have', () => {
	const find = (text) => searchRecipesByHave(index, text);
	const mushrooms = find('16 oz baby bella mushrooms');
	assert.equal(mushrooms.items[0].label, 'Mushrooms');
	const lasagna = mushrooms.results.find((r) => r.recipe.slug === 'vegan-pesto-skillet-lasagna');
	assert.equal(lasagna.matched[0].text, 'Uses 8 oz (weight) · leaves 8 oz (weight)');
	const line = (text, slug) => find(text).results.find((r) => r.recipe.slug === slug).matched[0].text;
	assert.match(line('4 oz mushrooms', 'vegan-pesto-skillet-lasagna'), /need 4 oz \(weight\) more/);
	assert.match(line('8 oz mushrooms', 'vegan-pesto-skillet-lasagna'), /uses it all/);
	assert.match(line('2 cups mushrooms', 'vegan-pesto-skillet-lasagna'), /need about 3 oz/);
	const names = { scallions: 'green onion', 'leftover vegetable stock': 'stock', carrots: 'carrot', potatoes: 'potato', 'bay leaves': 'bay leaf', 'red onion': 'onion', 'cherry tomatoes': 'tomato', 'kasoori methi': 'dried fenugreek leaves', rice: 'basmati rice', jalapeño: 'jalapeno', cashews: 'cashews' };
	for (const [typed, key] of Object.entries(names)) assert.deepEqual(find(typed).items[0]?.keys, [key], typed);
	assert.deepEqual(find('motor oil change').items, []);
	assert.ok(find('vinegar').items[0].keys.length > 1);
});

test('every ingredient can be found by its own name', () => {
	for (const recipe of index) for (const key of recipe.terms.keys())
		assert.deepEqual(searchRecipesByHave(index, key).items[0]?.keys, [key], key);
});

test('every number marked to scale does, in lines and in steps', () => {
	for (const v of versions) {
		for (const x of v.raw.ingredients) for (const phrase of x.alsoScale ?? []) {
			const all = [x.text, ...Object.values(x.choiceNotes ?? {})].join(' ');
			assert.notEqual(scaleText(all, [readAmount(phrase)], 2), all, `${v.name} ${x.id} ${phrase}`);
		}
		v.method.steps.forEach((s, i) => (s.scales ?? []).forEach((phrase) =>
			assert.notEqual(scaleText(s.text, [readAmount(phrase)], 2), s.text, `${v.name} step ${i + 1} ${phrase}`)));
	}
});

test('linked amounts, dropped ingredients and cans', () => {
	const line = (slug, id, options) => resolveIngredients(recipes.find((r) => r.slug === slug), options).find((l) => l.id === id);
	assert.match(line('birria-ramen', 'water', { scale: 2 }).display, /^9 cups .*\(6 cups for less brothy, 10 cups/);
	assert.match(line('hemp-tofu-in-rich-creamy-gravy-vegan', 'tomato', { scale: 2 }).display, /^2 large tomatoes \(chopped, about 2 cups\)/);
	assert.equal(line('hemp-tofu-in-rich-creamy-gravy-vegan', 'garlic', { choices: { ginger: 1 } }), undefined);
	assert.equal(line('vegan-malai-palak-chicken', 'water', { choices: { 'soy-curls': 1 } }), undefined);
	assert.equal(line('malvani-chicken-curry', 'bay-leaf', { scale: 0.5 })?.items[0].amount.min ?? 1, 1);
	assert.equal(shop(pick('kali-mirch-beans', { scale: 2 }))['white beans'].amount, '2 × 15 oz cans');
	const taco = pick('vegan-mac-and-cheese-taco-bake-mac-taco-casserole', { scale: 2 });
	assert.equal(shop(taco).chickpeas.about, 'about 1 × 15 oz can');
	const steps = scaleSteps(taco.instructions, 2).flatMap((s) => s.steps).join(' ');
	assert.match(steps, /pour 4 cups of water/);
	assert.match(steps, /blender along with 1 cup of water/);
});

test('wording a person would use at other sizes', () => {
	const line = (slug, id, options) => resolveIngredients(recipes.find((r) => r.slug === slug), options).find((l) => l.id === id);
	const scalloped = 'vegan-scalloped-potatoes-cauliflower-jamaican-curry-spices';
	assert.match(line(scalloped, 'cauliflower', { scale: 2 }).display, /^1 small head of cauliflower/);
	assert.match(line('tofu-brown-rice-noodles-hoisin-sauce', 'green-chili', { scale: 2 }).display, /^1–2 hot green or red chili peppers/);
	assert.match(line('marry-me-tofu', 'tofu', { scale: 2 }).display, /sliced into 24 or more slices/);
	assert.equal(shop(pick('hemp-tofu-in-rich-creamy-gravy-vegan', { scale: 2 }))['coconut milk'].about.includes('1 1/2') || /2 ×/.test(shop(pick('hemp-tofu-in-rich-creamy-gravy-vegan', { scale: 2 }))['coconut milk'].about), true);
});

test('every ingredient has a place in the store', () => {
	const lost = new Set(source.flatMap((r) => [
		...r.ingredients.flatMap((x) => (x.choices ?? []).flat()),
		...(r.variants ?? []).flatMap((v) => v.swaps.flatMap((s) => [...(s.choices ?? [s.items]).flat(), ...(s.vegan?.items ?? [])]))
	]).map((x) => x.item).filter((item) => item !== 'water' && aisleFor(item) === OTHER_AISLE));
	assert.deepEqual([...lost], []);
});

test('suggestions use the version that fits the list and the diet', () => {
	const version = (recipe, variantId) => ({ ...recipe, variantId, terms: buildTerms(resolveIngredients(recipe, { variantId })) });
	const list = [version(index.find((r) => r.slug === 'one-pan-veggie-pasta'), 'gluten-free')];
	const matches = getMatches(index, list);
	const chosen = matches.find((m) => m.recipe.variantId === 'gluten-free');
	assert.ok(chosen, 'a gluten-free list should pull in gluten-free versions');
	for (const match of matches) for (const v of match.recipe.variants)
		assert.ok(match.newCount <= getRecipeImpact(version(match.recipe, v.id), list).newCount, match.recipe.slug);
	for (const match of getMatches(index, list, 'gluten-free')) assert.ok(isGlutenFree(match.recipe, match.recipe.variantId), match.recipe.slug);
	assert.ok(getMatches(index, [index[0]]).every((m) => m.recipe.variants.length === 1 || m.recipe.variantId));
});

test('increases add up to what the list would say', () => {
	const list = [index.find((r) => r.slug === 'creamy-tortellini-soup')];
	for (const match of getMatches(index, list)) for (const row of describeIncrease(match, list)) {
		assert.equal(row.total, shop(...list, match.recipe)[row.key].amount, `${match.recipe.slug} ${row.key}`);
	}
});

test('shared bowls only hold things that go in together', () => {
	for (const v of versions) {
		const prep = v.recipe.preparations.find((p) => p.id === v.method.id);
		const lines = resolveIngredients(v.recipe, { prepId: v.method.id });
		for (const bowl of getSharedBowls(prep, lines)) {
			const ids = new Set(bowl.items.map((item) => item.id));
			assert.ok(ids.size > 1, v.name);
			const together = v.method.steps[bowl.step - 1].adds.some((a) =>
				[...ids].every((id) => a.add.some((t) => t.ingredient === id) && !a.apart?.includes(id)));
			assert.ok(together, `${v.name} step ${bowl.step}`);
			for (const id of ids) assert.ok(!v.raw.ingredients.find((x) => x.id === id).keepSeparate, `${v.name} ${id}`);
			assert.ok(!bowl.items.some((item) => /undefined|NaN/.test(item.text)), v.name);
		}
	}
});

test('shared bowls follow servings and split amounts', () => {
	const beans = recipes.find((r) => r.slug === 'kali-mirch-beans');
	const bowls = (scale) => getSharedBowls(beans.preparations[0], resolveIngredients(beans, { scale }));
	assert.ok(bowls(1).some((b) => b.items.some((i) => i.text === '1/4 tsp salt')));
	assert.ok(bowls(2).some((b) => b.items.some((i) => i.text === '1/2 tsp salt')));
});

test('every tip written in a recipe reaches the page', () => {
	for (const v of versions) {
		const prep = v.recipe.preparations.find((p) => p.id === v.method.id);
		const bowls = getSharedBowls(prep, v.at());
		const shown = [...bowls, ...getLooseTips(prep, bowls)].map((b) => `${b.step} ${b.tip}`);
		v.method.steps.forEach((step, i) => (step.adds || []).forEach((a) =>
			assert.ok(!a.tip || shown.includes(`${i + 1} ${a.tip}`), `${v.name} step ${i + 1}: ${a.tip}`)));
	}
});

test('highlighting never changes the words, at any serving size', () => {
	for (const recipe of recipes) for (const listed of getRecipePreparations(recipe)) for (const scale of [1, 0.5, 2, 1.75]) {
		const lines = resolveIngredients(recipe, { prepId: listed.id, scale });
		const marked = markSteps(listed, getSharedBowls(listed, lines), lines, scale).flatMap((s) => s.steps);
		const plain = scaleSteps(listed.steps, scale).flatMap((s) => s.steps);
		assert.deepEqual(marked.map((parts) => parts.map((p) => p.text).join('')), plain, `${recipe.slug} ${listed.id} x${scale}`);
		assert.ok(marked.flat().every((p) => p.warning || (p.text && (!p.named || p.text.trim()))), recipe.slug);
	}
});

test('highlights stay on the right words when amounts change', () => {
	const beans = recipes.find((r) => r.slug === 'kali-mirch-beans');
	const prep = getRecipePreparations(beans)[0];
	const salt = (scale) => {
		const lines = resolveIngredients(beans, { scale });
		return markSteps(prep, getSharedBowls(prep, lines), lines, scale).flatMap((s) => s.steps)[2].find((p) => /salt/.test(p.text) && p.named).text;
	};
	assert.match(salt(1), /1\/4 teaspoon of salt$/);
	assert.match(salt(2), /1\/2 tsp of salt$/);
});

test('a divided ingredient shows each part and its bowl', () => {
	const beans = recipes.find((r) => r.slug === 'kali-mirch-beans');
	const prep = getRecipePreparations(beans)[0];
	const lines = resolveIngredients(beans);
	const uses = getUses(lines.find((l) => l.id === 'salt'), prep, getSharedBowls(prep, lines));
	assert.deepEqual(uses.map((u) => [u.text, u.letter]), [['1/4 tsp salt', 'C'], ['1/4 tsp salt', 'D']]);
});

test('every ingredient can be found from the list', () => {
	const nowhere = [];
	for (const recipe of recipes) for (const prep of getRecipePreparations(recipe)) {
		const lines = resolveIngredients(recipe, { prepId: prep.id });
		const bowls = getSharedBowls(prep, lines);
		const steps = markSteps(prep, bowls, lines, 1).flatMap((s) => s.steps);
		for (const line of lines) {
			const uses = getUses(line, prep, bowls);
			if (!uses.length) nowhere.push(`${recipe.slug} ${prep.id} ${line.id}`);
			for (const use of uses) {
				const said = prep.moments[Number(use.key.split('/')[0])].add.find((a) => a.id === line.id).said;
				assert.equal(steps[use.step - 1].some((p) => p.keys?.includes(use.key)), Boolean(said), `${recipe.slug} ${prep.id} ${use.key}`);
			}
		}
	}
	assert.deepEqual(nowhere, []);
});

test('every safety warning is in its step, once, in order', () => {
	for (const v of versions) {
		const prep = getRecipePreparations(v.recipe).find((p) => p.id === v.method.id);
		for (const scale of [1, 2]) {
			const lines = v.at({ scale });
			const steps = markSteps(prep, getSharedBowls(prep, lines), lines, scale).flatMap((s) => s.steps);
			v.method.steps.forEach((step, i) => assert.deepEqual(
				steps[i].filter((p) => p.warning).map((p) => p.warning.text).sort(), (step.warnings ?? []).map((w) => w.text).sort(), v.name));
			const numbers = steps.flat().filter((p) => p.warning).map((p) => p.warning.n);
			assert.deepEqual(numbers, numbers.map((_, i) => i + 1));
		}
	}
});

test('safety warnings are never left as a tip people might skip', () => {
	for (const raw of source) for (const m of raw.methods) for (const s of m.steps) for (const a of s.adds)
		assert.ok(!/crack|shatter|glass|ceramic/i.test(a.tip ?? ''), `${raw.slug}: ${a.tip}`);
});

test('a recipe prepared for the planner lists each version once', () => {
	const once = getRecipeVariants({ variants: [{ id: 'gluten-free', label: 'Gluten-free' }] });
	assert.deepEqual(once.map((v) => v.id), ['vegan', 'gluten-free']);
	assert.deepEqual(getRecipeVariants({ variants: once }).map((v) => v.id), ['vegan', 'gluten-free']);
});

test('every method asks at most one question about what to cook it in', () => {
	const at = (slug, id) => getCookware(getRecipePreparations(index.find((r) => r.slug === slug)).find((m) => m.id === id));
	const soup = at('vegan-french-onion-soup', 'stovetop');
	assert.deepEqual(soup.map((x) => x.label), ['Large skillet and large saucepan', 'Just the Dutch oven']);
	assert.equal(soup[1].equipment.filter((e) => e.label === 'Dutch oven').length, 1);
	assert.ok(!soup[1].equipment.some((e) => /skillet|saucepan/i.test(e.label)));
	assert.deepEqual(at('vegan-scalloped-potatoes-cauliflower-jamaican-curry-spices', 'default').map((x) => x.label),
		['Skillet and 9x9 baking dish', 'Skillet and 9x11 baking dish', 'Just the Dutch oven']);
	assert.deepEqual(at('kali-mirch-beans', 'default').map((x) => x.label), ['Large skillet with lid', 'Dutch oven']);
	for (const { recipe, method, name } of versions) {
		const ways = getCookware(getRecipePreparations(recipe).find((m) => m.id === method.id));
		assert.equal(new Set(ways.map((w) => w.label)).size, ways.length, name);
	}
});

test('picking another dish rewrites the steps and amounts, and nothing goes missing', () => {
	let rewritten = 0;
	for (const recipe of recipes) for (const prep of getRecipePreparations(recipe)) for (const way of getCookware(prep).slice(1)) {
		if (!way.rewritten) continue;
		rewritten += 1;
		const other = cookIn(prep, way.pot);
		assert.notDeepEqual(other.steps, prep.steps);
		const lines = resolveIngredients(recipe, { prepId: prep.id, pot: way.pot });
		const named = (method) => markSteps(method, getSharedBowls(prep, lines), lines, 1).flatMap((s) => s.steps).flat().filter((p) => p.named).length;
		assert.equal(named(other), named(prep), `${recipe.slug} ${way.pot}`);
	}
	assert.ok(rewritten);
	const pie = recipes.find((r) => r.slug === '1-hour-masala-vegetable-pot-pies');
	const milk = (options) => resolveIngredients(pie, options).find((l) => l.id === 'non-dairy-milk').items[0].amount.min;
	assert.deepEqual([milk({}), milk({ pot: '9x11 baking dish' }), milk({ pot: '9x11 baking dish', scale: 2 })], [1.75, 2, 4]);
});

test('recipes use regular dairy, and the vegan version has none', () => {
	const DAIRY = /^(gluten-free )?(yogurt|milk|cream|sour cream|butter|parmesan|mozzarella|shredded cheese|cream cheese|cheese tortellini)$/;
	for (const recipe of recipes) for (const { id } of getRecipeVariants(recipe)) {
		const lines = resolveIngredients(recipe, { variantId: id });
		const items = lines.flatMap((l) => l.options.flat()).map((x) => x.item);
		const vegan = /^vegan/.test(id);
		assert.deepEqual(items.filter((item) => (vegan ? DAIRY.test(item) : /^non-dairy|^vegan (butter|parmesan|mozzarella|cheese|cream)/.test(item))), [], `${recipe.slug} ${id}`);
	}
	const soup = recipes.find((r) => r.slug === 'creamy-tortellini-soup');
	assert.deepEqual(getRecipeVariants(soup).map((v) => v.id), ['vegetarian', 'vegan', 'gluten-free', 'vegan-gluten-free']);
	const first = (options) => resolveIngredients(soup, options).find((l) => l.id === 'vegan-tortellini').text;
	assert.match(first({ variantId: 'vegan-gluten-free' }), /gluten-free vegan tortellini/);
	assert.match(first({ variantId: 'gluten-free' }), /gluten-free cheese tortellini/);
	const pie = recipes.find((r) => r.slug === '1-hour-masala-vegetable-pot-pies');
	assert.equal(resolveIngredients(pie, { variantId: 'vegan', pot: '9x11 baking dish' }).find((l) => l.id === 'non-dairy-milk').items[0].amount.min, 2);
});

test('hash brown casserole says how much cheddar goes on top, at any size', () => {
	const recipe = recipes.find((r) => r.slug === 'hash-brown-casserole');
	const [prep] = getRecipePreparations(recipe);
	const cheddar = (scale) => getSharedBowls(prep, resolveIngredients(recipe, { scale })).map((b) => b.items.find((i) => i.id === 'cheddar').text);
	assert.deepEqual(cheddar(1), ['1 3/4 cups shredded sharp cheddar', '1/4 cup shredded sharp cheddar']);
	assert.deepEqual(cheddar(2), ['3 1/2 cups shredded sharp cheddar', '1/2 cup shredded sharp cheddar']);
});

test('the shopping list says how an ingredient ends up, for the choice made', () => {
	const carrots = shop(pick('creamy-tortellini-soup'), pick('vegan-peanut-butter-noodle-casserole')).carrot;
	assert.deepEqual(carrots.split.map((part) => part.use), ['chopped small', 'thinly sliced']);
	const { main } = buildShoppingSummary([pick('creamy-tortellini-soup')]);
	assert.match(shoppingText({ main, pantry: [] }), /Carrots: 3\/4 cup, chopped small/);
	const ginger = (choice) => resolveIngredients(recipes.find((r) => r.slug === 'kali-mirch-beans'), { choices: { 'ginger-garlic-paste': choice } }).find((l) => l.id === 'ginger-garlic-paste').use;
	assert.deepEqual([ginger(0), ginger(1)], ['', 'minced']);
});

test('the shopping list says stock when the recipe says stock, and broth when it says broth', () => {
	for (const recipe of recipes) for (const { id } of getRecipeVariants(recipe)) for (const line of resolveIngredients(recipe, { variantId: id })) {
		const items = line.options.flat().map((x) => x.item);
		const source = getRecipeVariants(recipe).find((v) => v.id === id).swaps[line.id]?.text ?? recipe.ingredients.find((x) => x.id === line.id).text;
		if (items.includes('stock') && !/more broth/.test(source)) assert.match(source, /\bstock\b/i, `${recipe.slug} ${line.id}`);
		if (items.includes('broth')) assert.match(source, /broth/i, `${recipe.slug} ${line.id}`);
	}
	const soup = shop(pick('creamy-tortellini-soup'), pick('vegan-french-onion-soup'));
	assert.deepEqual([soup.stock.label, soup.broth.label], ['Vegetable stock', 'Vegetable broth']);
});

test('steps call stock and broth what the ingredient list calls them', () => {
	const other = { stock: /\bbroth\b/i, broth: /\bstock\b/i };
	for (const recipe of recipes) for (const method of getRecipePreparations(recipe)) for (const step of method.steps) for (const { add } of step.adds ?? []) for (const { ingredient, said } of add) {
		const items = recipe.ingredients.find((x) => x.id === ingredient)?.choices?.flat().map((x) => x.item) ?? [];
		const word = ['stock', 'broth'].filter((x) => items.includes(x));
		if (word.length === 1 && said) assert.doesNotMatch(said, other[word[0]], `${recipe.slug}: ${said}`);
	}
});

test('a recipe is only called vegan when it is', () => {
	const made = (items, more = {}) => ({ ingredients: [{ id: 'a', text: 'x', choices: [items.map((item) => ({ item }))] }], ...more });
	const badge = (recipe) => getRecipeVariants(recipe)[0].label;
	assert.equal(badge(made(['ricotta', 'egg', 'vegan sausage'])), 'Vegetarian');
	assert.equal(badge(made(['vegan butter', 'coconut milk', 'peanut butter', 'eggplant', 'butternut squash', 'cashew cream'])), 'Vegan');
	assert.equal(badge(made(['ground beef (80% lean)', 'vegan sausage'])), 'Omnivore');
	assert.equal(badge(made(['tofu'], { diet: 'vegetarian' })), 'Vegetarian');
	assert.equal(badge(made(['tofu'], { variants: [{ id: 'vegan', swaps: {} }] })), 'Vegetarian');
	// Every recipe from before keeps the badge it had.
	for (const r of recipes) assert.equal(badge(r), (r.variants ?? []).some((v) => v.id === 'vegan') ? 'Vegetarian' : 'Vegan', r.slug);
});

test('versions and ways to cook them are separate choices', () => {
	const methods = ['Classic · Instant Pot', 'Classic · Dutch oven', 'Tomato · Dutch oven'].map((label, i) => ({ id: `m${i}`, label }));
	assert.deepEqual(getMethodGroups(methods), [
		{ name: 'Classic', ways: [{ id: 'm0', label: 'Instant Pot' }, { id: 'm1', label: 'Dutch oven' }] },
		{ name: 'Tomato', ways: [{ id: 'm2', label: 'Dutch oven' }] }
	]);
	const oven = [{ label: 'Oven' }];
	const frittata = [{ id: 'a', label: 'Parmesan', equipment: oven }, { id: 'b', label: 'Asparagus', equipment: oven }];
	assert.deepEqual(getMethodGroups(frittata).map((g) => g.name), ['Parmesan', 'Asparagus']);
	assert.equal(getMethodGroups([frittata[0], { ...frittata[1], equipment: [{ label: 'Skillet' }] }]).length, 1);
	assert.equal(getMethodGroups([frittata[0]]).length, 1);
});

test('dividing something added to taste shows no amounts', () => {
	const moments = [{ step: 4, add: [{ id: 's', portion: '1/2' }] }, { step: 6, add: [{ id: 's', portion: '1/2' }] }];
	const uses = (amount) => getUses({ id: 's', items: [{ item: 'salt', amount, unit: amount ? 'tsp' : null }] }, { moments }, []).map((u) => u.text);
	assert.deepEqual(uses(null), ['', '']);
	assert.match(uses({ min: 1, max: 1 })[0], /1\/2 tsp/);
});

test('switching versions keeps the pot when it can', () => {
	const methods = ['Classic · Instant Pot', 'Classic · Dutch oven', 'Tomato · Dutch oven', 'Tomato · Slow cooker'].map((label, i) => ({ id: `m${i}`, label }));
	const [versions, ways] = getMethodPickers(methods, 'm1');
	assert.deepEqual([versions.value, versions.options.map((o) => o.id), ways.options.map((o) => o.id)], ['m1', ['m1', 'm2'], ['m0', 'm1']]);
	assert.deepEqual(getMethodPickers(methods, 'm0')[0].options.map((o) => o.id), ['m0', 'm2']); // no Instant Pot, so its first
	assert.deepEqual(getMethodPickers([methods[0]], 'm0'), []);
	assert.deepEqual(getMethodPickers([{ id: 'a', label: 'Baked', equipment: [{ label: 'Oven' }] }, { id: 'b', label: 'Stovetop', equipment: [] }], 'b').map((p) => p.label), ['Method']);
});

test('the diet filter finds what someone can eat, and the version to make', () => {
	const made = (diet, glutenFree, ...ids) => ({ diet, glutenFree, ingredients: [], variants: ids.map((id) => ({ id, label: id, swaps: {} })) });
	const lasagna = made('vegetarian', 'variant', 'omnivore', 'gluten-free');
	const stew = made('omnivore', 'variant', 'gluten-free');
	const soup = made(undefined, 'variant', 'vegan', 'gluten-free');
	const tofu = made('vegan', 'as-written');
	const pick = (recipe, diet, now) => versionForDiet(recipe, diet, now)?.id;
	assert.deepEqual([lasagna, stew, soup, tofu].map((r) => pick(r, 'vegetarian')), ['vegetarian', undefined, 'vegetarian', 'vegan']);
	assert.deepEqual([lasagna, stew, soup, tofu].map((r) => pick(r, 'vegan')), [undefined, undefined, 'vegan', 'vegan']);
	assert.deepEqual([lasagna, stew, soup, tofu].map((r) => pick(r, 'gluten-free')), ['gluten-free', 'gluten-free', 'gluten-free', 'vegan']);
	assert.deepEqual([lasagna, stew, soup, tofu].map((r) => pick(r, 'vegan-gluten-free')), [undefined, undefined, 'vegan-gluten-free', 'vegan']);
	assert.deepEqual([lasagna, stew, soup, tofu].map((r) => pick(r, 'omnivore')), ['omnivore', 'omnivore', undefined, undefined]);
	assert.equal(pick(soup, 'gluten-free', 'vegan'), 'vegan-gluten-free'); // stays vegan
	assert.equal(suitsDiet(soup, 'vegan', 'vegetarian'), true);
	for (const r of recipes) assert.ok(versionForDiet(r, 'vegetarian'), r.slug);
});

test('a method can measure what is otherwise "as needed", and reword an ingredient', () => {
	const stew = {
		slug: 'stew', servings: 4, instructions: [],
		ingredients: [
			{ id: 'more', text: 'Extra broth, as needed', optional: true, choices: [[{ item: 'broth', amount: null, unit: null }]] },
			{ id: 'beef', text: '2 pounds beef, in 1-inch pieces', use: '1-inch pieces', choices: [[{ item: 'beef', amount: { min: 32, max: 32 }, unit: 'oz' }]] }
		],
		variants: [{ id: 'default', label: 'As written', swaps: {} }, { id: 'veg', label: 'Veg', swaps: { more: { text: 'Extra veg broth', items: [{ item: 'veg broth', amount: null, unit: null }] } } }],
		preparations: [
			{ id: 'pot', label: 'Pot', equipment: [] },
			{ id: 'oven', label: 'Oven', equipment: [], overrides: { more: { text: '1/2 cup broth, kept hot', amount: { min: 0.5, max: 0.5 }, unit: 'cup', optional: false }, beef: { text: '2 pounds beef, in 1 1/2-inch pieces', use: '1 1/2-inch pieces' } } }
		]
	};
	const [plain] = resolveIngredients(stew, { prepId: 'pot' });
	assert.deepEqual([plain.display, plain.optional, plain.items[0].amount], ['Extra broth, as needed', true, null]);
	const [more, beef] = resolveIngredients(stew, { prepId: 'oven', scale: 2 });
	assert.deepEqual([more.display, more.items[0].amount.min, more.items[0].unit, more.optional], ['1 cup broth, kept hot', 1, 'cup', false]);
	assert.match(beef.display, /1 1\/2-inch pieces/);
	assert.equal(beef.use, '1 1/2-inch pieces');
	assert.equal(resolveIngredients(stew, { prepId: 'oven', variantId: 'veg' })[0].items[0].amount.min, 0.5);
});

test('each way of cooking says how long it takes', () => {
	const recipe = { totalTime: 'PT1H15M', preparations: [{ id: 'a' }, { id: 'b', minutes: { min: 180, max: 210 } }, { id: 'c' }] };
	assert.deepEqual(recipe.preparations.map((m) => getMethodTime(recipe, m)), ['1 hr 15 min', '3 to 3 1/2 hr', '']);
	assert.deepEqual([{ min: 45 }, { min: 45, max: 90 }, { min: 40, max: 50 }, { min: 480, max: 540 }].map(formatMinutes), ['45 min', '45 min to 1 1/2 hr', '40 to 50 min', '8 to 9 hr']);
});
