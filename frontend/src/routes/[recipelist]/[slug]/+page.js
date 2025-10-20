import { error } from '@sveltejs/kit';

export const prerender = true;

export async function load({ params, fetch }) {
	const response = await fetch('/recipes.json');
	const recipes = await response.json();

	const recipe = recipes.find(
		r => r.listName === params.recipelist && r.slug === params.slug
	);

	if (!recipe) {
		error(404, 'Recipe not found');
	}

	return {
		recipe
	};
}
