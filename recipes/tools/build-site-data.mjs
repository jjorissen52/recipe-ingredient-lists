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
	.map(({ label, required, specialty }) => ({ label, required, specialty }));

function sections(steps) {
	const groups = [];
	for (const { section, text } of steps) {
		if (!groups.length || groups.at(-1).title !== section) groups.push({ title: section, steps: [] });
		groups.at(-1).steps.push(text);
	}
	return groups;
}

function toSite(full) {
	// Things only mentioned in the steps (a splash of water) stay out of the site's ingredient list for now.
	const r = { ...full, ingredients: full.ingredients.filter((x) => !x.fromSteps) };
	const lines = r.ingredients.map((x) => x.text);
	const site = {
		listName: r.list, slug: r.slug, ingredients: lines, hasPdf: true, group: r.group, url: r.source?.url, title: r.title,
		description: r.description, prepTime: r.times?.prep, cookTime: r.times?.cook, totalTime: r.times?.total,
		servings: String(r.servings), instructions: sections(r.methods[0].steps)
	};
	if (r.variants?.length) site.variants = r.variants.map((v) => ({
		id: v.id, label: v.label, note: v.note,
		ingredients: r.ingredients.map((x) => v.swaps.find((s) => s.ingredient === x.id)?.text ?? x.text)
	}));
	if (r.methods.length > 1) site.preparations = r.methods.map((m, i) => {
		const overrides = Object.entries(m.overrides ?? {}).map(([id, o]) =>
			[r.ingredients.findIndex((x) => x.id === id), o.omit ? null : o.text]);
		return {
			id: m.id, label: m.label, equipment: chips(m), ...(m.note ? { note: m.note } : {}),
			...(overrides.length ? { ingredientOverrides: Object.fromEntries(overrides) } : {}),
			...(i ? { steps: sections(m.steps) } : {})
		};
	});
	site.equipment = chips(r.methods[0]);
	return site;
}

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
fs.writeFileSync(out, JSON.stringify(sorted.map(toSite)));
console.log(`Recipe data OK: ${sorted.length} recipes`);
