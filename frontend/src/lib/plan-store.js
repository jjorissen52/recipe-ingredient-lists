/* The list being planned and what's ticked off, kept in this browser. The planner and the store checklist share them. */
import { buildTerms, parseServingCount, resolveIngredients } from './recipe-math.js';

const PLAN_KEY = 'recipe-index:plan:v1';
const TICKS_KEY = 'recipe-index:shop:v1';
const DIET_KEY = 'recipe-index:diet:v1';

function read(key, fallback) {
	try {
		return JSON.parse(window.localStorage.getItem(key)) ?? fallback;
	} catch {
		return fallback; // Storage can be blocked; everything still works until the page closes.
	}
}

function write(key, value) {
	try {
		window.localStorage.setItem(key, JSON.stringify(value));
	} catch {
		// Keep going without saving.
	}
}

export const clampServings = (value) => Math.max(1, Math.min(24, Math.round(value)));

export function makeEntry(recipe, variantId, prepId) {
	const variant = recipe.variants.find((option) => option.id === variantId) || recipe.variants[0];
	const preparation = recipe.preparations.find((option) => option.id === prepId) || recipe.preparations[0];
	return { idx: recipe.idx, variantId: variant.id, prepId: preparation.id, servings: parseServingCount(recipe.servings) || 1, choices: {} };
}

/* Swaps are saved by ingredient name, so editing a recipe can't move them to another line. */
export function restoreEntry(index, saved) {
	const recipe = index.find((item) => item.id === saved?.id);
	if (!recipe) return null;
	const entry = makeEntry(recipe, saved.variantId, saved.prepId);
	if (Number(saved.servings) > 0) entry.servings = clampServings(Number(saved.servings));
	for (const [id, option] of Object.entries(saved.choices || {})) {
		if (recipe.ingredients.find((item) => item.id === id)?.choices?.[option]) entry.choices[id] = Number(option);
	}
	return entry;
}

export function loadPlan(index) {
	const saved = read(PLAN_KEY, []);
	return Array.isArray(saved) ? saved.map((entry) => restoreEntry(index, entry)).filter(Boolean) : [];
}

export const savePlan = (index, entries) => write(PLAN_KEY, entries.map(({ idx, ...entry }) => ({ id: index[idx].id, ...entry })));

/** A recipe on the list, worked out for its servings, version, method and swaps. */
export function resolveEntry(index, entry) {
	const recipe = index[entry.idx];
	const variant = recipe.variants.find((option) => option.id === entry.variantId) || recipe.variants[0];
	const preparation = recipe.preparations.find((option) => option.id === entry.prepId) || recipe.preparations[0];
	const baseServings = parseServingCount(recipe.servings);
	const servings = Number(entry.servings) || baseServings || 1;
	const scale = baseServings ? servings / baseServings : 1;
	const lines = resolveIngredients(recipe, { variantId: variant.id, prepId: preparation.id, choices: entry.choices, scale });
	return {
		...recipe,
		variantId: variant.id,
		variantLabel: variant.label,
		variantNote: variant.note,
		prepId: preparation.id,
		prepLabel: preparation.label,
		equipment: preparation.equipment,
		steps: preparation.steps,
		baseServings,
		servings,
		lines,
		terms: buildTerms(lines)
	};
}

/* A tick remembers the amount, so needing more later puts the item back on the list. */
export const loadTicks = () => read(TICKS_KEY, {});
export const isTicked = (ticks, item) => ticks[item.key] === item.amount;
export function toggleTick(ticks, item) {
	const { [item.key]: _, ...rest } = ticks;
	return isTicked(ticks, item) ? rest : { ...rest, [item.key]: item.amount };
}
/* Forget ticks for things no longer on the list, so next week's list starts clean. */
export function saveTicks(ticks, summary) {
	const wanted = new Set([...summary.main, ...summary.pantry].map((item) => item.key));
	write(TICKS_KEY, Object.fromEntries(Object.entries(ticks).filter(([key]) => wanted.has(key))));
}

export const loadDiet = () => (read(DIET_KEY, 'any') === 'gluten-free' ? 'gluten-free' : 'any');
export const saveDiet = (diet) => write(DIET_KEY, diet);
