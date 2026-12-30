import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outIndex = process.argv.indexOf('--out');
const outFile =
	outIndex > -1
		? path.resolve(process.argv[outIndex + 1])
		: path.resolve(root, '..', 'index.html');
const buildDir = path.join(root, '.svelte-kit', 'preview-dist');

await build({
	root,
	configFile: false,
	publicDir: false,
	logLevel: 'warn',
	plugins: [svelte({ configFile: false })],
	resolve: {
		alias: [
			{ find: /^\$app\/paths$/, replacement: path.join(root, 'src/preview/paths.js') },
			{ find: /^\$lib/, replacement: path.join(root, 'src/lib') }
		]
	},
	build: {
		outDir: buildDir,
		emptyOutDir: true,
		target: 'es2020',
		assetsInlineLimit: 100_000_000,
		cssCodeSplit: false,
		modulePreload: { polyfill: false },
		rollupOptions: {
			input: path.join(root, 'preview.html'),
			output: {
				inlineDynamicImports: true,
				entryFileNames: 'app.js',
				assetFileNames: 'app.[ext]',
				chunkFileNames: 'chunk-[name].js'
			}
		}
	}
});

function readAsset(url) {
	return fs.readFileSync(path.join(buildDir, url.replace(/^\//, '')), 'utf8');
}

let html = fs.readFileSync(path.join(buildDir, 'preview.html'), 'utf8');
html = html.replace(/<link\b[^>]*rel="modulepreload"[^>]*>\s*/g, '');
html = html.replace(/<link\b[^>]*rel="stylesheet"[^>]*>/g, (tag) => {
	const href = /\bhref="([^"]+)"/.exec(tag)?.[1];
	if (!href) return '';
	return `<style>${readAsset(href)}</style>`;
});
html = html.replace(/<script\b[^>]*\bsrc="([^"]+)"[^>]*><\/script>/g, (tag, src) => {
	const js = readAsset(src).replace(/<\/script/gi, '<\\/script');
	return `<script type="module">${js}</script>`;
});

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, html);
console.log(`Wrote ${outFile} (${(Buffer.byteLength(html) / 1024).toFixed(0)} KB)`);
