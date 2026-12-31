/**
 * All ingredient math: amounts, scaling, swaps, overlap, shopping totals.
 * Works on the structured amounts in recipes.json, never by guessing from text.
 */

/* ---------------------------------------------------------------- Units --- */

const VOLUME = { tsp: 1, tbsp: 3, cup: 48, 'fl oz': 6, pint: 96, quart: 192 };
const WEIGHT = { oz: 1, lb: 16, g: 0.03527396, kg: 35.27396 };
const UNIT_TEXT = [
	['fl oz', 'fl(?:uid)?\\.?\\s*(?:ounces?|oz)\\b\\.?'],
	['tsp', '(?:teaspoons?|tsps?)\\b\\.?'],
	['tbsp', '(?:tablespoons?|tbsps?)\\b\\.?'],
	['cup', 'cups?\\b'],
	['pint', 'pints?\\b'],
	['quart', 'quarts?\\b'],
	['oz', '(?:ounces?|oz)\\b\\.?'],
	['lb', '(?:pounds?|lbs?)\\b\\.?'],
	['kg', '(?:kilograms?|kg)\\b'],
	['g', '(?:grams?|g)\\b'],
	['clove', 'cloves?\\b'],
	['sprig', 'sprigs?\\b'],
	['stalk', 'stalks?\\b'],
	['sheet', 'sheets?\\b'],
	['tube', 'tubes?\\b'],
	['inch', '(?:inch(?:es)?\\b|["”″])'],
	['pinch', 'pinch(?:es)?\\b'],
	['dash', 'dash(?:es)?\\b']
].map(([unit, source]) => ({ unit, re: new RegExp(`^${source}`, 'i') }));
const PLURAL_UNITS = {
	cup: 'cups', clove: 'cloves', sprig: 'sprigs', stalk: 'stalks', sheet: 'sheets', tube: 'tubes',
	inch: 'inches', pinch: 'pinches', dash: 'dashes'
};

function unitAt(text) {
	for (const { unit, re } of UNIT_TEXT) {
		const match = text.match(re);
		if (match) return { unit, length: match[0].length };
	}
	return null;
}

/* Amounts add up only within one of these: volume (tsp), weight (oz), cans of one size, or a count of one unit. */
function toBucket(amount, unit, can) {
	if (can) return { bucket: `can:${can}`, min: amount.min / can, max: amount.max / can };
	if (VOLUME[unit]) return { bucket: 'volume', min: amount.min * VOLUME[unit], max: amount.max * VOLUME[unit] };
	if (WEIGHT[unit]) return { bucket: 'weight', min: amount.min * WEIGHT[unit], max: amount.max * WEIGHT[unit] };
	return { bucket: `count:${unit || ''}`, min: amount.min, max: amount.max };
}

/* -------------------------------------------------------------- Numbers --- */

const FRACTIONS = [
	[0, ''], [1 / 8, '1/8'], [1 / 6, '1/6'], [1 / 5, '1/5'], [1 / 4, '1/4'], [1 / 3, '1/3'], [3 / 8, '3/8'],
	[2 / 5, '2/5'], [1 / 2, '1/2'], [3 / 5, '3/5'], [5 / 8, '5/8'], [2 / 3, '2/3'], [3 / 4, '3/4'],
	[4 / 5, '4/5'], [5 / 6, '5/6'], [7 / 8, '7/8'], [1, '']
];
const GLYPHS = { '¼': '1/4', '½': '1/2', '¾': '3/4', '⅓': '1/3', '⅔': '2/3', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8' };
const NUMBER = '(?:\\d+\\s+\\d+\\s*[/⁄]\\s*\\d+|\\d+\\s*[/⁄]\\s*\\d+|\\d+\\s*[¼½¾⅓⅔⅛⅜⅝⅞]|\\d+(?:\\.\\d+)?|[¼½¾⅓⅔⅛⅜⅝⅞]|\\.\\d+)';
const QUANTITY = `(${NUMBER})(?:(\\s*(?:-|–|—|to|["”″]?\\s*or)\\s*)(${NUMBER}))?`;

function parseNumber(token) {
	const text = token.replace(/[¼½¾⅓⅔⅛⅜⅝⅞]/, (glyph) => ` ${GLYPHS[glyph]}`).replace('⁄', '/').trim();
	const match = text.match(/^(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)$/);
	return match ? Number(match[1] || 0) + match[2] / match[3] : Number(text);
}

function nearestFraction(value) {
	const whole = Math.floor(value + 1e-9);
	const rest = value - whole;
	const [amount, label] = FRACTIONS.reduce((best, f) => (Math.abs(f[0] - rest) < Math.abs(best[0] - rest) ? f : best));
	return { whole: amount === 1 ? whole + 1 : whole, label, error: Math.abs(amount - rest) };
}

export function formatNumber(value) {
	const { whole, label, error } = nearestFraction(value);
	if (error > 0.02) return String(Math.round(value * 100) / 100);
	return [whole || '', label].filter(Boolean).join(' ') || '0';
}

const near = (a, b) => Math.abs(a - b) <= Math.max(0.006, Math.abs(b) * 0.006);
const formatRange = (min, max, format = formatNumber) =>
	near(min, max) ? format(min) : `${format(min)}–${format(max)}`;

function withUnit(min, max, unit, format) {
	const plural = max > 1.001 && PLURAL_UNITS[unit];
	return `${formatRange(min, max, format)} ${plural || unit}`.trim();
}

const EIGHTHS = [0, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1];
const measurable = (value, steps) => steps.some((s) => Math.abs(value - Math.floor(value + 1e-9) - s) < 0.02);

/* Pick a measure you can actually scoop: 6 tsp is 2 tbsp, and 5 tbsp is 1/4 cup + 1 tbsp. */
function formatVolume(min, max) {
	const options = [
		['cup', 48, 1 / 4, EIGHTHS],
		['tbsp', 3, 1, [0, 1 / 2, 1]],
		['tsp', 1, 0, [0, 1 / 8, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1]]
	];
	for (const [unit, size, least, steps] of options) {
		if (max / size < least - 0.001) continue;
		if (unit === 'tsp' && max >= 12) continue;
		if (unit === 'tbsp' && max > 12.01 && near(min, max)) continue;
		if (unit === 'tsp' && max >= 6 && near(min, max)) continue;
		if (unit !== 'tsp' && min / size < least - 0.001) continue;
		if (measurable(min / size, steps) && measurable(max / size, steps)) return withUnit(min / size, max / size, unit);
	}
	if (!near(min, max)) {
		const [unit, size] = min >= 12 ? ['cup', 48] : min >= 3 ? ['tbsp', 3] : ['tsp', 1];
		const step = unit === 'tsp' ? 8 : unit === 'tbsp' ? 2 : 4;
		const round = (v) => Math.max(1 / step, Math.round((v / size) * step) / step);
		return withUnit(round(min), round(max), unit);
	}
	if (min < 0.1) return 'a pinch';
	const parts = [];
	let left = min;
	if (left >= 12) {
		const cups = Math.floor(left / 12 + 0.01) / 4;
		parts.push(withUnit(cups, cups, 'cup'));
		left -= cups * 48;
	}
	const spoons = Math.floor(left / 3 + 0.01);
	if (spoons) parts.push(`${spoons} tbsp`);
	left = Math.round((left - spoons * 3) * 8) / 8;
	// Under half a teaspoon doesn't matter next to a quarter cup.
	if (left > (min >= 12 ? 0.5 : 0)) parts.push(withUnit(left, left, 'tsp'));
	return parts.join(' + ') || 'a pinch';
}

function formatBucket(bucket, { min, max }) {
	if (bucket === 'volume') return formatVolume(min, max);
	if (bucket === 'weight') return `${formatRange(min, max, (v) => String(Math.round(v * 10) / 10))} oz`;
	if (bucket.startsWith('can:')) {
		// Tins only come whole, so say how much of the last one is used.
		const cans = Math.ceil(max - 0.01);
		const size = `${bucket.slice(4)} oz`;
		const part = near(min, max) && !near(max, cans) ? ` (use ${formatNumber(max)})` : '';
		return `${cans} × ${size} can${cans > 1 ? 's' : ''}${part}`;
	}
	if (bucket === 'count:pinch' && max < 0.99) return 'a small pinch';
	if (bucket === 'count:dash' && max < 0.99) return 'a small dash';
	return withUnit(min, max, bucket.slice(6));
}

const WEIGHT_RE = /([\d¼½¾⅓⅔⅛⅜⅝⅞]\s*-?)(ounces?|oz)\b\.?(?!\s*(?:\(?weight|by weight|cans?\b|slab\b))/gi;

/** Say that plain ounces are a weight, so nobody reads them as fluid ounces. */
export function labelWeight(text) {
	return String(text || '').replace(WEIGHT_RE, (match, amount, unit, offset, whole) => {
		const before = whole.slice(0, offset);
		const nested = before.split('(').length > before.split(')').length;
		return `${amount}${unit}${nested ? ' by weight' : ' (weight)'}`;
	});
}

/* ---------------------------------------------------------------- Names --- */

const PROPER = { italian: 'Italian', kashmiri: 'Kashmiri', worcestershire: 'Worcestershire', dijon: 'Dijon', mexican: 'Mexican', cajun: 'Cajun', tajin: 'Tajín', msg: 'MSG' };
const COUNTABLE = {
	mushroom: 'mushrooms', carrot: 'carrots', potato: 'potatoes', 'sweet potato': 'sweet potatoes', tomato: 'tomatoes',
	'sun-dried tomato': 'sun-dried tomatoes', onion: 'onions', 'green onion': 'green onions', 'bell pepper': 'bell peppers',
	'green chili': 'green chilies', 'red chili': 'red chilies', 'bay leaf': 'bay leaves', jalapeno: 'jalapeños',
	'pickled jalapeno': 'pickled jalapeños', lime: 'limes', 'cinnamon stick': 'cinnamon sticks', zucchini: 'zucchini'
};

const proper = (name) => name.replace(/[a-z]+/g, (word) => PROPER[word] || word);
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
export const formatTermLabel = (key) => capital(itemName({ item: key }));

/* What to reach for in the store when the plain name could mean the wrong jar. */
const STORE = {
	broth: 'vegetable broth', stock: 'vegetable stock', 'hash browns': 'frozen shredded hash browns', yogurt: 'plain yogurt', cream: 'heavy cream', 'non-dairy yogurt': 'plain unsweetened non-dairy yogurt', 'non-dairy cream': 'unsweetened non-dairy cream', 'pumpkin seeds': 'raw shelled pumpkin seeds',
	cumin: 'ground cumin', cardamom: 'ground cardamom', oregano: 'dried oregano', basil: 'fresh basil', 'cardamom pods': 'green cardamom pods',
	cashews: 'raw cashews', 'italian herbs': 'italian seasoning', 'non-dairy milk': 'unsweetened non-dairy milk', 'shredded coconut': 'unsweetened shredded coconut',
	'basmati rice': 'white basmati rice', 'red chili powder': 'Indian red chili powder', 'green chili': 'fresh green chili', 'red chili': 'fresh red chili'
};

function itemName(x) {
	const name = x.can ? (x.buy || x.item).replace(/^canned /, '') : x.buy || STORE[x.item] || x.item;
	// "1 cup red onion", but "1 cup mushrooms"
	const mass = /onion|pepper|chili/.test(x.item);
	const many = x.unit !== 'inch' && (!x.amount || (VOLUME[x.unit] || WEIGHT[x.unit] ? !mass : x.amount.max > 1.001));
	if (!many) return proper(name.replace(/\b(clove|pod)s$/, '$1'));
	if (!COUNTABLE[x.item] || !name.endsWith(x.item)) return proper(name);
	return proper(name.slice(0, name.length - x.item.length) + COUNTABLE[x.item]);
}

const formatAmount = (x) => {
	if (!x.amount) return '';
	const { bucket, min, max } = toBucket(x.amount, x.unit, x.can);
	return labelWeight(formatBucket(bucket, { min, max }));
};
const describe = (x) => [formatAmount(x), itemName(x)].filter(Boolean).join(' ');

export const PANTRY_KEYS = new Set(['salt', 'water', 'oil', 'black pepper', 'sugar']);
export const PANTRY_DESCRIPTION = 'salt, water, oil, black pepper and sugar';

/* -------------------------------------------------------------- Scaling --- */

export function parseServingCount(value) {
	const count = Number(String(value ?? '').match(/\d+(?:\.\d+)?/)?.[0]);
	return count > 0 ? count : null;
}

/* Nobody splits a bay leaf. */
const WHOLE = new Set(['bay leaf', 'cardamom pods', 'black cardamom pods', 'whole cloves', 'black peppercorns', 'mushroom']);

function scaleItem(x, factor) {
	if (!x.amount) return x;
	const round = !x.unit && WHOLE.has(x.item) ? (v) => Math.ceil(v - 0.01) : (v) => v;
	return { ...x, amount: { min: round(x.amount.min * factor), max: round(x.amount.max * factor) } };
}

/** Every number in the text that is one of the ingredient's own amounts. */
export function findAmounts(text, items) {
	const found = [];
	const re = new RegExp(`(?<![\\d./⁄])${QUANTITY}`, 'gi');
	for (const match of text.matchAll(re)) {
		const min = parseNumber(match[1]);
		const max = match[3] ? parseNumber(match[3]) : min;
		const after = text.slice(match.index + match[0].length);
		const gap = after.match(/^[\s-]*/)[0].length;
		const direct = unitAt(after.slice(gap));
		const item = items.find((x) => {
			if (!x.amount) return false;
			if (direct && toBucket({ min, max }, direct.unit).bucket === toBucket(x.amount, x.unit).bucket) {
				const a = toBucket({ min, max }, direct.unit);
				const b = toBucket(x.amount, x.unit);
				return near(a.min, b.min) && near(a.max, b.max);
			}
			if (direct || !near(min, x.amount.min) || !near(max, x.amount.max)) return false;
			// "4 garlic cloves", "1 celery stalk"
			if (x.unit) return after.split(/[(),;]/)[0].trim().split(/[\s-]+/).slice(0, 4).some((w) => unitAt(w)?.unit === x.unit);
			return true;
		});
		if (item) found.push({ item, index: match.index, end: match.index + match[0].length, gap, direct, after });
	}
	// "a generous pinch", "half a small head"
	for (const match of text.matchAll(/\b(half )?(?:an?|(another)) (?:(?:good|generous|small) )*/gi)) {
		const value = match[1] ? 0.5 : 1;
		const end = match.index + match[0].length;
		const direct = unitAt(text.slice(end));
		const item = items.find((x) => x.amount && near(value, x.amount.min) && near(value, x.amount.max) && (direct ? direct.unit === x.unit : match[1] && !x.unit));
		if (item) found.push({ item, index: match.index, end, gap: 0, direct, after: text.slice(end), word: match[2] ? 'another ' : ' ', size: direct ? '' : match[0].match(/small /i)?.[0] || '' });
	}
	return found.sort((a, b) => a.index - b.index);
}

const NOUNS = [
	['chili pepper', 'chili peppers'], ['jalapeno', 'jalapenos'], ['jalapeño', 'jalapeños'],
	['leaf', 'leaves'], ['pod', 'pods'], ['clove', 'cloves'], ['stalk', 'stalks'], ['sheet', 'sheets'], ['onion', 'onions'],
	['pepper', 'peppers'], ['chili', 'chilies'], ['chile', 'chiles'], ['tomato', 'tomatoes'], ['noodle', 'noodles'], ['potato', 'potatoes']
];
const NOUN_RE = new RegExp(`^((?:\\s+[a-z-]+){0,4}?\\s+)(${NOUNS.flat().sort((a, b) => b.length - a.length).join('|')})\\b`, 'i');
function matchNumber(noun, count) {
	const pair = NOUNS.find((forms) => forms.includes(noun.toLowerCase()));
	return pair[count > 1.001 ? 1 : 0];
}

/**
 * Scale the ingredient's own amounts and leave every other number alone
 * (pan sizes, "1/4 inch slices", "press for 15 minutes").
 */
export function scaleText(text, items, factor) {
	return scaleWithMap(text, items, factor).text;
}

/* Scales the text and says where any spot in the original ended up. */
function scaleWithMap(text, items, factor) {
	if (near(factor, 1)) return { text, at: (spot) => spot };
	const swaps = [];
	let out = '';
	let at = 0;
	for (const { item, index, end, gap, direct, after, word, size = '' } of findAmounts(text, items)) {
		if (index < at) continue;
		out += text.slice(at, index);
		const begin = out.length;
		if (word?.trim()) out += word;
		const scaled = scaleItem(item, factor);
		const canSize = direct && /^[\s-]*cans?\b/i.test(after.slice(gap + direct.length));
		if (canSize) {
			// You can't buy a bigger can, so count cans instead.
			out += `${formatNumber(factor)} × ${text.slice(index, end)}`;
			at = end;
		} else if (direct) {
			out += formatBucket(toBucket(scaled.amount, scaled.unit).bucket, toBucket(scaled.amount, scaled.unit));
			at = end + gap + direct.length;
		} else {
			out += formatRange(scaled.amount.min, scaled.amount.max) + (word ? ' ' : '') + size;
			at = end;
			const noun = after.match(NOUN_RE);
			if (noun && !word) {
				out += noun[1] + matchNumber(noun[2], scaled.amount.max);
				at = end + noun[0].length;
			}
		}
		swaps.push({ from: index, to: at, begin, end: out.length });
	}
	return {
		text: out + text.slice(at),
		at(spot, isEnd) {
			const swap = swaps.findLast((x) => x.from < spot || (x.from === spot && isEnd === false && x.from === x.to));
			if (!swap) return spot;
			return spot < swap.to ? (isEnd ? swap.end : swap.begin) : spot - swap.to + swap.end;
		}
	};
}

/** Turn "1/4 to 1/2 cup" or "another teaspoon" into an amount. */
export function readAmount(phrase) {
	const match = phrase.match(new RegExp(QUANTITY, 'i'));
	const unit = unitAt(phrase.replace(new RegExp(`^(?:${QUANTITY}|half an?|another|an?)\\s*`, 'i'), ''))?.unit ?? null;
	const min = match ? parseNumber(match[1]) : /^half/i.test(phrase) ? 0.5 : 1;
	return { item: '', amount: { min, max: match?.[3] ? parseNumber(match[3]) : min }, unit };
}

/** A method's steps, with the amounts marked in the recipe scaled to the servings. */
export function scaleSteps(sections, factor) {
	return sections.map((section) => ({
		...section,
		steps: section.steps.map((step) => (typeof step === 'string' ? step : scaleText(step.text, (step.scales || []).map(readAmount), factor)))
	}));
}

/* Mixed in one of these anyway, so there's nothing to pre-measure into. */
const MIXES_IN = new Set(['bowl', 'blender', 'grinder']);

/**
 * Ingredients that go into the same place at the same moment, so they can share a container.
 * `direct` ones are measured straight into the bowl or blender the step uses.
 */
/* Highlighter colors, reused in order when a recipe has more bowls than colors. */
export const BOWL_TONES = 5;

export function getSharedBowls(preparation, lines) {
	const byId = new Map(lines.map((line) => [line.id, line]));
	let letter = 0;
	return (preparation.moments || []).flatMap(({ step, into, kind, add, apart = [], tip, straight }, moment) => {
		const items = add.flatMap(({ id, portion }) => {
			const line = byId.get(id);
			if (!line || apart.includes(id)) return [];
			const measured = line.items.filter((x) => x.amount && !x.can); // a can gets poured, not measured
			const part = portion?.match(/^(\d+)\/(\d+)$/);
			if (portion && !part) return portion === 'rest' ? measured.map((x) => ({ id, text: `the rest of the ${itemName({ ...x, amount: null })}` })) : [];
			// The recipe's own words say how to prepare it: "1 cup finely chopped onion".
			if (!part && measured.length && line.options.length < 2 && measured.length === line.items.length) return [{ id, text: line.display }];
			return measured.map((x) => ({ id, text: describe(part ? scaleItem(x, part[1] / part[2]) : x) }));
		});
		if (new Set(items.map((item) => item.id)).size < 2) return [];
		const direct = Boolean(straight) || MIXES_IN.has(kind);
		const n = letter++;
		return [{ moment, step, into, direct, letter: String.fromCharCode(65 + n), tone: n % BOWL_TONES, items, tip: tip || '' }];
	});
}

/* -------------------------------------- One recipe, with everything chosen --- */

const PLANT = /\b(?:non-dairy|dairy-free|vegan|vegetarian|plant-based|plant|meatless|egg-free|almond|cashew|coconut|oat|soy|rice|hemp|peanut|nut|seed|sunflower|cocoa|shea)\b/i;
const MEAT = /\b(?:meat|meatloaf|meatballs?|beef|veal|pork|ham|bacon|prosciutto|pancetta|salami|pepperoni|chorizo|sausages?|lamb|chicken|turkey|duck|fish|salmon|tuna|cod|anchov(?:y|ies)|shrimp|prawns?|crab|clams?|oysters?|gelatin|lard|worcestershire(?: sauce)?)\b/i;
const DAIRY_OR_EGG = /\b(?:milk|half-and-half|cream|creme|butter|buttermilk|ghee|yogurt|cheese|parmesan|mozzarella|ricotta|cheddar|feta|gruyere|provolone|mascarpone|paneer|eggs?|mayonnaise|mayo|honey|whey)\b/i;

/** What a recipe is as written: what it says, or else the strictest diet its ingredients allow. */
export function getDiet(recipe) {
	if (recipe.diet) return recipe.diet;
	const items = (recipe.ingredients || []).flatMap((x) => (x.choices?.[0] || []).map((i) => i.item)).filter((item) => !PLANT.test(item));
	if (items.some((item) => MEAT.test(item))) return 'omnivore';
	if ((recipe.variants || []).some((v) => v.id === 'vegan') || items.some((item) => DAIRY_OR_EGG.test(item))) return 'vegetarian';
	return 'vegan';
}
const DIET_LABELS = { vegan: 'Vegan', vegetarian: 'Vegetarian', omnivore: 'Omnivore' };

export function getRecipeVariants(recipe) {
	const variants = recipe.variants || [];
	// Recipes prepared for the planner already carry the version they are written as.
	if (variants.some((variant) => variant.asWritten)) return variants;
	const vegan = variants.find((variant) => variant.id === 'vegan');
	const diet = getDiet(recipe);
	const usual = { id: diet, label: DIET_LABELS[diet] };
	const glutenFree = variants.find((variant) => variant.id === 'gluten-free');
	// One pick covers both diets, so nobody has to choose between them.
	const both = vegan && glutenFree ? [{
		id: 'vegan-gluten-free', label: 'Vegan, gluten-free', combined: true,
		swaps: { ...vegan.swaps, ...Object.fromEntries(Object.entries(glutenFree.swaps).map(([id, swap]) => [id, swap.vegan || swap])) }
	}] : [];
	return [{ ...usual, swaps: {}, asWritten: true }, ...variants, ...both];
}

export function getRecipePreparations(recipe) {
	return recipe.preparations.map((prep) => ({ note: '', overrides: {}, ...prep, steps: prep.steps || recipe.instructions }));
}

/** Methods named "Classic · Instant Pot" are two choices, so they are offered as two: the versions, each
    with its ways to cook it. Methods that all use the same equipment are only versions. */
export function getMethodGroups(methods) {
	const split = methods.map(({ id, label }) => ({ id, parts: label.split(' · ') }));
	if (!split.every(({ parts }) => parts.length === 2)) {
		const ways = methods.map(({ id, label }) => ({ id, label }));
		const gear = new Set(methods.map((m) => (m.equipment ?? []).map((e) => e.label).sort().join('|')));
		return ways.length > 1 && gear.size === 1 ? ways.map((way) => ({ name: way.label, ways: [way] })) : [{ name: '', ways }];
	}
	const groups = new Map();
	for (const { id, parts: [name, label] } of split) groups.set(name, [...(groups.get(name) ?? []), { id, label }]);
	return [...groups].map(([name, ways]) => ({ name, ways }));
}

/** The pickers to show for the method in use. Every option is a method's id, and another version keeps the pot if it can. */
export function getMethodPickers(methods, currentId) {
	const groups = getMethodGroups(methods);
	const now = groups.find((group) => group.ways.some((way) => way.id === currentId)) || groups[0];
	const way = now.ways.find((x) => x.id === currentId) || now.ways[0];
	const versions = groups.map((group) => ({ id: (group === now ? way : group.ways.find((x) => x.label === way.label) || group.ways[0]).id, label: group.name }));
	return [{ label: 'Version', options: versions }, { label: 'Method', options: now.ways }]
		.filter(({ options }) => options.length > 1).map((picker) => ({ ...picker, value: way.id }));
}

/* True when the buttons already say everything the line does. */
function saysNoMore(text, choices) {
	const words = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').match(/[a-z]+/g) || [];
	const known = new Set(['or', 'of', 'and', ...choices.flat().flatMap((x) => words(`${x.item} ${x.buy || ''}`))]);
	const stem = (w) => w.replace(/(?:es|s)$/, '');
	const stems = new Set([...known].map(stem));
	return words(text).every((w) => known.has(w) || stems.has(stem(w)) || unitAt(w));
}

/**
 * The ingredient list for one version of a recipe: dietary swap, cooking
 * method, ingredient choices and servings all applied together.
 */
export function resolveIngredients(recipe, { variantId, prepId, pot, choices = {}, scale = 1 } = {}) {
	const variants = getRecipeVariants(recipe);
	const preps = getRecipePreparations(recipe);
	const swaps = (variants.find((v) => v.id === variantId) || variants[0]).swaps;
	const prep = preps.find((p) => p.id === prepId) || preps[0];
	const overrides = { ...prep.overrides, ...findPot(prep, pot)?.overrides };

	// "Use tofu instead, and leave out the water": one pick can remove another line.
	const dropped = new Set(
		recipe.ingredients.flatMap((x) => ((swaps[x.id] && !swaps[x.id].choices) || overrides[x.id]?.omit ? [] : x.choiceDrops?.[choices[x.id] ?? 0] || []))
	);

	const lines = [];
	for (const source of recipe.ingredients) {
		if (dropped.has(source.id)) continue;
		const override = overrides[source.id];
		if (override?.omit) continue;
		const swap = swaps[source.id];
		let text = swap?.text || override?.text || source.text;
		let options = swap ? swap.choices || [swap.items] : source.choices || [];

		if (override?.amount) {
			// The method changes how much; keep that in proportion for swaps and alternatives.
			const base = source.choices[0][0];
			// "As needed" has no amount to be in proportion to, so it takes the method's own.
			const ratio = base.amount ? override.amount.min / base.amount.min : 1;
			const measure = (x) => ({ ...x, amount: override.amount, unit: override.unit ?? null });
			const same = (x) => x.amount && base.amount && toBucket(x.amount, x.unit).bucket === toBucket(base.amount, base.unit).bucket;
			options = options.map((items, i) =>
				items.map((x) => ((i === 0 && x === base) || (!base.amount && !x.amount && items.length === 1) ? measure(x) : same(x) ? scaleItem(x, ratio) : x))
			);
			text = swap ? options[0].map(describe).join(' + ') : override.text || options[0].map(describe).join(' + ');
		}

		const wanted = choices[source.id];
		const selected = Number.isInteger(wanted) && options[wanted] ? wanted : 0;
		const all = [...options.flat(), ...(source.alsoScale || []).map(readAmount)];
		const scaled = options.map((items) => items.map((x) => scaleItem(x, scale)));
		const compact = options.length > 1 && saysNoMore(text, options);
		const items = scaled[selected] || [];
		const display = labelWeight(scaleText(text, all, scale));
		const chosen = items.map(describe).join(' + ');
		lines.push({
			id: source.id,
			section: source.section || '',
			items,
			options: scaled,
			selected,
			display,
			// What to copy or shop for: the pick itself once there is a real choice.
			text: compact || selected > 0 ? chosen : display,
			compact,
			labels: optionLabels(scaled, compact),
			note: scaleText(source.choiceNotes?.[selected] || '', (source.alsoScale || []).map(readAmount), scale),
			// How it ends up in the dish, to help choose at the store.
			use: swap ? '' : override?.use || (Array.isArray(source.use) ? source.use[selected] : source.use) || '',
			optional: Boolean(override?.optional ?? source.optional),
			fromSteps: Boolean(source.fromSteps),
			madeFrom: Boolean(source.madeFrom)
		});
	}
	return lines;
}

/* Say a shared amount once ("8 oz: spaghetti sauce or tomato purée"), otherwise on each option. */
function optionLabels(options, compact) {
	if (options.length < 2) return { prefix: '', names: [] };
	const amounts = options.map((items) => (items.length === 1 ? formatAmount(items[0]) : null));
	const shared = amounts.every((a) => a !== null && a === amounts[0]);
	return {
		prefix: shared && compact ? amounts[0] : '',
		names: options.map((items) => items.map(shared ? itemName : describe).join(' + '))
	};
}

/**
 * What a recipe needs, by ingredient. "Confirmed" is what the chosen version
 * uses; the rest are alternatives it could use instead.
 */
export function buildTerms(lines) {
	const terms = new Map();
	const add = (x, line, possible) => {
		let term = terms.get(x.item);
		if (!term) terms.set(x.item, (term = { key: x.item, label: formatTermLabel(x.item), pantry: PANTRY_KEYS.has(x.item), confirmed: false, uses: [] }));
		if (!possible) term.confirmed = true;
		if (term.uses.some((u) => u.lineId === line.id && u.possible === possible && u.item === x)) return;
		term.uses.push({ lineId: line.id, item: x, text: possible ? `Swap: ${describe(x)}` : line.text, possible, optional: line.optional, use: possible ? '' : line.use });
	};
	for (const line of lines) {
		if (line.madeFrom) continue;
		line.items.forEach((x) => add(x, line, false));
		line.options.forEach((items, i) => i !== line.selected && items.forEach((x) => add(x, line, true)));
	}
	// A real use says more than "you could also swap it in".
	for (const term of terms.values()) if (term.confirmed) term.uses = term.uses.filter((u) => !u.possible);
	return terms;
}

export function buildRecipeIndex(recipes) {
	return recipes.map((recipe, idx) => {
		const lines = resolveIngredients(recipe);
		const names = recipe.ingredients.flatMap((x) => [x.text, ...(x.choices || []).flat().map((i) => `${i.item} ${i.buy || ''}`)]);
		const preparations = getRecipePreparations(recipe);
		const variants = getRecipeVariants(recipe);
		return {
			...recipe,
			idx,
			id: `${recipe.listName}/${recipe.slug}`,
			variants,
			preparations,
			equipment: preparations[0].equipment,
			lines,
			terms: buildTerms(lines),
			searchText: [recipe.title, recipe.slug, recipe.group, ...variants.map((v) => v.label), ...names].join(' ').toLowerCase()
		};
	});
}

/* -------------------------------------------------------------- Overlap --- */

export function presenceFor(recipe, key) {
	const term = recipe.terms.get(key);
	return !term ? 'no' : term.confirmed ? 'yes' : 'maybe';
}

/** What adding one recipe would change: covered already, new to buy, or possibly covered. */
export function getRecipeImpact(recipe, selected, includePantry = false) {
	const impact = { coveredKeys: [], newKeys: [], possibleKeys: [] };
	for (const [key, term] of recipe.terms) {
		if (!includePantry && PANTRY_KEYS.has(key)) continue;
		const presence = selected.map((item) => presenceFor(item, key));
		if (term.confirmed && presence.includes('yes')) impact.coveredKeys.push(key);
		else if (presence.some((value) => value !== 'no')) impact.possibleKeys.push(key);
		// Something only a swap covers still has to be bought unless you make that swap.
		if (term.confirmed && !presence.includes('yes')) impact.newKeys.push(key);
	}
	return {
		...impact,
		coveredCount: impact.coveredKeys.length,
		newCount: impact.newKeys.length,
		possibleCount: impact.possibleKeys.length
	};
}

/** Can this version be cooked for someone avoiding gluten? */
export const isGlutenFree = (recipe, variantId) => recipe.glutenFree === 'as-written' || /gluten-free$/.test(variantId || '');

/** The diet filter's choices, shared by every page that has one. */
export const DIETS = [
	{ id: 'any', label: 'Any diet' },
	{ id: 'vegetarian', label: 'Vegetarian' },
	{ id: 'vegan', label: 'Vegan' },
	{ id: 'gluten-free', label: 'Gluten-free' },
	{ id: 'vegan-gluten-free', label: 'Vegan, gluten-free' },
	{ id: 'omnivore', label: 'Omnivore' }
];
const STRICTEST = ['vegan', 'vegetarian', 'omnivore'];
const versionDiet = (recipe, variantId) => /^(?:vegan|vegetarian|omnivore)\b/.exec(variantId || '')?.[0] || getDiet(recipe);

/** Can someone on this diet eat this version? Vegan food is vegetarian too. "Omnivore" finds the ones with meat. */
export function suitsDiet(recipe, variantId, diet) {
	if (diet === 'any') return true;
	if (/gluten-free$/.test(diet) && !isGlutenFree(recipe, variantId)) return false;
	const has = versionDiet(recipe, variantId);
	const wanted = diet.replace(/-?gluten-free$/, '');
	if (!wanted) return true;
	return wanted === 'omnivore' ? has === 'omnivore' : STRICTEST.indexOf(has) <= STRICTEST.indexOf(wanted);
}

/** The version to make for a diet, staying as close as it can to the one in use. */
export function versionForDiet(recipe, diet, currentId) {
	const fits = getRecipeVariants(recipe).filter((variant) => suitsDiet(recipe, variant.id, diet));
	return fits.find((v) => v.id === currentId) || fits.find((v) => currentId && versionDiet(recipe, v.id) === versionDiet(recipe, currentId)) || fits[0];
}

/** Every other recipe, in whichever dietary version adds the least to the list. Meat is only suggested when asked for. */
export function getBestVersions(index, selected, diet = 'any') {
	const taken = new Set(selected.map((recipe) => recipe.idx));
	return index
		.filter((recipe) => !taken.has(recipe.idx))
		.flatMap((recipe) => {
			const versions = recipe.variants
				.filter((variant) => suitsDiet(recipe, variant.id, diet) && (diet === 'omnivore' || variant === recipe.variants[0] || versionDiet(recipe, variant.id) !== 'omnivore'))
				.map((variant) => {
					const lines = variant === recipe.variants[0] ? recipe.lines : resolveIngredients(recipe, { variantId: variant.id });
					const version = { ...recipe, variantId: variant.id, variantLabel: variant.label, lines, terms: buildTerms(lines) };
					return { recipe: version, ...getRecipeImpact(version, selected) };
				});
			// The sort is stable, so the usual version wins a tie.
			return versions.sort((a, b) => a.newCount - b.newCount || b.coveredCount - a.coveredCount).slice(0, 1);
		});
}

/** The ones that share something with the list, fewest new ingredients first. */
export function getMatches(index, selected, diet = 'any') {
	if (!selected.length) return [];
	return getBestVersions(index, selected, diet)
		.filter((match) => match.coveredCount || match.possibleCount)
		.sort((a, b) => a.newCount - b.newCount || b.coveredCount - a.coveredCount || b.possibleCount - a.possibleCount || a.recipe.title.localeCompare(b.recipe.title));
}

/** How much more of what's already on the list a recipe would need. */
export function describeIncrease(match, selected) {
	return match.coveredKeys.map((key) => {
		const added = match.recipe.terms.get(key).uses;
		const before = selected.flatMap((recipe) => (recipe.terms.get(key)?.confirmed ? recipe.terms.get(key).uses : []));
		const more = formatUses(key, addUses(added)).amount;
		return { key, label: formatTermLabel(key), more, total: formatUses(key, addUses([...before, ...added])).amount };
	});
}

/* ------------------------------------------------------------- Shopping --- */

/*
 * How things are sold, for a rough total when recipes measure them differently.
 * Per cup or per piece, always shown as "about".
 */
const SOLD_AS = {
	mushroom: { bucket: 'weight', volume: 2.5 / 48 },
	'coconut milk': { bucket: 'can:13.5', volume: 1 / 81 },
	'tomato puree': { bucket: 'weight', volume: 8.6 / 48 },
	chickpeas: { bucket: 'can:15', volume: 1 / 72 },
	'white beans': { bucket: 'can:15', volume: 1 / 72 },
	onion: { bucket: 'count:', volume: 1 / 48 },
	'bell pepper': { bucket: 'count:', volume: 1 / 48 },
	ginger: { bucket: 'count:inch', volume: 1 / 3 }
};

function canShare(from, to) {
	const size = from.startsWith('can:') && Number(from.slice(4));
	if (!size) return null;
	return to === 'weight' ? size : to.startsWith('can:') ? size / Number(to.slice(4)) : null;
}

function estimate(key, buckets) {
	const sold = SOLD_AS[key];
	if (!sold || (buckets.size === 1 && buckets.has(sold.bucket)) || [...buckets.keys()].every((bucket) => bucket.startsWith('can:'))) return null;
	const total = { min: 0, max: 0 };
	for (const [bucket, { min, max }] of buckets) {
		const factor = bucket === sold.bucket ? 1 : bucket === 'volume' ? sold.volume : canShare(bucket, sold.bucket);
		if (factor === null) return null;
		total.min += min * factor;
		total.max += max * factor;
	}
	const step = sold.bucket === 'weight' ? (total.max < 5 ? 0.5 : 1) : total.max < 1 ? 0.25 : 0.5;
	// A can short is worse than some left over.
	const nearest = sold.bucket.startsWith('can:') ? (v) => Math.ceil(v - 0.15) : Math.round;
	const round = (v) => Math.max(step, nearest(v / step) * step);
	return { bucket: sold.bucket, min: round(total.min), max: round(total.max) };
}

function addUses(uses) {
	const buckets = new Map();
	let unmeasured = false;
	for (const { item } of uses) {
		if (!item.amount) {
			unmeasured = true;
			continue;
		}
		const { bucket, min, max } = toBucket(item.amount, item.unit, item.can);
		const sum = buckets.get(bucket) || { min: 0, max: 0 };
		buckets.set(bucket, { min: sum.min + min, max: sum.max + max });
	}
	return { buckets, unmeasured };
}

const BUCKET_ORDER = (key) => (key === 'volume' ? 0 : key === 'weight' ? 1 : 2);

function formatUses(key, { buckets, unmeasured }) {
	const amount = [...buckets]
		.sort(([a], [b]) => BUCKET_ORDER(a) - BUCKET_ORDER(b) || a.localeCompare(b))
		.map(([bucket, sum]) => labelWeight(formatBucket(bucket, sum)))
		.join(' + ');
	const about = estimate(key, buckets);
	const name = about?.bucket === 'count:' ? ` ${(about.max > 1 && COUNTABLE[key]) || key}` : '';
	return {
		amount: amount ? amount + (unmeasured ? ' + extra to taste' : '') : 'As needed',
		about: about ? `about ${labelWeight(formatBucket(about.bucket, about)).replace(/ \(use .*\)$/, '')}${name}` : ''
	};
}

/** One shopping list for the selected recipes, each already at its own servings. */
export function buildShoppingSummary(selected) {
	const groups = new Map();
	const swaps = new Set();
	for (const recipe of selected) {
		for (const [key, term] of recipe.terms) {
			if (key === 'water') continue;
			if (!term.confirmed) swaps.add(key);
			else groups.set(key, [...(groups.get(key) || []), ...term.uses.map((use) => ({ ...use, recipe: recipe.title }))]);
		}
	}
	const items = [...groups].map(([key, uses]) => {
		// Fresh and frozen spinach, or red and yellow onion, are different things to put in the cart.
		const kinds = new Map();
		for (const use of uses) {
			const name = itemName({ ...use.item, amount: null });
			kinds.set(name, [...(kinds.get(name) || []), use]);
		}
		const only = kinds.size === 1 ? [...kinds.keys()][0] : null;
		return {
			key,
			label: only ? capital(only) : formatTermLabel(key),
			pantry: PANTRY_KEYS.has(key),
			...formatUses(key, addUses(uses)),
			optional: uses.every((use) => use.optional),
			detail: only ? [] : [...kinds].map(([name, list]) => `${name}: ${formatUses(key, addUses(list)).amount.toLowerCase()}`),
			split: [...new Set(uses.map((use) => use.recipe))].map((title) => ({
				title,
				amount: formatUses(key, addUses(uses.filter((use) => use.recipe === title))).amount,
				use: [...new Set(uses.filter((use) => use.recipe === title).map((use) => use.use).filter(Boolean))].join(' and ')
			}))
		};
	}).sort((a, b) => a.label.localeCompare(b.label));
	return {
		main: items.filter((item) => !item.pantry),
		pantry: items.filter((item) => item.pantry),
		total: items.length,
		possibleCount: [...swaps].filter((key) => !groups.has(key)).length
	};
}

/** Plain text for pasting into a notes app, one thing to buy per line. */
export function shoppingText(summary) {
	const cuts = (item) => {
		const all = [...new Set(item.split.map((part) => part.use).filter(Boolean))];
		return all.length ? `, ${all.join('; ')}` : '';
	};
	const line = (item) =>
		`${item.label}: ${item.amount}${item.about ? ` (${item.about})` : ''}${item.detail.length ? ` [${item.detail.join('; ')}]` : ''}${item.optional ? ' (optional)' : ''}${cuts(item)}`;
	return [...summary.main.map(line), ...(summary.pantry.length ? ['', 'Check you have:', ...summary.pantry.map(line)] : [])].join('\n');
}

/* --------------------------------------------- Using up what you have --- */

const SAME_AS = {
	scallion: 'green onion', 'spring onion': 'green onion', bouillon: 'broth', marinara: 'pasta sauce', 'spaghetti sauce': 'pasta sauce',
	passata: 'tomato puree', pepper: 'black pepper', peppercorn: 'black peppercorns', lentil: 'cooked lentils', scallions: 'green onion',
	'kasoori methi': 'dried fenugreek leaves', methi: 'dried fenugreek leaves', 'chili flake': 'red pepper flakes', 'pepper flake': 'red pepper flakes',
	'corn starch': 'cornstarch', tamari: 'soy sauce', spaghetti: 'pasta', macaroni: 'pasta', penne: 'pasta', noodle: 'rice noodles', coriander: 'ground coriander',
	clove: 'whole cloves', 'parmesan cheese': 'parmesan', parm: 'parmesan', 'mozzarella cheese': 'mozzarella', cheddar: 'shredded cheese', 'cheddar cheese': 'shredded cheese', tortellini: 'cheese tortellini',
	bean: 'white beans', rice: 'basmati rice', kale: 'baby greens', chili: 'green chili', serrano: 'green chili', 'garbanzo bean': 'chickpeas'
};
const FILLER = new Set(['a', 'an', 'the', 'of', 'some', 'my', 'fresh', 'frozen', 'canned', 'can', 'cooked', 'raw', 'chopped', 'sliced', 'diced', 'minced', 'leftover', 'large', 'small', 'medium', 'bag', 'jar', 'package', 'pack', 'box', 'bunch', 'head', 'block', 'half']);
const singular = (word) =>
	/(?:oes|ches|shes)$/.test(word) ? word.slice(0, -2) : /ies$/.test(word) ? `${word.slice(0, -3)}y` : /leaves$/.test(word) ? word.replace(/ves$/, 'f') : /[^s]s$/.test(word) && !/(?:us|is|as)$/.test(word) ? word.slice(0, -1) : word;
const tokens = (text) =>
	text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/chile/g, 'chili').match(/[a-z]+(?:-[a-z]+)*/g)?.map(singular) || [];

function findKeys(name, keys) {
	const all = tokens(name);
	const wanted = all.filter((word) => !FILLER.has(word));
	const phrase = (wanted.length ? wanted : all).join(' ');
	if (!phrase) return [];
	const named = [...keys].map((key) => ({ key, words: tokens(key) }));
	for (const full of [all.join(' '), phrase]) {
		const exact = named.filter(({ words }) => words.join(' ') === full);
		if (exact.length) return exact.map(({ key }) => key);
	}
	if (SAME_AS[phrase] && keys.has(SAME_AS[phrase])) return [SAME_AS[phrase]];
	const list = phrase.split(' ');
	// "baby bella mushrooms" is a mushroom
	const inside = named.filter(({ words }) => words.every((word) => list.includes(word)) && list.at(-1) === words.at(-1));
	if (inside.length) return [inside.sort((a, b) => b.words.length - a.words.length)[0].key];
	if (keys.has(SAME_AS[list.at(-1)])) return [SAME_AS[list.at(-1)]];
	// "vinegar" is every vinegar; "coconut" is anything made of it
	const ending = named.filter(({ words }) => words.join(' ').endsWith(` ${phrase}`));
	const part = ending.length ? ending : named.filter(({ words }) => list.every((word) => words.includes(word)));
	return part.map(({ key }) => key);
}

/** Read "16 oz mushrooms" or just "mushrooms". */
export function parseHave(line, keys) {
	const text = line.trim().replace(/^(?:about|around)\s+/i, '');
	const match = text.match(new RegExp(`^${QUANTITY}\\s*`, 'i'));
	let rest = text;
	let have = null;
	if (match) {
		const min = parseNumber(match[1]);
		const max = match[3] ? parseNumber(match[3]) : min;
		rest = text.slice(match[0].length).replace(/^-/, '');
		const unit = unitAt(rest);
		if (unit) rest = rest.slice(unit.length);
		else if (/\bcloves?\s*$/i.test(rest) && /garlic/i.test(rest)) {
			have = toBucket({ min, max }, 'clove');
			rest = 'garlic';
		}
		have ||= toBucket({ min, max }, unit?.unit);
	}
	const found = findKeys(rest, keys);
	return found.length ? { raw: line, keys: found, label: found.length === 1 ? formatTermLabel(found[0]) : capital(rest.trim()), have } : null;
}

/* How much of what you have a recipe uses, and what would be left. */
function compareToHave(have, key, uses) {
	const sum = addUses(uses);
	const text = formatUses(key, sum);
	const uses_ = `Uses ${text.amount === 'As needed' ? 'some, to taste' : text.amount}`;
	if (!have || !sum.buckets.size) return uses_;
	let used = sum.buckets.size === 1 ? sum.buckets.get(have.bucket) : null;
	let mine = have;
	let about = '';
	if (!used) {
		const convert = (buckets) => {
			const bucket = SOLD_AS[key]?.bucket;
			return buckets.size === 1 && buckets.has(bucket) ? { bucket, ...buckets.get(bucket) } : estimate(key, buckets);
		};
		used = convert(sum.buckets);
		mine = convert(new Map([[have.bucket, have]]));
		if (!used || !mine) return uses_;
		about = 'about ';
	}
	const show = (min, max) => labelWeight(formatBucket(mine.bucket, { min, max }));
	const left = mine.min - used.max;
	if (near(left, 0) || Math.abs(left) < 0.01) return `${uses_} · uses it all`;
	if (left > 0) return `${uses_} · leaves ${about}${show(left, left)}`;
	return `${uses_} · you’d need ${about}${show(-left, -left)} more`;
}

/** Recipes that use what you have, most of it first. */
export function searchRecipesByHave(index, input, variantChoices = {}, prepChoices = {}) {
	const vocabulary = new Set(index.flatMap((recipe) => [...recipe.terms.keys()]));
	const items = [];
	const unmatched = [];
	for (const line of String(input || '').split(/\r?\n|;/).map((l) => l.trim()).filter(Boolean)) {
		const parsed = parseHave(line, vocabulary);
		if (parsed) items.push(parsed);
		else unmatched.push(line);
	}
	const results = [];
	if (items.length) for (const recipe of index) {
		const variant = recipe.variants.find((v) => v.id === variantChoices[recipe.idx]) || recipe.variants[0];
		const preparation = recipe.preparations.find((p) => p.id === prepChoices[recipe.idx]) || recipe.preparations[0];
		const terms = buildTerms(resolveIngredients(recipe, { variantId: variant.id, prepId: preparation.id }));
		const matched = [];
		const swaps = [];
		for (const item of items) {
			const key = item.keys.find((k) => terms.get(k)?.confirmed);
			if (key) matched.push({ key, label: formatTermLabel(key), input: item.raw, text: compareToHave(item.have, key, terms.get(key).uses) });
			else {
				const swap = item.keys.find((k) => terms.has(k));
				if (swap) swaps.push({ key: swap, label: formatTermLabel(swap), input: item.raw, text: 'Can be swapped in' });
			}
		}
		if (!matched.length && !swaps.length) continue;
		results.push({
			recipe, variantId: variant.id, variantLabel: variant.label, preparationId: preparation.id, preparationLabel: preparation.label,
			equipment: preparation.equipment, matched: [...matched, ...swaps], matchedCount: matched.length, swapCount: swaps.length, totalInputCount: items.length
		});
	}
	results.sort((a, b) => b.matchedCount - a.matchedCount || b.swapCount - a.swapCount || a.recipe.title.localeCompare(b.recipe.title));
	return { items, unmatched, results };
}

/* Tips for moments where nothing shares a bowl, so they'd otherwise go unseen. */
export function getLooseTips(preparation, bowls) {
	return (preparation?.moments || [])
		.filter(({ step, tip }) => tip && !bowls.some((bowl) => bowl.step === step && bowl.tip === tip))
		.map(({ step, tip }) => ({ step, tip }));
}

/* Where each bit of an ingredient goes: one entry, or several if it's divided. */
export function getUses(line, preparation, bowls) {
	const item = line.items.length === 1 && line.items[0].amount ? line.items[0] : null;
	const measured = line.items.some((x) => x.amount); // half of "to taste" is still to taste
	const uses = (preparation?.moments || []).flatMap(({ step, add }, moment) =>
		add.filter(({ id }) => id === line.id).map(({ portion }) => {
			const bowl = bowls.find((b) => b.moment === moment && b.items.some((x) => x.id === line.id));
			const part = portion?.match(/^(\d+)\/(\d+)$/);
			const text = part && item ? describe(scaleItem(item, part[1] / part[2])) : part && !measured ? '' : portion === 'rest' ? 'the rest' : portion || '';
			return { key: `${moment}/${line.id}`, step, text, letter: bowl?.letter || '', tone: bowl?.tone };
		})
	);
	return uses;
}

/* Splits each step into plain text and the words that name an ingredient. */
export function markSteps(preparation, bowls, lines, factor) {
	const present = new Set(lines.map((line) => line.id));
	let n = 0;
	let warned = 0;
	return preparation.steps.map((section) => ({
		...section,
		first: n + 1,
		steps: section.steps.map((raw) => {
			n += 1;
			const { text, scales = [], warnings = [] } = typeof raw === 'string' ? { text: raw } : raw;
			const scaled = scaleWithMap(text, scales.map(readAmount), factor);
			const spans = new Map();
			(preparation.moments || []).forEach(({ step, add }, moment) => {
				if (step !== n) return;
				const bowl = bowls.find((b) => b.moment === moment);
				for (const { id, said } of add) {
					if (!said || (id && !present.has(id))) continue;
					const mine = bowl?.items.some((item) => item.id === id) ? bowl : null;
					for (const words of [said].flat()) {
						const [start, end] = findWords(text, words);
						if (start < 0) continue;
						const span = spans.get(start) || { start, end, bowls: new Set(), keys: [] };
						span.keys.push(`${moment}/${id}`);
						if (mine) span.bowls.add(mine);
						spans.set(start, span);
					}
				}
			});
			const parts = [];
			let at = 0;
			// A warning sits right after the words it's about.
			const alerts = warnings
				.map((w) => ({ spot: scaled.at(findWords(text, w.at)[1], true), text: w.text }))
				.sort((a, b) => a.spot - b.spot);
			const alertsUpTo = (spot) => {
				while (alerts.length && alerts[0].spot <= spot) {
					const alert = alerts.shift();
					if (alert.spot > at) {
						parts.push({ text: scaled.text.slice(at, alert.spot) });
						at = alert.spot;
					}
					parts.push({ text: '', warning: { n: (warned += 1), text: alert.text } });
				}
			};
			for (const span of [...spans.values()].sort((a, b) => a.start - b.start)) {
				const start = scaled.at(span.start, false);
				const end = scaled.at(span.end, true);
				alertsUpTo(start);
				if (start > at) parts.push({ text: scaled.text.slice(at, start) });
				const marks = [...span.bowls];
				parts.push({ text: scaled.text.slice(start, end), named: true, keys: span.keys, letter: marks.map((b) => b.letter).join(''), tone: marks[0]?.tone });
				at = end;
			}
			alertsUpTo(scaled.text.length);
			if (at < scaled.text.length) parts.push({ text: scaled.text.slice(at) });
			return parts;
		})
	}));
}

/* "salt#2" means the second time the step says "salt". */
export function findWords(text, words) {
	const [, phrase, nth] = words.match(/^(.*?)(?:#(\d+))?$/s);
	let start = -1;
	for (let i = 0; i < (Number(nth) || 1); i++) {
		start = text.indexOf(phrase, start + 1);
		if (start < 0) break;
	}
	return [start, start + phrase.length];
}

/* The ways to cook a method: the pots it's written for, then each stand-in.
   Always one list, so the page asks one question even when a dish takes two pots. */
const findPot = (method, label) =>
	label ? (method.equipment || []).flatMap((item) => item.standIns ?? []).find((pot) => pot.label === label) : undefined;

/** The method as written for another pot or dish: its steps say what to do in that one. */
export function cookIn(method, label) {
	const changes = findPot(method, label)?.stepChanges;
	if (!changes?.length) return method;
	let n = 0;
	const steps = method.steps.map((section) => ({
		...section,
		steps: section.steps.map((raw) => {
			n += 1;
			const mine = changes.filter((change) => change.step === n);
			if (!mine.length) return raw;
			const text = mine.reduce((all, { from, to }) => all.replace(from, () => to), typeof raw === 'string' ? raw : raw.text);
			return typeof raw === 'string' ? text : { ...raw, text };
		})
	}));
	return { ...method, steps };
}

export function getCookware(method) {
	const main = method.equipment.find((item) => item.standIns?.length);
	if (!main) return [];
	const replaced = new Set([main.label, ...main.standIns.flatMap((pot) => pot.alsoReplaces ?? [])]);
	const pots = method.equipment.filter((item) => replaced.has(item.label)).map((item) => item.label);
	const name = (labels) => labels.map((label, i) => (i ? label[0].toLowerCase() + label.slice(1) : label)).join(' and ');
	return [{ label: name(pots), equipment: method.equipment }, ...main.standIns.map((pot) => {
		const gone = pot.alsoReplaces ?? [];
		const used = pots.filter((label) => !gone.includes(label)).map((label) => (label === main.label ? pot.label : label));
		return {
			label: gone.length ? `Just the ${pot.label}` : name(used),
			pot: pot.label,
			note: pot.note,
			rewritten: Boolean(pot.stepChanges?.length),
			changesAmounts: Boolean(pot.overrides),
			instead: name(pots.filter((label) => label === main.label || gone.includes(label))),
			equipment: method.equipment.filter((item) => !gone.includes(item.label)).map((item) => (item === main ? { ...item, label: pot.label } : item))
		};
	})];
}
