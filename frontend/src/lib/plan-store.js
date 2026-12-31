/* The list being planned and what's ticked off, kept in this browser. The planner and the store checklist share them. */
import { DIETS, buildTerms, getCookware, parseServingCount, resolveIngredients } from './recipe-math.js';

const PLAN_KEY = 'recipe-index:plan:v1';
const TICKS_KEY = 'recipe-index:shop:v1';
const CHANGED_KEY = 'recipe-index:plan-changed:v1';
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
	const method = recipe.preparations.find((option) => option.id === entry.prepId);
	if (getCookware(method).some((way) => way.pot && way.pot === saved.pot)) entry.pot = saved.pot;
	if (Number(saved.servings) > 0) entry.servings = clampServings(Number(saved.servings));
	for (const [id, option] of Object.entries(saved.choices || {})) {
		if (recipe.ingredients.find((item) => item.id === id)?.choices?.[option]) entry.choices[id] = Number(option);
	}
	return entry;
}

export function loadPlan(index) {
	return loadSaved().map((entry) => restoreEntry(index, entry)).filter(Boolean);
}

const forStorage = (index, entries) => entries.map(({ idx, ...entry }) => ({ id: index[idx].id, ...entry }));
export const savePlan = (index, entries) => writeSaved(forStorage(index, entries));

/* The same list for pages that don't load every recipe. */
export function loadSaved() {
	const saved = read(PLAN_KEY, []);
	return Array.isArray(saved) ? saved : [];
}

function writeSaved(entries) {
	if (JSON.stringify(entries) === JSON.stringify(loadSaved())) return;
	write(PLAN_KEY, entries);
	write(CHANGED_KEY, Date.now());
}

export function addSaved(entry, fresh = false) {
	if (fresh) write(TICKS_KEY, {}); // Last week's onion isn't this week's onion.
	const list = fresh ? [] : loadSaved();
	const at = list.findIndex((item) => item.id === entry.id);
	writeSaved(at < 0 ? [...list, entry] : list.with(at, entry));
}

export const removeSaved = (id) => writeSaved(loadSaved().filter((item) => item.id !== id));

/** Remembers the list as it is now, and returns a function that puts it back. */
export function snapshot() {
	const kept = [PLAN_KEY, TICKS_KEY, CHANGED_KEY].map((key) => [key, read(key, null)]);
	return () => kept.forEach(([key, value]) => write(key, value));
}

const settings = ({ id, variantId, prepId, pot, servings, choices }) =>
	JSON.stringify([id, variantId, prepId, pot || '', Number(servings), Object.entries(choices ?? {}).filter(([, n]) => Number(n) > 0).map(([k, n]) => [k, Number(n)]).sort()]);
export const sameEntry = (a, b) => settings(a) === settings(b);

/** The day a list was last changed, if that was long enough ago that it may be finished with. */
export function daysOld(now = Date.now()) {
	const changed = read(CHANGED_KEY, 0);
	if (!loadSaved().length || !changed || now - changed < 12 * 3600e3) return '';
	return now - changed < 6 * 864e5
		? new Date(changed).toLocaleDateString('en-US', { weekday: 'long' })
		: new Date(changed).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
}

/** Runs when the list may have changed in another tab, which is what each scanned code opens. */
export function watchPlan(refresh) {
	const seen = () => document.visibilityState === 'visible' && refresh();
	window.addEventListener('storage', refresh);
	window.addEventListener('pageshow', refresh);
	document.addEventListener('visibilitychange', seen);
	return () => {
		window.removeEventListener('storage', refresh);
		window.removeEventListener('pageshow', refresh);
		document.removeEventListener('visibilitychange', seen);
	};
}

/* A link can carry a whole list, and the page that opens it does the math:
   /shop?r=one-pot-recipes/kali-mirch-beans:servings=6&r=one-pot-recipes/marry-me-tofu
   People keep these links, so parts can be added but not renamed. */
export function listQuery(saved) {
	return saved
		.map(({ id, variantId, prepId, pot, servings, choices }) => {
			const parts = [['servings', servings], ['method', prepId], ['in', pot], ['version', variantId]].filter(([, value]) => value);
			for (const [line, option] of Object.entries(choices ?? {})) if (Number(option) > 0) parts.push([`swap.${line}`, option]);
			return `r=${[id, ...parts.map((part) => part.join('='))].map((text) => encodeURIComponent(text).replace(/%2F/g, '/').replace(/%3D/g, '=')).join(':')}`;
		})
		.join('&');
}

/** Reads a list link. `missing` counts recipes this site doesn't have. */
export function readListQuery(index, search) {
	const entries = new Map();
	let missing = 0;
	for (const text of new URLSearchParams(search).getAll('r')) {
		const [id, ...parts] = text.split(':');
		const saved = { id, choices: {} };
		for (const part of parts) {
			const at = part.lastIndexOf('=');
			const [key, value] = [part.slice(0, at), part.slice(at + 1)];
			if (key === 'servings') saved.servings = value;
			if (key === 'method') saved.prepId = value;
			if (key === 'in') saved.pot = value;
			if (key === 'version') saved.variantId = value;
			if (key.startsWith('swap.')) saved.choices[key.slice(5)] = value;
		}
		const entry = restoreEntry(index, saved);
		if (entry) entries.set(entry.idx, entry);
		else missing += 1;
	}
	return { entries: [...entries.values()], missing };
}

/** A recipe on the list, worked out for its servings, version, method and swaps. */
export function resolveEntry(index, entry) {
	const recipe = index[entry.idx];
	const variant = recipe.variants.find((option) => option.id === entry.variantId) || recipe.variants[0];
	const preparation = recipe.preparations.find((option) => option.id === entry.prepId) || recipe.preparations[0];
	const baseServings = parseServingCount(recipe.servings);
	const servings = Number(entry.servings) || baseServings || 1;
	const scale = baseServings ? servings / baseServings : 1;
	const lines = resolveIngredients(recipe, { variantId: variant.id, prepId: preparation.id, pot: entry.pot, choices: entry.choices, scale });
	return {
		...recipe,
		variantId: variant.id,
		variantLabel: variant.label,
		variantNote: variant.note,
		prepId: preparation.id,
		prepLabel: preparation.label,
		pot: entry.pot,
		cookware: getCookware(preparation),
		equipment: preparation.equipment,
		steps: preparation.steps,
		baseServings,
		servings,
		lines,
		terms: buildTerms(lines)
	};
}

/* A tick remembers the amount, so needing more later puts the item back on the list. */
export const clearTicks = () => write(TICKS_KEY, {});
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

export function loadDiet() {
	const saved = read(DIET_KEY, 'any');
	return DIETS.some((diet) => diet.id === saved) ? saved : 'any';
}
export const saveDiet = (diet) => write(DIET_KEY, diet);
