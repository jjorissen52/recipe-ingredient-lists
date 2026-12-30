import { writable } from 'svelte/store';

const STORAGE_KEY = 'recipe-index:personal:v1';
const EMPTY = { favorites: [], tags: {} };

export const userData = writable(EMPTY);

let hydrated = false;
let persist = false;

function normalize(raw) {
	const favorites = Array.isArray(raw?.favorites)
		? [...new Set(raw.favorites.filter((id) => typeof id === 'string'))]
		: [];
	const tags = {};
	if (raw?.tags && typeof raw.tags === 'object') {
		for (const [id, list] of Object.entries(raw.tags)) {
			if (!Array.isArray(list)) continue;
			const clean = [
				...new Set(
					list
						.filter((tag) => typeof tag === 'string')
						.map((tag) => tag.trim().replace(/\s+/g, ' '))
						.filter(Boolean)
				)
			];
			if (clean.length) tags[id] = clean;
		}
	}
	return { favorites, tags };
}

/** Load saved favorites/tags once, on the client only. */
export function hydrateUserData() {
	if (hydrated || typeof window === 'undefined') return;
	hydrated = true;
	let initial = EMPTY;
	try {
		const raw = window.localStorage.getItem(STORAGE_KEY);
		if (raw) initial = normalize(JSON.parse(raw));
	} catch {
		// Storage can be unavailable in a sandboxed preview; memory still works.
	}
	userData.set(initial);
	persist = true;
	userData.subscribe((state) => {
		if (!persist) return;
		try {
			window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
		} catch {
			// Keep the in-memory state if persistence is blocked.
		}
	});
}

function mutate(updater) {
	if (!hydrated) hydrateUserData();
	userData.update((state) => updater(state));
}

export function toggleFavorite(id) {
	mutate((state) => ({
		...state,
		favorites: state.favorites.includes(id)
			? state.favorites.filter((item) => item !== id)
			: [...state.favorites, id]
	}));
}

export function addTag(id, rawTag) {
	const tag = String(rawTag || '').trim().replace(/\s+/g, ' ').slice(0, 32);
	if (!tag) return 'empty';
	let result = 'added';
	mutate((state) => {
		const current = state.tags[id] || [];
		if (current.some((item) => item.toLowerCase() === tag.toLowerCase())) {
			result = 'duplicate';
			return state;
		}
		return {
			...state,
			tags: { ...state.tags, [id]: [...current, tag] }
		};
	});
	return result;
}

export function removeTag(id, tag) {
	mutate((state) => {
		const current = state.tags[id] || [];
		const next = current.filter((item) => item !== tag);
		const tags = { ...state.tags };
		if (next.length) tags[id] = next;
		else delete tags[id];
		return { ...state, tags };
	});
}

export { STORAGE_KEY };
