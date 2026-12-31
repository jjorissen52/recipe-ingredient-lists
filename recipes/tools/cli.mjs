// The recipe server's way into the site's own checks and math, so there is only
// one version of either. Reads JSON on stdin, prints JSON.
import { validateRecipe } from './validate.mjs';
import { toSite } from './build-site-data.mjs';
import { formatDuration, getMethodTime } from '../../frontend/src/lib/format.js';
import { listQuery, resolveEntry, restoreEntry } from '../../frontend/src/lib/plan-store.js';
import { buildRecipeIndex, buildShoppingSummary, buildTerms, cookIn, getCookware, getRecipePreparations, getRecipeVariants, resolveIngredients, scaleSteps, searchRecipesByHave, shoppingText } from '../../frontend/src/lib/recipe-math.js';

const pickOne = (list, id, what) => {
	const found = id ? list.find((x) => x.id === id) : list[0];
	if (!found) throw new Error(`no ${what} "${id}"; it has ${list.map((x) => x.id).join(', ')}`);
	return found;
};

/** Works the recipe out in every version, way and size, as the site will, so nothing that breaks a page gets saved. */
function tryEverything(recipe) {
	const problems = [];
	const [entry] = buildRecipeIndex([recipe]);
	for (const how of getRecipePreparations(recipe))
		for (const kind of getRecipeVariants(recipe))
			for (const pot of [undefined, ...getCookware(how).map((c) => c.pot)])
				for (const scale of [1, 0.5, 3])
					try {
						const lines = resolveIngredients(recipe, { prepId: how.id, variantId: kind.id, pot, scale });
						scaleSteps(cookIn(how, pot).steps, scale);
						buildShoppingSummary([{ ...entry, lines, terms: buildTerms(lines) }]);
					} catch (error) {
						const said = `${how.label}, ${kind.label}${pot ? `, ${pot}` : ''}: the site can't work this version out (${error.message})`;
						if (!problems.includes(said)) problems.push(said);
					}
	return problems;
}

const commands = {
	validate({ recipe }) {
		let problems;
		try { problems = validateRecipe(recipe); if (!problems.length) problems = tryEverything(toSite(recipe)); }
		catch (error) { problems = [...(problems ?? []), `the recipe's shape is wrong: ${error.message}`]; }
		// Older recipes are worked out from their ingredients. Anything saved now has to say.
		if (recipe?.ingredients && !recipe.diet && !recipe.variants?.some((v) => v.id === 'vegan'))
			problems.push('say what it is as written: "diet": "vegan", "vegetarian" (dairy, egg or honey, no meat) or "omnivore"');
		return { problems };
	},

	/** A recipe the way a cook would read it. */
	read({ recipe: raw, method = '', version = '', servings = 0 }) {
		const recipe = toSite(raw);
		const how = pickOne(getRecipePreparations(recipe), method, 'method');
		const kind = pickOne(getRecipeVariants(recipe), version, 'version');
		const scale = servings ? servings / recipe.servings : 1;
		const lines = resolveIngredients(recipe, { prepId: how.id, variantId: kind.id, scale });
		const times = [...(how.id === recipe.preparations[0].id ? [['prep', formatDuration(recipe.prepTime)], ['cook', formatDuration(recipe.cookTime)]] : []), ['total', getMethodTime(recipe, how)]].filter(([, t]) => t).map(([k, t]) => `${k} ${t}`);
		const steps = scaleSteps(cookIn(how, getCookware(how)[0]?.pot).steps, scale).flatMap((s) => s.steps);
		return {
			id: `${recipe.listName}/${recipe.slug}`, title: recipe.title, category: recipe.group, description: recipe.description, source: recipe.url,
			serves: servings || recipe.servings, times: times.join(', '), method: how.id, version: kind.id,
			methods: getRecipePreparations(recipe).map((p) => `${p.id}: ${p.label}${getMethodTime(recipe, p) ? ` (${getMethodTime(recipe, p)})` : ''}`), versions: getRecipeVariants(recipe).map((v) => `${v.id}: ${v.label}`),
			equipment: how.equipment.map((e) => e.label + (e.required === false ? ' (optional)' : '')),
			ingredients: lines.map((l) => `${l.section ? `[${l.section}] ` : ''}${l.display ?? l.text}`),
			steps: steps.map((s, i) => `${i + 1}. ${s.text ?? s}${(s.warnings ?? []).map((w) => ` [Caution: ${w.text}]`).join('')}`)
		};
	},

	have({ recipes, have }) {
		const { items, unmatched, results } = searchRecipesByHave(buildRecipeIndex(recipes.map(toSite)), have);
		return {
			understood: items.map((x) => x.label), not_recognized: unmatched,
			recipes: results.slice(0, 15).map((r) => ({ id: r.recipe.id, title: r.recipe.title, uses: r.matched.map((m) => `${m.label}: ${m.text}`) }))
		};
	},

	shop({ recipes, entries, site }) {
		const index = buildRecipeIndex(recipes.map(toSite));
		const saved = entries.map(({ id, servings, method, version }) => {
			const recipe = index.find((r) => r.id === id);
			if (!recipe) throw new Error(`no recipe "${id}"`);
			if (method) pickOne(recipe.preparations, method, 'method');
			if (version) pickOne(recipe.variants, version, 'version');
			return { id, choices: {}, servings: servings || recipe.servings, prepId: method || recipe.preparations[0].id, variantId: version || recipe.variants[0].id };
		});
		const chosen = saved.map((s) => resolveEntry(index, restoreEntry(index, s)));
		return { list: shoppingText(buildShoppingSummary(chosen)), link: `${site}/shop?${listQuery(saved)}` };
	}
};

let text = '';
for await (const chunk of process.stdin) text += chunk;
try {
	const { command, ...input } = JSON.parse(text);
	console.log(JSON.stringify(commands[command](input)));
} catch (error) {
	console.log(JSON.stringify({ error: error.message }));
}
