// Reads a saved veganricha.com recipe page into plain data: ingredient sections,
// split amounts, steps, and notes. It makes no judgement about meaning.
const ENTITIES = { amp: '&', nbsp: ' ', quot: '"', lt: '<', gt: '>', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', deg: '°', frac12: '½', frac14: '¼', frac34: '¾', eacute: 'é', egrave: 'è', ntilde: 'ñ', ordm: 'º', times: '×', frasl: '⁄', bull: '•', frac13: '⅓', frac23: '⅔', prime: '′', Prime: '″', rdquor: '”', hellip: '…' };

export function toText(html) {
	return html
		.replace(/<br\s*\/?>|<\/(?:p|li|div|span style="display: block;")>/gi, ' ')
		.replace(/<[^>]+>/g, '')
		.replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
		.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
		.replace(/&([a-z0-9]+);/gi, (m, n) => ENTITIES[n] ?? m)
		.replace(/\s+/g, ' ')
		.trim();
}

function between(html, startMark, endMarks) {
	const start = html.indexOf(startMark);
	if (start < 0) return '';
	const ends = endMarks.map((m) => html.indexOf(m, start + startMark.length)).filter((i) => i > 0);
	return html.slice(start, ends.length ? Math.min(...ends) : undefined);
}

function groups(html, kind, readItem) {
	return html
		.split(`<div class="wprm-recipe-${kind}-group"`)
		.slice(1)
		.map((part) => {
			const name = part.match(/<h4[^>]*group-name[^>]*>([\s\S]*?)<\/h4>/);
			const items = part
				.split(/<li[^>]*class="wprm-recipe-(?:ingredient|instruction)"/)
				.slice(1)
				.map((item) => readItem(item.slice(item.indexOf('>') + 1).split(/<\/li>(?![\s\S]*<\/li>)|<\/li>\s*(?:<\/ul>|$)/)[0] + '</li>'))
				.filter(Boolean);
			return { title: name ? toText(name[1]).replace(/[.:]\s*$/, '') : '', items };
		});
}

export function extractPage(html) {
	// Notes can contain nested spans, so read up to the next field, not the next </span>.
	const field = (li, name) => {
		const part = li
			.split(/(?=<span class="wprm-recipe-ingredient-)/)
			.find((chunk) => chunk.startsWith(`<span class="wprm-recipe-ingredient-${name}`));
		return part ? toText(part).replace(/^,\s*/, '').replace(/\s*,$/, '') : '';
	};
	const ingredientHtml = between(html, 'wprm-recipe-ingredients-container', ['wprm-recipe-instructions-container']);
	const stepHtml = between(html, 'wprm-recipe-instructions-container', ['wprm-recipe-notes-container', 'wprm-nutrition-label']);
	const notesHtml = between(html, 'class="wprm-recipe-notes"', ['cwp-food-nutrition', 'wprm-nutrition-label']);
	return {
		ingredients: groups(ingredientHtml, 'ingredient', (li) => ({
			amount: field(li, 'amount'),
			unit: field(li, 'unit'),
			name: field(li, 'name'),
			notes: field(li, 'notes')
		})),
		steps: groups(stepHtml, 'instruction', (li) => {
			// Runs to the end of the item: long steps contain nested spacer divs.
			const m = li.match(/<div class="wprm-recipe-instruction-text"[^>]*>([\s\S]*?)<\/li>/);
			return m ? toText(m[1]) : '';
		}),
		notes: toText(notesHtml.replace(/^[^>]*>/, '').replace(/<\/li>/g, ' •</li>'))
	};
}
