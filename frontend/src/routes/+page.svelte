<script>
	import { base } from '$app/paths';

	let { data } = $props();

	// Group recipes by listName
	const recipesByList = {};
	for (const recipe of data.recipes) {
		if (!recipesByList[recipe.listName]) {
			recipesByList[recipe.listName] = [];
		}
		recipesByList[recipe.listName].push(recipe);
	}
</script>

<div class="min-h-screen bg-gray-50 p-8">
	<h1 class="text-4xl font-bold mb-8">Recipe Lists</h1>

	{#each Object.entries(recipesByList) as [listName, recipes]}
		<div class="mb-8">
			<h2 class="text-2xl font-semibold mb-4">{listName}</h2>
			<ul class="space-y-2">
				{#each recipes as recipe}
					<li>
						<a
							href="{base}/{recipe.listName}/{recipe.slug}"
							class="text-blue-600 hover:underline"
						>
							{recipe.slug}
						</a>
						{#if recipe.group}
							<span class="text-gray-500 text-sm ml-2">({recipe.group})</span>
						{/if}
					</li>
				{/each}
			</ul>
		</div>
	{/each}
</div>
