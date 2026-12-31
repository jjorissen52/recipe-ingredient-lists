// Compares a hand-written note ("Dutch oven instead") with the method it stands
// for, and finds what it leaves out. Steps are lined up by the ones that are word
// for word the same, so the two methods can have different numbers of steps.

/** Stretches where the methods differ: { main: [step numbers], other: [step numbers], after } */
export function differences(a, b) {
	const same = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0));
	for (let i = a.length - 1; i >= 0; i--)
		for (let j = b.length - 1; j >= 0; j--) same[i][j] = a[i] === b[j] ? same[i + 1][j + 1] + 1 : Math.max(same[i + 1][j], same[i][j + 1]);
	const gaps = [];
	let gap = null;
	for (let i = 0, j = 0; i < a.length || j < b.length;) {
		if (i < a.length && j < b.length && a[i] === b[j]) { gap = null; i++; j++; continue; }
		if (!gap) gaps.push((gap = { main: [], other: [], after: i }));
		if (j >= b.length || (i < a.length && same[i + 1][j] >= same[i][j + 1])) gap.main.push(++i);
		else gap.other.push(++j);
	}
	return gaps;
}

/** main, other: step texts. instead, unchanged: by step number of the printed method. */
export function checkNote(main, other, instead, unchanged = {}) {
	const covered = (n) => Boolean(String(instead[n] ?? '').trim() || String(unchanged[n] ?? '').trim());
	const missing = [];
	const compare = [];
	for (const { main: steps, other: theirs, after } of differences(main, other)) {
		const says = theirs.map((n) => other[n - 1]);
		if (!steps.length) {
			// An extra step belongs with the printed step on either side of it.
			const beside = [after, after + 1].filter((n) => n >= 1 && n <= main.length);
			if (!beside.some(covered)) missing.push({ mention_at_step: beside, extra_step: says });
			else compare.push({ note: pick(instead, beside), method_says: says });
			continue;
		}
		const skipped = steps.filter((n) => !covered(n));
		if (skipped.length) missing.push({ steps: skipped, page_says: skipped.map((n) => main[n - 1]), method_says: says });
		else if (theirs.length > steps.length) compare.push({ note: pick(instead, steps), method_says: says });
	}
	return { missing, compare };
}
const pick = (from, steps) => Object.fromEntries(steps.filter((n) => from[n]).map((n) => [n, from[n]]));
