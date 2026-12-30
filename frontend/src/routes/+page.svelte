<script>
	import { base } from '$app/paths';
	import SiteHeader from '$lib/components/SiteHeader.svelte';
	import SiteFooter from '$lib/components/SiteFooter.svelte';
	import FavoriteButton from '$lib/components/FavoriteButton.svelte';
	import RecipePreview from '$lib/components/RecipePreview.svelte';
	import { formatDuration, formatListName, toAnchorId } from '$lib/format.js';
	import { getRecipeImage } from '$lib/recipe-images.js';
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
	const totalCategories = allLists.reduce((count, list) => count + list.groups.length, 0);
	const totalLists = allLists.length;

	let openPreview = $state(null);
	let activeFilter = $state('all');

	let favoriteSet = $derived(new Set($userData.favorites));
	let tagsByRecipe = $derived($userData.tags || {});
	let availableTags = $derived(
		[...new Set(Object.values(tagsByRecipe).flat())].sort((a, b) => a.localeCompare(b))
	);

	let visibleRecipes = $derived.by(() => {
		if (activeFilter === 'all') return data.recipes;
		return data.recipes.filter((recipe) => {
			const id = `${recipe.listName}/${recipe.slug}`;
			if (activeFilter === 'favorites') return favoriteSet.has(id);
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
	<section class="hero container" aria-labelledby="page-title">
		<div class="hero__copy">
			<span class="eyebrow">The one-pot recipe index</span>
			<h1 id="page-title">Make the list before you shop.</h1>
			<p class="hero__lede">
				{data.recipes.length} one-pot recipes, gathered in one place. Pick the dishes you want to
				cook, set servings and swaps, and get one shopping list that shows what you need.
			</p>
			<div class="hero__actions">
				<a class="btn btn--primary" href="{base}/plan">Build a shopping list</a>
				<a class="btn btn--quiet" href="#recipes">Browse all recipes</a>
			</div>
			<dl class="hero__facts" aria-label="Recipe collection at a glance">
				<div>
					<dt>Recipes</dt>
					<dd>{data.recipes.length}</dd>
				</div>
				<div>
					<dt>Categories</dt>
					<dd>{totalCategories}</dd>
				</div>
				<div>
					<dt>Recipe lists</dt>
					<dd>{totalLists}</dd>
				</div>
			</dl>
		</div>

	</section>

	<section class="catalogue container" id="recipes" aria-labelledby="recipes-title">
		<header class="section-heading">
			<span class="eyebrow">Browse</span>
			<h2 id="recipes-title">Recipe lists</h2>
			<p>Every recipe stays filed under its own list and category. Choose a title to see its ingredients.</p>
		</header>

		<div class="filter-bar" role="group" aria-label="Filter recipes">
			<span class="filter-bar__label">Show</span>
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
					onclick={() => (activeFilter = 'favorites')}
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
			</div>
			{#if activeFilter !== 'all'}
				<p class="filter-bar__count" aria-live="polite">
					{visibleRecipes.length} of {data.recipes.length}
				</p>
			{/if}
		</div>

		{#if categories.length > 0}
			<nav class="category-index" aria-label="Recipe categories">
				<span class="category-index__label">Categories</span>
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
				<h3>No recipes in “{activeFilterLabel}” yet.</h3>
				<p>Add it to a recipe with the tag field, or clear the filter to see everything again.</p>
				<button class="btn btn--secondary btn--small" type="button" onclick={() => (activeFilter = 'all')}>
					Show all recipes
				</button>
			</div>
		{/if}

		{#each lists as list}
			<section class="list-block" aria-labelledby="list-{list.name}">
				<header class="list-block__head">
					<h3 id="list-{list.name}">{formatListName(list.name)}</h3>
					<p>{list.recipes.length} recipes</p>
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
									{@const detailHref = `${base}/${recipe.listName}/${recipe.slug}`}
									{@const isOpen = openPreview === key}
									{@const tags = recipeTags(recipe)}
									<li class="recipe-entry">
										<div class="recipe-row">
											<button
												class="recipe-row__header"
												class:has-media={image}
												type="button"
												aria-expanded={isOpen}
												aria-controls={previewId}
												onclick={() => togglePreview(recipe)}
											>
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
													<span class="recipe-row__title">{recipe.title || recipe.slug}</span>
													<span class="recipe-row__meta">
														{recipe.ingredients.filter((x) => !x.fromSteps).length} ingredients{#if recipe.totalTime}
															· {formatDuration(recipe.totalTime)}{/if}
													</span>
													{#if tags.length > 0}
														<span class="recipe-row__tags">
															{#each tags as tag}
																<span class="personal-tag">{tag}</span>
															{/each}
														</span>
													{/if}
												</span>
												<svg
													class="icon recipe-row__chevron"
													class:is-open={isOpen}
													viewBox="0 0 16 16"
													aria-hidden="true"
												>
													<path
														d="m4 6 4 4 4-4"
														fill="none"
														stroke="currentColor"
														stroke-width="1.6"
														stroke-linecap="round"
														stroke-linejoin="round"
													/>
												</svg>
											</button>
											<div class="recipe-row__actions">
												<FavoriteButton
													recipeId={recipeId(recipe)}
													recipeTitle={recipe.title || recipe.slug}
												/>
												<a
													class="recipe-row__arrow"
													href={detailHref}
													aria-label="Open recipe: {recipe.title || recipe.slug}"
												>
													<svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
														<path
															d="M3 8h9M8.5 4 12.5 8l-4 4"
															fill="none"
															stroke="currentColor"
															stroke-width="1.5"
															stroke-linecap="round"
															stroke-linejoin="round"
														/>
													</svg>
												</a>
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
	.hero {
		padding-block: var(--space-8) var(--space-7);
	}

	.hero__copy {
		max-width: 760px;
	}

	.hero__copy h1 {
		max-width: 12ch;
		margin-top: var(--space-3);
		font-size: var(--text-4xl);
	}

	.hero__lede {
		max-width: 52ch;
		margin-top: var(--space-5);
		color: var(--ink-soft);
		font-size: var(--text-lg);
		line-height: 1.6;
	}

	.hero__actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		margin-top: var(--space-5);
	}

	.hero__facts {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-6);
		margin-top: var(--space-6);
		padding-top: var(--space-4);
		border-top: 1px solid var(--line);
	}

	.hero__facts div {
		display: flex;
		flex-direction: column-reverse;
		gap: 2px;
	}

	.hero__facts dt {
		color: var(--ink-faint);
		font-size: var(--text-xs);
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.hero__facts dd {
		font-family: var(--font-display);
		font-size: var(--text-2xl);
		font-weight: 600;
		line-height: 1;
		font-variant-numeric: tabular-nums;
	}

	.catalogue {
		padding-top: var(--space-7);
	}

	.section-heading {
		display: grid;
		gap: var(--space-2);
		padding-bottom: var(--space-5);
		border-bottom: 2px solid var(--ink);
	}

	.section-heading h2 {
		font-size: var(--text-3xl);
	}

	.section-heading p {
		max-width: 62ch;
		color: var(--ink-soft);
	}

	.filter-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-4);
		padding-block: var(--space-4);
		border-bottom: 1px solid var(--line);
	}

	.filter-bar__label {
		color: var(--ink-faint);
		font-size: var(--text-xs);
		font-weight: 700;
		letter-spacing: 0.1em;
		text-transform: uppercase;
	}

	.filter-bar__options {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}

	.filter-chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 44px;
		padding: 0 var(--space-3);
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
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-2);
		padding-block: var(--space-5);
		border-bottom: 1px solid var(--line);
	}

	.category-index__label {
		color: var(--ink-faint);
		font-size: var(--text-xs);
		font-weight: 700;
		letter-spacing: 0.1em;
		text-transform: uppercase;
	}

	.category-index__list {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		list-style: none;
		padding: 0;
	}

	.category-index__list a {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		min-height: 44px;
		padding: 0 var(--space-3);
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
		padding-block: var(--space-6);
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
		grid-template-columns: minmax(0, 1fr) 24px;
		align-items: center;
		gap: var(--space-4);
		width: 100%;
		padding: var(--space-2) 0;
		border: 0;
		border-radius: var(--radius);
		background: transparent;
		color: var(--ink);
		text-align: left;
		cursor: pointer;
	}

	.recipe-row__header.has-media {
		grid-template-columns: 64px minmax(0, 1fr) 24px;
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
		object-fit: contain;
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

	.recipe-row__chevron {
		--od-icon-size: 18px;
		justify-self: end;
		color: var(--tomato);
		transition: transform var(--duration) var(--ease-out);
	}

	.recipe-row__chevron.is-open {
		transform: rotate(180deg);
	}

	.recipe-row__actions {
		display: flex;
		align-items: center;
		gap: var(--space-1);
	}

	.recipe-row__arrow {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 44px;
		height: 44px;
		border-radius: var(--radius);
		color: var(--tomato);
		transition: background-color var(--duration) var(--ease-out);
	}

	.recipe-row__arrow .icon {
		--od-icon-size: 16px;
	}

	.recipe-row__arrow:hover {
		background: var(--tomato-tint);
	}

	@media (max-width: 900px) {
		.hero {
			padding-block: var(--space-6);
		}

		.list-block {
			padding-block: var(--space-5);
		}
	}

	@media (max-width: 620px) {
		.recipe-row {
			grid-template-columns: minmax(0, 1fr);
			gap: 0;
			padding-block: var(--space-2);
		}

		.recipe-row__header,
		.recipe-row__header.has-media {
			grid-template-columns: 56px minmax(0, 1fr) 20px;
			gap: var(--space-3);
		}

		.recipe-row__header:not(.has-media) {
			grid-template-columns: minmax(0, 1fr) 20px;
		}

		.recipe-row__media {
			width: 56px;
			height: 70px;
		}

		.recipe-row__actions {
			justify-content: flex-start;
			padding-bottom: var(--space-1);
		}

	}

	@media (max-width: 520px) {
		.hero__copy h1 {
			font-size: clamp(2.5rem, 12vw, 3.25rem);
		}

		.hero__facts {
			gap: var(--space-5);
		}

		.filter-bar__count {
			margin-left: 0;
		}
	}
</style>
