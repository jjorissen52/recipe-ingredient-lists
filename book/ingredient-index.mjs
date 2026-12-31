// The index at the back: every ingredient, and the recipes that use it.
import { buildTerms, describeIncrease } from '../frontend/src/lib/recipe-math.js';
import { aisleFor } from '../frontend/src/lib/aisles.js';

const COMMON = 20; // In more recipes than this, a list of names is no help.

/* "Dried basil" belongs beside "Fresh basil", under B. */
const LEADING = /^((?:(?:plain|frozen|unsweetened|non-dairy|vegan|raw|shelled|dried|fresh|ground|whole|cooked|diced|green|red|white|black|baby|split|no-boil|pickled|smoked|sweet|mixed|sun-dried|refrigerated|shredded|potato|vegetable) )+)(.+)$/i;
const KEEP = /^(white wine|red wine|white beans|black pepper|green beans|green onions|sweet potatoes|black salt|red pepper flakes|baby greens|white vinegar|vegan chicken)$/i;
export function indexName(label) {
	const [, before, main] = (!KEEP.test(label) && label.match(LEADING)) || [];
	return main ? `${main[0].toUpperCase()}${main.slice(1)}, ${before.trim().toLowerCase()}` : label;
}

const amountOf = (key, term) => {
	const uses = term.uses.filter((use) => !use.possible);
	const { more } = describeIncrease({ coveredKeys: [key], recipe: { terms: new Map([[key, { ...term, uses }]]) } }, [])[0];
	return /as needed/i.test(more) ? '' : more.replaceAll(' (weight)', '').replace(' + extra to taste', '');
};

/** versions: [{ slug, title, page, lines }] in page order. */
export function buildIngredientIndex(versions) {
	const found = new Map();
	for (const { slug, title, page, lines } of versions)
		for (const [key, term] of buildTerms(lines)) {
			if (term.pantry) continue;
			if (!found.has(key)) found.set(key, { name: indexName(term.label), key, uses: new Map(), swaps: new Map() });
			const entry = found.get(key);
			// Only the first of a recipe's versions, which say where the others are.
			if (term.confirmed) {
				if (!entry.uses.has(slug)) entry.uses.set(slug, { title, page, amount: amountOf(key, term) });
			} else if (!entry.swaps.has(slug)) entry.swaps.set(slug, page);
		}
	return [...found.values()]
		.map(({ name, key, uses, swaps }) => ({
			name,
			uses: [...uses.values()],
			swaps: [...swaps].filter(([slug]) => !uses.has(slug)).map(([, page]) => page),
			brief: aisleFor(key) === 'Spices' || uses.size > COMMON
		}))
		.sort((a, b) => a.name.localeCompare(b.name));
}
