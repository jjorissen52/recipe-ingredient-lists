import { base } from '$app/paths';

export const prerender = true;

export async function load({ fetch }) {
	const response = await fetch(`${base}/recipes.json`);
	const recipes = await response.json();

	return {
		recipes // the page needs the suggested ones too, in case one is on the list
	};
}
