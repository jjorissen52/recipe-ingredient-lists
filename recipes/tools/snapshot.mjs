// A snapshot is everything the recipe server knows that the site and the book
// are built from: recipes, their order, the book's page choices, the printed
// addresses, and photos added through the server.
//   node snapshot.mjs export                  prints this checkout as a snapshot
//   node snapshot.mjs apply <folder> [root]   makes a checkout match <folder>/snapshot.json
import fs from 'node:fs';
import path from 'node:path';

const here = path.join(import.meta.dirname, '../..');
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const write = (file, value) => fs.writeFileSync(file, `${JSON.stringify(value, null, '\t')}\n`);
const ID = /^[a-z0-9-]+\/[a-z0-9-]+$/;
const SHA = /^[0-9a-f]{64}$/;
const PHOTOS = 'frontend/src/lib/assets/recipe-images';

function recipeFiles(root) {
	const dir = path.join(root, 'recipes');
	return fs.readdirSync(dir, { withFileTypes: true })
		.filter((d) => d.isDirectory() && d.name !== 'tools')
		.flatMap((d) => fs.readdirSync(path.join(dir, d.name)).filter((f) => f.endsWith('.json')).map((f) => `${d.name}/${f.slice(0, -5)}`));
}

export function exportSnapshot(root = here) {
	const recipes = Object.fromEntries(recipeFiles(root).sort().map((id) => [id, read(path.join(root, `recipes/${id}.json`))]));
	return {
		schema: 1,
		recipes,
		order: read(path.join(root, 'recipes/order.json')),
		book: read(path.join(root, 'book/books/full.json')),
		paths: read(path.join(root, 'frontend/published-paths.json')),
		photos: {}
	};
}

/** Nothing in a snapshot may write outside the recipe folders. */
export function checkSnapshot(s) {
	if (s.schema !== 1) throw new Error('unknown snapshot schema');
	for (const [id, recipe] of Object.entries(s.recipes)) {
		if (!ID.test(id) || id.startsWith('tools/')) throw new Error(`bad recipe address "${id}"`);
		if (`${recipe.list}/${recipe.slug}` !== id) throw new Error(`${id}: address does not match its list and slug`);
	}
	for (const [id, photo] of Object.entries(s.photos)) if (!ID.test(id) || !SHA.test(photo.sha)) throw new Error(`bad photo "${id}"`);
	if (!Object.keys(s.recipes).length) throw new Error('a snapshot needs at least one recipe');
	return s;
}

/** Puts a photo in place for a recipe and records its size. */
export function placePhoto(root, id, file, { width, height }) {
	const [listName, slug] = id.split('/');
	fs.mkdirSync(path.join(root, PHOTOS, listName), { recursive: true });
	fs.copyFileSync(file, path.join(root, PHOTOS, `${id}.webp`));
	const sizes = path.join(root, PHOTOS, 'dimensions.json');
	write(sizes, [...read(sizes).filter((d) => d.listName !== listName || d.slug !== slug), { listName, slug, file: `${id}.webp`, width, height }]);
}

export function applySnapshot(folder, root = here) {
	const s = checkSnapshot(read(path.join(folder, 'snapshot.json')));
	for (const id of recipeFiles(root)) if (!s.recipes[id]) fs.rmSync(path.join(root, `recipes/${id}.json`));
	for (const [id, recipe] of Object.entries(s.recipes)) {
		fs.mkdirSync(path.join(root, 'recipes', id.split('/')[0]), { recursive: true });
		write(path.join(root, `recipes/${id}.json`), recipe);
	}
	write(path.join(root, 'recipes/order.json'), s.order);
	write(path.join(root, 'book/books/full.json'), s.book);
	write(path.join(root, 'frontend/published-paths.json'), s.paths);
	for (const [id, photo] of Object.entries(s.photos)) placePhoto(root, id, path.join(folder, 'photos', `${photo.sha}.webp`), photo);
	return s;
}

if (process.argv[1] === import.meta.filename) {
	const [command, folder, root] = process.argv.slice(2);
	if (command === 'export') console.log(JSON.stringify(exportSnapshot()));
	else if (command === 'apply' && folder) console.log(`${Object.keys(applySnapshot(folder, root).recipes).length} recipes in place`);
	else { console.error('Usage: snapshot.mjs export | apply <folder> [root]'); process.exit(1); }
}
