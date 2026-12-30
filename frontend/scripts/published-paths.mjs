// Runs after `vite build`. Printed recipe books carry QR codes to these
// addresses, so the build fails if any of them would stop working.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const buildDir = path.join(root, 'build');
const { pages, redirects } = JSON.parse(
	fs.readFileSync(path.join(root, 'published-paths.json'), 'utf8')
);

// GitHub Pages serves /list/slug from list/slug.html.
const fileFor = (page) => path.join(buildDir, `${page}.html`);
const problems = [];

function checkRecipePage(page) {
	if (!fs.existsSync(fileFor(page))) return `${page}: page is missing`;
	const html = fs.readFileSync(fileFor(page), 'utf8');
	if (!/<h1[^>]*>\s*[^<\s]/.test(html)) return `${page}: page has no recipe title`;
	return null;
}

for (const page of pages) {
	// A moved recipe is fine as long as its old address redirects.
	if (redirects[page]) continue;
	const problem = checkRecipePage(page);
	if (problem) problems.push(problem);
}

for (const [from, to] of Object.entries(redirects)) {
	const problem = checkRecipePage(to);
	if (problem) {
		problems.push(`${from}: redirect target is broken (${problem})`);
		continue;
	}
	if (fs.existsSync(fileFor(from)) && !fs.readFileSync(fileFor(from), 'utf8').includes('http-equiv="refresh"')) {
		problems.push(`${from}: is both a real page and a redirect`);
		continue;
	}
	const target = path.posix.relative(path.posix.dirname(from), to);
	fs.mkdirSync(path.dirname(fileFor(from)), { recursive: true });
	fs.writeFileSync(
		fileFor(from),
		`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="0; url=${target}">
<title>Recipe moved</title>
</head>
<body><p><a href="${target}">Open the recipe</a></p></body>
</html>
`
	);
}

if (problems.length > 0) {
	console.error(`\nPrinted QR codes would break:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
	console.error('\nRestore the page, or add its old address to redirects in published-paths.json.');
	process.exit(1);
}
console.log(`Printed addresses OK: ${pages.length} pages, ${Object.keys(redirects).length} redirects`);
