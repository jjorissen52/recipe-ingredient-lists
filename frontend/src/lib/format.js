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

const QUARTERS = ['', ' 1/4', ' 1/2', ' 3/4'];
function readableMinutes(minutes) {
	if (minutes < 60) return [`${Math.round(minutes)}`, 'min'];
	const quarters = Math.round(minutes / 15);
	return [`${Math.floor(quarters / 4)}${QUARTERS[quarters % 4]}`, 'hr'];
}

/** { min: 180, max: 210 } -> "3 to 3 1/2 hr". */
export function formatMinutes({ min, max = min }) {
	const [[a, unitA], [b, unitB]] = [readableMinutes(min), readableMinutes(max)];
	if (a === b && unitA === unitB) return `${a} ${unitA}`;
	return unitA === unitB ? `${a} to ${b} ${unitB}` : `${a} ${unitA} to ${b} ${unitB}`;
}

/** Start to finish for one way of cooking it. The recipe's own total is for its first method. */
export function getMethodTime(recipe, method) {
	if (method.minutes) return formatMinutes(method.minutes);
	return method.id === recipe.preparations?.[0]?.id ? formatDuration(recipe.totalTime) : '';
}
