// Turns a book file (books/<name>.json) into a printable PDF.
//   node build.mjs sample                              -> out/sample.pdf
//   node build.mjs full --web <site address> <folder>  -> a page to look through on
//     screen, whose codes open that site. For checking, never for printing.
// US Letter, double-sided, for a ring notebook. Every version opens on two
// facing pages: what to get out on the left, what to do on the right.
import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import { toSite } from '../recipes/tools/build-site-data.mjs';
import { getCookware, getLooseTips, getMethodGroups, getRecipePreparations, getRecipeVariants, getSharedBowls, getUses, markSteps, resolveIngredients } from '../frontend/src/lib/recipe-math.js';
import { formatDuration, getMethodTime } from '../frontend/src/lib/format.js';
import { buildIngredientIndex } from './ingredient-index.mjs';
import { checkNote } from './note-check.mjs';

const here = import.meta.dirname;
const root = path.join(here, '..');
const SMALLEST = 9.5; // points; anything smaller is hard to read from the counter

const [name = 'sample', flag, webSite, webDir] = process.argv.slice(2);
const web = flag === '--web';
if (flag && !(web && webSite && webDir)) throw new Error('Usage: node build.mjs <book> [--web <site address> <folder>]');
// Printed codes always go to GitHub Pages, so they keep working without a server at home.
const SITE = web ? webSite : 'https://jjorissen52.github.io/recipe-ingredient-lists';
if (web) fs.mkdirSync(webDir, { recursive: true });
const book = JSON.parse(fs.readFileSync(path.join(here, `books/${name}.json`), 'utf8'));
const esc = (text) => String(text ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/* The PDF carries its pictures and fonts; the web page has them alongside. */
function dataUri(file, type) {
	if (!web) return `data:${type};base64,${fs.readFileSync(file).toString('base64')}`;
	fs.copyFileSync(file, path.join(webDir, path.basename(file)));
	return `/book/${path.basename(file)}`;
}
const asset = (file) => path.join(root, 'frontend/src/lib/assets', file);

const SIGN = '<svg class="sign" viewBox="0 0 24 22"><path d="M12 1.5 23 20.5H1Z" fill="#c4281a" stroke="#c4281a" stroke-width="2" stroke-linejoin="round"/><path d="M12 8v6M12 17.2v.1" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg>';
const chip = (use) => (use?.letter ? `<b class="chip tone-${use.tone}">${use.letter}</b>` : '');
const mark = (use, text) => (use?.letter ? `<span class="mark tone-${use.tone}">${esc(text)}</span>` : esc(text));

export function addressFor(recipe, method) {
	const isMain = method.id === getRecipePreparations(recipe)[0].id;
	return `${SITE}/${recipe.listName}/${recipe.slug}${isMain ? '' : `?method=${encodeURIComponent(method.id)}`}`;
}

function ingredientRow(line, method, bowls) {
	const uses = getUses(line, method, bowls);
	const divided = uses.length > 1 && uses.some((use) => use.letter || use.text);
	const only = divided ? null : uses.find((use) => use.letter);
	const steps = [...new Set(uses.map((use) => use.step))].map((n) => `<b class="step">${n}</b>`).join('');
	const parts = divided
		? uses.map((use) => `<div class="row part"><i><b class="step">${use.step}</b></i>${chip(use) || '<b></b>'}<span>${mark(use, use.text || 'some')}</span></div>`).join('')
		: '';
	return `<li><div class="row"><i>${divided ? '' : steps}</i>${chip(only) || '<b></b>'}<span>${mark(only, line.display)}</span></div>${parts}</li>`;
}

function ingredientList(lines, method, bowls) {
	const groups = [];
	for (const line of lines) {
		const title = line.fromSteps ? 'Also used in the steps' : line.section;
		if (groups.at(-1)?.title !== title) groups.push({ title, lines: [] });
		groups.at(-1).lines.push(line);
	}
	return groups.map((g) => `<section>${g.title ? `<h3>${esc(g.title)}</h3>` : ''}<ul>${g.lines.map((l) => ingredientRow(l, method, bowls)).join('')}</ul></section>`).join('');
}

/* Only what the colored list can't say by itself. */
function bowlNotes(method, bowls) {
	const rows = bowls.filter((b) => b.direct || b.tip).map((b) =>
		`<p>${chip(b)}<span>${b.direct ? `Step ${b.step}: measure straight into the ${esc(b.into.toLowerCase())}.` : `Step ${b.step}:`} ${esc(b.tip)}</span></p>`);
	const loose = getLooseTips(method, bowls).map((t) => `<p><b class="bang">!</b><span>Step ${t.step}: ${esc(t.tip)}</span></p>`);
	return rows.concat(loose).join('');
}

function swapNotes(recipe, method) {
	const out = [];
	for (const way of getCookware(method).slice(1))
		out.push(`<p><strong>${esc(way.pot)} instead of the ${esc(way.instead.toLowerCase())}:</strong> ${esc(way.note)}</p>`);
	for (const variant of getRecipeVariants(recipe).slice(1)) {
		if (variant.combined) continue;
		if (variant.id === 'vegan') {
			const names = Object.values(variant.swaps).flatMap((s) => {
				const standIns = s.choices.map((items) => items.map((x) => x.item).filter((item) => /^(non-dairy|vegan) /.test(item)));
				return standIns.find((list) => list.length) || [];
			});
			out.push(`<p><strong>Vegan:</strong> use ${esc([...new Set(names)].join(', '))}.</p>`);
			continue;
		}
		const swaps = Object.values(variant.swaps).map((s) => s.text).filter(Boolean);
		if (swaps.length) out.push(`<p><strong>${esc(variant.label)}:</strong> use ${esc(swaps.join('; '))}.</p>`);
	}
	return out.join('');
}

const warningsAt = (method, i) => method.steps.flatMap((s) => s.steps)[i].warnings ?? [];
const stepTexts = (method) => method.steps.flatMap((s) => s.steps).map((s) => s.text ?? s);

const noteChecks = []; // what the hand-written notes leave out
/* A way to cook it that's close enough to be a note: only the steps that change.
   `short` holds hand-shortened wording for a step, to save room. `instead` holds
   the whole note by step of the printed page, for when the steps don't line up. */
function methodNotes(recipe, main, notes) {
	const boxes = notes.map(({ method: id, short = {}, instead, unchanged }) => {
		const other = getRecipePreparations(recipe).find((p) => p.id === id);
		if (!other) throw new Error(`${recipe.slug} has no version called "${id}"`);
		const [a, b] = [stepTexts(main), stepTexts(other)];
		const row = (n, text, warnings) => `<p><b class="step">${n}</b> ${esc(text)}${warnings.map((w) => ` ${SIGN} <strong>${esc(w.text)}</strong>`).join('')}</p>`;
		let changed;
		if (instead) {
			const steps = Object.keys(instead).map(Number).sort((x, y) => x - y);
			if (!steps.length || steps.some((n) => !a[n - 1])) throw new Error(`${recipe.slug}: "instead" for "${id}" has to use step numbers from 1 to ${a.length}`);
			const found = checkNote(a, b, instead, unchanged);
			if (found.missing.length || found.compare.length) noteChecks.push({ recipe: recipe.slug, method: id, ...found });
			// Its own warnings go with the last change, except the ones the page already has.
			const known = new Set(a.flatMap((_, i) => warningsAt(main, i)).map((w) => w.text));
			const extra = b.flatMap((_, i) => warningsAt(other, i)).filter((w) => !known.has(w.text));
			changed = steps.map((n, i) => row(n, instead[n], i === steps.length - 1 ? extra : [])).join('');
		} else {
			if (a.length !== b.length) throw new Error(`${recipe.slug}: "${id}" has a different number of steps, so write its note with "instead", or give it its own pages`);
			changed = b.map((text, i) => (text === a[i] ? '' : row(i + 1, short[i + 1] ?? text, warningsAt(other, i)))).join('');
		}
		const way = getMethodGroups(getRecipePreparations(recipe)).flatMap((g) => g.ways).find((x) => x.id === id).label;
		const time = other.minutes ? getMethodTime(recipe, other) : '';
		return `<section class="instead"><h3>${esc(way)} instead${time ? ` · ${esc(time)}` : ''}</h3>${changed}</section>`;
	});
	return `<div class="others">${boxes.join('')}</div>`;
}

function stepList(method, bowls, lines) {
	return markSteps(method, bowls, lines, 1).map((section) => `
		${section.title ? `<h3>${esc(section.title)}</h3>` : ''}
		<ol start="${section.first}">${section.steps.map((parts, i) => `<li><b class="step n">${section.first + i}</b><p>${parts.map((p) =>
			p.warning ? `<span class="alert">${SIGN}<sup>${p.warning.n}</sup></span>` : p.letter ? `<span class="mark tone-${p.tone}">${esc(p.text)}<sup>${p.letter}</sup></span>` : p.named ? `<span class="mark alone">${esc(p.text)}</span>` : esc(p.text)).join('')}</p></li>`).join('')}</ol>`).join('');
}

/* A band across both pages when a recipe has more than one set of pages. */
function versionBand(methods, ids, current, page) {
	if (ids.length < 2) return '';
	const at = ids.indexOf(current);
	// "Classic · Instant Pot" only needs the pot when the printed versions use different ones.
	const names = getMethodGroups(methods).flatMap(({ name, ways }) => ways.map((way) => ({ id: way.id, name, way: way.label }))).filter((x) => ids.includes(x.id));
	const samePot = names[0].name && new Set(names.map((x) => x.way)).size === 1;
	const label = (id) => (samePot ? names.find((x) => x.id === id).name : methods.find((m) => m.id === id).label);
	const others = ids.map((id, i) => (i === at ? '' : `<span>${i < at ? '← ' : ''}${esc(label(id))}, page ${page + (i - at) * 2}${i > at ? ' →' : ''}</span>`)).join('');
	return `<div class="band band-${at % 3}"><b>Version ${at + 1} of ${ids.length}</b><strong>${esc(label(current))}</strong><em>${others}</em></div>`;
}

/* What the site has that these pages don't, so a page never looks like the only way to make it. */
function moreOnline(methods, printed) {
	const groups = getMethodGroups(methods);
	const has = (way) => printed.includes(way.id);
	const list = (names) => new Intl.ListFormat('en', { type: 'conjunction' }).format(names);
	const versions = groups.filter((g) => g.name && !g.ways.some(has)).map((g) => g.name);
	const shown = new Set(groups.flatMap((g) => g.ways.filter(has).map((way) => way.label)));
	const ways = groups.some((g) => g.name && g.ways.length === 1 && g.ways[0].label === g.name) ? []
		: [...new Set(groups.flatMap((g) => g.ways.map((way) => way.label)))].filter((label) => !shown.has(label));
	const rows = [versions.length && `<b>${versions.length} more ${versions.length === 1 ? 'version' : 'versions'}:</b> ${esc(versions.join('; '))}`, ways.length && `<b>Other ways to cook it:</b> ${esc(list(ways))}`].filter(Boolean);
	return rows.length ? `<div class="online">${rows.map((row) => `<p>${row}</p>`).join('')}<p>Scan the code on the next page and pick one.</p></div>` : '';
}

/* Footnotes at the bottom of the method page, so nobody has to go looking. */
function warningNotes(method, bowls, lines) {
	const all = markSteps(method, bowls, lines, 1).flatMap((s) => s.steps).flat().filter((p) => p.warning);
	if (!all.length) return '';
	return `<div class="warnings">${all.map(({ warning }) => `<p>${SIGN}<sup>${warning.n}</sup><span>${esc(warning.text)}</span></p>`).join('')}</div>`;
}

async function spread(entry, methodId, page) {
	const raw = JSON.parse(fs.readFileSync(path.join(root, `recipes/${entry.list ?? book.list}/${entry.slug}.json`), 'utf8'));
	// Asides a tight page can do without. Only the printed page loses them.
	for (const phrase of entry.leaveOut ?? []) {
		const steps = raw.methods.flatMap((m) => m.steps).filter((s) => s.text.includes(phrase));
		if (!steps.length) throw new Error(`${entry.slug}: nothing says "${phrase}"`);
		for (const s of steps) {
			s.text = s.text.replace(phrase, '').replace(/ {2,}/g, ' ').trim();
			for (const w of s.warnings ?? []) if (!s.text.includes(w.at)) throw new Error(`${entry.slug}: leaving that out would lose a safety warning`);
		}
	}
	const recipe = toSite(raw);
	const methods = getRecipePreparations(recipe);
	const method = methodId ? methods.find((m) => m.id === methodId) : methods[0];
	if (!method) throw new Error(`${entry.slug} has no version called "${methodId}"`);
	const lines = resolveIngredients(recipe, { prepId: method.id });
	const bowls = getSharedBowls(method, lines);
	const url = addressFor(recipe, method);
	const qr = await QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });
	const photo = asset(`recipe-images/${recipe.listName}/${recipe.slug}.webp`);
	// Long titles keep their explanation as a second, smaller line.
	const [, title, subtitle] = recipe.title.match(/^(.*?)(?:\s*\((.*)\))?$/s);
	// Prep and cook times are only known for the first method.
	const timed = method.id === methods[0].id ? [['Prep', formatDuration(recipe.prepTime)], ['Cook', formatDuration(recipe.cookTime)]] : [];
	const facts = [['Serves', recipe.servings], ...timed, ['Total', getMethodTime(recipe, method)]].filter(([, v]) => v);
	const notes = bowlNotes(method, bowls);
	const swaps = swapNotes(recipe, method);
	const version = methods.length > 1 ? method.label : '';
	// A note belongs with the printed version it's a way to cook.
	const groups = getMethodGroups(methods);
	const groupOf = (id) => groups.find((g) => g.ways.some((way) => way.id === id));
	const pages = [methods[0].id, ...(entry.also ?? [])];
	const notesHere = (entry.notes ?? []).filter((n) => (pages.find((id) => groupOf(id) === groupOf(n.method)) ?? pages[0]) === method.id);
	const online = moreOnline(methods, [methods[0].id, ...(entry.also ?? []), ...(entry.notes ?? []).map((n) => n.method)]);
	const band = versionBand(methods, [methods[0].id, ...(entry.also ?? [])], method.id, page);
	return {
		slug: recipe.slug, lines, title: recipe.title, group: recipe.group, version, url, isExtra: Boolean(methodId),
		html: `
<article class="page left" id="page-${page}" data-name="${esc(entry.slug)} ${esc(method.id)} left">
	${band}
	<header>
		<div>
			<p class="kicker">${esc(recipe.group)}${version && !band ? ` · ${esc(version)}` : ''}</p>
			<h1>${esc(title)}</h1>
			${subtitle ? `<p class="subtitle">${esc(subtitle)}</p>` : ''}
			<dl>${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
			<p class="gear"><strong>Get out:</strong> ${esc(method.equipment.map((e) => e.label + (e.required === false ? ' (optional)' : '')).join(', '))}</p>
			${online}
		</div>
		${fs.existsSync(photo) ? `<img src="${dataUri(photo, 'image/webp')}" alt="">` : ''}
	</header>
	<div class="fit">
		<h2>Ingredients <small><b class="step">1</b> the step it goes in &nbsp; <b class="chip tone-0">A</b> same letter, same bowl</small></h2>
		<div class="ingredients">${ingredientList(lines, method, bowls)}</div>
		${notes ? `<aside class="bowls"><h3>Bowls and tips</h3>${notes}</aside>` : ''}
		${swaps ? `<aside><h3>Swaps</h3>${swaps}</aside>` : ''}
	</div>
	<footer><span>${page}</span><span>${esc(title)}</span></footer>
</article>
<article class="page right" data-name="${esc(entry.slug)} ${esc(method.id)} right">
	${band}
	<div class="top"><h2>Method</h2><div class="scan"><p>Scan to add this ${version ? 'version' : 'recipe'} to your shopping list, or cook from your phone.${web ? `<br><b>Preview: opens ${esc(new URL(SITE).hostname)}</b>` : ''}</p><a href="${esc(url)}">${qr}</a></div></div>
	<div class="fit">
		${stepList(method, bowls, lines)}
		${notesHere.length ? methodNotes(recipe, method, notesHere) : ''}
		<div class="jot"><h3>Notes</h3></div>
	</div>
	${warningNotes(method, bowls, lines)}
	<footer><span>${recipe.url ? `From ${esc(new URL(recipe.url).hostname.replace('www.', ''))}` : ''}</span><span>${page + 1}</span></footer>
</article>`
	};
}

// Page 1 is a right-hand page, so recipes start on a left-hand one: page 2, or
// page 4 when the contents need two pages of their own.
const versions = book.recipes.reduce((n, entry) => n + 1 + (entry.also?.length ?? 0), 0);
const longList = versions > 10;
const spreads = [];
const firstPage = longList ? 4 : 2;
let page = firstPage;
for (const entry of book.recipes)
	for (const id of [undefined, ...(entry.also ?? [])]) {
		spreads.push(await spread(entry, id, page));
		page += 2;
	}

const rows = spreads.map((s, i) => ({ ...s, page: firstPage + i * 2 }));
const contentsRow = (s) => `<li${s.isExtra ? ' class="extra"' : ''}><a href="#page-${s.page}"><span>${s.isExtra ? '' : esc(s.title.replace(/\s*\(.*$/s, ''))}${s.version ? ` <em>${s.isExtra ? 'or ' : ''}${esc(s.version)}</em>` : ''}</span><b>${s.page}</b></a></li>`;
const shortTitle = (title) => title.replace(/\s*\(.*$/s, '');
const indexPage = firstPage + spreads.length * 2;
const pageLink = (n) => `<a href="#page-${n}">${n}</a>`;
const pageLinks = (list) => list.map(pageLink).join(', ');

/* One long list; fillIndex pours it into as many pages as it needs. */
async function ingredientIndex() {
	const entries = buildIngredientIndex(rows.map((s) => ({ slug: s.slug, title: shortTitle(s.title), page: s.page, lines: s.lines })));
	const url = `${SITE}/plan?have`;
	const qr = await QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });
	let letter = '';
	const items = entries.map((entry) => {
		const first = entry.name[0].toUpperCase();
		const head = first === letter ? '' : `<h3>${first}</h3>`;
		letter = first;
		const swaps = entry.swaps.length ? `<p class="swaps">${entry.uses.length ? 'or swap it in: ' : 'as a swap: '}${pageLinks(entry.swaps)}</p>` : '';
		const uses = entry.brief
			? (entry.uses.length ? `<p class="pages">${pageLinks(entry.uses.map((use) => use.page))}</p>` : '')
			: entry.uses.map((use) => `<p class="use"><span>${esc(use.title)}${use.amount ? ` <em>${esc(use.amount)}</em>` : ''}</span>${pageLink(use.page)}</p>`).join('');
		return `<div class="entry">${head}<h4>${esc(entry.name)}</h4>${uses}${swaps}</div>`;
	});
	return `
<article class="page ${indexPage % 2 ? 'right' : 'left'} index" id="index">
	<header>
		<div>
			<h2>Ingredient index</h2>
			<p>Got something to use up? Look it up here. The amount is what the recipe needs as written. Salt, water, oil, black pepper and sugar are left out.</p>
		</div>
		<div class="scan"><p>Scan to type in several things at once and see what uses the most of them.</p><a href="${esc(url)}">${qr}</a></div>
	</header>
	<div class="entries">${items.join('')}</div>
	<footer></footer>
</article>`;
}

/* Runs in the browser, before the pages are measured. */
function fillIndex(firstNumber) {
	const first = document.querySelector('#index');
	if (!first) return 0;
	const waiting = [...first.querySelectorAll('.entry')];
	const blank = first.cloneNode(true);
	blank.removeAttribute('id');
	blank.querySelector('header').remove();
	blank.querySelector('.entries').replaceChildren();
	first.querySelector('.entries').replaceChildren();
	let sheet = first;
	let number = firstNumber;
	const finish = () => {
		const names = [...sheet.querySelectorAll('h4')].map((h) => h.textContent);
		const [n, range] = [document.createElement('span'), document.createElement('span')];
		n.textContent = number;
		range.textContent = `${names[0]} to ${names.at(-1)}`;
		sheet.querySelector('footer').replaceChildren(...(number % 2 ? [range, n] : [n, range]));
	};
	while (waiting.length) {
		const box = sheet.querySelector('.entries');
		box.append(waiting[0]);
		if (box.scrollWidth > box.clientWidth + 1 && box.children.length > 1) {
			waiting[0].remove();
			finish();
			const next = blank.cloneNode(true);
			number += 1;
			next.className = `page ${number % 2 ? 'right' : 'left'} index`;
			sheet.after(next);
			sheet = next;
		} else waiting.shift();
	}
	finish();
	return number - firstNumber + 1;
}

function contentsPages() {
	const groups = [...new Set(rows.map((s) => s.group))].map((group) => ({ group, rows: rows.filter((s) => s.group === group) }));
	// Split between categories, as evenly as they allow.
	const size = (list) => list.reduce((n, g) => n + g.rows.length + 2, 0);
	let cut = 1;
	for (let i = 1; i < groups.length; i++) if (Math.abs(size(groups.slice(0, i)) - size(groups.slice(i))) < Math.abs(size(groups.slice(0, cut)) - size(groups.slice(cut)))) cut = i;
	return [groups.slice(0, cut), groups.slice(cut)].map((half, i) => `
<article class="page ${i ? 'right' : 'left'} listing"${i ? '' : ' id="contents"'}>
	<h2>${i ? '&nbsp;' : 'Contents'}</h2>
	${half.map((g) => `<h3>${esc(g.group)}</h3><ol class="contents">${g.rows.map(contentsRow).join('')}</ol>`).join('')}
	${i ? `<h3>At the back</h3><ol class="contents"><li><a href="#index"><span>Ingredient index</span><b>${indexPage}</b></a></li></ol>` : ''}
	<footer>${i ? '<span></span>' : ''}<span>${2 + i}</span></footer>
</article>`).join('');
}

const cover = `
<article class="page right cover">
	<p class="kicker">The Recipe Index</p>
	<h1>${esc(book.title)}</h1>
	${longList ? '' : `<ol class="contents">${rows.map(contentsRow).join('')}</ol>`}
	<section class="key">
		<h2>How to read a recipe</h2>
		<p><b class="step">3</b> The number beside an ingredient is the step it goes in.</p>
		<p><b class="chip tone-1">B</b> Ingredients with the same letter and color go in together, so they can share a bowl.</p>
		<p><span class="mark tone-1">garam masala<sup>B</sup></span> In the steps, the same color shows where that bowl goes.</p>
		<p><span class="mark alone">beans</span> Gray goes in on its own.</p>
		<p>${SIGN}<sup>1</sup> A safety warning. The note with the same number is at the bottom of that page.</p>
		<p>A colored band across the top means the recipe has more than one set of pages. It says which version you're on and where the others are.</p>
		<p>Recipes use regular dairy. To make one vegan, look for the <strong>Vegan</strong> line on its first page. Some parmesan is made with animal rennet, so check the label if that matters.</p>
		${longList ? `<p>Got something to use up? The ingredient index starts on page ${indexPage}.</p>` : ''}
	</section>
	<section class="key">
		<h2>Shopping for several recipes</h2>
		<ol class="how">
			<li><b class="step">1</b> <span>Point your phone's camera at the code on a recipe's page, and open the link.</span></li>
			<li><b class="step">2</b> <span>Tap <strong>Add to shopping list</strong>.</span></li>
			<li><b class="step">3</b> <span>Scan the next recipe and do the same. It goes on the same list, with matching ingredients added up.</span></li>
			<li><b class="step">4</b> <span>Tap <strong>See list</strong>, and tick things off at the store.</span></li>
		</ol>
	</section>
</article>${longList ? contentsPages() : ''}`;

/* Use the biggest type that fits each page, within reason. Runs in the browser. */
function fitPages(smallest) {
	return [...document.querySelectorAll('.page .fit')].map((box) => {
		const sheet = box.closest('.page');
		const jot = box.querySelector('.jot');
		jot?.remove();
		const fits = () => box.scrollHeight <= box.clientHeight + 1 && box.scrollWidth <= box.clientWidth + 1;
		let size;
		const shrink = (from, to) => {
			for (size = from; size >= to; size -= 0.25) {
				sheet.style.setProperty('--fs', `${size}pt`);
				if (fits()) return true;
			}
			return false;
		};
		// Long recipes give up photo size and spacing before the type gets small.
		const ok = shrink(12.5, 10.5) || (sheet.classList.add('tight'), shrink(11, smallest));
		// Room to write in, where there is some.
		const last = box.lastElementChild.getBoundingClientRect().bottom;
		const spare = box.getBoundingClientRect().bottom - last;
		if (jot && spare > 140) {
			jot.style.height = `${spare - 24}px`;
			// Real lines: some PDF software drops a patterned background.
			for (let y = 26; y <= spare - 24; y += 26) jot.append(document.createElement('i'));
			box.append(jot);
		}
		return { name: sheet.dataset.name, size: Math.max(size, smallest), fits: ok, tight: sheet.classList.contains('tight') };
	});
}

/* On screen: facing pages side by side, scaled to the window. Runs in the browser. */
function showBook(smallest, indexPage) {
	const book = document.querySelector('main');
	const button = document.querySelector('.viewer button');
	let two = innerWidth > innerHeight;
	const layout = () => {
		const at = [...book.children].find((sheet) => sheet.getBoundingClientRect().bottom > 0);
		document.body.classList.toggle('two', two);
		button.textContent = two ? 'One page at a time' : 'Facing pages';
		const scale = document.documentElement.clientWidth / book.offsetWidth;
		book.style.transform = `scale(${scale})`;
		book.parentElement.style.height = `${book.offsetHeight * scale}px`;
		return at;
	};
	button.onclick = () => { two = !two; layout()?.scrollIntoView(); };
	addEventListener('resize', layout);
	document.fonts.ready.then(() => {
		fillIndex(indexPage);
		window.sizes = fitPages(smallest);
		layout();
		if (location.hash) document.querySelector(location.hash)?.scrollIntoView();
	});
}

const viewer = `
<nav class="viewer"><span>Book preview, not for printing</span> <a href="#contents">Contents</a> <a href="#index">Index</a> <button type="button">Facing pages</button></nav>`;
const viewerStyle = `
html { background: #6d756f; }
main { width: 8.5in; display: grid; row-gap: 0.2in; transform-origin: 0 0; }
.two main { width: 17.1in; grid-template-columns: 1fr 1fr; column-gap: 0.1in; }
.two .cover { grid-column: 2; }
.page { background: #fff; contain: layout paint; }
.viewer { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; padding: 4px 12px; background: #1b2821; color: #fff; font-size: 14px; }
.viewer span { flex: 1 1 90px; line-height: 1.2; }
.viewer a { padding: 10px 0; color: #fff; }
.viewer button { min-height: 40px; padding: 0 14px; border: 1px solid #fff; border-radius: 4px; background: none; color: #fff; font: inherit; font-weight: 600; }
@media print { .viewer { display: none; } }`;

const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${esc(book.title)}</title><style>
@font-face { font-family: Newsreader; font-weight: 200 800; src: url(${dataUri(asset('fonts/newsreader-latin.woff2'), 'font/woff2')}); }
@font-face { font-family: 'Public Sans'; font-weight: 100 900; src: url(${dataUri(asset('fonts/public-sans-latin.woff2'), 'font/woff2')}); }
${fs.readFileSync(path.join(here, 'book.css'), 'utf8')}${web ? viewerStyle : ''}</style>${web ? viewer : ''}${web ? '<div><main>' : ''}${cover}${spreads.map((s) => s.html).join('')}${longList ? await ingredientIndex() : ''}${web ? `</main></div><script>${fitPages}\n${fillIndex}\n(${showBook})(${SMALLEST}, ${indexPage});</script>` : ''}`;

if (web) {
	fs.writeFileSync(path.join(webDir, 'index.html'), html);
	fs.writeFileSync(path.join(webDir, 'codes.json'), JSON.stringify(rows.map((s) => ({ page: s.page + 1, url: s.url }))));
	console.log(`${rows.length * 2 + firstPage - 1} pages and an index in ${webDir}`);
	process.exit();
}
const { chromium } = await import('playwright-core');

const out = path.join(here, 'out');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, `${name}.html`), html);

const cache = path.join(process.env.HOME, '.cache/ms-playwright');
const shell = process.env.CHROMIUM ?? fs.readdirSync(cache, { recursive: true }).map((f) => path.join(cache, f)).find((f) => /\/chrome-headless-shell$/.test(f) && fs.statSync(f).isFile());
const browser = await chromium.launch({ executablePath: shell });
const tab = await browser.newPage();
await tab.setContent(html, { waitUntil: 'load' });
await tab.evaluate(() => document.fonts.ready);
const indexPages = await tab.evaluate(fillIndex, indexPage);
const sizes = await tab.evaluate(fitPages, SMALLEST);
// Pages that don't size their own text, like the contents, can still run over.
const over = await tab.evaluate(() => [...document.querySelectorAll('.page')].flatMap((sheet, i) => (sheet.scrollHeight > sheet.clientHeight + 1 ? [i + 1] : [])));
await tab.pdf({ path: path.join(out, `${name}.pdf`), preferCSSPageSize: true, printBackground: true });
await browser.close();

for (const found of noteChecks) if (name === 'check' || found.missing.length) console.log(`NOTE ${JSON.stringify(found)}`);
if (indexPages) console.log(`Index: ${indexPages} pages from page ${indexPage}`);
for (const s of sizes) console.log(s.fits ? `${s.size.toFixed(2)}pt${s.tight ? ' tight' : ''}` : 'TOO LONG', s.name);
fs.writeFileSync(path.join(out, `${name}.json`), JSON.stringify(rows.map((s) => ({ page: s.page + 1, url: s.url })), null, '\t'));
if (over.length) console.error(`Running off the page: ${over.join(', ')}`);
if (over.length || sizes.some((s) => !s.fits)) {
	console.error('These pages need a hand: they do not fit at a readable size.');
	process.exitCode = 1;
}
