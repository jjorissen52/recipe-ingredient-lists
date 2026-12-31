// Checks one recipe. Returns a list of problems; empty means it is safe to publish.
import { findWords, getDiet } from '../../frontend/src/lib/recipe-math.js';

const FRACTION = /^(\d+)\/(\d+)$/;
const KINDS = ['air-fryer', 'baking-dish', 'baking-sheet', 'blender', 'bowl', 'cover', 'grinder', 'oven', 'pan', 'pot', 'pressure-cooker', 'serving', 'skillet', 'strainer'];
const UNITS = [null, 'clove', 'cup', 'dash', 'fl oz', 'inch', 'oz', 'pinch', 'sheet', 'sprig', 'stalk', 'tbsp', 'tsp', 'tube'];

function checkItems(items, where, problems) {
	if (!Array.isArray(items) || !items.length) return problems.push(`${where}: no items`);
	for (const x of items) {
		if (!x.item) problems.push(`${where}: item without a name`);
		if (!UNITS.includes(x.unit)) problems.push(`${where}: unknown unit "${x.unit}"`);
		if (x.amount && !(x.amount.min > 0 && x.amount.max >= x.amount.min)) problems.push(`${where}: bad amount`);
		if (x.unit && !x.amount) problems.push(`${where}: unit without an amount`);
		if (x.can && !(x.can > 0 && x.unit === 'oz')) problems.push(`${where}: a can needs its size in oz`);
	}
}

export function validateRecipe(r) {
	const problems = [];
	const add = (m) => problems.push(m);
	if (r.schema !== 1) add('unknown schema');
	for (const key of ['list', 'slug', 'title', 'group']) if (!r[key]) add(`missing ${key}`);
	if (!/^[a-z0-9-]+$/.test(r.slug ?? '')) add('slug must be lowercase letters, numbers and dashes');
	if (!(r.servings > 0)) add('servings must be a positive number');

	if (!['as-written', 'variant'].includes(r.glutenFree)) add('glutenFree must be "as-written" or "variant"');
	if (r.glutenFree === 'variant' && !r.variants?.some((v) => v.id === 'gluten-free')) add('no gluten-free variant');

	const DIETS = ['vegan', 'vegetarian', 'omnivore'];
	if (r.diet !== undefined && !DIETS.includes(r.diet)) add(`diet must be ${DIETS.join(', ')}`);
	else if (r.diet) {
		const found = getDiet({ ...r, diet: undefined });
		if (DIETS.indexOf(r.diet) < DIETS.indexOf(found)) add(`diet says ${r.diet}, but the ingredients look ${found}. If one is a plant version, say so in its item, like "vegan butter"`);
		if (r.variants?.some((v) => v.id === r.diet)) add(`diet is already ${r.diet}, so it can't have a ${r.diet} variant too`);
	}

	const usedAnywhere = new Set();
	const byId = new Map();
	for (const x of r.ingredients ?? []) {
		if (byId.has(x.id)) add(`duplicate ingredient id ${x.id}`);
		byId.set(x.id, x);
		if (!x.text) add(`${x.id}: no text`);
		if (x.madeFrom) continue;
		if (!x.choices?.length) add(`${x.id}: no choices`);
		if (Array.isArray(x.use) && x.use.length > (x.choices?.length ?? 0)) add(`${x.id}: more uses than choices`);
		for (const use of [x.use ?? []].flat()) if (use && use.length > 60) add(`${x.id}: use is too long for the shopping list`);
		x.choices?.forEach((items, i) => checkItems(items, `${x.id} choice ${i + 1}`, problems));
	}
	if (!byId.size) add('no ingredients');

	if (!r.methods?.length) add('no methods');
	for (const key of ['bigBatch', 'smallBatch'])
		if (r[key] && typeof r[key] === 'object')
			for (const id of Object.keys(r[key])) if (!r.methods?.some((m) => m.id === id)) add(`${key}: no method "${id}"`);
	const labels = (r.methods ?? []).map((m) => m.label);
	if (new Set(labels).size !== labels.length) add('two methods have the same label');
	if (labels.some((l) => l?.includes(' · ')) && !labels.every((l) => l?.split(' · ').length === 2)) add('when methods are both a version and a way to cook it, name every one "Version · Way", like "Classic · Instant Pot"');
	for (const m of r.methods ?? []) {
		const at = `method ${m.id}`;
		const vessels = new Map(m.equipment.map((e) => [e.id, e]));
		if (vessels.size !== m.equipment.length) add(`${at}: duplicate equipment id`);
		if (m.equipment.filter((e) => e.standIns?.length).length > 1) add(`${at}: only one piece of equipment can have stand-ins; use alsoReplaces when one pot does two jobs`);
		for (const e of m.equipment) {
			if (!KINDS.includes(e.kind)) add(`${at}: unknown equipment kind ${e.kind}`);
			for (const x of e.standIns ?? []) if (!x.label || !x.note || !KINDS.includes(x.kind)) add(`${at}: ${e.id} stand-in needs a label, kind and note`);
			for (const x of e.standIns ?? []) for (const id of x.alsoReplaces ?? []) if (id === e.id || !m.equipment.some((y) => y.id === id)) add(`${at}: ${e.id} stand-in also replaces "${id}", which isn't other equipment here`);
		}
		for (const x of m.equipment.flatMap((e) => e.standIns ?? [])) {
			for (const id of Object.keys(x.overrides ?? {})) if (!byId.has(id)) add(`${at}: ${x.label} override for unknown ingredient ${id}`);
			for (const { step, from } of x.stepChanges ?? [])
				if ((m.steps[step - 1]?.text ?? '').split(from).length !== 2) add(`${at}: ${x.label} step ${step} should contain "${from}" exactly once`);
		}
		if (m.minutes && !(m.minutes.min > 0 && (m.minutes.max ?? m.minutes.min) >= m.minutes.min)) add(`${at}: minutes needs a min, and a max that isn't smaller`);
		for (const id of Object.keys(m.overrides ?? {})) if (!byId.has(id)) add(`${at}: override for unknown ingredient ${id}`);
		const filled = new Set();
		const touched = new Set();
		const uses = new Map();
		if (!m.steps?.length) add(`${at}: no steps`);
		m.steps.forEach((s, i) => {
			const where = `${at} step ${i + 1}`;
			if (!s.text) add(`${where}: no text`);
			for (const p of s.scales ?? []) if (!s.text.includes(p)) add(`${where}: scales "${p}", which is not in the text`);
			for (const w of s.warnings ?? []) {
				if (!w.at || findWords(s.text, w.at)[0] < 0) add(`${where}: warning at "${w.at}", which is not in the text`);
				if (!w.text) add(`${where}: warning without any text`);
				else if (w.text.split(/\s+/).length > 25) add(`${where}: warning is too long to read at the stove`);
			}
			for (const t of s.adds.flatMap((a) => a.add)) {
				if (t.as && !r.ingredients.some((x) => x.id === t.as)) add(`${where}: "${t.as}" is not an ingredient`);
				if (t.ingredient && t.said === undefined) add(`${where}: "${t.ingredient}" needs "said", the words that name it (or null)`);
				for (const words of [t.said ?? []].flat()) if (findWords(s.text, words)[0] < 0) add(`${where}: "${words}" is not in the text`);
			}
			for (const { into, add: things, apart = [] } of s.adds) {
				for (const id of apart) if (!things.some((t) => t.ingredient === id)) add(`${where}: keeps "${id}" apart, but it isn't added there`);
				if (!vessels.has(into)) add(`${where}: no equipment "${into}"`);
				for (const t of things) {
					if (t.from) {
						if (!filled.has(t.from)) add(`${where}: uses "${t.from}" before anything is in it`);
						if (t.from === into) add(`${where}: moves "${into}" into itself`);
						touched.add(t.from);
					} else {
						if (!byId.has(t.ingredient)) add(`${where}: unknown ingredient ${t.ingredient}`);
						usedAnywhere.add(t.ingredient);
						uses.set(t.ingredient, [...(uses.get(t.ingredient) ?? []), t.portion ?? '1/1']);
					}
				}
				filled.add(into);
				touched.add(into);
			}
		});
		for (const [id, x] of byId) {
			const portions = uses.get(id);
			if (m.overrides?.[id]?.omit) {
				if (portions) add(`${at}: ${id} is left out but still used`);
				continue;
			}
			if (x.madeFrom) continue; // tracked through the vessel or ingredient it came from
			if (!portions && x.fromSteps) continue; // may belong to one method only
			if (!portions) { add(`${at}: ${id} is never used`); continue; }
			const parts = portions.map((p) => p.match(FRACTION));
			if (parts.every(Boolean)) {
				const total = parts.reduce((n, [, a, b]) => n + a / b, 0);
				if (Math.abs(total - 1) > 0.001) add(`${at}: ${id} portions add up to ${total}`);
			} else if (portions.at(-1) !== 'rest') add(`${at}: ${id} is split but the rest is never used`);
		}
		// Everything prepared off to the side has to end up in the food.
		for (const e of m.equipment) {
			if (['cover', 'oven'].includes(e.kind) || !e.required) continue;
			if (!touched.has(e.id)) add(`${at}: ${e.id} is never used`);
		}
		const last = [...m.steps].reverse().flatMap((s) => [...s.adds].reverse())[0]?.into;
		for (const id of filled) {
			const leaves = m.steps.some((s) => s.adds.some((a) => a.add.some((t) => t.from === id)));
			if (id !== last && !leaves && vessels.get(id)?.kind !== 'serving') add(`${at}: ${id} is filled but never combined with anything`);
		}
	}

	for (const [id, x] of byId) {
		for (const p of x.alsoScale ?? []) if (![x.text, ...Object.values(x.choiceNotes ?? {})].some((t) => t.includes(p))) add(`${id}: alsoScale "${p}" is not in the text`);
		for (const [n, ids] of Object.entries(x.choiceDrops ?? {})) {
			if (!x.choices?.[n]) add(`${id}: choiceDrops for a choice that does not exist`);
			for (const other of ids) if (!byId.has(other)) add(`${id}: choiceDrops unknown ingredient ${other}`);
		}
	}
	for (const [id, x] of byId) if (x.fromSteps && !usedAnywhere.has(id)) add(`${id} is never used in any method`);

	for (const v of r.variants ?? []) for (const s of v.swaps) {
		if (!byId.has(s.ingredient)) add(`variant ${v.id}: unknown ingredient ${s.ingredient}`);
		for (const items of s.choices ?? [s.items]) checkItems(items, `variant ${v.id} ${s.ingredient}`, problems);
		if (s.vegan) checkItems(s.vegan.items, `variant ${v.id} ${s.ingredient}, vegan`, problems);
	}
	return problems;
}
