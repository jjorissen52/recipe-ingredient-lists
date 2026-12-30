<script>
	import { onMount, tick } from 'svelte';
	import { base } from '$app/paths';
	import SiteHeader from '$lib/components/SiteHeader.svelte';
	import SiteFooter from '$lib/components/SiteFooter.svelte';
	import ShoppingChecklist from '$lib/components/ShoppingChecklist.svelte';
	import IngredientChoice from '$lib/components/IngredientChoice.svelte';
	import ShareList from '$lib/components/ShareList.svelte';
	import PreviewToggle from '$lib/components/PreviewToggle.svelte';
	import SuggestRow from '$lib/components/SuggestRow.svelte';
	import RecipePreview from '$lib/components/RecipePreview.svelte';
	import { getRecipeImage } from '$lib/recipe-images.js';
	import {
		buildRecipeIndex,
		buildShoppingSummary,
		describeIncrease,
		getBestVersions,
		getMatches,
		isGlutenFree,
		PANTRY_DESCRIPTION,
		searchRecipesByHave,
		shoppingText
	} from '$lib/recipe-math.js';
	import { aisleFor, groupByAisle } from '$lib/aisles.js';
	import {
		clampServings,
		isTicked,
		loadDiet,
		loadPlan,
		loadTicks,
		makeEntry,
		resolveEntry,
		restoreEntry,
		saveDiet,
		savePlan,
		saveTicks,
		toggleTick,
		watchPlan
	} from '$lib/plan-store.js';

	let { data } = $props();

	const index = buildRecipeIndex(data.recipes);
	const categories = [];
	const categoryCounts = new Map();
	for (const recipe of index) {
		const category = recipe.group || 'Other';
		if (!categoryCounts.has(category)) {
			categoryCounts.set(category, 0);
			categories.push(category);
		}
		categoryCounts.set(category, categoryCounts.get(category) + 1);
	}

	let selected = $state([]);
	let mode = $state('overlap');
	let query = $state('');
	let activeCategory = $state('all');
	let diet = $state('any');
	let ticks = $state({});
	let showAllMatches = $state(false);
	// On a phone, the long parts start folded up.
	const wide = typeof window === 'undefined' || window.matchMedia('(min-width: 721px)').matches;
	let showSelectionList = $state(wide);
	let ready = $state(false);
	let searchInput = $state(null);
	let haveInput = $state('');
	let haveVariantChoices = $state({});
	let havePrepChoices = $state({});
	let showAllHave = $state(false);
	let openPickerPreview = $state(null);
	let openMatchPreview = $state(null);
	let openHavePreview = $state(null);

	/* Recipes start in the version that suits the diet setting. */
	function dietVariant(recipe) {
		return diet === 'gluten-free' && recipe.variants.some((v) => v.id === 'gluten-free') ? 'gluten-free' : undefined;
	}

	function makeSelectionEntry(idx, variantId, prepId) {
		return makeEntry(index[idx], variantId || dietVariant(index[idx]), prepId);
	}

	/* "Uses 4 oz (weight) · leaves 12 oz (weight)" is a lot to read in a small row. */
	const usesText = (text) => (text[0].toLowerCase() + text.slice(1)).replaceAll(' (weight)', '').replace(' · ', ', ');

	function requiredEquipmentLabels(equipment) {
		return (equipment || [])
			.filter((item) => item.required)
			.map((item) => item.label)
			.join(' · ');
	}

	function togglePreview(kind, idx) {
		if (kind === 'picker') openPickerPreview = openPickerPreview === idx ? null : idx;
		if (kind === 'match') openMatchPreview = openMatchPreview === idx ? null : idx;
		if (kind === 'have') openHavePreview = openHavePreview === idx ? null : idx;
	}

	onMount(() => {
		const hash = window.location.hash.startsWith('#/') ? window.location.hash : '';
		const hashParams = new URLSearchParams(hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '');
		const params = new URLSearchParams(window.location.search);
		const param = (name) => params.get(name) || hashParams.get(name);
		const ids = (param('with') || '').split(',').map((id) => id.trim()).filter(Boolean);
		const only = ids.length === 1;
		const pairs = (param('choices') || '').split(',').filter(Boolean).map((pair) => pair.split(':'));
		const added = ids
			.map((id) =>
				restoreEntry(index, {
					id,
					variantId: only ? param('variant') : null,
					prepId: only ? param('prep') : null,
					pot: only ? param('pot') : null,
					servings: only ? param('servings') : null,
					choices: only ? Object.fromEntries(pairs) : {}
				})
			)
			.filter(Boolean);

		// A recipe arriving by link joins the saved list and replaces its older entry.
		const entries = new Map(loadPlan(index).map((entry) => [entry.idx, entry]));
		for (const entry of added) entries.set(entry.idx, entry);
		selected = [...entries.values()];
		// Drop the link's settings, or a refresh would undo later changes.
		if (params.has('with')) {
			window.history.replaceState(window.history.state, '', window.location.pathname);
		}
		diet = loadDiet();
		ticks = loadTicks();
		ready = true;
		return watchPlan(() => {
			selected = loadPlan(index);
			ticks = loadTicks();
		});
	});

	$effect(() => {
		if (!ready) return;
		savePlan(index, selected);
		saveTicks(ticks, shopping);
		saveDiet(diet);
	});

	let selectedRecipes = $derived(selected.map((entry) => resolveEntry(index, entry)));
	let selectedSet = $derived(new Set(selected.map((entry) => entry.idx)));
	let shopping = $derived(buildShoppingSummary(selectedRecipes));
	let tickedCount = $derived([...shopping.main, ...shopping.pantry].filter((item) => isTicked(ticks, item)).length);
	let matches = $derived(getMatches(index, selectedRecipes, diet));

	let impacts = $derived(
		new Map(selected.length ? getBestVersions(index, selectedRecipes, diet).map((match) => [match.recipe.idx, match]) : [])
	);

	let matchViews = $derived(
		matches.map((match) => ({
			...match,
			newLines: [...new Set(match.newKeys.flatMap((key) => match.recipe.terms.get(key).uses.map((use) => use.text)))],
			// A few more cloves of garlic matter more than another pinch of paprika.
			increases: describeIncrease(match, selectedRecipes).sort(
				(a, b) => (aisleFor(a.key) === 'Spices') - (aisleFor(b.key) === 'Spices')
			)
		}))
	);

	let visibleMatches = $derived(showAllMatches ? matchViews : matchViews.slice(0, 5));

	let filteredRecipes = $derived.by(() => {
		const tokens = query
			.trim()
			.toLowerCase()
			.split(/\s+/)
			.filter(Boolean);
		return index.filter((recipe) => {
			const category = recipe.group || 'Other';
			if (activeCategory !== 'all' && category !== activeCategory) return false;
			return tokens.every((token) => recipe.searchText.includes(token));
		});
	});

	let haveSearch = $derived(
		searchRecipesByHave(
			index,
			haveInput,
			{ ...Object.fromEntries(index.map((recipe) => [recipe.idx, dietVariant(recipe)])), ...haveVariantChoices },
			havePrepChoices
		)
	);
	let visibleHaveResults = $derived(
		showAllHave ? haveSearch.results : haveSearch.results.slice(0, 6)
	);

	function toggleFromPicker(idx, checked) {
		showAllMatches = false;
		if (checked) {
			if (!selectedSet.has(idx)) selected = [...selected, makeSelectionEntry(idx)];
		} else {
			selected = selected.filter((entry) => entry.idx !== idx);
		}
	}

	async function addRecipe(idx, variantId, prepId) {
		if (selectedSet.has(idx)) return;
		selected = [...selected, makeSelectionEntry(idx, variantId, prepId)];
		await tick();
		document.getElementById(`chip-remove-${idx}`)?.focus({ preventScroll: true });
	}

	/* Stays on this list, so several can be added in a row. Tapping again takes it off. */
	function toggleFromHave(idx, variantId, prepId) {
		selected = selectedSet.has(idx)
			? selected.filter((entry) => entry.idx !== idx)
			: [...selected, makeSelectionEntry(idx, variantId, prepId)];
	}


	async function removeRecipe(idx) {
		selected = selected.filter((entry) => entry.idx !== idx);
		showAllMatches = false;
		await tick();
		const picker = document.getElementById(`pick-${idx}`);
		if (picker && picker.offsetParent !== null) picker.focus();
		else searchInput?.focus();
	}

	function setVariant(idx, variantId) {
		selected = selected.map((entry) =>
			entry.idx === idx ? { ...entry, variantId } : entry
		);
	}

	function setPreparation(idx, prepId) {
		selected = selected.map((entry) =>
			entry.idx === idx ? { ...entry, prepId, pot: undefined } : entry
		);
	}

	function setPot(idx, pot) {
		selected = selected.map((entry) => (entry.idx === idx ? { ...entry, pot: pot || undefined } : entry));
	}

	function setIngredientChoice(idx, id, optionIndex) {
		selected = selected.map((entry) =>
			entry.idx === idx
				? {
						...entry,
						choices: { ...(entry.choices || {}), [id]: optionIndex }
					}
				: entry
		);
	}

	function setSelectedServings(idx, value) {
		const numeric = Number(value);
		if (!Number.isFinite(numeric)) return;
		const servings = clampServings(numeric);
		selected = selected.map((entry) =>
			entry.idx === idx ? { ...entry, servings } : entry
		);
	}

	function adjustSelectedServings(idx, delta) {
		const entry = selected.find((item) => item.idx === idx);
		if (!entry) return;
		setSelectedServings(idx, Number(entry.servings) + delta);
	}

	async function clearSelection() {
		selected = [];
		showAllMatches = false;
		await tick();
		searchInput?.focus();
	}

	async function clearQuery() {
		query = '';
		await tick();
		searchInput?.focus();
	}

	let copyStatus = $state('idle');
	let copyTimer;

	async function copyList() {
		const names = selectedRecipes.map((recipe) => `${recipe.title} (serves ${recipe.servings})`);
		try {
			await navigator.clipboard.writeText(`${names.join('\n')}\n\n${shoppingText(shopping)}`);
			copyStatus = 'copied';
		} catch {
			copyStatus = 'error';
		}
		clearTimeout(copyTimer);
		copyTimer = setTimeout(() => (copyStatus = 'idle'), 2200);
	}

	function printSelection() {
		if (typeof window !== 'undefined') window.print();
	}

</script>

<SiteHeader active="plan" />

{#snippet increases(rows)}
	<ul class="increase-list">
		{#each rows as row (row.key)}
			<li>
				<strong>{row.label}</strong>
				{#if row.more === 'As needed'}
					a little more
				{:else}
					{row.more} more, {row.total} in all
				{/if}
			</li>
		{/each}
	</ul>
{/snippet}

<main class="planner container">
	<div class="planner-screen no-print">
		<header class="page-top">
			<h1>Shopping list</h1>
		</header>

		<div class="mode-switch" role="group" aria-label="Planner mode">
			<button
				class="mode-switch__button"
				class:is-active={mode === 'overlap'}
				type="button"
				aria-pressed={mode === 'overlap'}
				onclick={() => (mode = 'overlap')}
			>
				<span class="mode-switch__title">Build from recipes</span>
			</button>
			<button
				class="mode-switch__button"
				class:is-active={mode === 'have'}
				type="button"
				aria-pressed={mode === 'have'}
				onclick={() => (mode = 'have')}
			>
				<span class="mode-switch__title">Use what I have</span>
			</button>
		</div>

		{#if !ready}
			<p class="loading-note" role="status">Preparing your selection…</p>
		{:else if mode === 'overlap'}
			{#if selected.length > 0}
			<section class="selection-bar" aria-labelledby="selection-title">
				<div class="selection-bar__head">
					<div>
						<h2 id="selection-title">
							{selected.length}
							{selected.length === 1 ? 'recipe' : 'recipes'} on the list
						</h2>
					</div>
					{#if selected.length > 0}
						<button class="btn btn--quiet btn--small" type="button" onclick={clearSelection}>
							Clear all
						</button>
					{/if}
				</div>

				{#if selected.length > 0}
					<ul class="selection-recipes" aria-label="Selected recipes">
						{#each selectedRecipes as recipe (recipe.id)}
							{@const choices = recipe.lines.filter((line) => line.options.length > 1)}
							<li class="selection-recipe">
								<div class="selection-recipe__main">
									<a class="selection-recipe__title" href="{base}/{recipe.listName}/{recipe.slug}?list">{recipe.title}</a>
									<div class="selection-recipe__controls">
										{#if recipe.variants.length > 1}
											<label class="selection-control">
												<span class="selection-control__label">Version</span>
												<select
													class="selection-control__select"
													value={recipe.variantId}
													onchange={(event) =>
														setVariant(recipe.idx, event.currentTarget.value)}
												>
													{#each recipe.variants as variant}
														<option value={variant.id}>{variant.label}</option>
													{/each}
												</select>
											</label>
										{/if}
										{#if recipe.preparations.length > 1}
											<label class="selection-control">
												<span class="selection-control__label">Method</span>
												<select
													class="selection-control__select"
													value={recipe.prepId}
													onchange={(event) =>
														setPreparation(recipe.idx, event.currentTarget.value)}
												>
													{#each recipe.preparations as preparation}
														<option value={preparation.id}>{preparation.label}</option>
													{/each}
												</select>
											</label>
										{/if}
										{#if recipe.cookware.length > 1}
											<label class="selection-control">
												<span class="selection-control__label">Cook it in</span>
												<select
													class="selection-control__select"
													value={recipe.pot || ''}
													onchange={(event) => setPot(recipe.idx, event.currentTarget.value)}
												>
													{#each recipe.cookware as way}
														<option value={way.pot || ''}>{way.label}</option>
													{/each}
												</select>
											</label>
										{/if}
										{#if recipe.baseServings}
											<div class="selection-control">
												<span class="selection-control__label">Servings</span>
												<div
													class="servings-stepper"
													role="group"
													aria-label="Servings for {recipe.title}"
												>
													<button
														type="button"
														onclick={() => adjustSelectedServings(recipe.idx, -1)}
														disabled={recipe.servings <= 1}
														aria-label="Decrease servings for {recipe.title}"
													>
														−
													</button>
													<input
														type="number"
														min="1"
														max="24"
														step="1"
														value={recipe.servings}
														aria-label="Servings for {recipe.title}"
														onchange={(event) =>
															setSelectedServings(recipe.idx, event.currentTarget.value)}
													/>
													<button
														type="button"
														onclick={() => adjustSelectedServings(recipe.idx, 1)}
														disabled={recipe.servings >= 24}
														aria-label="Increase servings for {recipe.title}"
													>
														+
													</button>
												</div>
											</div>
										{/if}
									</div>
									{#if choices.length > 0}
										<details class="selection-choices">
											<summary>
												Ingredient choices <span>{choices.length}</span>
											</summary>
											<ul class="selection-choices__list">
												{#each choices as line (line.id)}
													<li>
														<IngredientChoice
															{line}
															onSelect={(option) => setIngredientChoice(recipe.idx, line.id, option)}
														/>
													</li>
												{/each}
											</ul>
										</details>
									{/if}
									{#if diet === 'gluten-free' && !isGlutenFree(recipe, recipe.variantId)}
										<p class="selection-recipe__warning">
											This version has gluten.
											<button type="button" onclick={() => setVariant(recipe.idx, 'gluten-free')}>
												Switch to gluten-free
											</button>
										</p>
									{/if}
									{#if recipe.variantNote}
										<p class="selection-recipe__note">{recipe.variantNote}</p>
									{/if}
								</div>
								<button
									id="chip-remove-{recipe.idx}"
									class="selection-recipe__remove"
									type="button"
									onclick={() => removeRecipe(recipe.idx)}
									aria-label="Remove {recipe.title}"
								>
									<svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
										<path
											d="m4 4 8 8M12 4l-8 8"
											fill="none"
											stroke="currentColor"
											stroke-width="1.6"
											stroke-linecap="round"
										/>
									</svg>
								</button>
							</li>
						{/each}
					</ul>
				{/if}

				{#if selected.length > 0}
					<div class="shopping">
						<div class="shopping__head">
							<div>
								<h3 class="shopping__title">Shopping checklist</h3>
								<p class="shopping__meta">
									{tickedCount} of {shopping.total} ticked. 
								</p>
							</div>
							<div class="shopping__actions">
								<a class="btn btn--primary" href="{base}/shop">Start shopping</a>
								<ShareList className="shopping__toggle" />
								<button class="shopping__toggle" type="button" onclick={copyList}>
									{copyStatus === 'copied' ? 'Copied' : copyStatus === 'error' ? 'Copy failed' : 'Copy list'}
								</button>
								<button class="shopping__toggle" type="button" onclick={printSelection}>Print list</button>
								<button
									class="shopping__toggle"
									type="button"
									aria-expanded={showSelectionList}
									aria-controls="selection-shopping"
									onclick={() => (showSelectionList = !showSelectionList)}
								>
									{showSelectionList ? 'Hide list' : 'Show list'}
								</button>
								<span class="visually-hidden" aria-live="polite">
									{copyStatus === 'copied'
										? 'Shopping list copied.'
										: copyStatus === 'error'
											? 'Could not copy the shopping list.'
											: ''}
								</span>
							</div>
						</div>

						{#if showSelectionList}
							<div id="selection-shopping">
								<ShoppingChecklist summary={shopping} {ticks} onToggle={(item) => (ticks = toggleTick(ticks, item))} />
							</div>
						{/if}
					</div>
				{/if}
			</section>
			{/if}

			<div class="planner-grid">
				<aside class="panel picker" aria-labelledby="picker-title">
					<header class="panel__head">
						<div>
							<h2 id="picker-title">Choose recipes</h2>
						</div>
					</header>

					<div class="category-filter">
						<p class="field-label" id="category-filter-label">Browse by category</p>
						<div class="category-filter__list" role="group" aria-labelledby="category-filter-label">
							<button
								class="category-chip"
								class:is-active={activeCategory === 'all'}
								type="button"
								aria-pressed={activeCategory === 'all'}
								onclick={() => (activeCategory = 'all')}
							>
								All <span>{index.length}</span>
							</button>
							{#each categories as category}
								<button
									class="category-chip"
									class:is-active={activeCategory === category}
									type="button"
									aria-pressed={activeCategory === category}
									onclick={() => (activeCategory = category)}
								>
									{category} <span>{categoryCounts.get(category)}</span>
								</button>
							{/each}
						</div>
					</div>

					<label class="diet-toggle">
						<input
							type="checkbox"
							checked={diet === 'gluten-free'}
							onchange={(event) => (diet = event.currentTarget.checked ? 'gluten-free' : 'any')}
						/>
						<span>Cooking gluten-free</span>
					</label>

					<div class="picker__search">
						<label class="field-label" for="recipe-search">Search recipes or ingredients</label>
						<input
							id="recipe-search"
							class="search-input"
							type="search"
							bind:this={searchInput}
							bind:value={query}
							placeholder="Tofu, spinach, soup…"
							autocomplete="off"
						/>
						<p class="picker__status" aria-live="polite">
							{filteredRecipes.length} of {index.length} recipes
							{#if activeCategory !== 'all'}· {activeCategory}{/if}
						</p>
					</div>

					{#if filteredRecipes.length === 0}
						<div class="empty empty--picker">
							<p>
								No recipes in {activeCategory === 'all' ? 'the index' : activeCategory} match
								“{query.trim() || 'your search'}”. Try an ingredient, a recipe name, or another
								category.
							</p>
							<div class="empty__actions">
								{#if query.trim()}
									<button class="btn btn--secondary btn--small" type="button" onclick={clearQuery}>
										Clear search
									</button>
								{/if}
								{#if activeCategory !== 'all'}
									<button
										class="btn btn--secondary btn--small"
										type="button"
										onclick={() => (activeCategory = 'all')}
									>
										Show all categories
									</button>
								{/if}
							</div>
						</div>
					{:else}
						<ul class="picker-list" aria-label="Recipes">
							{#each filteredRecipes as recipe (recipe.id)}
								{@const impact =
									selected.length > 0 && !selectedSet.has(recipe.idx)
										? impacts.get(recipe.idx)
										: null}
								{@const image = getRecipeImage(recipe.listName, recipe.slug)}
								<li class="picker-item">
									<div class="picker-entry">
										<label class="picker-row" class:is-selected={selectedSet.has(recipe.idx)}>
											<input
												id="pick-{recipe.idx}"
												type="checkbox"
												checked={selectedSet.has(recipe.idx)}
												onchange={(event) => toggleFromPicker(recipe.idx, event.currentTarget.checked)}
											/>
											{#if image}
												<span class="picker-row__media">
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
											<span class="picker-row__body">
												<span class="picker-row__title">{recipe.title}</span>
												<span class="picker-row__meta">
													{recipe.group || 'Recipe'} · {recipe.ingredients.filter((x) => !x.fromSteps).length} ingredients
												</span>
												{#if requiredEquipmentLabels(recipe.equipment)}
													<span class="picker-row__equipment">
														Needs: {requiredEquipmentLabels(recipe.equipment)}
													</span>
												{/if}
												{#if impact}
													<span class="picker-row__impact" class:is-clear={impact.newCount === 0}>
														{impact.newCount === 0
															? 'No new ingredients'
															: `+${impact.newCount} new ${impact.newCount === 1 ? 'ingredient' : 'ingredients'}`}
													</span>
												{/if}
											</span>
										</label>
										<PreviewToggle
											open={openPickerPreview === recipe.idx}
											controls="picker-preview-{recipe.idx}"
											title={recipe.title}
											onclick={() => togglePreview('picker', recipe.idx)}
										/>
									</div>
									{#if openPickerPreview === recipe.idx}
										<div class="picker-item__preview">
											<RecipePreview recipe={recipe} id="picker-preview-{recipe.idx}" compact />
										</div>
									{/if}
								</li>
							{/each}
						</ul>
					{/if}
				</aside>

				<div class="results">
					{#if selected.length === 0}
						<div class="empty-state">
							<p>Tick a recipe to start your list.</p>
						</div>
					{:else}
						<section class="panel suggestions" aria-labelledby="suggestions-title">
							<header class="panel__head">
								<div>
									<h2 id="suggestions-title">More recipes for your list</h2>
								</div>
								<p class="panel__count">
									{matches.length}
									{matches.length === 1 ? 'recipe shares' : 'recipes share'} an ingredient
								</p>
							</header>
							<p class="suggestions__hint">
								Fewest new ingredients first. Not counting {PANTRY_DESCRIPTION}.
							</p>

							{#if matchViews.length === 0}
								<div class="empty">
									<p>No other recipe shares an ingredient with your list yet.</p>
								</div>
							{:else}
								<ol class="suggest-list">
									{#each visibleMatches as match (match.recipe.id)}
										<SuggestRow
											recipe={match.recipe}
											id="match-preview-{match.recipe.idx}"
											open={openMatchPreview === match.recipe.idx}
											onToggle={() => togglePreview('match', match.recipe.idx)}
											onAdd={() => addRecipe(match.recipe.idx, match.recipe.variantId)}
										>
											{#snippet why()}
												<strong>{match.newCount === 0 ? 'Nothing new to buy' : `${match.newCount} new`}</strong>{#if match.coveredCount > 0}, uses {match.coveredCount} on your list{/if}{#if match.recipe.variantId !== match.recipe.variants[0].id}<br />{match.recipe.variantLabel} version{/if}
											{/snippet}
											{#if match.newLines.length > 0}
												<div class="new-block">
													<p class="new-block__title">New to your list</p>
													<ul class="new-lines">
														{#each match.newLines as line}
															<li>{line}</li>
														{/each}
													</ul>
												</div>
											{/if}
											{#if match.increases.length > 0}
												<div class="more-block">
													<p class="more-block__title">More of what you’re already buying</p>
													{@render increases(match.increases)}
												</div>
											{/if}
											{#if match.possibleCount > 0}
												<p class="more-block">A swap would use {match.possibleCount} more from your list.</p>
											{/if}
										</SuggestRow>
									{/each}
								</ol>

								{#if matchViews.length > 5}
									<button
										class="btn btn--quiet show-all"
										type="button"
										onclick={() => (showAllMatches = !showAllMatches)}
										aria-expanded={showAllMatches}
									>
										{showAllMatches
											? 'Show fewer matches'
											: `Show all ${matchViews.length} matches`}
									</button>
								{/if}
							{/if}
						</section>

					{/if}
				</div>
			</div>
		{:else}
			<section class="have-panel" aria-labelledby="have-title">
				<header class="panel__head">
					<div>
						<h2 id="have-title">What do you need to use?</h2>
					</div>
				</header>

				<div class="have-grid">
					<div class="have-entry">
						<label class="visually-hidden" for="have-input">Ingredients you need to use</label>
						<textarea
							id="have-input"
							class="have-input"
							rows="4"
							bind:value={haveInput}
							oninput={() => (showAllHave = false)}
							placeholder={'16 oz mushrooms\nspinach\n2 cups broth\ntofu'}
						></textarea>
						<p class="have-entry__hint">
							One per line. Add an amount to see what would be left over.
						</p>

						{#if haveSearch.items.length > 0 || haveSearch.unmatched.length > 0}
							<div class="have-parsed" aria-live="polite">
								{#if haveSearch.items.length > 0}
									<p class="have-entry__hint">Reading: {haveSearch.items.map((item) => item.label).join(', ')}</p>
								{/if}
								{#if haveSearch.unmatched.length > 0}
									<p class="have-parsed__unmatched">
										Couldn’t read: {haveSearch.unmatched.join(', ')}
									</p>
								{/if}
							</div>
						{/if}
					</div>

					<div class="have-results" aria-live="polite">
						{#if haveSearch.results.length === 0}
							<div class="empty-state have-empty">
								{#if haveSearch.items.length === 0}
									<p>Recipes that use them will show up here.</p>
								{:else}
									<h2>No recipes use those ingredients</h2>
									<p>
										Try a different ingredient name, or check the reading list for lines we
										couldn’t match.
									</p>
								{/if}
							</div>
						{:else}
							<div class="have-results__head">
								<h2>{haveSearch.results.length} {haveSearch.results.length === 1 ? 'recipe' : 'recipes'}</h2>
								{#if selected.length > 0}
									<button class="btn btn--quiet btn--small" type="button" onclick={() => (mode = 'overlap')}>
										{selected.length} on your list
									</button>
								{/if}
							</div>

							<ol class="suggest-list">
								{#each visibleHaveResults as result (result.recipe.id)}
									<SuggestRow
										recipe={result.recipe}
										id="have-preview-{result.recipe.idx}"
										open={openHavePreview === result.recipe.idx}
										onToggle={() => togglePreview('have', result.recipe.idx)}
										added={selectedSet.has(result.recipe.idx)}
										onAdd={() => toggleFromHave(result.recipe.idx, result.variantId, result.preparationId)}
									>
										{#snippet why()}
											{#each result.matched as match}
												<span class="uses">{#if result.totalInputCount > 1}<strong>{match.label}</strong> {usesText(match.text)}{:else}{match.text.replaceAll(' (weight)', '').replace(' · ', ', ')}{/if}</span>
											{/each}
										{/snippet}
										{#if result.recipe.variants.length > 1 || result.recipe.preparations.length > 1}
									<div class="choices">
										{#if result.recipe.variants.length > 1}
											<label>
												<span>Variant</span>
												<select
													value={result.variantId}
													onchange={(event) => {
														haveVariantChoices = { ...haveVariantChoices, [result.recipe.idx]: event.currentTarget.value };
														setVariant(result.recipe.idx, event.currentTarget.value); // if it's already on the list
													}}
												>
													{#each result.recipe.variants as variant}
														<option value={variant.id}>{variant.label}</option>
													{/each}
												</select>
											</label>
										{/if}
										{#if result.recipe.preparations.length > 1}
											<label>
												<span>Preparation</span>
												<select
													value={result.preparationId}
													onchange={(event) => {
														havePrepChoices = { ...havePrepChoices, [result.recipe.idx]: event.currentTarget.value };
														setPreparation(result.recipe.idx, event.currentTarget.value); // if it's already on the list
													}}
												>
													{#each result.recipe.preparations as preparation}
														<option value={preparation.id}>{preparation.label}</option>
													{/each}
												</select>
											</label>
										{/if}
									</div>
										{/if}
										<RecipePreview recipe={result.recipe} compact />
									</SuggestRow>
								{/each}
							</ol>

							{#if haveSearch.results.length > 6}
								<button
									class="btn btn--quiet show-all"
									type="button"
									onclick={() => (showAllHave = !showAllHave)}
									aria-expanded={showAllHave}
								>
									{showAllHave
										? 'Show fewer recipes'
										: `Show all ${haveSearch.results.length} recipes`}
								</button>
							{/if}
						{/if}
					</div>
				</div>
			</section>
		{/if}
	</div>

	{#if ready && mode === 'overlap' && selected.length > 0}
		<section class="print-sheet" aria-label="Printable shopping checklist">
			<h1>Shopping checklist</h1>
			<p class="print-sheet__meta">
				{selectedRecipes.map((recipe) => `${recipe.title} (serves ${recipe.servings})`).join(' · ')}
			</p>
			<div class="print-sheet__aisles">
				{#each groupByAisle(shopping) as group (group.title)}
					<section>
						<h2>{group.title}</h2>
						<ul>
							{#each group.items as item (item.key)}
								<li>
									<span class="print-box">{isTicked(ticks, item) ? '✓' : ''}</span>
									<span>
										<strong>{item.label}</strong>
										{[item.amount, item.about, ...item.detail].filter(Boolean).join(' · ')}{item.optional ? ' (optional)' : ''}
									</span>
								</li>
							{/each}
						</ul>
					</section>
				{/each}
			</div>
		</section>
	{/if}
</main>

<SiteFooter />

<style>
	.loading-note {
		padding-block: var(--space-6);
		color: var(--ink-soft);
	}

	.selection-bar {
		display: grid;
		gap: var(--space-3);
		padding-block: var(--space-5);
		border-bottom: 1px solid var(--line);
	}

	.selection-bar__head {
		display: flex;
		align-items: end;
		justify-content: space-between;
		gap: var(--space-4);
	}

	.selection-bar__head h2 {
		margin-top: 2px;
		font-size: var(--text-2xl);
	}

	.mode-switch {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-2);
		padding-block: var(--space-4);
		border-bottom: 1px solid var(--line);
	}

	.mode-switch__button {
		display: grid;
		gap: 4px;
		justify-items: start;
		align-content: center;
		min-height: 44px;
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--paper-raised);
		color: var(--ink);
		text-align: left;
		cursor: pointer;
		transition:
			background-color var(--duration) var(--ease-out),
			border-color var(--duration) var(--ease-out),
			color var(--duration) var(--ease-out);
	}

	.mode-switch__button:hover {
		background: var(--green-tint);
		border-color: var(--green);
	}

	.mode-switch__button.is-active {
		background: var(--green);
		border-color: var(--green);
		color: var(--paper-raised);
	}

	.mode-switch__title {
		font-size: var(--text-sm);
		font-weight: 600;
		line-height: 1.2;
	}

	.selection-recipes {
		display: grid;
		list-style: none;
		padding: 0;
		margin: 0;
		border-top: 1px solid var(--line-strong);
	}

	.selection-recipe {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: var(--space-3);
		align-items: start;
		padding-block: var(--space-3);
		border-bottom: 1px solid var(--line);
	}

	.selection-recipe__main {
		display: grid;
		gap: var(--space-2);
		min-width: 0;
	}

	.selection-recipe__title {
		font-family: var(--font-display);
		font-size: var(--text-xl);
		font-weight: 600;
		line-height: 1.2;
		letter-spacing: -0.01em;
		text-wrap: pretty;
	}

	.selection-recipe__controls {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: var(--space-3) var(--space-5);
	}

	.selection-control {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.selection-control__label {
		color: var(--ink-faint);
		font-size: var(--text-xs);
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.selection-control__select {
		min-height: 44px;
		padding: 0 var(--space-3);
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--paper-raised);
		color: var(--ink);
		font-size: var(--text-sm);
		font-weight: 600;
	}

	.selection-recipe__note {
		max-width: 70ch;
		color: var(--ink-faint);
		font-size: var(--text-xs);
		line-height: 1.45;
	}

	.selection-choices summary {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 44px;
		color: var(--green);
		font-size: var(--text-xs);
		font-weight: 600;
		cursor: pointer;
	}

	.selection-choices summary span {
		color: var(--ink-faint);
		font-weight: 500;
	}

	.selection-choices summary:hover {
		color: var(--green-deep);
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.selection-choices__list {
		display: grid;
		gap: var(--space-2);
		list-style: none;
		padding: var(--space-2) 0 var(--space-1);
		margin: 0;
	}

	.selection-choices__list li {
		color: var(--ink-soft);
		font-size: var(--text-sm);
		line-height: 1.5;
	}

	.selection-recipe__remove {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 44px;
		height: 44px;
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--paper-raised);
		color: var(--ink-soft);
	}

	.selection-recipe__remove .icon {
		--od-icon-size: 14px;
	}

	.selection-recipe__remove:hover {
		background: var(--tomato-tint);
		border-color: var(--tomato);
		color: var(--tomato);
	}

	.shopping {
		display: grid;
		gap: var(--space-3);
		padding-top: var(--space-5);
		border-top: 1px solid var(--line);
	}

	.shopping__head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-4);
	}

	.shopping__title {
		font-family: var(--font-display);
		font-size: var(--text-2xl);
		font-weight: 600;
		line-height: 1.15;
		letter-spacing: -0.015em;
	}

	.shopping__meta {
		margin-top: 2px;
		color: var(--ink-faint);
		font-size: var(--text-xs);
		line-height: 1.5;
	}

	.shopping__actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
	}

	.shopping__actions :global(.shopping__toggle) {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: 0 0 auto;
		min-height: 44px;
		padding: 0 var(--space-2);
		border: 0;
		background: transparent;
		color: var(--green);
		font-size: var(--text-sm);
		font-weight: 600;
		text-decoration: underline;
		text-underline-offset: 3px;
		cursor: pointer;
	}

	.shopping__actions :global(.shopping__toggle:hover) {
		color: var(--green-deep);
	}

	.have-panel {
		padding-top: var(--space-6);
	}

	.have-panel > .panel__head {
		padding-top: var(--space-4);
		border-top: 2px solid var(--ink);
	}

	.have-grid {
		display: grid;
		grid-template-columns: 340px minmax(0, 1fr);
		gap: var(--space-7);
		align-items: start;
		padding-top: var(--space-5);
	}

	.have-entry {
		display: grid;
		gap: var(--space-2);
		min-width: 0;
	}

	.have-input {
		width: 100%;
		padding: var(--space-3);
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--paper-raised);
		color: var(--ink);
		font-family: var(--font-body);
		font-size: 1rem;
		line-height: 1.6;
		resize: vertical;
	}

	.have-input::placeholder {
		color: var(--ink-faint);
		opacity: 1;
	}

	.have-input:hover {
		border-color: var(--green);
	}

	.have-entry__hint {
		color: var(--ink-faint);
		font-size: var(--text-xs);
		line-height: 1.5;
	}

	.have-parsed {
		display: grid;
		gap: var(--space-2);
		padding-top: var(--space-3);
		border-top: 1px solid var(--line);
	}

	.have-parsed__unmatched {
		color: var(--tomato);
		font-size: var(--text-xs);
		line-height: 1.5;
	}

	.have-results {
		min-width: 0;
	}

	.have-empty {
		margin-top: 0;
	}

	.have-results__head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		box-sizing: content-box;
		min-height: 44px;
		padding-bottom: var(--space-4);
		border-bottom: 2px solid var(--ink);
	}

	.have-results__head h2 {
		margin-top: 2px;
		font-size: var(--text-2xl);
	}

	.planner-grid {
		display: grid;
		grid-template-columns: 340px minmax(0, 1fr);
		gap: var(--space-7);
		align-items: start;
		padding-top: var(--space-6);
	}

	.panel {
		padding-top: var(--space-4);
		border-top: 2px solid var(--ink);
		min-width: 0;
	}

	.panel__head {
		display: flex;
		align-items: end;
		justify-content: space-between;
		gap: var(--space-4);
	}

	.panel__head h2 {
		margin-top: 2px;
		font-size: var(--text-2xl);
	}

	.panel__count {
		color: var(--ink-faint);
		font-size: var(--text-xs);
		text-align: right;
		max-width: 16ch;
	}

	.field-label {
		display: block;
		margin-bottom: var(--space-2);
		color: var(--ink);
		font-size: var(--text-sm);
		font-weight: 600;
	}

	.category-filter {
		margin-top: var(--space-4);
	}

	.category-filter__list {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}

	.category-chip {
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
		line-height: 1.2;
		transition:
			background-color var(--duration) var(--ease-out),
			border-color var(--duration) var(--ease-out),
			color var(--duration) var(--ease-out);
	}

	.category-chip span {
		color: var(--ink-faint);
		font-size: var(--text-xs);
		font-variant-numeric: tabular-nums;
	}

	.category-chip:hover {
		background: var(--green-tint);
		border-color: var(--green);
	}

	.category-chip.is-active {
		background: var(--green);
		border-color: var(--green);
		color: var(--paper-raised);
	}

	.category-chip.is-active span {
		color: var(--paper-raised);
		opacity: 0.85;
	}

	.empty__actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}

	.picker__search {
		margin-top: var(--space-4);
	}

	.search-input {
		width: 100%;
		min-height: 44px;
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--paper-raised);
		color: var(--ink);
		font-size: 1rem;
		line-height: 1.4;
	}

	.search-input::placeholder {
		color: var(--ink-faint);
		opacity: 1;
	}

	.search-input:hover {
		border-color: var(--green);
	}

	.picker__status {
		margin-top: var(--space-2);
		color: var(--ink-faint);
		font-size: var(--text-xs);
		font-variant-numeric: tabular-nums;
	}

	.picker-list {
		list-style: none;
		padding: 0;
		margin: var(--space-2) 0 0;
		max-height: 500px;
		overflow-y: auto;
		border-top: 1px solid var(--line-strong);
		overscroll-behavior: contain;
	}

	.picker-list li + li {
		border-top: 1px solid var(--line);
	}

	.picker-entry {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: var(--space-2);
		align-items: start;
	}

	.picker-item__preview {
		padding: 0 var(--space-2) var(--space-2);
	}

	.picker-row {
		display: flex;
		align-items: flex-start;
		gap: var(--space-3);
		min-height: 58px;
		padding: var(--space-2);
		cursor: pointer;
		transition: background-color var(--duration) var(--ease-out);
	}

	.picker-row:hover {
		background: var(--green-tint);
	}

	.picker-row.is-selected {
		background: var(--green-tint);
	}

	.picker-row input {
		flex: 0 0 auto;
		width: 20px;
		height: 20px;
		margin: 2px 0 0;
		accent-color: var(--green);
		cursor: pointer;
	}

	.picker-row__media {
		flex: 0 0 auto;
		width: 44px;
		height: 56px;
		border: 1px solid var(--line);
		background: var(--paper);
		overflow: hidden;
	}

	.picker-row__media img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.picker-row__body {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.picker-row__title {
		font-family: var(--font-display);
		font-size: 1.12rem;
		font-weight: 500;
		line-height: 1.22;
		letter-spacing: -0.008em;
		text-wrap: pretty;
	}

	.picker-row__meta {
		color: var(--ink-faint);
		font-size: var(--text-xs);
		line-height: 1.4;
	}

	.picker-row__equipment {
		color: var(--ink-soft);
		font-size: var(--text-xs);
		line-height: 1.4;
		overflow-wrap: anywhere;
	}

	.picker-row__impact {
		color: var(--amber);
		font-size: var(--text-xs);
		font-weight: 600;
		line-height: 1.4;
	}

	.picker-row__impact.is-clear {
		color: var(--green-deep);
	}

	.suggestions__hint {
		max-width: 72ch;
		margin-top: var(--space-2);
		color: var(--ink-soft);
		font-size: var(--text-sm);
		line-height: 1.5;
	}

	.new-block {
		margin-top: var(--space-3);
		padding: var(--space-3);
		border-radius: var(--radius);
		background: var(--amber-tint);
	}

	.new-block__title {
		color: var(--amber);
		font-size: var(--text-xs);
		font-weight: 700;
		letter-spacing: 0.06em;
		line-height: 1.4;
		text-transform: uppercase;
	}

	.new-lines {
		display: grid;
		gap: 4px;
		list-style: none;
		padding: 0;
		margin-top: 6px;
		color: var(--ink);
		font-size: var(--text-sm);
		line-height: 1.5;
	}

	.new-lines li {
		position: relative;
		padding-left: 14px;
		overflow-wrap: anywhere;
	}

	.new-lines li::before {
		content: '';
		position: absolute;
		left: 0;
		top: 0.6em;
		width: 5px;
		height: 5px;
		border-radius: 50%;
		background: var(--tomato);
	}

	.show-all {
		margin-top: var(--space-2);
	}

	.empty {
		display: grid;
		gap: var(--space-2);
		justify-items: start;
		margin-top: var(--space-4);
		padding-block: var(--space-4);
		border-top: 1px solid var(--line-strong);
		color: var(--ink-soft);
		font-size: var(--text-sm);
	}

	.empty--picker {
		border-top: 1px solid var(--line);
	}

	.empty-state {
		display: grid;
		gap: var(--space-3);
		padding-top: var(--space-5);
		border-top: 2px solid var(--ink);
		max-width: 56ch;
	}

	.empty-state h2 {
		font-size: var(--text-3xl);
	}

	.empty-state p {
		color: var(--ink-soft);
		font-size: var(--text-lg);
		line-height: 1.6;
	}

	@media (max-width: 980px) {
		.planner-grid,
		.have-grid {
			grid-template-columns: minmax(0, 1fr);
			gap: var(--space-6);
		}

		.picker-list {
			max-height: 360px;
		}
	}

	@media (max-width: 600px) {
		.selection-bar__head {
			align-items: start;
		}

		.panel__head {
			align-items: start;
		}

		.panel__count {
			padding-top: 4px;
		}

		.planner-grid {
			gap: var(--space-5);
		}
	}

	.selection-recipe__warning {
		color: var(--tomato);
		font-size: var(--text-sm);
	}

	.selection-recipe__warning button {
		min-height: 44px;
		border: 0;
		background: none;
		color: var(--green);
		font: inherit;
		font-weight: 600;
		text-decoration: underline;
		cursor: pointer;
	}

	.diet-toggle {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-height: 44px;
		margin-top: var(--space-3);
		font-size: var(--text-sm);
		font-weight: 600;
		cursor: pointer;
	}

	.diet-toggle input {
		width: 20px;
		height: 20px;
		margin: 0;
		accent-color: var(--green);
	}

	.more-block {
		margin-top: var(--space-3);
		color: var(--ink-soft);
		font-size: var(--text-sm);
		line-height: 1.5;
	}

	.more-block__title {
		color: var(--green-deep);
		font-weight: 700;
	}

	.increase-list {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.increase-list strong {
		color: var(--ink);
	}

	.print-sheet {
		display: none;
	}

	@media print {
		.print-sheet {
			font-size: 11pt;
			line-height: 1.35;
		}

		.print-sheet h1 {
			font-size: 20pt;
		}

		.print-sheet__meta {
			margin-block: 4pt 12pt;
		}

		.print-sheet__aisles {
			columns: 2;
			column-gap: 24pt;
		}

		.print-sheet h2 {
			padding-bottom: 2pt;
			border-bottom: 1pt solid #000;
			font-size: 13pt;
			break-after: avoid;
		}

		.print-sheet section {
			margin-bottom: 12pt;
		}

		.print-sheet ul {
			margin: 0;
			padding: 0;
			list-style: none;
		}

		.print-sheet li {
			display: grid;
			grid-template-columns: 12pt minmax(0, 1fr);
			gap: 7pt;
			padding-block: 3pt;
			break-inside: avoid;
		}

		.print-box {
			width: 11pt;
			height: 11pt;
			margin-top: 2pt;
			border: 1pt solid #000;
			font-size: 9pt;
			line-height: 1;
			text-align: center;
		}
	}

	/* Phones: less scrolling. */
	@media (max-width: 720px) {
		.mode-switch {
			padding-block: 0 var(--space-3);
		}

		.selection-bar {
			gap: var(--space-2);
			padding-block: var(--space-2);
		}

		.selection-bar__head {
			align-items: center;
		}

		.selection-bar__head h2,
		.panel__head h2,
		.shopping__title {
			font-size: var(--text-xl);
		}

		.selection-recipe {
			gap: var(--space-2);
			padding-block: var(--space-2);
		}

		.selection-recipe__title {
			font-size: var(--text-lg);
		}

		.selection-recipe__controls {
			gap: var(--space-2);
		}

		.selection-control {
			display: grid;
			gap: 2px;
			justify-items: start;
		}

		.selection-control__select {
			max-width: 150px;
			padding: 0 var(--space-2);
		}

		.shopping__head {
			flex-direction: column;
			gap: var(--space-1);
		}

		.shopping__actions {
			align-items: center;
			justify-content: flex-start;
			gap: 0 var(--space-1);
		}

		.planner-grid {
			gap: var(--space-4);
			padding-top: var(--space-3);
		}

		.panel {
			padding-top: var(--space-3);
		}

		.category-filter,
		.picker__search {
			margin-top: var(--space-2);
		}

		.category-filter .field-label,
		.picker-row__equipment {
			display: none;
		}

		.category-filter__list {
			gap: 6px;
		}

		.category-chip {
			min-height: 40px;
			padding: 0 10px;
		}

		.diet-toggle {
			margin-top: var(--space-1);
		}

	}

	.suggest-list {
		margin: var(--space-2) 0 0;
		padding: 0;
		border-top: 1px solid var(--line-strong);
		list-style: none;
	}

	.uses {
		display: block;
	}

	.uses strong {
		color: var(--ink);
	}

	.choices {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-4);
	}

	.choices label {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		color: var(--ink-faint);
		font-size: var(--text-xs);
		font-weight: 600;
	}

	.choices select {
		min-height: 40px;
		padding: 0 var(--space-2);
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--paper-raised);
		color: var(--ink);
		font-size: var(--text-sm);
		font-weight: 600;
	}

	@media (max-width: 720px) {
		.have-panel,
		.have-grid {
			padding-top: var(--space-3);
		}

		.have-panel > .panel__head {
			padding-top: 0;
			border-top: 0;
		}

		.have-grid {
			gap: var(--space-4);
		}

		.have-results__head {
			padding-bottom: var(--space-1);
			border-bottom: 0;
		}

		.have-results__head h2 {
			font-size: var(--text-xl);
		}

		.new-block,
		.more-block {
			margin-top: 0;
		}

		.empty-state {
			padding-block: var(--space-3);
		}

		.empty-state p {
			font-size: var(--text-base);
		}
	}

	a.selection-recipe__title {
		color: var(--ink);
		text-decoration: underline;
		text-decoration-color: var(--line-strong);
		text-underline-offset: 3px;
	}

	a.selection-recipe__title:hover {
		color: var(--green-deep);
		text-decoration-color: currentColor;
	}
</style>
