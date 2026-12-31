import { base } from '$app/paths';

export const prerender = true;

export async function load({ fetch }) {
	const response = await fetch(`${base}/recipes.json`);
	const recipes = await response.json();

	return {
		recipes: recipes.filter((recipe) => !recipe.suggested),
		waiting: recipes.filter((recipe) => recipe.suggested).length
	};
}
