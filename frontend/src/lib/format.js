/**
 * Turn a URL/list key such as "one-pot-recipes" into a readable label.
 * Display only: routes and recipe links keep the original list name.
 */
export function formatListName(name) {
	const text = String(name).replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
	if (!text) return '';
	return text.charAt(0).toUpperCase() + text.slice(1);
}

export function toAnchorId(value) {
	return (
		String(value)
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '') || 'section'
	);
}

/** "PT1H15M" -> "1 hr 15 min". */
export function formatDuration(value) {
	if (!value) return '';
	const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(value);
	if (!match) return '';
	const days = Number(match[1] || 0);
	const hours = Number(match[2] || 0);
	const minutes = Number(match[3] || 0);
	const parts = [];
	if (days) parts.push(`${days} ${days === 1 ? 'day' : 'days'}`);
	if (hours) parts.push(`${hours} hr`);
	if (minutes) parts.push(`${minutes} min`);
	if (parts.length === 0 && match[4]) {
		const seconds = Number(match[4]);
		parts.push(`${seconds} sec`);
	}
	return parts.join(' ');
}
