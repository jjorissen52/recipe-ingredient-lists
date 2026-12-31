<script>
	import { onMount } from 'svelte';
	import { base } from '$app/paths';
	import SiteHeader from '$lib/components/SiteHeader.svelte';
	import SiteFooter from '$lib/components/SiteFooter.svelte';
	import DietPicker from '$lib/components/DietPicker.svelte';
	import FavoriteButton from '$lib/components/FavoriteButton.svelte';
	import PreviewToggle from '$lib/components/PreviewToggle.svelte';
	import RecipePreview from '$lib/components/RecipePreview.svelte';
	import { formatDuration, formatListName, toAnchorId } from '$lib/format.js';
	import { getRecipeImage } from '$lib/recipe-images.js';
	import { loadDiet, saveDiet } from '$lib/plan-store.js';
	import { DIETS, getRecipeVariants, versionForDiet } from '$lib/recipe-math.js';
	import { userData } from '$lib/user-data.js';

	let { data } = $props();

	function buildLists(recipesToGroup) {
		const result = [];
		const lookup = new Map();
		for (const recipe of recipesToGroup) {
			if (!lookup.has(recipe.listName)) {
				const list = { name: recipe.listName, recipes: [], groups: [], groupLookup: new Map() };
				lookup.set(recipe.listName, list);
				result.push(list);
			}
			const list = lookup.get(recipe.listName);
			list.recipes.push(recipe);

			const groupName = recipe.group || 'Other recipes';
			if (!list.groupLookup.has(groupName)) {
				const group = {
					name: groupName,
					id: toAnchorId(`group-${recipe.listName}-${groupName}`),
					recipes: []
				};
				list.groupLookup.set(groupName, group);
				list.groups.push(group);
			}
			list.groupLookup.get(groupName).recipes.push(recipe);
		}
		return result;
	}

	const allLists = buildLists(data.recipes);
	let openPreview = $state(null);
	let activeFilter = $state('all');
	// The same setting the shopping list page uses.
	let diet = $state('any');
	onMount(() => (diet = loadDiet()));
	// Recipes that were favorites when that view opened. One you un-heart stays
	// put, so nothing jumps and a slip is easy to undo.
	let shownFavorites = $state([]);

	function showFavorites() {
		shownFavorites = $userData.favorites;
		activeFilter = 'favorites';
	}

	let favoriteSet = $derived(new Set($userData.favorites));
	let tagsByRecipe = $derived($userData.tags || {});
	let availableTags = $derived(
		[...new Set(Object.values(tagsByRecipe).flat())].sort((a, b) => a.localeCompare(b))
	);

	let visibleRecipes = $derived.by(() => {
		return data.recipes.filter((recipe) => {
			if (!versionForDiet(recipe, diet)) return false;
			const id = `${recipe.listName}/${recipe.slug}`;
			if (activeFilter === 'favorites') return favoriteSet.has(id) || shownFavorites.includes(id);
			if (activeFilter.startsWith('tag:')) {
				return (tagsByRecipe[id] || []).includes(activeFilter.slice(4));
			}
			return true;
		});
	});
	let lists = $derived(buildLists(visibleRecipes));
	let categories = $derived(
		lists.flatMap((list) =>
			list.groups.map((group) => ({
				id: group.id,
				name: group.name,
				count: group.recipes.length,
				listName: list.name
			}))
		)
	);
	let activeFilterLabel = $derived(
		activeFilter === 'all'
			? 'All recipes'
			: activeFilter === 'favorites'
				? 'Favorites'
				: activeFilter.slice(4)
	);

	function recipeId(recipe) {
		return `${recipe.listName}/${recipe.slug}`;
	}

	/* Opens on the version that suits the diet. */
	function hrefFor(recipe) {
		const version = versionForDiet(recipe, diet);
		const usual = !version || version.id === getRecipeVariants(recipe)[0].id;
		return `${base}/${recipe.listName}/${recipe.slug}${usual ? '' : `?version=${version.id}`}`;
	}

	function recipeTags(recipe) {
		return tagsByRecipe[recipeId(recipe)] || [];
	}

	function previewKey(recipe) {
		return `${recipe.listName}/${recipe.slug}`;
	}

	function togglePreview(recipe) {
		const key = previewKey(recipe);
		openPreview = openPreview === key ? null : key;
	}
</script>

<SiteHeader active="home" />

<main>
	<section class="catalogue container" aria-labelledby="page-title">
		<header class="page-top">
			<h1 id="page-title">Recipes</h1>
			<a class="btn btn--primary" href="{base}/plan">Build a shopping list</a>
		</header>
		{#if data.waiting}
			<p class="waiting"><a href="{base}/suggested">{data.waiting} suggested {data.waiting === 1 ? 'recipe' : 'recipes'} to look at</a></p>
		{/if}

		<div class="filter-bar" role="group" aria-label="Filter recipes">
			<div class="filter-bar__options">
				<button
					class="filter-chip"
					class:is-active={activeFilter === 'all'}
					type="button"
					aria-pressed={activeFilter === 'all'}
					onclick={() => (activeFilter = 'all')}
				>
					All <span>{data.recipes.length}</span>
				</button>
				<button
					class="filter-chip"
					class:is-active={activeFilter === 'favorites'}
					type="button"
					aria-pressed={activeFilter === 'favorites'}
					onclick={showFavorites}
				>
					Favorites <span>{favoriteSet.size}</span>
				</button>
				{#each availableTags as tag}
					<button
						class="filter-chip"
						class:is-active={activeFilter === `tag:${tag}`}
						type="button"
						aria-pressed={activeFilter === `tag:${tag}`}
						onclick={() => (activeFilter = `tag:${tag}`)}
					>
						{tag}
					</button>
				{/each}
				<DietPicker bind:value={diet} onchange={saveDiet} />
			</div>
			{#if activeFilter !== 'all' || diet !== 'any'}
				<p class="filter-bar__count" aria-live="polite">
					{visibleRecipes.length} of {data.recipes.length}
				</p>
			{/if}
		</div>

		{#if categories.length > 0}
			<nav class="category-index" aria-label="Recipe categories">
				<ul class="category-index__list">
					{#each categories as category}
						<li>
							<a href="#{category.id}">
								{category.name}
								<span class="category-index__count">
									{category.count}<span class="visually-hidden"> recipes</span>
								</span>
							</a>
						</li>
					{/each}
				</ul>
			</nav>
		{/if}

		{#if visibleRecipes.length === 0}
			<div class="catalogue-empty">
				{#if diet !== 'any'}
					<h3>Nothing here for “{DIETS.find((option) => option.id === diet).label}”.</h3>
				{:else if activeFilter === 'favorites'}
					<h3>No favorites yet.</h3>
					<p>Tap the heart beside any recipe and it will show up here.</p>
				{:else}
					<h3>No recipes tagged “{activeFilterLabel}”.</h3>
					<p>Open a recipe to add a tag to it.</p>
				{/if}
				<button class="btn btn--secondary btn--small" type="button" onclick={() => { activeFilter = 'all'; diet = 'any'; saveDiet(diet); }}>
					Show all recipes
				</button>
			</div>
		{/if}

		{#each lists as list}
			<section class="list-block" aria-labelledby="list-{list.name}">
				<!-- The collection only needs a name once there's more than one. -->
				<header class="list-block__head" class:visually-hidden={allLists.length === 1}>
					<h3 id="list-{list.name}">{formatListName(list.name)}</h3>
					<p>{list.recipes.length} {list.recipes.length === 1 ? 'recipe' : 'recipes'}</p>
				</header>

				<div class="groups">
					{#each list.groups as group}
						<section class="group" id={group.id} aria-labelledby="{group.id}-title">
							<header class="group__head">
								<h4 id="{group.id}-title">{group.name}</h4>
								<span>{group.recipes.length}</span>
							</header>

							<ol class="recipe-rows">
								{#each group.recipes as recipe}
									{@const image = getRecipeImage(recipe.listName, recipe.slug)}
									{@const key = previewKey(recipe)}
									{@const previewId = `preview-${toAnchorId(`${recipe.listName}-${recipe.slug}`)}`}
									{@const detailHref = hrefFor(recipe)}
									{@const isOpen = openPreview === key}
									{@const tags = recipeTags(recipe)}
									<li class="recipe-entry">
										<div class="recipe-row">
											<a class="recipe-row__header" class:has-media={image} href={detailHref}>
												{#if image}
													<span class="recipe-row__media">
														<img
															src={image.src}
															alt=""
															width={image.width}
															height={image.height}
															loading="lazy"
															decoding="async"
														/>
													</span>
												{/if}
												<span class="recipe-row__main">
													<span class="recipe-row__title">{(recipe.title || recipe.slug).replace(/\s*\(.*$/s, '')}</span>
													<span class="recipe-row__meta">
														{recipe.ingredients.filter((x) => !x.fromSteps).length} ingredients{#if recipe.totalTime}{' '}· {formatDuration(recipe.totalTime)}{/if}
													</span>
													{#if tags.length > 0}
														<span class="recipe-row__tags">
															{#each tags as tag}
																<span class="personal-tag">{tag}</span>
															{/each}
														</span>
													{/if}
												</span>
											</a>
											<div class="recipe-row__actions">
												<FavoriteButton recipeId={recipeId(recipe)} recipeTitle={recipe.title || recipe.slug} />
												<PreviewToggle
													open={isOpen}
													controls={previewId}
													title={recipe.title || recipe.slug}
													onclick={() => togglePreview(recipe)}
												/>
											</div>
										</div>

										{#if isOpen}
											<RecipePreview recipe={recipe} id={previewId} />
										{/if}
									</li>
								{/each}
							</ol>
						</section>
					{/each}
				</div>
			</section>
		{/each}
	</section>
</main>

<SiteFooter />

<style>
	.waiting {
		margin: 0 0 var(--space-2);
		font-size: var(--text-sm);
	}

	.filter-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-3);
		padding-bottom: var(--space-2);
	}

	.filter-bar__options {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	.filter-chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 40px;
		padding: 0 10px;
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--paper-raised);
		color: var(--ink);
		font-size: var(--text-sm);
		font-weight: 600;
		line-height: 1.2;
		transition:
			background-color var(--duration) var(--ease-out),
			border-color var(--duration) var(--ease-out),
			color var(--duration) var(--ease-out);
	}

	.filter-chip span {
		color: var(--ink-faint);
		font-size: var(--text-xs);
		font-variant-numeric: tabular-nums;
	}

	.filter-chip:hover {
		background: var(--green-tint);
		border-color: var(--green);
	}

	.filter-chip.is-active {
		background: var(--green);
		border-color: var(--green);
		color: var(--paper-raised);
	}

	.filter-chip.is-active span {
		color: var(--paper-raised);
		opacity: 0.85;
	}

	.filter-bar__count {
		margin-left: auto;
		color: var(--ink-faint);
		font-size: var(--text-xs);
		font-variant-numeric: tabular-nums;
	}

	.category-index {
		padding-bottom: var(--space-3);
		border-bottom: 1px solid var(--line);
	}

	.category-index__list {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		list-style: none;
		padding: 0;
	}

	.category-index__list a {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		min-height: 40px;
		padding: 0 10px;
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--paper-raised);
		color: var(--ink);
		font-size: var(--text-sm);
		font-weight: 600;
		text-decoration: none;
		transition:
			background-color var(--duration) var(--ease-out),
			border-color var(--duration) var(--ease-out),
			color var(--duration) var(--ease-out);
	}

	.category-index__list a:hover {
		background: var(--green-tint);
		border-color: var(--green);
		color: var(--green-deep);
	}

	.category-index__count {
		color: var(--ink-faint);
		font-size: var(--text-xs);
		font-variant-numeric: tabular-nums;
	}

	.catalogue-empty {
		display: grid;
		gap: var(--space-3);
		justify-items: start;
		max-width: 60ch;
		padding-block: var(--space-6);
		border-bottom: 1px solid var(--line);
	}

	.catalogue-empty h3 {
		font-size: var(--text-2xl);
	}

	.catalogue-empty p {
		color: var(--ink-soft);
	}

	.list-block {
		padding-block: var(--space-4) var(--space-6);
		border-bottom: 1px solid var(--line);
	}

	.list-block__head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-4);
		margin-bottom: var(--space-5);
		padding-bottom: var(--space-3);
		border-bottom: 1px solid var(--line-strong);
	}

	.list-block__head h3 {
		font-size: var(--text-2xl);
		letter-spacing: -0.02em;
		overflow-wrap: anywhere;
	}

	.list-block__head p {
		flex: 0 0 auto;
		color: var(--ink-faint);
		font-size: var(--text-sm);
		white-space: nowrap;
	}

	.groups {
		display: grid;
		gap: var(--space-6);
	}

	.group__head {
		display: flex;
		align-items: baseline;
		gap: var(--space-2);
		padding-bottom: var(--space-2);
		border-bottom: 1px solid var(--line-strong);
	}

	.group__head h4 {
		font-family: var(--font-body);
		font-size: var(--text-sm);
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.group__head span {
		color: var(--ink-faint);
		font-size: var(--text-xs);
		font-variant-numeric: tabular-nums;
	}

	.recipe-rows {
		list-style: none;
		padding: 0;
	}

	.recipe-rows li + li {
		border-top: 1px solid var(--line);
	}

	.recipe-row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: var(--space-3);
		min-height: 64px;
		padding-block: var(--space-2);
	}

	.recipe-row__header {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-items: center;
		gap: var(--space-4);
		padding: var(--space-2) 0;
		border-radius: var(--radius);
		color: var(--ink);
		text-decoration: none;
	}

	.recipe-row__header.has-media {
		grid-template-columns: 64px minmax(0, 1fr);
	}

	.recipe-row__header:hover .recipe-row__title {
		color: var(--green-deep);
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.recipe-row__media {
		display: block;
		width: 64px;
		height: 80px;
		border: 1px solid var(--line);
		background: var(--green-tint);
		overflow: hidden;
	}

	.recipe-row__media img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.recipe-row__main {
		display: flex;
		flex-direction: column;
		gap: 3px;
		min-width: 0;
	}

	.recipe-row__title {
		color: var(--ink);
		font-family: var(--font-display);
		font-size: 1.3rem;
		font-weight: 500;
		line-height: 1.2;
		letter-spacing: -0.012em;
		text-wrap: pretty;
	}

	.recipe-row__meta {
		color: var(--ink-faint);
		font-size: var(--text-xs);
		font-variant-numeric: tabular-nums;
	}

	.recipe-row__tags {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		margin-top: 2px;
	}

	.personal-tag {
		display: inline-flex;
		align-items: center;
		padding: 1px 6px;
		border: 1px solid var(--line-strong);
		border-radius: var(--radius-sm);
		background: var(--paper);
		color: var(--ink-soft);
		font-size: var(--text-xs);
		font-weight: 600;
		line-height: 1.4;
	}

	.recipe-row__actions {
		display: flex;
		align-items: center;
		gap: var(--space-1);
	}


	@media (max-width: 620px) {
		.recipe-row {
			gap: var(--space-1);
			min-height: 56px;
			padding-block: 0;
		}

		.recipe-row__header.has-media {
			grid-template-columns: 48px minmax(0, 1fr);
			gap: var(--space-3);
		}

		.recipe-row__title {
			font-size: 1.15rem;
		}

		.recipe-row__media {
			width: 48px;
			height: 48px;
		}

		.recipe-row__header {
			padding-block: 6px;
		}

		.list-block {
			padding-block: var(--space-3) var(--space-4);
		}

		.groups {
			gap: var(--space-4);
		}

		.group__head {
			padding-bottom: var(--space-1);
		}

		.recipe-row__actions {
			gap: 0;
			margin-right: -10px; /* lines the arrow up with the page edge */
		}
	}

	@media (max-width: 520px) {
		.filter-bar__count {
			margin-left: 0;
		}
	}
</style>
