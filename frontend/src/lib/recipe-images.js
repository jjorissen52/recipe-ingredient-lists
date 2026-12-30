import dimensions from './assets/recipe-images/dimensions.json';

const files = import.meta.glob('./assets/recipe-images/**/*.webp', {
	eager: true,
	query: '?url',
	import: 'default'
});

const sizes = new Map(
	dimensions.map((entry) => [`${entry.listName}/${entry.slug}`, entry])
);

/**
 * Returns the bundled image URL plus its intrinsic dimensions for a recipe.
 * Images are imported so SvelteKit serves them with its base path and the
 * standalone design artifact inlines them.
 */
export function getRecipeImage(listName, slug) {
	const key = `${listName}/${slug}`;
	const src = files[`./assets/recipe-images/${key}.webp`];
	if (!src) return null;
	const size = sizes.get(key);
	return {
		src,
		width: size?.width ?? 720,
		height: size?.height ?? 720
	};
}
