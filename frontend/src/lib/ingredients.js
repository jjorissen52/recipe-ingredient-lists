/**
 * Turns the free-text ingredient lines in recipes.json into comparable terms.
 * The original lines are always kept as evidence; nothing here rewrites them.
 */

const UNITS = [
	'teaspoons?', 'tsps?\\.?', 'tablespoons?', 'tbsps?\\.?', 'cups?', 'ounces?', 'oz\\.?',
	'pounds?', 'lbs?\\.?', 'grams?', 'kg', 'ml', 'liters?', 'cloves?', 'sprigs?', 'stalks?',
	'slices?', 'sheets?', 'inches?', 'inch', 'pinch(?:es)?', 'dash(?:es)?', 'cans?',
	'packages?', 'pkgs?\\.?', 'heads?', 'bunch(?:es)?', 'handfuls?', 'quarts?', 'pints?',
	'sticks?', 'bags?'
];

const UNIT_RE = new RegExp(`^(?:${UNITS.join('|')})\\b\\.?\\s*`, 'i');
const NUM = '(?:\\d+\\s+\\d+\\s*[/⁄]\\s*\\d+|\\d+(?:\\.\\d+)?(?:\\s*[/⁄]\\s*\\d+)?|[¼½¾⅓⅔⅛⅜⅝⅞]|\\.\\d+)';
const QTY_RE = new RegExp(`^${NUM}(?:\\s*(?:-|–|to)\\s*${NUM})?\\s*`, 'i');

const PREP_WORDS = new Set([
	'chopped', 'minced', 'sliced', 'diced', 'cubed', 'quartered', 'halved', 'grated',
	'shredded', 'melted', 'softened', 'pressed', 'drained', 'rinsed', 'thawed', 'frozen',
	'canned', 'cooked', 'raw', 'roasted', 'toasted', 'crushed', 'torn', 'divided',
	'optional', 'fresh', 'dried', 'dry', 'ground', 'large', 'small', 'medium', 'firm',
	'extra-firm', 'extra', 'thin', 'thinly', 'finely', 'roughly', 'lightly', 'packed',
	'heaping', 'level', 'rounded', 'plus', 'more', 'about', 'approximately', 'approx',
	'good', 'quality', 'favorite', 'your', 'the', 'a', 'an', 'some', 'each', 'use', 'of',
	'to', 'taste', 'as', 'needed', 'for', 'garnish', 'topping', 'serving', 'servings',
	'stored', 'refrigerated', 'virgin', 'whole', 'freshly', 'unsweetened', 'low', 'sodium',
	'organic', 'well-packed', 'full', 'fat', 'regular', 'spring', 'block'
]);

const KEEP_WHOLE = new Set(['whole grain', 'whole-grain']);

const SHARED_ADJECTIVES = new Set([
	'yellow', 'red', 'white', 'green', 'firm', 'extra-firm', 'large', 'small', 'medium',
	'thin', 'thick', 'sweet', 'hot', 'mild', 'dried', 'fresh', 'brown', 'black'
]);

const SKIP_PHRASE = /^(?:more|other|a mix|a combination|combination|your favorite|whatever|any|vegan$|not|both|optional|divided|see notes|hot water|warm water|ice water|serve|garnish|topping|tsp$|tbsp$|red$|green$|yellow$|white$|black$|flakes$|preference$|choice$|omit|less|remaining|other pasta$)/i;

const PAREN_SKIP = /\b(?:like|such as|combination|mix of|to taste|more to taste|or other|pressed|soaked|thawed|chopped|minced|sliced|divided|optional|as needed|for garnish|for topping|if using|if needed|omit|see notes|preference|recipe below|from above|blended|at least|for frying|for serving|for nutfree)\b/i;

/* Curated from the current recipe data, so close variants compare fairly. */
const ALIAS_GROUPS = {
	salt: ['salt', 'sea salt', 'kosher salt', 'table salt', 'fine salt'],
	water: ['water', 'warm water', 'hot water', 'ice water', 'cold water'],
	oil: ['oil', 'neutral oil', 'cooking oil', 'vegetable oil', 'canola oil'],
	'olive oil': ['olive oil', 'extra virgin olive oil', 'extra-virgin olive oil', 'virgin olive oil'],
	'sesame oil': ['sesame oil', 'toasted sesame oil'],
	'black pepper': ['black pepper', 'freshly black pepper', 'ground black pepper', 'pepper', 'peppercorns', 'black peppercorns'],
	sugar: ['sugar', 'white sugar', 'granulated sugar', 'cane sugar'],
	garlic: ['garlic', 'garlic clove', 'garlic cloves'],
	'garlic powder': ['garlic powder'],
	onion: ['onion', 'onions', 'red onion', 'white onion', 'yellow onion', 'sweet onion'],
	'onion powder': ['onion powder'],
	'green onion': ['green onion', 'green onions', 'scallion', 'scallions'],
	mushroom: ['mushroom', 'mushrooms', 'baby bella mushrooms', 'bella mushrooms', 'cremini mushrooms', 'white mushrooms', 'sliced mushrooms'],
	spinach: ['spinach', 'baby spinach', 'well-packed baby spinach', 'fresh spinach', 'frozen spinach'],
	'red pepper flakes': ['pepper flakes', 'red pepper flakes', 'red pepper flake', 'crushed red pepper', 'crushed red pepper flakes'],
	'chipotle pepper flakes': ['chipotle pepper flakes', 'chipotle flakes'],
	broth: ['broth', 'stock', 'vegetable broth', 'vegetable stock', 'mushroom stock', 'low sodium broth', 'chicken flavored stock', 'no chicken broth'],
	cilantro: ['cilantro', 'fresh cilantro'],
	cumin: ['cumin', 'ground cumin'],
	'cumin seeds': ['cumin seeds'],
	coriander: ['coriander', 'ground coriander', 'coriander powder', 'coriander seeds'],
	cornstarch: ['cornstarch', 'corn starch', 'cornstarch gluten-free', 'cornstarch glutenfree', 'corn/tapioca starch glutenfree'],
	'nutritional yeast': ['nutritional yeast'],
	thyme: ['thyme', 'dry thyme', 'dried thyme', 'spring thyme', 'fresh thyme'],
	'garam masala': ['garam masala'],
	cayenne: ['cayenne', 'cayenne pepper'],
	'vegan parmesan': ['vegan parmesan', 'vegan parm', 'vegan parmesean'],
	'balsamic vinegar': ['balsamic vinegar'],
	'kashmiri chili powder': ['kashmiri chili powder', 'kashmiri red chili powder'],
	'fenugreek leaves': ['fenugreek leaves', 'kasoori methi'],
	'soy sauce': ['soy sauce', 'low sodium soy sauce'],
	'maple syrup': ['maple syrup'],
	basil: ['basil', 'fresh basil', 'dried basil', 'teasoon basil'],
	'ginger garlic paste': ['ginger garlic paste', 'ginger-garlic paste'],
	ginger: ['ginger', 'piece ginger', 'fresh ginger', 'grated ginger'],
	paprika: ['paprika', 'sweet paprika'],
	'smoked paprika': ['smoked paprika'],
	'non-dairy yogurt': ['non-dairy yogurt', 'non dairy yogurt', 'vegan yogurt', 'unsweetened non-dairy yogurt'],
	'tomato puree': ['tomato puree', 'tomato purée', 'passata'],
	'tomato paste': ['tomato paste'],
	'tomato sauce': ['tomato sauce', 'unseasoned tomato sauce', 'unseasoned tomato sauce/ passata'],
	'pasta sauce': ['pasta sauce', 'marinara sauce', 'pizza sauce'],
	flour: ['flour', 'all-purpose flour'],
	'gluten-free flour': ['gluten-free flour'],
	'bell pepper': ['bell pepper', 'red peppers', 'green peppers', 'mixed bell peppers', 'red bell pepper', 'green bell pepper', 'yellow bell pepper'],
	miso: ['miso', 'mellow miso', 'white miso', 'chickpea miso soyfree', 'chickpea miso'],
	'fennel seeds': ['fennel seeds', 'fennel seed'],
	'vegan mozzarella': ['vegan mozzarella', 'my cashew mozzarella', 'cashew mozzarella'],
	'bay leaf': ['bay leaves', 'bay leaf'],
	'vegan butter': ['vegan butter', 'vegan margarine'],
	'green chili': ['hot green chili', 'green chili', 'hot green chile', 'green chile', 'hot green', 'green chili pepper'],
	'lime juice': ['lime juice', 'fresh lime juice'],
	cinnamon: ['cinnamon', 'ground cinnamon', 'cinnamon stick'],
	mustard: ['mustard', 'dijon mustard', 'prepared mustard', 'prepared natural mustard', 'whole grain mustard'],
	'coconut milk': ['coconut milk', 'full fat coconut milk'],
	cloves: ['cloves', 'clove', 'whole cloves', 'whole clove'],
	oregano: ['oregano', 'mexican oregano', 'dried oregano'],
	cardamom: ['cardamom', 'green cardamom pods', 'green cardamom', 'black cardamom pod', 'black cardamom', 'cardamom pods'],
	chickpeas: ['chickpeas', 'chickpea', 'canned chickpeas', 'cooked chickpeas'],
	'lemon juice': ['lemon juice', 'fresh lemon juice'],
	'italian herbs': ['italian herbs', 'italian seasoning', 'italian seasonings', 'italian herb blend'],
	'vegan worcestershire sauce': ['vegan worcestershire sauce', 'vegan worchestershire', 'vegan worcestershire'],
	'sambal oelek': ['sambal oelek'],
	tamari: ['tamari', 'tamari gluten-free'],
	'sesame seeds': ['sesame seeds', 'sesame seed'],
	ketchup: ['ketchup'],
	'non-dairy milk': ['non-dairy milk', 'non dairy milk', 'unsweetened non dairy milk', 'unsweetened non-dairy milk'],
	'cashew milk': ['cashew milk', 'unsweetened almond', 'almond milk'],
	'soy milk': ['soy milk', 'soy'],
	'oat milk': ['oat milk', 'oat'],
	'red chili powder': ['indian red chili powder', 'indian chili powder', 'red chili powder', 'red chili pepper'],
	parsley: ['parsley'],
	'white wine': ['white wine'],
	'red wine': ['red wine', 'wine'],
	'rice vinegar': ['rice vinegar'],
	'white vinegar': ['white vinegar'],
	'non-dairy cream': ['non-dairy cream', 'non dairy cream'],
	tomato: ['tomato', 'tomatoes'],
	'sun-dried tomato': ['sun-dried tomato', 'sundried tomato', 'sundried tomato in olive oil'],
	'cashew cream': ['cashew cream'],
	breadcrumbs: ['breadcrumbs', 'bread crumbs'],
	'lasagna sheets': ['lasagna sheets', 'regular lasagna sheets', 'no boil lasagna sheets', 'no-boil lasagna sheets', 'lasagna pasta sheets', 'regular lasagna noodles', 'no-boil lasagna noodles', 'regular lasagna noodles'],
	'lasagna noodles': ['lasagna noodles'],
	'vegan sausage': ['vegan sausage'],
	'vegan tortellini': ['vegan tortellini'],
	'non-dairy sour cream': ['non-dairy sour cream', 'non dairy sour cream'],
	'veggie grounds': ['veggie grounds', 'veggie crumbles'],
	'tajin seasoning': ['tajin seasoning'],
	'cajun spice': ['cajun spice'],
	'chipotle chili powder': ['chipotle chili powder', 'chipotle pepper powder'],
	'red peppers': ['red peppers'],
	'orange juice': ['orange juice'],
	udon: ['udon'],
	'ramen noodles': ['ramen noodles'],
	'lime wedges': ['lime wedges'],
	'mozzarella': ['mozzarella'],
	'white vinegar': ['white vinegar'],
	'puff pastry': ['puff pastry'],
	molasses: ['molasses'],
	'vegan cheese shreds': ['vegan cheese shreds'],
	'curry powder': ['curry powder'],
	'berbere spice': ['berbere spice'],
	'dry harissa spice': ['dry harissa spice'],
	'sweet potatoes': ['sweet potatoes', 'sweet potato'],
	'peanut butter': ['peanut butter', 'smooth peanut butter'],
	'almond butter': ['almond butter'],
	peanuts: ['peanuts', 'peanut'],
	walnuts: ['walnuts', 'walnut'],
	almonds: ['almonds', 'almond'],
	'sunflower seed butter': ['sunflower seed butter nutfree', 'sunflower seed butter'],
	'rice noodles': ['rice noodles', 'brown rice noodles'],
	'green cabbage': ['green cabbage'],
	jalapeno: ['jalapeno', 'jalapeño'],
	'pickled jalapeno': ['pickled jalapeno'],
	'chipotle pepper flakes': ['chipotle pepper flakes'],
	elbows: ['elbows'],
	macaroni: ['mac'],
	salsa: ['salsa'],
	'tortilla chips': ['tortilla chips'],
	'jamaican curry powder': ['jamaican curry powder recipe below', 'jamaican curry powder'],
	cauliflower: ['cauliflower'],
	'potato gnocchi': ['potato gnocchi'],
	'artichoke hearts': ['marinated artichoke hearts', 'artichoke hearts'],
	zucchini: ['zucchini'],
	chard: ['chard'],
	farfalle: ['farfalle'],
	broccoli: ['broccoli'],
	'brown lentils': ['brown lentils', 'lentils', 'lentil'],
	pesto: ['pesto choice', 'pesto from above', 'remaining pesto', 'pesto'],
	'pumpkin seeds': ['pumpkin seeds'],
	'sunflower seeds': ['sunflower seeds'],
	'poppy seeds': ['black poppy seeds', 'poppyseeds', 'poppy seeds'],
	'curry leaves': ['curry leaves'],
	'chaat masala': ['chaat masala blend', 'chaat masala'],
	'black salt': ['black salt', 'aka kaala namak', 'indian sulfur salt'],
	'white beans': ['white beans', 'white bean'],
	'soy curls': ['soy curls'],
	eggplant: ['eggplant'],
	'almond flour': ['almond flour'],
	'schezwan sauce': ['schezwan sauce'],
	'schezwan chutney': ['schezwan chutney'],
	'kasoori methi': ['kasoori methi'],
	'tomato passata': ['unseasoned tomato sauce/ passata'],
	'white basmati rice': ['indian long grain white basmati rice', 'white indian basmati rice', 'basmati rice', 'long grain white basmati rice'],
	'full fat coconut milk': ['full fat coconut milk'],
	'non-dairy cream cheese': ['non-dairy cream cheese', 'vegan cream cheese'],
	'vegan cheese': ['vegan cheese'],
	'coconut cream': ['coconut cream'],
	'vegan chicken': ['vegan chicken'],
	'jackfruit': ['jackfruit']
};

const PLURAL_LAST_WORD = {
	mushrooms: 'mushroom', onions: 'onion', carrots: 'carrot', tomatoes: 'tomato',
	potatoes: 'potato', chickpeas: 'chickpea', cashews: 'cashew', walnuts: 'walnut',
	peanuts: 'peanut', almonds: 'almond', breadcrumbs: 'breadcrumb', noodles: 'noodle',
	seeds: 'seed', leaves: 'leaf', peas: 'pea', beans: 'bean', lentils: 'lentil',
	berries: 'berry', cherries: 'cherry', peaches: 'peach', mangoes: 'mango',
	peppers: 'pepper', chilies: 'chili', chiles: 'chile', mushrooms: 'mushroom',
	pistachios: 'pistachio', pecans: 'pecan', hazelnuts: 'hazelnut', oats: 'oat'
};

const PRETTY_LABEL = {
	'italian herbs': 'Italian herbs',
	'kashmiri chili powder': 'Kashmiri chili powder',
	'mexican oregano': 'Mexican oregano',
	'cajun spice': 'Cajun spice',
	'garam masala': 'Garam masala',
	'tajin seasoning': 'Tajín seasoning',
	'jamaican curry powder': 'Jamaican curry powder',
	'kashmiri chili powder': 'Kashmiri chili powder',
	'kasoori methi': 'Kasoori methi',
	'berbere spice': 'Berbere spice',
	'dry harissa spice': 'Dry harissa spice'
};

const ALIAS_TO_KEY = new Map();
for (const [key, aliases] of Object.entries(ALIAS_GROUPS)) {
	for (const alias of aliases) {
		ALIAS_TO_KEY.set(cleanForLookup(alias), key);
	}
}

export const PANTRY_KEYS = new Set(['salt', 'water', 'oil', 'black pepper', 'sugar']);
export const PANTRY_DESCRIPTION = 'salt, water, oil, black pepper and sugar';

function normalizeDashes(text) {
	return text.replace(/[–—]/g, '-').replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
}

function cleanForLookup(text) {
	return text
		.toLowerCase()
		.replace(/\bnon dairy\b/g, 'non-dairy')
		.replace(/\bextra firm\b/g, 'extra-firm')
		.replace(/\bgluten free\b/g, 'gluten-free')
		.replace(/\ball purpose\b/g, 'all-purpose')
		.replace(/\bsun dried\b/g, 'sun-dried')
		.replace(/\bno boil\b/g, 'no-boil')
		.replace(/\bplant based\b/g, 'plant-based')
		.replace(/[^a-z0-9/\-\s]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

function stripQuantity(text) {
	let t = normalizeDashes(String(text)).trim().toLowerCase();
	for (let i = 0; i < 4; i++) {
		t = t.replace(/^(?:about|approx(?:imately)?|around|scant|generous)\s+/, '');
		const quantity = t.match(QTY_RE);
		if (!quantity) break;
		// Units only belong to a quantity. A bare "cloves" is the spice, not a unit.
		t = t.slice(quantity[0].length).replace(UNIT_RE, '').replace(/^of\s+/, '');
	}
	return t;
}

function cleanPhrase(raw) {
	let t = stripQuantity(raw);
	t = t.replace(/[()"“”]/g, ' ');
	t = t.replace(/^or\s+/i, '');
	t = t.replace(/^use\s+/i, '');
	t = t.replace(/^each(?:\s+of)?\s+/i, '');
	t = t.replace(/^(?:some|a|an|the|your|my)\s+/i, '');
	t = t.replace(/\s+/g, ' ').trim();

	// Notes that describe how to serve, store or prepare an ingredient are not the ingredient.
	t = t.replace(/\s+(?:for garnish|for topping|for serving|to taste|as needed|divided|optional|or more|more to taste|plus more.*|depending on.*|torn into.*|soaked in.*|blended with.*|into .*|with their juices|stored.*|refrigerated.*|recipe below|from above|broken into.*|at least.*)$/i, '');
	t = t.replace(/\s+(?:such as|like)\s+.*$/i, '');
	t = t.replace(/-(?:free|based)\b/g, (m) => m);
	t = t.replace(/,.*$/, '');
	t = t.replace(/^[\s,.;:!?"'\-]+|[\s,.;:!?"'\-]+$/g, '');
	t = cleanForLookup(t);
	if (!t) return '';

	let tokens = t.split(' ').filter(Boolean);
	if (!KEEP_WHOLE.has(t)) {
		tokens = tokens.filter((word) => !PREP_WORDS.has(word));
	}
	t = tokens.join(' ').trim();
	if (!t) return '';

	t = cleanForLookup(t);
	if (!t) return '';
	if (KEEP_WHOLE.has(t)) return t;

	// A conservative singulariser for the last word only.
	const words = t.split(' ');
	const last = words[words.length - 1];
	if (PLURAL_LAST_WORD[last]) {
		words[words.length - 1] = PLURAL_LAST_WORD[last];
		t = words.join(' ');
	}
	return t;
}

function fixSharedAdjectives(parts) {
	const out = parts.map((part) => stripQuantity(part).replace(/^use\s+/i, '').trim());
	const isSingleAdjective = (part) => SHARED_ADJECTIVES.has(part);
	for (let pass = 0; pass < 2; pass++) {
		for (let i = 0; i < out.length; i++) {
			if (!out[i] || !isSingleAdjective(out[i]) || out[i].includes(' ')) continue;
			const right = out[i + 1];
			const left = out[i - 1];
			const neighbour = right && right.includes(' ') ? right : left && left.includes(' ') ? left : null;
			if (neighbour) {
				const noun = neighbour.split(/\s+/).pop();
				out[i] = `${out[i]} ${noun}`;
			}
		}
	}
	return out;
}

/**
 * Split a clause into alternatives, keeping shared head nouns:
 * "yellow or red onion" -> ["yellow onion", "red onion"]
 */
function splitOrClause(clause) {
	const rawParts = clause
		.split(/\s+or\s+/i)
		.map((part) => part.trim())
		.filter(Boolean);
	if (rawParts.length === 0) return [];
	if (rawParts.length === 1) {
		const single = cleanPhrase(rawParts[0]);
		return single ? [single] : [];
	}
	const fixed = fixSharedAdjectives(rawParts);
	const cleaned = fixed.map((part) => cleanPhrase(part)).filter(Boolean);
	return [...new Set(cleaned)];
}

function splitIntoGroups(text) {
	const normalized = String(text)
		.replace(/[()]/g, ' ')
		.replace(/,\s*or\s+/gi, ' or ')
		.replace(/^\s*or\s+/i, '')
		.replace(/\s+/g, ' ')
		.trim();
	if (!normalized) return [];

	const clauses = normalized
		.split(/\s*,\s*|\s+and\s+/i)
		.map((clause) => clause.replace(/^or\s+/i, '').trim())
		.filter(Boolean);

	const groups = [];
	for (const clause of clauses) {
		if (SKIP_PHRASE.test(clause)) continue;
		const alts = splitOrClause(clause).filter((phrase) => phrase && !SKIP_PHRASE.test(phrase));
		if (alts.length) groups.push(alts);
	}
	return groups;
}

function extractParentheticals(line) {
	const parens = [];
	let main = String(line).replace(/\s+/g, ' ').trim();
	let match;
	while ((match = main.match(/\(([^()]*)\)/))) {
		parens.push(match[1].trim());
		main = main.replace(match[0], ' ');
	}
	return { main: main.replace(/\s+/g, ' ').trim(), parens };
}

function looksLikeAlternative(text) {
	if (!text) return false;
	if (text.length > 60) return false;
	if (PAREN_SKIP.test(text)) return false;
	return /^(?:or|use)\b/i.test(text) || /\s+or\s+/i.test(text);
}

function canonicalKey(phrase) {
	if (!phrase) return '';
	const lookup = cleanForLookup(phrase);
	if (!lookup) return '';
	if (ALIAS_TO_KEY.has(lookup)) return ALIAS_TO_KEY.get(lookup);

	// Try removing a trailing plural from the last word before giving up.
	const words = lookup.split(' ');
	const last = words[words.length - 1];
	if (PLURAL_LAST_WORD[last]) {
		words[words.length - 1] = PLURAL_LAST_WORD[last];
		const singular = words.join(' ');
		if (ALIAS_TO_KEY.has(singular)) return ALIAS_TO_KEY.get(singular);
	}
	return lookup;
}

/**
 * Extract comparable terms and their evidence from one ingredient line.
 * Returns [{ key, confirmed }].
 */
export function extractLineTerms(line) {
	const { main, parens } = extractParentheticals(line);
	const mainGroups = splitIntoGroups(main);
	const parenGroups = [];
	for (const paren of parens) {
		if (!looksLikeAlternative(paren)) continue;
		const cleaned = paren.replace(/^or\s+/i, '').replace(/^use\s+/i, '').trim();
		const groups = splitIntoGroups(cleaned);
		for (const group of groups) {
			const mapped = group
				.map(canonicalKey)
				.filter(Boolean);
			if (mapped.length) parenGroups.push([...new Set(mapped)]);
		}
	}

	const confirmed = new Set();
	const possible = new Set();

	for (const group of mainGroups) {
		const keys = [...new Set(group.map(canonicalKey).filter(Boolean))];
		if (keys.length === 1) confirmed.add(keys[0]);
		else for (const key of keys) possible.add(key);
	}
	for (const keys of parenGroups) {
		for (const key of keys) possible.add(key);
	}

	const results = [];
	for (const key of confirmed) results.push({ key, confirmed: true });
	for (const key of possible) {
		if (!confirmed.has(key)) results.push({ key, confirmed: false });
	}
	return results;
}

export function formatTermLabel(key) {
	if (PRETTY_LABEL[key]) return PRETTY_LABEL[key];
	return key.charAt(0).toUpperCase() + key.slice(1);
}

/**
 * The base recipe is always the vegan version; variants add documented swaps.
 */
export function getRecipeVariants(recipe) {
	const base = { id: 'vegan', label: 'Vegan', ingredients: recipe.ingredients || [] };
	const extras = Array.isArray(recipe.variants)
		? recipe.variants
				.filter((variant) => variant && variant.id !== 'vegan' && Array.isArray(variant.ingredients))
				.map((variant) => ({ ...variant }))
		: [];
	return [base, ...extras];
}

/**
 * Preparation methods for a recipe, with the primary method filled in when
 * the data only stores alternate steps.
 */
export function getRecipePreparations(recipe) {
	if (Array.isArray(recipe.preparations) && recipe.preparations.length > 0) {
		return recipe.preparations.map((prep, index) => ({
			id: prep.id || `prep-${index}`,
			label: prep.label || 'Preparation',
			equipment: Array.isArray(prep.equipment) ? prep.equipment : [],
			steps: Array.isArray(prep.steps) ? prep.steps : recipe.instructions || [],
			note: prep.note || '',
			ingredientOverrides: prep.ingredientOverrides || null
		}));
	}
	return [
		{
			id: 'standard',
			label: 'Standard',
			equipment: Array.isArray(recipe.equipment) ? recipe.equipment : [],
			steps: recipe.instructions || [],
			note: '',
			ingredientOverrides: null
		}
	];
}

export function applyIngredientOverrides(ingredients, overrides) {
	if (!overrides || typeof overrides !== 'object') return ingredients || [];
	// A null override means this method leaves the ingredient out.
	return (ingredients || [])
		.map((line, index) =>
			Object.prototype.hasOwnProperty.call(overrides, index) ? overrides[index] : line
		)
		.filter((line) => line !== null);
}

const CHOICE_BAN_RE =
	/\b(?:like|such as|a mix|mix of|combination|more|to taste|other|depending|if needed|optional|as needed|see notes|any other|whatever|preference|alternatively)\b/i;

function splitQuantityPrefix(line) {
	const text = String(line).trim();
	const match = text.match(SCALE_LINE_RE);
	if (!match) return { prefix: '', rest: text };
	let end = match[0].length;
	let rest = text.slice(end);
	const leadingSpace = rest.match(/^\s*/)?.[0] || '';
	end += leadingSpace.length;
	rest = rest.slice(leadingSpace.length);
	for (const def of UNIT_PATTERNS) {
		const unitMatch = rest.match(def.re);
		if (unitMatch) {
			end += unitMatch[0].length;
			rest = rest.slice(unitMatch[0].length);
			break;
		}
	}
	const ofMatch = rest.match(/^of\s+/i);
	if (ofMatch) {
		end += ofMatch[0].length;
		rest = rest.slice(ofMatch[0].length);
	}
	return { prefix: text.slice(0, end).trim(), rest: rest.trim() };
}

function isSimpleChoiceText(text) {
	const clean = text.trim();
	if (!clean || clean.length > 44) return false;
	if (/[(),;/]/.test(clean)) return false;
	if (CHOICE_BAN_RE.test(clean)) return false;
	if (/^\d/.test(clean)) return false;
	if (/\band\b/i.test(clean)) return false;
	const words = clean.split(/\s+/);
	if (words.length > 5) return false;
	const first = words[0].toLowerCase();
	const last = words[words.length - 1].toLowerCase();
	if (SHARED_ADJECTIVES.has(first) || SHARED_ADJECTIVES.has(last)) return false;
	return true;
}

function isSimpleChoiceLine(text) {
	const clean = text.trim();
	if (!clean || clean.length > 60) return false;
	if (/[(),;]/.test(clean)) return false;
	if (CHOICE_BAN_RE.test(clean)) return false;
	if (/\band\b/i.test(clean)) return false;
	return true;
}

/**
 * Find a simple "A or B" choice in an ingredient line. Complex notes and
 * multi-ingredient explanations are left as written.
 */
export function parseIngredientChoice(line) {
	const raw = String(line || '').trim();
	if (!raw || !/\bor\b/i.test(raw)) return null;

	const paren = raw.match(/^(.*?)\s*\(+\s*or\s+([^()]+?)\s*\)+\s*$/i);
	if (paren) {
		const mainLine = paren[1].trim().replace(/[,\s]+$/, '');
		const altText = paren[2].trim();
		if (CHOICE_BAN_RE.test(altText)) return null;
		const altParts = altText
			.split(/\s+or\s+/i)
			.map((part) => part.trim().replace(/^use\s+/i, '').replace(/[.\s]+$/, ''))
			.filter(Boolean);
		if (altParts.length < 1 || altParts.length > 3) return null;
		if (altParts.some((part) => !isSimpleChoiceText(part))) return null;
		const { prefix, rest } = splitQuantityPrefix(mainLine);
		if (!isSimpleChoiceText(rest)) return null;
		if (prefix && /\d/.test(rest)) return null;
		const options = [rest, ...altParts].map((text) => ({
			text,
			line: prefix ? `${prefix} ${text}` : text
		}));
		return { kind: prefix ? 'shared' : 'plain', prefix, options, raw };
	}

	if (/[()]/.test(raw)) return null;
	const normalized = raw.replace(/,\s*or\s+/i, ' or ');
	const parts = normalized
		.split(/\s+or\s+/i)
		.map((part) => part.trim().replace(/^use\s+/i, ''))
		.filter(Boolean);
	if (parts.length < 2 || parts.length > 3) return null;
	if (parts.some((part) => CHOICE_BAN_RE.test(part) || part.length > 65)) return null;

	const { prefix, rest } = splitQuantityPrefix(parts[0]);
	const quantityStart = new RegExp(
		`^(?:about\\s+|approx(?:imately)?\\s+|around\\s+)?${QUANTITY_NUMBER}(?:\\s*(?:-|to)\\s*${QUANTITY_NUMBER})?`,
		'i'
	);
	const laterHasQuantity = parts.slice(1).some((part) => quantityStart.test(part));

	if (laterHasQuantity) {
		if (!prefix) return null;
		const fullLines = parts.map((part) => part.trim());
		if (fullLines.some((part) => !isSimpleChoiceLine(part))) return null;
		return {
			kind: 'separate',
			prefix: '',
			options: fullLines.map((text) => ({ text, line: text })),
			raw
		};
	}

	if (!isSimpleChoiceText(rest)) return null;
	const altTexts = parts.slice(1).map((part) => part.trim());
	if (altTexts.some((part) => !isSimpleChoiceText(part))) return null;
	const optionTexts = [rest, ...altTexts];
	if (new Set(optionTexts.map((text) => text.toLowerCase())).size !== optionTexts.length) return null;
	const options = optionTexts.map((text) => ({
		text,
		line: prefix ? `${prefix} ${text}` : text
	}));
	return { kind: prefix ? 'shared' : 'plain', prefix, options, raw };
}

/**
 * Replace simple choice lines with the selected option (or the first option).
 */
export function resolveIngredientLines(ingredients, selections = {}) {
	return (ingredients || []).map((line, index) => {
		const choice = parseIngredientChoice(line);
		if (!choice) return line;
		const selected = Number.isInteger(selections?.[index]) ? selections[index] : 0;
		return (choice.options[selected] || choice.options[0]).line;
	});
}

export function buildIngredientTerms(ingredients) {
	const terms = new Map();
	resolveIngredientLines(ingredients).forEach((line, lineIndex) => {
		for (const extracted of extractLineTerms(line)) {
			let term = terms.get(extracted.key);
			if (!term) {
				term = {
					key: extracted.key,
					label: formatTermLabel(extracted.key),
					pantry: PANTRY_KEYS.has(extracted.key),
					confirmed: false,
					occurrences: []
				};
				terms.set(extracted.key, term);
			}
			if (extracted.confirmed) term.confirmed = true;
			const existingOccurrence = term.occurrences.find((occ) => occ.lineIndex === lineIndex);
			if (existingOccurrence) {
				if (extracted.confirmed) existingOccurrence.possible = false;
			} else {
				term.occurrences.push({ line, lineIndex, possible: !extracted.confirmed });
			}
		}
	});
	return terms;
}

/**
 * Build the client-side lookup used by the planner.
 */
export function buildRecipeIndex(recipes) {
	return recipes.map((recipe, idx) => {
		const preparations = getRecipePreparations(recipe);
		const equipment = preparations[0]?.equipment || [];
		const variants = getRecipeVariants(recipe).map((variant) => {
			const terms = buildIngredientTerms(variant.ingredients);
			const searchText = [
				...variant.ingredients,
				...Array.from(terms.values(), (term) => term.label)
			]
				.join(' ')
				.toLowerCase();
			return { ...variant, terms, searchText };
		});

		const terms = variants[0].terms;
		const searchText = [
			recipe.title || '',
			recipe.slug,
			recipe.group || '',
			...variants.map((variant) => `${variant.label} ${variant.searchText}`)
		]
			.join(' ')
			.toLowerCase();

		return {
			...recipe,
			idx,
			id: `${recipe.listName}/${recipe.slug}`,
			title: recipe.title || recipe.slug,
			variants,
			preparations,
			equipment,
			terms,
			searchText
		};
	});
}

export function presenceFor(recipe, key) {
	const term = recipe.terms.get(key);
	if (!term) return 'no';
	return term.confirmed ? 'yes' : 'maybe';
}

/**
 * Compare two or more selected recipes. Rows are only included when the
 * ingredient appears in at least two of them.
 */
export function getSharedGroups(selectedRecipes, includePantry = false) {
	const selected = (selectedRecipes || []).filter(Boolean);
	const empty = { all: [], some: [], possible: [], hiddenPantryCount: 0, total: 0 };
	if (selected.length < 2) return empty;

	const keys = new Set();
	for (const recipe of selected) {
		for (const key of recipe.terms.keys()) keys.add(key);
	}

	const all = [];
	const some = [];
	const possible = [];
	let hiddenPantryCount = 0;

	for (const key of keys) {
		const presence = selected.map((recipe) => presenceFor(recipe, key));
		const yesCount = presence.filter((value) => value === 'yes').length;
		const maybeCount = presence.filter((value) => value === 'maybe').length;
		if (yesCount + maybeCount < 2) continue;

		if (!includePantry && PANTRY_KEYS.has(key)) {
			hiddenPantryCount++;
			continue;
		}

		const row = {
			key,
			label: formatTermLabel(key),
			presence,
			yesCount,
			maybeCount,
			totalCount: yesCount + maybeCount,
			pantry: PANTRY_KEYS.has(key)
		};
		if (yesCount === selected.length) all.push(row);
		else if (yesCount >= 2) some.push(row);
		else possible.push(row);
	}

	const byLabel = (a, b) => a.label.localeCompare(b.label);
	all.sort(byLabel);
	some.sort((a, b) => b.yesCount - a.yesCount || byLabel(a, b));
	possible.sort((a, b) => b.maybeCount - a.maybeCount || byLabel(a, b));

	return {
		all,
		some,
		possible,
		hiddenPantryCount,
		total: all.length + some.length + possible.length
	};
}

/**
 * The marginal effect of adding one recipe to the current selection.
 * Covered and new ingredients are confirmed; possible overlaps stay separate.
 */
export function getRecipeImpact(recipe, selected, includePantry = false) {
	const coveredKeys = [];
	const newKeys = [];
	const possibleKeys = [];

	for (const [key, term] of recipe.terms) {
		if (!includePantry && PANTRY_KEYS.has(key)) continue;
		const selectedAny = selected.some((item) => presenceFor(item, key) !== 'no');
		const selectedConfirmed = selected.some((item) => presenceFor(item, key) === 'yes');

		if (term.confirmed) {
			if (selectedConfirmed) coveredKeys.push(key);
			else if (selectedAny) possibleKeys.push(key);
			else newKeys.push(key);
		} else if (selectedAny) {
			possibleKeys.push(key);
		}
	}

	return {
		coveredKeys,
		newKeys,
		possibleKeys,
		coveredCount: coveredKeys.length,
		newCount: newKeys.length,
		possibleCount: possibleKeys.length
	};
}

/**
 * Rank unselected recipes by overlap, putting the smallest shopping addition first.
 */
export function getMatches(index, selectedRecipes, includePantry = false) {
	const selected = (selectedRecipes || []).filter(Boolean);
	const selectedSet = new Set(selected.map((recipe) => recipe.idx));
	if (selected.length === 0) return [];

	const matches = [];
	for (const recipe of index) {
		if (selectedSet.has(recipe.idx)) continue;

		const impact = getRecipeImpact(recipe, selected, includePantry);
		if (impact.coveredCount === 0 && impact.possibleCount === 0) continue;

		matches.push({
			recipe,
			confirmedKeys: impact.coveredKeys,
			possibleKeys: impact.possibleKeys,
			newKeys: impact.newKeys,
			confirmedCount: impact.coveredCount,
			possibleCount: impact.possibleCount,
			newCount: impact.newCount
		});
	}

	matches.sort(
		(a, b) =>
			a.newCount - b.newCount ||
			b.confirmedCount - a.confirmedCount ||
			b.possibleCount - a.possibleCount ||
			a.recipe.title.localeCompare(b.recipe.title)
	);
	return matches;
}

/* -------------------------------------------------------------------------- */
/* Quantity parsing and shopping totals                                       */
/* -------------------------------------------------------------------------- */

const QUANTITY_NUMBER =
	'(?:\\d+\\s+\\d+\\s*[/⁄]\\s*\\d+|\\d+(?:\\.\\d+)?(?:\\s*[/⁄]\\s*\\d+)?|[¼½¾⅓⅔⅛⅜⅝⅞]|\\.\\d+)';
const QUANTITY_PARSE_RE = new RegExp(
	`^(${QUANTITY_NUMBER})(?:\\s*(?:-|to)\\s*(${QUANTITY_NUMBER}))?`
);

const UNICODE_FRACTIONS = {
	'¼': 0.25,
	'½': 0.5,
	'¾': 0.75,
	'⅓': 1 / 3,
	'⅔': 2 / 3,
	'⅛': 0.125,
	'⅜': 0.375,
	'⅝': 0.625,
	'⅞': 0.875
};

const UNIT_PATTERNS = [
	{ re: /^(?:teaspoons?|tsps?)\b\.?\s*/i, unit: 'tsp', kind: 'volume', factor: 1 },
	{ re: /^(?:tablespoons?|tbsps?)\b\.?\s*/i, unit: 'tbsp', kind: 'volume', factor: 3 },
	{ re: /^cups?\b\.?\s*/i, unit: 'cup', kind: 'volume', factor: 48 },
	{ re: /^(?:quarts?)\b\.?\s*/i, unit: 'quart', kind: 'volume', factor: 192 },
	{ re: /^(?:pints?)\b\.?\s*/i, unit: 'pint', kind: 'volume', factor: 96 },
	{ re: /^(?:fl(?:uid)?\b\.?\s*(?:ounces?|oz))\b\.?\s*/i, unit: 'fl oz', kind: 'volume', factor: 6 },
	{ re: /^(?:ounces?|oz)\b\.?\s*/i, unit: 'oz', kind: 'weight', factor: 1 },
	{ re: /^(?:pounds?|lbs?)\b\.?\s*/i, unit: 'oz', kind: 'weight', factor: 16 },
	{ re: /^(?:grams?|g)\b\.?\s*/i, unit: 'oz', kind: 'weight', factor: 0.03527396 },
	{ re: /^(?:kilograms?|kg)\b\.?\s*/i, unit: 'oz', kind: 'weight', factor: 35.27396 },
	{ re: /^cloves?\b\.?\s*/i, unit: 'clove', kind: 'count', factor: 1 },
	{ re: /^sprigs?\b\.?\s*/i, unit: 'sprig', kind: 'count', factor: 1 },
	{ re: /^stalks?\b\.?\s*/i, unit: 'stalk', kind: 'count', factor: 1 },
	{ re: /^slices?\b\.?\s*/i, unit: 'slice', kind: 'count', factor: 1 },
	{ re: /^sheets?\b\.?\s*/i, unit: 'sheet', kind: 'count', factor: 1 },
	{ re: /^inch(?:es)?\b\.?\s*/i, unit: 'inch', kind: 'count', factor: 1 },
	{ re: /^pinch(?:es)?\b\.?\s*/i, unit: 'pinch', kind: 'count', factor: 1 },
	{ re: /^dash(?:es)?\b\.?\s*/i, unit: 'dash', kind: 'count', factor: 1 },
	{ re: /^cans?\b\.?\s*/i, unit: 'can', kind: 'count', factor: 1 },
	{ re: /^(?:packages?|pkgs?)\b\.?\s*/i, unit: 'package', kind: 'count', factor: 1 },
	{ re: /^heads?\b\.?\s*/i, unit: 'head', kind: 'count', factor: 1 },
	{ re: /^bunch(?:es)?\b\.?\s*/i, unit: 'bunch', kind: 'count', factor: 1 },
	{ re: /^handfuls?\b\.?\s*/i, unit: 'handful', kind: 'count', factor: 1 },
	{ re: /^sticks?\b\.?\s*/i, unit: 'stick', kind: 'count', factor: 1 },
	{ re: /^bags?\b\.?\s*/i, unit: 'bag', kind: 'count', factor: 1 }
];

const UNIT_WORDS = {
	tsp: ['tsp', 'tsp'],
	tbsp: ['tbsp', 'tbsp'],
	cup: ['cup', 'cups'],
	oz: ['oz', 'oz'],
	quart: ['quart', 'quarts'],
	pint: ['pint', 'pints'],
	clove: ['clove', 'cloves'],
	sprig: ['sprig', 'sprigs'],
	stalk: ['stalk', 'stalks'],
	slice: ['slice', 'slices'],
	sheet: ['sheet', 'sheets'],
	inch: ['inch', 'inches'],
	pinch: ['pinch', 'pinches'],
	dash: ['dash', 'dashes'],
	can: ['can', 'cans'],
	package: ['package', 'packages'],
	head: ['head', 'heads'],
	bunch: ['bunch', 'bunches'],
	handful: ['handful', 'handfuls'],
	stick: ['stick', 'sticks'],
	bag: ['bag', 'bags']
};

const COMMON_FRACTIONS = [
	[1 / 8, '1/8'],
	[1 / 6, '1/6'],
	[1 / 5, '1/5'],
	[1 / 4, '1/4'],
	[1 / 3, '1/3'],
	[3 / 8, '3/8'],
	[2 / 5, '2/5'],
	[1 / 2, '1/2'],
	[3 / 5, '3/5'],
	[5 / 8, '5/8'],
	[2 / 3, '2/3'],
	[3 / 4, '3/4'],
	[4 / 5, '4/5'],
	[5 / 6, '5/6'],
	[7 / 8, '7/8']
];

function parseAmountToken(token) {
	const normalized = String(token).trim().toLowerCase().replace(/⁄/g, '/');
	const mixed = normalized.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
	if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
	const fraction = normalized.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+)$/);
	if (fraction) return Number(fraction[1]) / Number(fraction[2]);
	if (UNICODE_FRACTIONS[normalized] !== undefined) return UNICODE_FRACTIONS[normalized];
	const number = Number(normalized);
	return Number.isFinite(number) ? number : null;
}

/**
 * Parse the leading amount of an ingredient line. Returns null when the line
 * offers alternatives with their own amounts, so totals never invent precision.
 */
function parseLeadingQuantity(line, key) {
	let text = normalizeDashes(String(line)).trim().toLowerCase();
	text = text.replace(/^(?:about|approx(?:imately)?|around|scant|generous)\s+/, '');
	const match = text.match(QUANTITY_PARSE_RE);
	if (!match) return null;

	const min = parseAmountToken(match[1]);
	const max = match[2] ? parseAmountToken(match[2]) : min;
	if (min == null || max == null) return null;

	const rest = text.slice(match[0].length).trim();
	if (/\bor\s+(?:use\s+)?(?:\d|[¼½¾⅓⅔⅛⅜⅝⅞])/i.test(rest)) return null;

	let unitDef = null;
	let remainder = rest;
	for (const def of UNIT_PATTERNS) {
		const unitMatch = remainder.match(def.re);
		if (unitMatch) {
			unitDef = def;
			remainder = remainder.slice(unitMatch[0].length);
			break;
		}
	}

	let unit = unitDef?.unit || null;
	if (!unit && key === 'garlic' && /\bcloves?\b/i.test(remainder)) unit = 'clove';

	const kind = unitDef?.kind || 'count';
	const factor = unitDef?.factor || 1;
	if (kind === 'volume') return { bucket: 'volume', min: min * factor, max: max * factor };
	if (kind === 'weight') return { bucket: 'weight', min: min * factor, max: max * factor };
	return { bucket: `count:${unit || ''}`, min, max };
}

function formatNumber(value) {
	if (!Number.isFinite(value)) return '';
	if (Math.abs(value - Math.round(value)) < 0.04) return String(Math.round(value));
	if (value >= 10) return String(Math.round(value * 10) / 10);
	const whole = Math.floor(value + 1e-9);
	const fraction = value - whole;
	let best = null;
	let bestDiff = Infinity;
	for (const [amount, label] of COMMON_FRACTIONS) {
		const diff = Math.abs(fraction - amount);
		if (diff < bestDiff) {
			bestDiff = diff;
			best = label;
		}
	}
	if (best && bestDiff <= 0.05) return `${whole > 0 ? `${whole} ` : ''}${best}`;
	return String(Math.round(value * 100) / 100);
}

function formatDecimal(value) {
	const rounded = Math.round(value * 10) / 10;
	return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function formatRange(min, max, format = formatNumber) {
	if (Math.abs(max - min) < 0.02) return format(min);
	return `${format(min)}–${format(max)}`;
}

function withUnit(text, unit, max) {
	const words = UNIT_WORDS[unit];
	if (!words) return `${text} ${unit}`;
	return `${text} ${max > 1 + 1e-9 ? words[1] : words[0]}`;
}

function formatBucket(bucketKey, bucket) {
	if (bucketKey === 'volume') {
		if (bucket.max >= 12) return withUnit(formatRange(bucket.min / 48, bucket.max / 48), 'cup', bucket.max / 48);
		if (bucket.max >= 3) return withUnit(formatRange(bucket.min / 3, bucket.max / 3), 'tbsp', bucket.max / 3);
		return withUnit(formatRange(bucket.min, bucket.max), 'tsp', bucket.max);
	}
	if (bucketKey === 'weight') {
		return `${formatRange(bucket.min, bucket.max, formatDecimal)} oz`;
	}
	const unit = bucketKey.slice('count:'.length);
	if (!unit) return formatRange(bucket.min, bucket.max);
	return withUnit(formatRange(bucket.min, bucket.max), unit, bucket.max);
}

/**
 * The live shopping list for the currently selected recipes. Quantities are
 * combined when units match; anything ambiguous stays as its original line.
 */
export function buildShoppingSummary(selectedRecipes) {
	const groups = new Map();
	const possible = new Set();

	for (const recipe of selectedRecipes) {
		const scale = Number(recipe.scale) > 0 ? Number(recipe.scale) : 1;
		for (const term of recipe.terms.values()) {
			if (!term.confirmed) {
				possible.add(term.key);
				continue;
			}

			let entry = groups.get(term.key);
			if (!entry) {
				entry = {
					key: term.key,
					label: term.label,
					pantry: term.pantry,
					buckets: new Map(),
					raw: new Set()
				};
				groups.set(term.key, entry);
			}

			for (const occurrence of term.occurrences) {
				if (occurrence.possible) continue;
				const parsed = parseLeadingQuantity(occurrence.line, term.key);
				if (parsed) {
					const scaledMin = parsed.min * scale;
					const scaledMax = parsed.max * scale;
					const existing = entry.buckets.get(parsed.bucket);
					if (existing) {
						existing.min += scaledMin;
						existing.max += scaledMax;
					} else {
						entry.buckets.set(parsed.bucket, { min: scaledMin, max: scaledMax });
					}
				} else {
					entry.raw.add(occurrence.line);
				}
			}
		}
	}

	for (const key of groups.keys()) possible.delete(key);

	const items = [...groups.values()].map((entry) => {
		const order = (key) => (key === 'volume' ? 0 : key === 'weight' ? 1 : 2);
		const buckets = [...entry.buckets.entries()].sort(
			([a], [b]) => order(a) - order(b) || a.localeCompare(b)
		);
		return {
			key: entry.key,
			label: entry.label,
			pantry: entry.pantry,
			amount: buckets
				.map(([name, bucket]) => formatBucket(name, bucket))
				.filter(Boolean)
				.map(labelWeight)
				.join(' + '),
			raw: [...entry.raw].map(labelWeight)
		};
	});

	const byLabel = (a, b) => a.label.localeCompare(b.label);
	return {
		main: items.filter((item) => !item.pantry).sort(byLabel),
		pantry: items.filter((item) => item.pantry).sort(byLabel),
		total: items.length,
		possibleCount: possible.size
	};
}

/* -------------------------------------------------------------------------- */
/* Servings and variant display helpers                                       */
/* -------------------------------------------------------------------------- */

export function parseServingCount(value) {
	if (typeof value === 'number') return value > 0 ? value : null;
	const match = String(value ?? '').match(/\d+(?:\.\d+)?/);
	if (!match) return null;
	const count = Number(match[0]);
	return count > 0 ? count : null;
}

const WEIGHT_OUNCES_RE = /([\d¼½¾⅓⅔⅛⅜⅝⅞]\s*-?)(ounces?|oz)\b\.?(?!\s*(?:\(?weight|by weight|cans?\b))/gi;

/**
 * Say that plain ounces are a weight, so they can't be mistaken for fluid
 * ounces. Display only: parse and scale the original line, then label it.
 */
export function labelWeight(text) {
	return String(text || '').replace(WEIGHT_OUNCES_RE, (match, amount, unit, offset, whole) => {
		const before = whole.slice(0, offset);
		const nested = before.split('(').length > before.split(')').length;
		return `${amount}${unit}${nested ? ' by weight' : ' (weight)'}`;
	});
}

const SCALE_LINE_RE = new RegExp(
	`^(\\s*(?:(?:about|approx(?:imately)?|around|scant|generous)\\s+)?)(${QUANTITY_NUMBER})(?:\\s*(to|[-–])\\s*(${QUANTITY_NUMBER}))?`,
	'i'
);

/**
 * Scale the leading amount in a display line while preserving its unit and
 * wording. Ambiguous alternatives stay exactly as written.
 */
export function scaleIngredientLine(line, factor) {
	if (!line) return '';
	const numericFactor = Number(factor);
	if (!Number.isFinite(numericFactor) || numericFactor <= 0 || Math.abs(numericFactor - 1) < 1e-9) {
		return String(line);
	}
	const text = String(line);
	const match = text.match(SCALE_LINE_RE);
	if (!match) return text;
	const rest = text.slice(match[0].length);
	if (/\bor\s+(?:use\s+)?(?:\d|[¼½¾⅓⅔⅛⅜⅝⅞])/i.test(rest)) return text;

	const min = parseAmountToken(match[2]);
	const max = match[4] ? parseAmountToken(match[4]) : min;
	if (min == null || max == null) return text;

	const scaledMin = min * numericFactor;
	const scaledMax = max * numericFactor;
	let amount;
	if (match[3]) {
		const separator = match[3].toLowerCase() === 'to' ? ' to ' : match[3];
		amount = `${formatNumber(scaledMin)}${separator}${formatNumber(scaledMax)}`;
	} else {
		amount = formatNumber(scaledMin);
	}
	return `${match[1]}${amount}${rest}`;
}

/* -------------------------------------------------------------------------- */
/* Ingredient-first search                                                    */
/* -------------------------------------------------------------------------- */

function parseHaveLine(line) {
	const raw = String(line || '').trim();
	if (!raw) return null;
	let text = normalizeDashes(raw).trim().toLowerCase();
	text = text.replace(/^(?:about|approx(?:imately)?|around|scant|generous)\s+/, '');

	const quantityMatch = text.match(QUANTITY_PARSE_RE);
	if (quantityMatch) {
		const min = parseAmountToken(quantityMatch[1]);
		const max = quantityMatch[2] ? parseAmountToken(quantityMatch[2]) : min;
		if (min != null && max != null) {
			let remainder = text.slice(quantityMatch[0].length).trim();
			let unitDef = null;
			for (const def of UNIT_PATTERNS) {
				const match = remainder.match(def.re);
				if (match) {
					unitDef = def;
					remainder = remainder.slice(match[0].length).trim();
					break;
				}
			}
			remainder = remainder.replace(/^of\s+/, '');
			if (/\bor\s+(?:use\s+)?(?:\d|[¼½¾⅓⅔⅛⅜⅝⅞])/i.test(remainder)) return null;
			const key = canonicalKey(cleanPhrase(remainder));
			if (!key) return null;

			let unit = unitDef?.unit || null;
			if (!unit && key === 'garlic' && /\bcloves?\b/i.test(remainder)) unit = 'clove';

			let quantity;
			if (unitDef?.kind === 'volume') {
				quantity = { bucket: 'volume', min: min * unitDef.factor, max: max * unitDef.factor };
			} else if (unitDef?.kind === 'weight') {
				quantity = { bucket: 'weight', min: min * unitDef.factor, max: max * unitDef.factor };
			} else {
				quantity = { bucket: `count:${unit || ''}`, min, max };
			}

			return {
				raw,
				key,
				label: formatTermLabel(key),
				quantity,
				quantityLabel: formatBucket(quantity.bucket, quantity),
				hasQuantity: true
			};
		}
	}

	const key = canonicalKey(cleanPhrase(raw));
	if (!key) return null;
	return {
		raw,
		key,
		label: formatTermLabel(key),
		quantity: null,
		quantityLabel: '',
		hasQuantity: false
	};
}

function usageForTerm(term) {
	const buckets = new Map();
	const raw = [];
	if (!term) return { buckets, raw };
	for (const occurrence of term.occurrences) {
		if (occurrence.possible) continue;
		const parsed = parseLeadingQuantity(occurrence.line, term.key);
		if (parsed) {
			const existing = buckets.get(parsed.bucket);
			if (existing) {
				existing.min += parsed.min;
				existing.max += parsed.max;
			} else {
				buckets.set(parsed.bucket, { min: parsed.min, max: parsed.max });
			}
		} else {
			raw.push(occurrence.line);
		}
	}
	return { buckets, raw };
}

function usageText(usage) {
	const order = (key) => (key === 'volume' ? 0 : key === 'weight' ? 1 : 2);
	const buckets = [...usage.buckets.entries()].sort(
		([a], [b]) => order(a) - order(b) || a.localeCompare(b)
	);
	const parts = buckets.map(([name, bucket]) => formatBucket(name, bucket)).filter(Boolean);
	if (usage.raw.length) parts.push(usage.raw.join('; '));
	return parts.join(' + ');
}

function compareUse(input, usage) {
	const totalText = usageText(usage);
	if (!totalText) return null;

	if (!input.hasQuantity) {
		return {
			status: 'quantity-free',
			relation: 'used',
			text: `Uses ${totalText}`
		};
	}

	const available = input.quantity;
	const availableText = formatBucket(available.bucket, available);
	const comparable = usage.buckets.get(available.bucket);
	if (!comparable) {
		return {
			status: 'incompatible',
			relation: 'used',
			text: `Uses ${totalText}; you have ${availableText}`
		};
	}

	const others = [...usage.buckets.entries()]
		.filter(([name]) => name !== available.bucket)
		.map(([name, bucket]) => formatBucket(name, bucket))
		.filter(Boolean);
	const usedParts = [formatBucket(available.bucket, comparable), ...others];
	const usedInUnit = formatBucket(available.bucket, comparable);
	const usedText = usedParts.join(' + ');

	let relation = 'uses-all';
	let detail = 'uses it all';
	if (comparable.max > available.max + 0.01) {
		relation = 'short';
		const shortMin = Math.max(0, comparable.min - available.max);
		const shortMax = comparable.max - available.max;
		detail =
			shortMin > 0.01
				? `${formatBucket(available.bucket, { min: shortMin, max: shortMax })} more`
				: `up to ${formatBucket(available.bucket, { min: shortMax, max: shortMax })} more`;
	} else if (available.min > comparable.max + 0.01) {
		relation = 'left';
		const leftMin = Math.max(0, available.min - comparable.max);
		const leftMax = available.max - comparable.max;
		detail =
			leftMin > 0.01
				? `${formatBucket(available.bucket, { min: leftMin, max: leftMax })} left`
				: `up to ${formatBucket(available.bucket, { min: leftMax, max: leftMax })} left`;
	}

	const percent = available.max > 0 ? Math.min(100, Math.max(1, Math.round((comparable.max / available.max) * 100))) : 0;
	return {
		status: 'compared',
		relation,
		text: `Uses ${usedText} of your ${availableText}`,
		detail,
		percent,
		usedInUnit
	};
}

/**
 * Match a list of ingredients the cook wants to use against the recipes.
 * Each input line may carry an optional leading quantity.
 */
export function searchRecipesByHave(
	index,
	inputText,
	variantChoices = {},
	preparationChoices = {}
) {
	const rawLines = String(inputText || '')
		.split(/\r?\n|;/)
		.map((line) => line.trim())
		.filter(Boolean);
	const items = [];
	const unmatched = [];
	for (const line of rawLines) {
		const parsed = parseHaveLine(line);
		if (parsed) {
			items.push({ raw: parsed.raw, key: parsed.key, label: parsed.label });
		} else {
			unmatched.push(line);
		}
	}

	if (items.length === 0) {
		return { items, unmatched, results: [] };
	}

	const results = [];
	for (const recipe of index) {
		const variant =
			recipe.variants.find((option) => option.id === variantChoices[recipe.idx]) ||
			recipe.variants[0];
		const preparation =
			recipe.preparations.find((option) => option.id === preparationChoices[recipe.idx]) ||
			recipe.preparations[0];
		const ingredients = applyIngredientOverrides(
			variant.ingredients,
			preparation.ingredientOverrides
		);
		const terms = preparation.ingredientOverrides
			? buildIngredientTerms(ingredients)
			: variant.terms;
		const matched = [];

		for (const item of items) {
			const term = terms.get(item.key);
			if (!term || !term.confirmed) continue;
			const usage = usageForTerm(term);
			const text = usageText(usage);
			if (!text) continue;
			matched.push({
				key: item.key,
				label: item.label,
				input: item.raw,
				text: `Uses ${text}`
			});
		}

		if (matched.length === 0) continue;
		results.push({
			recipe,
			variantId: variant.id,
			variantLabel: variant.label,
			preparationId: preparation.id,
			preparationLabel: preparation.label,
			equipment: preparation.equipment,
			matched,
			matchedCount: matched.length,
			totalInputCount: items.length
		});
	}

	results.sort(
		(a, b) =>
			b.matchedCount - a.matchedCount || a.recipe.title.localeCompare(b.recipe.title)
	);

	return { items, unmatched, results };
}
