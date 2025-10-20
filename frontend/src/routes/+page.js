export const prerender = true;

export async function load({ fetch }) {
	const response = await fetch('/recipes.json');
	const recipes = await response.json();

	return {
		recipes
	};
}
