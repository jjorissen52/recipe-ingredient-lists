import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { applySnapshot, checkSnapshot, exportSnapshot } from './snapshot.mjs';

const root = path.join(import.meta.dirname, '../..');
const copy = () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snapshot-'));
	for (const part of ['recipes', 'book/books', 'frontend/published-paths.json', 'frontend/src/lib/assets/recipe-images'])
		fs.cpSync(path.join(root, part), path.join(dir, part), { recursive: true });
	return dir;
};

test('applying a snapshot makes a checkout match it', () => {
	const dir = copy();
	const s = exportSnapshot(dir);
	const [first, second] = Object.keys(s.recipes);
	delete s.recipes[first];
	s.recipes[second].title = 'New name';
	fs.mkdirSync(path.join(dir, 'in'));
	fs.writeFileSync(path.join(dir, 'in/snapshot.json'), JSON.stringify(s));
	applySnapshot(path.join(dir, 'in'), dir);
	assert.deepEqual(exportSnapshot(dir), s);
	fs.rmSync(dir, { recursive: true });
});

test('a snapshot cannot write outside the recipe folders', () => {
	const s = exportSnapshot(root);
	const recipe = Object.values(s.recipes)[0];
	for (const id of ['../x/y', 'tools/validate', 'a/b/c', 'one-pot-recipes/other'])
		assert.throws(() => checkSnapshot({ ...s, recipes: { [id]: recipe } }), undefined, id);
	assert.throws(() => checkSnapshot({ ...s, photos: { 'one-pot-recipes/x': { sha: '../../x' } } }));
	assert.throws(() => checkSnapshot({ ...s, recipes: {} }));
});
