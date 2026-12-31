// Runs in the GitHub Pages job. Gets the recipes to publish, checks them, and
// puts them in place before the site is built.
//   SNAPSHOT=<sha256>  the recipes just approved on the recipe server
//   (not set)          the recipes the public site already has, so a change to
//                      the code never undoes a change to the recipes
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { applySnapshot, checkSnapshot } from './snapshot.mjs';

const SERVER = 'https://recipes.mtb-crew.com/published';
const LIVE = 'https://jjorissen52.github.io/recipe-ingredient-lists/snapshot';
const sha = process.env.SNAPSHOT || '';
if (sha && !/^[0-9a-f]{64}$/.test(sha)) throw new Error('SNAPSHOT is not a sha256');

const folder = path.join(import.meta.dirname, '../../frontend/static/snapshot');
fs.rmSync(folder, { recursive: true, force: true });

async function get(url) {
	for (let attempt = 1; ; attempt++) {
		const response = await fetch(url).catch((error) => ({ ok: false, status: 0, error }));
		if (response.ok) return Buffer.from(await response.arrayBuffer());
		if (response.status === 404) return null;
		if (attempt === 4) throw new Error(`${url}: ${response.error?.message ?? response.status}`);
		await new Promise((done) => setTimeout(done, attempt * 3000));
	}
}
const matches = (bytes, want) => crypto.createHash('sha256').update(bytes).digest('hex') === want;

const from = sha ? SERVER : LIVE;
const bytes = await get(sha ? `${from}/${sha}.json` : `${from}/snapshot.json`);
if (!bytes && sha) throw new Error('The recipe server does not have that snapshot');
if (!bytes) {
	console.log('Nothing published from the recipe server yet, so using the recipes in this repository');
	process.exit();
}
if (sha && !matches(bytes, sha)) throw new Error('The snapshot is not the one that was approved');
const snapshot = checkSnapshot(JSON.parse(bytes));

// Everything lands in static/, so the public site carries a full copy of its own recipes.
fs.mkdirSync(path.join(folder, 'photos'), { recursive: true });
fs.writeFileSync(path.join(folder, 'snapshot.json'), bytes);
for (const { sha: photo } of Object.values(snapshot.photos)) {
	const image = await get(`${from}/photos/${photo}.webp`);
	if (!image || !matches(image, photo)) throw new Error(`Photo ${photo} is missing or changed`);
	fs.writeFileSync(path.join(folder, 'photos', `${photo}.webp`), image);
}
applySnapshot(folder);
console.log(`${Object.keys(snapshot.recipes).length} recipes from ${sha ? 'the recipe server' : 'the public site'}`);
