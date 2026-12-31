// Turns recipes/<list>/<slug>.json into the recipes.json the website reads.
// Runs before every site build, so the recipe files are the only place to edit.
import fs from 'node:fs';
import path from 'node:path';
import { validateRecipe } from './validate.mjs';

const root = path.join(import.meta.dirname, '..');
const out = process.argv[2] ?? path.join(root, '../frontend/static/recipes.json');
const order = JSON.parse(fs.readFileSync(path.join(root, 'order.json'), 'utf8'));

const chips = (method) => method.equipment
	.filter((e) => e.kind !== 'bowl')
	.map(({ label, required, specialty, standIns }) => ({ label, required, specialty, ...(standIns ? { standIns: standIns.map((pot) => named(pot, method)) } : {}) }));

/* The site knows equipment by its label, not its id. */
const named = ({ alsoReplaces, ...pot }, method) => (alsoReplaces
	? { ...pot, alsoReplaces: alsoReplaces.map((id) => method.equipment.find((e) => e.id === id).label) }
	: pot);

function sections(steps) {
	const groups = [];
	for (const { section, text, scales, warnings } of steps) {
		if (!groups.length || groups.at(-1).title !== section) groups.push({ title: section, steps: [] });
		groups.at(-1).steps.push(scales || warnings ? { text, ...(scales ? { scales } : {}), ...(warnings ? { warnings } : {}) } : text);
	}
	return groups;
}

/* What goes in together, step by step, for working out shared bowls. */
function moments(r, m) {
	const separate = new Set(r.ingredients.filter((x) => x.keepSeparate).map((x) => x.id));
	const vessels = new Map(m.equipment.map((e) => [e.id, e]));
	return m.steps.flatMap((s, i) => s.adds.map((a) => ({
		step: i + 1, into: vessels.get(a.into).label, kind: vessels.get(a.into).kind, ...pick(a, ['tip', 'straight']),
		...keepApart(a, separate),
		add: a.add.flatMap((t) => t.ingredient && t.as ? [{ ...t, as: undefined }, { as: t.as, said: t.said }] : [t])
			.filter((t) => t.ingredient || t.said).map((t) => ({ ...(t.ingredient || t.as ? { id: t.ingredient ?? t.as } : {}), ...(t.portion ? { portion: t.portion } : {}), ...(t.said ? { said: t.said } : {}) }))
	}))).filter((a) => a.add.length || a.tip);
}

function keepApart(a, separate) {
	const ids = [...new Set([...(a.apart ?? []), ...a.add.map((t) => t.ingredient ?? t.as).filter((id) => separate.has(id))])];
	return ids.length ? { apart: ids } : {};
}

const pick = (x, keys) => Object.fromEntries(keys.filter((k) => x[k] !== undefined).map((k) => [k, x[k]]));

export function toSite(r) {
	const uses = (m) => new Set(m.steps.flatMap((s) => s.adds.flatMap((a) => a.add.map((t) => t.ingredient))));
	return {
		listName: r.list, slug: r.slug, group: r.group, url: r.source?.url, title: r.title, description: r.description,
		prepTime: r.times?.prep, cookTime: r.times?.cook, totalTime: r.times?.total, servings: r.servings,
		ingredients: r.ingredients.map((x) => pick(x, ['id', 'section', 'text', 'choices', 'use', 'madeFrom', 'optional', 'choiceNotes', 'choiceDrops', 'alsoScale', 'fromSteps'])),
		instructions: sections(r.methods[0].steps),
		...pick(r, ['diet', 'glutenFree', 'bigBatch', 'smallBatch']),
		variants: (r.variants ?? []).map((v) => ({
			id: v.id, label: v.label, note: v.note,
			swaps: Object.fromEntries(v.swaps.map((s) => [s.ingredient, pick(s, ['text', 'items', 'choices', 'vegan'])]))
		})),
		preparations: r.methods.map((m, i) => {
			// Things only mentioned in the steps belong to the methods whose steps mention them.
			const used = uses(m);
			const absent = r.ingredients.filter((x) => x.fromSteps && !used.has(x.id)).map((x) => [x.id, { omit: true }]);
			return {
				id: m.id, label: m.label, equipment: chips(m), ...(m.note ? { note: m.note } : {}), ...(m.minutes ? { minutes: m.minutes } : {}),
				overrides: { ...Object.fromEntries(absent), ...m.overrides },
				moments: moments(r, m),
				...(i ? { steps: sections(m.steps) } : {})
			};
		})
	};
}

function build() {
	const recipes = fs.readdirSync(root, { withFileTypes: true })
		.filter((d) => d.isDirectory() && d.name !== 'tools')
		.flatMap((d) => fs.readdirSync(path.join(root, d.name)).filter((f) => f.endsWith('.json')).map((f) => {
			const r = JSON.parse(fs.readFileSync(path.join(root, d.name, f), 'utf8'));
			const problems = validateRecipe(r);
			if (`${r.list}/${r.slug}.json` !== `${d.name}/${f}`) problems.push('file name does not match list and slug');
			return { r, problems };
		}));

	const bad = recipes.filter((x) => x.problems.length);
	for (const { r, problems } of bad) console.error(`${r.slug}\n  ${problems.join('\n  ')}`);
	if (bad.length) { console.error(`${bad.length} of ${recipes.length} recipes have problems`); process.exit(1); }

	const rank = (r) => { const i = order.indexOf(`${r.list}/${r.slug}`); return i < 0 ? order.length : i; };
	const sorted = recipes.map((x) => x.r).sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title));
	// Only the recipe server writes this file. GitHub Pages never has suggestions.
	const waiting = path.join(root, 'suggestions.json');
	const suggestions = fs.existsSync(waiting) ? JSON.parse(fs.readFileSync(waiting, 'utf8')) : [];
	fs.writeFileSync(out, JSON.stringify([
		...sorted.map(toSite),
		...suggestions.map(({ recipe, about }) => ({ ...toSite(recipe), suggested: about }))
	]));
	console.log(`Recipe data OK: ${sorted.length} recipes${suggestions.length ? `, ${suggestions.length} suggested` : ''}`);
}

if (process.argv[1] === import.meta.filename) build();
