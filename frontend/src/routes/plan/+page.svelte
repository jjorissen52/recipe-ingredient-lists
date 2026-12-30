<script>
	import { onMount, tick } from 'svelte';
	import { base } from '$app/paths';
	import SiteHeader from '$lib/components/SiteHeader.svelte';
	import SiteFooter from '$lib/components/SiteFooter.svelte';
	import SharedIngredient from '$lib/components/SharedIngredient.svelte';
	import IngredientChoice from '$lib/components/IngredientChoice.svelte';
	import RecipePreview from '$lib/components/RecipePreview.svelte';
	import { getRecipeImage } from '$lib/recipe-images.js';
	import {
		buildRecipeIndex,
		buildShoppingSummary,
		buildTerms,
		formatTermLabel,
		getMatches,
		getRecipeImpact,
		getSharedGroups,
		PANTRY_DESCRIPTION,
		parseServingCount,
		resolveIngredients,
		searchRecipesByHave,
		shoppingText
	} from '$lib/recipe-math.js';

	const SAVED_KEY = 'recipe-index:plan:v1';

	let { data } = $props();

	const index = buildRecipeIndex(data.recipes);
	const byId = new Map(index.map((recipe) => [recipe.id, recipe]));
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
	let includePantry = $state(false);
	let showAllMatches = $state(false);
	let showSelectionList = $state(true);
	let ready = $state(false);
	let searchInput = $state(null);
	let haveInput = $state('');
	let haveVariantChoices = $state({});
	let havePrepChoices = $state({});
	let showAllHave = $state(false);
	let openPickerPreview = $state(null);
	let openMatchPreview = $state(null);
	let openHavePreview = $state(null);

	function baseServingsFor(recipe) {
		return parseServingCount(recipe.servings) || 1;
	}

	function makeSelectionEntry(idx, variantId, prepId) {
		const recipe = index[idx];
		const variant =
			recipe.variants.find((option) => option.id === variantId) || recipe.variants[0];
		const preparation =
			recipe.preparations.find((option) => option.id === prepId) || recipe.preparations[0];
		return {
			idx,
			variantId: variant.id,
			prepId: preparation.id,
			servings: baseServingsFor(recipe),
			choices: {}
		};
	}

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

	const clampServings = (value) => Math.max(1, Math.min(24, Math.round(value)));

	/* Swaps are saved by ingredient name, so editing a recipe can't move them to another line. */
	function restoreEntry(saved) {
		const recipe = byId.get(saved?.id);
		if (!recipe) return null;
		const entry = makeSelectionEntry(recipe.idx, saved.variantId, saved.prepId);
		if (Number(saved.servings) > 0) entry.servings = clampServings(Number(saved.servings));
		for (const [id, option] of Object.entries(saved.choices || {})) {
			const source = recipe.ingredients.find((item) => item.id === id);
			if (source?.choices?.[option]) entry.choices[id] = Number(option);
		}
		return entry;
	}

	function loadSaved() {
		try {
			const saved = JSON.parse(window.localStorage.getItem(SAVED_KEY));
			return Array.isArray(saved) ? saved.map(restoreEntry).filter(Boolean) : [];
		} catch {
			return []; // Storage can be blocked; the planner still works without it.
		}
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
				restoreEntry({
					id,
					variantId: only ? param('variant') : null,
					prepId: only ? param('prep') : null,
					servings: only ? param('servings') : null,
					choices: only ? Object.fromEntries(pairs) : {}
				})
			)
			.filter(Boolean);

		// A recipe arriving by link joins the saved list and replaces its older entry.
		const entries = new Map(loadSaved().map((entry) => [entry.idx, entry]));
		for (const entry of added) entries.set(entry.idx, entry);
		selected = [...entries.values()];
		// Drop the link's settings, or a refresh would undo later changes.
		if (params.has('with')) {
			window.history.replaceState(window.history.state, '', window.location.pathname);
		}
		ready = true;
	});

	$effect(() => {
		if (!ready) return;
		const saved = selected.map(({ idx, ...entry }) => ({ id: index[idx].id, ...entry }));
		try {
			window.localStorage.setItem(SAVED_KEY, JSON.stringify(saved));
		} catch {
			// Keep the in-memory list if storage is blocked.
		}
	});

	let selectedRecipes = $derived(
		selected
			.map((entry) => {
				const baseRecipe = index[entry.idx];
				if (!baseRecipe) return null;
				const variant =
					baseRecipe.variants.find((option) => option.id === entry.variantId) ||
					baseRecipe.variants[0];
				const preparation =
					baseRecipe.preparations.find((option) => option.id === entry.prepId) ||
					baseRecipe.preparations[0];
				const baseServings = parseServingCount(baseRecipe.servings);
				const servings = Number(entry.servings) || baseServings || 1;
				const scale = baseServings && servings ? servings / baseServings : 1;
				const lines = resolveIngredients(baseRecipe, {
					variantId: variant.id,
					prepId: preparation.id,
					choices: entry.choices,
					scale
				});
				return {
					...baseRecipe,
					variantId: variant.id,
					variantLabel: variant.label,
					variantNote: variant.note,
					prepId: preparation.id,
					prepLabel: preparation.label,
					prepNote: preparation.note,
					equipment: preparation.equipment,
					steps: preparation.steps,
					baseServings,
					servings,
					scale,
					lines,
					terms: buildTerms(lines)
				};
			})
			.filter(Boolean)
	);
	let selectedSet = $derived(new Set(selected.map((entry) => entry.idx)));
	let shopping = $derived(buildShoppingSummary(selectedRecipes));
	let shared = $derived(getSharedGroups(selectedRecipes, includePantry));
	let matches = $derived(getMatches(index, selectedRecipes, includePantry));

	let impacts = $derived.by(() => {
		const map = new Map();
		if (selected.length === 0) return map;
		for (const recipe of index) {
			if (selectedSet.has(recipe.idx)) continue;
			map.set(recipe.idx, getRecipeImpact(recipe, selectedRecipes, includePantry));
		}
		return map;
	});

	let matchViews = $derived.by(() =>
		matches.map((match) => {
			const confirmed = match.coveredKeys.slice(0, 4);
			const possible = match.possibleKeys.slice(0, Math.max(0, 4 - confirmed.length));
			const newLines = [
				...new Set(match.newKeys.flatMap((key) => match.recipe.terms.get(key).uses.map((use) => use.text)))
			];
			return {
				...match,
				previewConfirmed: confirmed,
				previewPossible: possible,
				newLines,
				moreCount: match.coveredKeys.length + match.possibleKeys.length - confirmed.length - possible.length
			};
		})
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
		searchRecipesByHave(index, haveInput, haveVariantChoices, havePrepChoices)
	);
	let visibleHaveResults = $derived(
		showAllHave ? haveSearch.results : haveSearch.results.slice(0, 6)
	);

	let hiddenPantryLabel = $derived(
		`${shared.hiddenPantryCount} pantry ${shared.hiddenPantryCount === 1 ? 'basic' : 'basics'}`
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

	async function addFromHave(idx, variantId, prepId) {
		mode = 'overlap';
		await addRecipe(idx, variantId, prepId);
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
			entry.idx === idx ? { ...entry, prepId } : entry
		);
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
		const servings = Math.max(1, Math.min(24, Math.round(numeric)));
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

	function printPresence(row, recipes) {
		const included = [];
		const maybe = [];
		recipes.forEach((recipe, position) => {
			const status = row.presence[position];
			if (status === 'no') return;
			const term = recipe.terms.get(row.key);
			const lines = (term?.uses || []).map((use) => use.text).join('; ');
			const entry = lines ? `${recipe.title}: ${lines}` : recipe.title;
			if (status === 'yes') included.push(entry);
			else maybe.push(entry);
		});
		const parts = [];
		if (included.length) parts.push(`Included — ${included.join(' | ')}`);
		if (maybe.length) parts.push(`Maybe — ${maybe.join(' | ')}`);
		return parts.join(' · ');
	}
</script>

<SiteHeader active="plan" />

<main class="planner container">
	<div class="planner-screen no-print">
		<header class="planner-hero">
			<div>
				<span class="eyebrow">Shopping list planner</span>
				<h1>Build the shopping list.</h1>
				<p class="planner-hero__lede">
					Pick the recipes you want to cook, then set servings, swaps and methods. The list adds
					up what you need and points out ingredients you're buying for more than one dish.
				</p>
			</div>
			<aside class="planner-hero__note" aria-label="How the list works">
				<span>How the list works</span>
				<p>
					Start with the recipes you want to cook. Shared ingredients are grouped so you can buy
					once, new items are listed with quantities, and pantry basics stay out of overlap
					counts until you include them.
				</p>
			</aside>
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
				<span class="mode-switch__hint">Pick dishes and build the shopping list</span>
			</button>
			<button
				class="mode-switch__button"
				class:is-active={mode === 'have'}
				type="button"
				aria-pressed={mode === 'have'}
				onclick={() => (mode = 'have')}
			>
				<span class="mode-switch__title">Use what I have</span>
				<span class="mode-switch__hint">Start with ingredients you need to use</span>
			</button>
		</div>

		{#if !ready}
			<p class="loading-note" role="status">Preparing your selection…</p>
		{:else if mode === 'overlap'}
			<section class="selection-bar" aria-labelledby="selection-title">
				<div class="selection-bar__head">
					<div>
						<span class="eyebrow">Recipes on your list</span>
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
									<span class="selection-recipe__title">{recipe.title}</span>
									<div class="selection-recipe__controls">
										{#if recipe.variants.length > 1}
											<label class="selection-control">
												<span class="selection-control__label">Variant</span>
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
												<span class="selection-control__label">Preparation</span>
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
				{:else}
					<p class="selection-bar__empty">
						Nothing on the list yet. Choose a recipe below to start the shopping list.
					</p>
				{/if}

				{#if selected.length > 0}
					<div class="shopping">
						<div class="shopping__head">
							<div>
								<h3 class="shopping__title">Shopping list</h3>
								<p class="shopping__meta">
									{shopping.total} {shopping.total === 1 ? 'ingredient' : 'ingredients'} for
									{selected.length} {selected.length === 1 ? 'recipe' : 'recipes'} · quantities
									added up across recipes{#if shopping.possibleCount > 0}
										· {shopping.possibleCount} possible
										{shopping.possibleCount === 1 ? 'swap' : 'swaps'} not included{/if}
								</p>
							</div>
							<div class="shopping__actions">
								<button class="shopping__toggle" type="button" onclick={copyList}>
									{copyStatus === 'copied'
										? 'Copied'
										: copyStatus === 'error'
											? 'Copy failed'
											: 'Copy list'}
								</button>
								<button class="shopping__toggle" type="button" onclick={printSelection}>
									Print list
								</button>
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
							<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
							<div
								class="shopping__body"
								id="selection-shopping"
								role="region"
								tabindex="0"
								aria-label="Shopping list with quantities"
							>
								{#if shopping.main.length > 0}
									<section class="shopping__group" aria-labelledby="shopping-main-label">
										<h4 class="shopping__group-label" id="shopping-main-label">
											Main ingredients
										</h4>
										<ul class="shopping-rows">
											{#each shopping.main as item (item.key)}
												<li class="shopping-row">
													<span class="shopping-row__qty">{item.amount}</span>
													<span class="shopping-row__name">
														{item.label}{#if item.optional}&nbsp;(optional){/if}
													</span>
													{#if item.about || item.detail.length > 0}
														<span class="shopping-row__raw">
															{[item.about, ...item.detail].filter(Boolean).join(' · ')}
														</span>
													{/if}
												</li>
											{/each}
										</ul>
									</section>
								{/if}

								{#if shopping.pantry.length > 0}
									<section class="shopping__group" aria-labelledby="shopping-pantry-label">
										<h4 class="shopping__group-label" id="shopping-pantry-label">
											Pantry basics
										</h4>
										<ul class="shopping-rows">
											{#each shopping.pantry as item (item.key)}
												<li class="shopping-row">
													<span class="shopping-row__qty">{item.amount}</span>
													<span class="shopping-row__name">
														{item.label}{#if item.optional}&nbsp;(optional){/if}
													</span>
													{#if item.about || item.detail.length > 0}
														<span class="shopping-row__raw">
															{[item.about, ...item.detail].filter(Boolean).join(' · ')}
														</span>
													{/if}
												</li>
											{/each}
										</ul>
									</section>
								{/if}

								<p class="shopping__note">
									“About” is a rough total for things recipes measure in different ways. Swaps you
									haven’t picked are left out.
								</p>
							</div>
						{/if}
					</div>
				{/if}
			</section>

			<div class="planner-grid">
				<aside class="panel picker" aria-labelledby="picker-title">
					<header class="panel__head">
						<div>
							<span class="eyebrow">Pick</span>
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
													{recipe.group || 'Recipe'} · {recipe.lines.length} ingredients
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
										<button
											class="preview-button"
											type="button"
											aria-expanded={openPickerPreview === recipe.idx}
											aria-controls="picker-preview-{recipe.idx}"
											onclick={() => togglePreview('picker', recipe.idx)}
										>
											{openPickerPreview === recipe.idx ? 'Hide' : 'Preview'}
											<svg
												class="icon preview-button__chevron"
												class:is-open={openPickerPreview === recipe.idx}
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
									</div>
									{#if openPickerPreview === recipe.idx}
										<div class="picker-item__preview">
											<RecipePreview recipe={recipe} id="picker-preview-{recipe.idx}" />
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
							<span class="eyebrow">Your list starts here</span>
							<h2>Add the first recipe</h2>
							<p>
								Choose a dish on the left and its ingredients become your shopping list. We’ll
								also show other recipes that share what you’re already buying.
							</p>
						</div>
					{:else}
						<section class="panel suggestions" aria-labelledby="suggestions-title">
							<header class="panel__head">
								<div>
									<span class="eyebrow">Add to the list</span>
									<h2 id="suggestions-title">More recipes for your list</h2>
								</div>
								<p class="panel__count">
									{matches.length}
									{matches.length === 1 ? 'recipe shares' : 'recipes share'} an ingredient
								</p>
							</header>
							<p class="suggestions__hint">
								Sorted by fewest new ingredients first. Counts compare confirmed ingredients with
								your list; pantry basics are {includePantry ? 'included' : 'left out'}.
							</p>

							{#if matchViews.length === 0}
								<div class="empty">
									<p>
										No other recipe shares
										{includePantry ? 'an ingredient' : 'a non-pantry ingredient'} with your list
										yet.
									</p>
									<p class="empty__hint">
										{includePantry
											? 'Try choosing a different recipe.'
											: 'Include pantry basics or try a different recipe.'}
									</p>
								</div>
							{:else}
								<ol class="match-list">
									{#each visibleMatches as match (match.recipe.id)}
										{@const image = getRecipeImage(match.recipe.listName, match.recipe.slug)}
										<li class="match-row">
											<div class="match-row__lead" class:has-media={image}>
												{#if image}
													<span class="match-row__media">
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
												<div class="match-row__body">
													<a
														class="match-row__title"
														href="{base}/{match.recipe.listName}/{match.recipe.slug}"
													>
														{match.recipe.title}
													</a>
													<p class="match-row__meta">
														{match.recipe.group || match.recipe.listName} · {match.recipe.lines.length}
														ingredients
													</p>
													{#if requiredEquipmentLabels(match.recipe.equipment) || match.recipe.preparations.length > 1}
														<p class="item-equipment">
															{#if requiredEquipmentLabels(match.recipe.equipment)}
																<span>Needs: {requiredEquipmentLabels(match.recipe.equipment)}</span>
															{/if}
															{#if match.recipe.preparations.length > 1}
																<span class="tag tag--neutral">
																	{match.recipe.preparations.length} prep options
																</span>
															{/if}
														</p>
													{/if}
													<div class="match-row__impact">
														{#if match.newCount === 0}
															<span class="impact impact--clear">
																<svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
																	<path
																		d="m3.5 8.5 3 3 6-7"
																		fill="none"
																		stroke="currentColor"
																		stroke-width="1.8"
																		stroke-linecap="round"
																		stroke-linejoin="round"
																	/>
																</svg>
																No new ingredients
															</span>
														{:else}
															<span class="impact impact--adds">
																Adds {match.newCount} new
																{match.newCount === 1 ? 'ingredient' : 'ingredients'}
															</span>
														{/if}
														{#if match.coveredCount > 0}
															<span class="impact__note">
																Uses {match.coveredCount} you already need
															</span>
														{/if}
														{#if match.possibleCount > 0}
															<span class="impact__note">
																{match.possibleCount} possible
															</span>
														{/if}
													</div>
													{#if match.newLines.length > 0}
														<div class="new-block">
															<p class="new-block__title">New to your list</p>
															<ul class="new-lines">
																{#each match.newLines as line}
																	<li>{line}</li>
																{/each}
															</ul>
														</div>
													{:else if match.coveredCount > 0}
														<p class="match-row__new match-row__new--clear">
															Adds nothing new beyond your current selection.
														</p>
													{:else}
														<p class="match-row__new match-row__new--clear">
															No confirmed new ingredients; this only overlaps as a possible match.
														</p>
													{/if}
													{#if match.previewConfirmed.length || match.previewPossible.length}
														<ul class="match-row__terms" aria-label="Overlapping ingredients">
															{#each match.previewConfirmed as key}
																<li class="tag">{formatTermLabel(key)}</li>
															{/each}
															{#each match.previewPossible as key}
																<li class="tag tag--maybe">{formatTermLabel(key)} maybe</li>
															{/each}
															{#if match.moreCount > 0}
																<li class="more-terms">+{match.moreCount} more</li>
															{/if}
														</ul>
													{/if}
												</div>
											</div>
											<div class="match-row__actions">
												<button
													class="btn btn--quiet btn--small"
													type="button"
													aria-expanded={openMatchPreview === match.recipe.idx}
													aria-controls="match-preview-{match.recipe.idx}"
													onclick={() => togglePreview('match', match.recipe.idx)}
												>
													{openMatchPreview === match.recipe.idx ? 'Hide preview' : 'Preview'}
												</button>
												<button
													class="btn btn--secondary btn--small"
													type="button"
													onclick={() => addRecipe(match.recipe.idx)}
													aria-label="Add {match.recipe.title} to the comparison"
												>
													Add
												</button>
											</div>
											{#if openMatchPreview === match.recipe.idx}
												<div class="match-row__preview">
													<RecipePreview
														recipe={match.recipe}
														id="match-preview-{match.recipe.idx}"
													/>
												</div>
											{/if}
										</li>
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

						{#if selected.length >= 2}
							<section class="panel shared" aria-labelledby="shared-title">
								<header class="panel__head">
									<div>
										<span class="eyebrow">Buy once</span>
										<h2 id="shared-title">Shared across your recipes</h2>
									</div>
									<button
										class="btn btn--secondary btn--small"
										type="button"
										onclick={printSelection}
									>
										Print list
									</button>
								</header>

								<div class="shared__tools">
									<label class="pantry-toggle">
										<input
											type="checkbox"
											bind:checked={includePantry}
											aria-describedby="pantry-help"
										/>
										<span>Include pantry basics</span>
									</label>
									<p id="pantry-help">{PANTRY_DESCRIPTION} are not counted unless this is on.</p>
								</div>

								<p class="shared__summary" aria-live="polite">
									{shared.total} shared {shared.total === 1 ? 'ingredient' : 'ingredients'} across
									{selected.length} recipes.{#if !includePantry && shared.hiddenPantryCount > 0}
										{hiddenPantryLabel} {shared.hiddenPantryCount === 1 ? 'is' : 'are'} not counted.{/if}
								</p>

								{#if shared.total === 0}
									<div class="empty">
										{#if !includePantry && shared.hiddenPantryCount > 0}
											<p>
												No shared non-pantry ingredients yet, but {hiddenPantryLabel}
												{shared.hiddenPantryCount === 1 ? 'is' : 'are'} hidden above.
											</p>
											<button
												class="btn btn--secondary btn--small"
												type="button"
												onclick={() => (includePantry = true)}
											>
												Include {hiddenPantryLabel}
											</button>
										{:else}
											<p>No shared ingredients yet. Try a different mix of recipes.</p>
										{/if}
									</div>
								{:else}
									{#if shared.all.length > 0}
										<section class="shared-group" aria-labelledby="shared-all-title">
											<header class="shared-group__head">
												<h3 id="shared-all-title">In every selected recipe</h3>
												<span>{shared.all.length}</span>
											</header>
											{#each shared.all as row (row.key)}
												<SharedIngredient {row} recipes={selectedRecipes} />
											{/each}
										</section>
									{/if}

									{#if shared.some.length > 0}
										<section class="shared-group" aria-labelledby="shared-some-title">
											<header class="shared-group__head">
												<h3 id="shared-some-title">Shared by some</h3>
												<span>{shared.some.length}</span>
											</header>
											{#each shared.some as row (row.key)}
												<SharedIngredient {row} recipes={selectedRecipes} />
											{/each}
										</section>
									{/if}

									{#if shared.possible.length > 0}
										<section class="shared-group" aria-labelledby="shared-possible-title">
											<header class="shared-group__head">
												<h3 id="shared-possible-title">Possible matches</h3>
												<span>{shared.possible.length}</span>
											</header>
											<p class="shared-group__intro">
												These lines name a choice, so the ingredient may not be in every pot.
											</p>
											{#each shared.possible as row (row.key)}
												<SharedIngredient {row} recipes={selectedRecipes} />
											{/each}
										</section>
									{/if}
								{/if}
							</section>
						{/if}
					{/if}
				</div>
			</div>
		{:else}
			<section class="have-panel" aria-labelledby="have-title">
				<header class="panel__head">
					<div>
						<span class="eyebrow">Use what you have</span>
						<h2 id="have-title">What do you need to use?</h2>
					</div>
					<p class="panel__count">One per line. Amounts are optional, like “16 oz mushrooms”</p>
				</header>

				<div class="have-grid">
					<div class="have-entry">
						<label class="field-label" for="have-input">Ingredients you need to use</label>
						<textarea
							id="have-input"
							class="have-input"
							rows="8"
							bind:value={haveInput}
							oninput={() => (showAllHave = false)}
							placeholder={'16 oz mushrooms\nspinach\n2 cups broth\ntofu'}
						></textarea>
						<p class="have-entry__hint">
							One ingredient per line. Add an amount, like “16 oz mushrooms”, to see what would be
							left over.
						</p>

						{#if haveSearch.items.length > 0 || haveSearch.unmatched.length > 0}
							<div class="have-parsed" aria-live="polite">
								{#if haveSearch.items.length > 0}
									<p class="have-parsed__label">
										Reading {haveSearch.items.length}
										{haveSearch.items.length === 1 ? 'ingredient' : 'ingredients'}
									</p>
									<ul class="have-parsed__list">
										{#each haveSearch.items as item}
											<li>
												<span class="have-parsed__name">{item.label}</span>
											</li>
										{/each}
									</ul>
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
									<span class="eyebrow">Recipes will appear here</span>
									<h2>Start with what’s in the fridge</h2>
									<p>
										Try “spinach”, “garlic”, “onion”, or “tofu”. We’ll show which recipes use
										them and how much of each one they take.
									</p>
								{:else}
									<span class="eyebrow">No matches yet</span>
									<h2>No recipes use those ingredients</h2>
									<p>
										Try a different ingredient name, or check the reading list for lines we
										couldn’t match.
									</p>
								{/if}
							</div>
						{:else}
							<div class="have-results__head">
								<div>
									<span class="eyebrow">Best matches</span>
									<h2>
										{haveSearch.results.length}
										{haveSearch.results.length === 1 ? 'recipe uses' : 'recipes use'} something
										you have
									</h2>
								</div>
							</div>

							<ol class="have-result-list">
								{#each visibleHaveResults as result (result.recipe.id)}
									{@const image = getRecipeImage(result.recipe.listName, result.recipe.slug)}
									<li class="have-result">
										<div class="have-result__top" class:has-media={image}>
											{#if image}
												<span class="have-result__media">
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
											<div class="have-result__title-group">
												<a
													class="have-result__title"
													href="{base}/{result.recipe.listName}/{result.recipe.slug}"
												>
													{result.recipe.title}
												</a>
												<p class="have-result__meta">
													{result.recipe.group || result.recipe.listName} · uses
													{result.matchedCount} of your {result.totalInputCount}
													{result.totalInputCount === 1 ? 'ingredient' : 'ingredients'}
												</p>
												{#if requiredEquipmentLabels(result.equipment) || result.recipe.preparations.length > 1}
													<p class="item-equipment">
														{#if requiredEquipmentLabels(result.equipment)}
															<span>Needs: {requiredEquipmentLabels(result.equipment)}</span>
														{/if}
														{#if result.recipe.preparations.length > 1}
															<span class="tag tag--neutral">
																{result.recipe.preparations.length} prep options
															</span>
														{/if}
													</p>
												{/if}
												{#if result.recipe.variants.length > 1 || result.recipe.preparations.length > 1}
													<div class="have-result__choices">
														{#if result.recipe.variants.length > 1}
															<label class="have-result__variant">
																<span>Variant</span>
																<select
																	value={result.variantId}
																	onchange={(event) =>
																		(haveVariantChoices = {
																			...haveVariantChoices,
																			[result.recipe.idx]: event.currentTarget.value
																		})}
																>
																	{#each result.recipe.variants as variant}
																		<option value={variant.id}>{variant.label}</option>
																	{/each}
																</select>
															</label>
														{/if}
														{#if result.recipe.preparations.length > 1}
															<label class="have-result__variant">
																<span>Preparation</span>
																<select
																	value={result.preparationId}
																	onchange={(event) =>
																		(havePrepChoices = {
																			...havePrepChoices,
																			[result.recipe.idx]: event.currentTarget.value
																		})}
																>
																	{#each result.recipe.preparations as preparation}
																		<option value={preparation.id}>{preparation.label}</option>
																	{/each}
																</select>
															</label>
														{/if}
													</div>
												{/if}
											</div>
											<div class="have-result__actions">
												<button
													class="btn btn--quiet btn--small"
													type="button"
													aria-expanded={openHavePreview === result.recipe.idx}
													aria-controls="have-preview-{result.recipe.idx}"
													onclick={() => togglePreview('have', result.recipe.idx)}
												>
													{openHavePreview === result.recipe.idx
														? 'Hide preview'
														: 'Preview'}
												</button>
												<button
													class="btn btn--secondary btn--small"
													type="button"
													onclick={() =>
														addFromHave(
															result.recipe.idx,
															result.variantId,
															result.preparationId
														)}
												>
													Add to plan
												</button>
											</div>
										</div>

										{#if openHavePreview === result.recipe.idx}
											<div class="have-result__preview">
												<RecipePreview
													recipe={result.recipe}
													id="have-preview-{result.recipe.idx}"
												/>
											</div>
										{/if}

										<ul class="usage-list">
											{#each result.matched as match}
												<li class="usage-row">
													<div class="usage-row__head">
														<span class="usage-row__ingredient">{match.label}</span>
														<span class="usage-row__text">{match.text}</span>
													</div>
												</li>
											{/each}
										</ul>
									</li>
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
		<section class="print-sheet" aria-label="Printable shared ingredient sheet">
			<p class="print-sheet__eyebrow">The Recipe Index · Shopping list</p>
			<h1>Shopping list</h1>
			<p class="print-sheet__meta">
				{selected.length} {selected.length === 1 ? 'recipe' : 'recipes'} · {shared.total} shared
				{shared.total === 1 ? 'ingredient' : 'ingredients'}{includePantry
					? ' including pantry basics'
					: ' excluding pantry basics'}.
			</p>

			<h2>Recipes</h2>
			<ol class="print-sheet__recipes">
				{#each selectedRecipes as recipe}
					<li>
						<strong>{recipe.title}</strong>
						<span>
							{#if recipe.variants.length > 1}{recipe.variantLabel} · {/if}{#if recipe.preparations.length > 1}{recipe.prepLabel} · {/if}Serves
							{recipe.servings} · {recipe.url}
						</span>
					</li>
				{/each}
			</ol>

			<h2>What you're buying</h2>
			{#if shopping.main.length > 0}
				<ul class="print-sheet__shopping">
					{#each shopping.main as item}
						<li>
							<strong>{item.label}</strong>
							<span>{[item.amount, item.about, ...item.detail].filter(Boolean).join(' · ')}</span>
						</li>
					{/each}
				</ul>
			{/if}
			{#if shopping.pantry.length > 0}
				<h3>Pantry basics</h3>
				<ul class="print-sheet__shopping">
					{#each shopping.pantry as item}
						<li>
							<strong>{item.label}</strong>
							<span>{[item.amount, item.about, ...item.detail].filter(Boolean).join(' · ')}</span>
						</li>
					{/each}
				</ul>
			{/if}
			<p class="print-sheet__note">
				Quantities are combined where units match. Ranges and alternatives stay as written;
				possible swaps are excluded.
			</p>

			{#if selected.length >= 2}
				<h2>Shared across recipes</h2>
				{#if shared.total === 0}
					<p>No shared ingredients under the current pantry setting.</p>
				{:else}
					{#if shared.all.length > 0}
						<h3>In every recipe</h3>
						<ul class="print-sheet__ingredients">
							{#each shared.all as row}
								<li>
									<strong>{row.label}</strong>
									<span>{printPresence(row, selectedRecipes)}</span>
								</li>
							{/each}
						</ul>
					{/if}
					{#if shared.some.length > 0}
						<h3>Shared by some</h3>
						<ul class="print-sheet__ingredients">
							{#each shared.some as row}
								<li>
									<strong>{row.label}</strong>
									<span>{printPresence(row, selectedRecipes)}</span>
								</li>
							{/each}
						</ul>
					{/if}
					{#if shared.possible.length > 0}
						<h3>Possible matches</h3>
						<ul class="print-sheet__ingredients">
							{#each shared.possible as row}
								<li>
									<strong>{row.label}</strong>
									<span>{printPresence(row, selectedRecipes)}</span>
								</li>
							{/each}
						</ul>
					{/if}
					{#if !includePantry}
						<p class="print-sheet__note">
							Pantry basics ({PANTRY_DESCRIPTION}) are not counted.
						</p>
					{/if}
				{/if}
			{:else}
				<p>Add a second recipe to compare shared ingredients.</p>
			{/if}
		</section>
	{/if}
</main>

<SiteFooter />

<style>
	.planner {
		padding-top: var(--space-6);
	}

	.planner-hero {
		display: grid;
		grid-template-columns: minmax(0, 1.4fr) minmax(260px, 0.7fr);
		gap: var(--space-7);
		align-items: end;
		padding-bottom: var(--space-6);
		border-bottom: 2px solid var(--ink);
	}

	.planner-hero h1 {
		max-width: 11ch;
		margin-top: var(--space-3);
		font-size: clamp(2.75rem, 5.5vw, 4.5rem);
	}

	.planner-hero__lede {
		max-width: 58ch;
		margin-top: var(--space-4);
		color: var(--ink-soft);
		font-size: var(--text-lg);
		line-height: 1.6;
	}

	.planner-hero__note {
		display: grid;
		gap: var(--space-2);
		padding-top: var(--space-3);
		border-top: 1px solid var(--line-strong);
	}

	.planner-hero__note span {
		color: var(--ink);
		font-size: var(--text-xs);
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.planner-hero__note p {
		color: var(--ink-soft);
		font-size: var(--text-sm);
		line-height: 1.55;
	}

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

	.selection-bar__empty {
		color: var(--ink-soft);
		font-size: var(--text-sm);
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
		min-height: 64px;
		padding: var(--space-3) var(--space-4);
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
		font-family: var(--font-display);
		font-size: var(--text-xl);
		font-weight: 600;
		line-height: 1.2;
	}

	.mode-switch__hint {
		color: var(--ink-faint);
		font-size: var(--text-xs);
		line-height: 1.4;
	}

	.mode-switch__button.is-active .mode-switch__hint {
		color: var(--paper-raised);
		opacity: 0.86;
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

	.shopping__toggle {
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

	.shopping__toggle:hover {
		color: var(--green-deep);
	}

	.shopping__body {
		display: grid;
		gap: var(--space-5);
	}

	.shopping__group {
		display: grid;
		gap: var(--space-1);
	}

	.shopping__group + .shopping__group {
		padding-top: var(--space-4);
		border-top: 1px solid var(--line);
	}

	.shopping__group-label {
		padding-bottom: var(--space-1);
		color: var(--ink-faint);
		font-size: var(--text-xs);
		font-weight: 700;
		letter-spacing: 0.1em;
		line-height: 1.4;
		text-transform: uppercase;
	}

	.shopping-rows {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
		column-gap: var(--space-7);
		list-style: none;
		padding: 0;
		margin: 0;
	}

	.shopping-row {
		display: grid;
		grid-template-columns: 96px minmax(0, 1fr);
		column-gap: var(--space-3);
		align-items: baseline;
		padding-block: 8px;
		border-top: 1px solid var(--line);
	}

	.shopping-row__qty {
		color: var(--green-deep);
		font-size: var(--text-sm);
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		line-height: 1.45;
		overflow-wrap: anywhere;
	}

	.shopping-row__name {
		color: var(--ink);
		font-size: var(--text-base);
		font-weight: 500;
		line-height: 1.45;
		overflow-wrap: anywhere;
	}

	.shopping-row__raw {
		grid-column: 2;
		margin-top: 2px;
		color: var(--ink-faint);
		font-size: var(--text-xs);
		line-height: 1.45;
		overflow-wrap: anywhere;
	}

	.shopping__note {
		color: var(--ink-faint);
		font-size: var(--text-xs);
		line-height: 1.5;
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
		min-height: 190px;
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

	.have-parsed__label {
		color: var(--ink-faint);
		font-size: var(--text-xs);
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.have-parsed__list {
		list-style: none;
		padding: 0;
		margin: 0;
	}

	.have-parsed__list li {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-3);
		padding-block: 6px;
		border-bottom: 1px solid var(--line);
		font-size: var(--text-sm);
	}

	.have-parsed__name {
		color: var(--ink);
		font-weight: 600;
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
		padding-bottom: var(--space-4);
		border-bottom: 2px solid var(--ink);
	}

	.have-results__head h2 {
		margin-top: 2px;
		font-size: var(--text-2xl);
	}

	.have-result-list {
		list-style: none;
		padding: 0;
		margin: 0;
	}

	.have-result {
		display: grid;
		gap: var(--space-3);
		padding-block: var(--space-4);
		border-bottom: 1px solid var(--line);
	}

	.have-result__top {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: var(--space-4);
		align-items: start;
	}

	.have-result__top.has-media {
		grid-template-columns: 88px minmax(0, 1fr) auto;
	}

	.have-result__media {
		display: block;
		width: 88px;
		height: 110px;
		border: 1px solid var(--line);
		background: var(--green-tint);
		overflow: hidden;
	}

	.have-result__media img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: contain;
	}

	.have-result__title-group {
		display: grid;
		gap: 4px;
		min-width: 0;
	}

	.have-result__title {
		color: var(--ink);
		font-family: var(--font-display);
		font-size: 1.4rem;
		font-weight: 500;
		line-height: 1.2;
		letter-spacing: -0.012em;
		text-decoration: none;
		overflow-wrap: anywhere;
	}

	.have-result__title:hover {
		color: var(--green-deep);
		text-decoration: underline;
	}

	.have-result__meta {
		color: var(--ink-faint);
		font-size: var(--text-xs);
		line-height: 1.45;
		font-variant-numeric: tabular-nums;
	}

	.have-result__choices {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: var(--space-2) var(--space-4);
		margin-top: var(--space-1);
	}

	.have-result__variant {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		color: var(--ink-faint);
		font-size: var(--text-xs);
		font-weight: 600;
	}

	.have-result__variant select {
		min-height: 44px;
		padding: 0 var(--space-2);
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--paper-raised);
		color: var(--ink);
		font-size: var(--text-sm);
		font-weight: 600;
	}

	.have-result__actions {
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: var(--space-2);
	}

	.have-result__preview {
		min-width: 0;
	}

	.usage-list {
		display: grid;
		gap: var(--space-3);
		list-style: none;
		padding: 0;
		margin: 0;
	}

	.usage-row {
		display: grid;
		gap: 6px;
		padding-top: var(--space-2);
		border-top: 1px solid var(--line);
	}

	.usage-row__head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 4px var(--space-3);
	}

	.usage-row__ingredient {
		color: var(--ink);
		font-size: var(--text-sm);
		font-weight: 600;
	}

	.usage-row__text {
		color: var(--ink-soft);
		font-size: var(--text-sm);
		font-variant-numeric: tabular-nums;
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

	.results > .panel + .panel {
		margin-top: var(--space-7);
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
		padding: 0 var(--space-2) var(--space-4);
	}

	.preview-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 4px;
		min-height: 44px;
		margin-top: var(--space-2);
		padding: 0 var(--space-2);
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--paper-raised);
		color: var(--ink-soft);
		font-size: var(--text-xs);
		font-weight: 600;
		line-height: 1.2;
	}

	.preview-button:hover,
	.preview-button[aria-expanded='true'] {
		background: var(--green-tint);
		border-color: var(--green);
		color: var(--green-deep);
	}

	.preview-button__chevron {
		--od-icon-size: 12px;
		transition: transform var(--duration) var(--ease-out);
	}

	.preview-button__chevron.is-open {
		transform: rotate(180deg);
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
		object-fit: contain;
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

	.match-list {
		list-style: none;
		padding: 0;
		margin-top: var(--space-3);
		border-top: 1px solid var(--line-strong);
	}

	.match-row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: var(--space-4);
		align-items: start;
		padding-block: var(--space-4);
		border-bottom: 1px solid var(--line);
	}

	.match-row__lead {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-4);
		align-items: start;
		min-width: 0;
	}

	.match-row__lead.has-media {
		grid-template-columns: 88px minmax(0, 1fr);
	}

	.match-row__media {
		display: block;
		width: 88px;
		height: 110px;
		border: 1px solid var(--line);
		background: var(--green-tint);
		overflow: hidden;
	}

	.match-row__media img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: contain;
	}

	.match-row__body {
		min-width: 0;
	}

	.match-row__title {
		display: inline;
		color: var(--ink);
		font-family: var(--font-display);
		font-size: 1.4rem;
		font-weight: 500;
		line-height: 1.2;
		letter-spacing: -0.012em;
		text-decoration: none;
		overflow-wrap: anywhere;
	}

	.match-row__title:hover {
		color: var(--green-deep);
		text-decoration: underline;
	}

	.match-row__meta {
		margin-top: 4px;
		color: var(--ink-faint);
		font-size: var(--text-xs);
		line-height: 1.45;
		font-variant-numeric: tabular-nums;
	}

	.item-equipment {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px var(--space-2);
		margin-top: 4px;
		color: var(--ink-soft);
		font-size: var(--text-xs);
		line-height: 1.45;
	}

	.item-equipment .tag {
		white-space: nowrap;
	}

	.match-row__actions {
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: var(--space-2);
	}

	.match-row__preview {
		grid-column: 1 / -1;
		min-width: 0;
	}

	.match-row__impact {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px var(--space-3);
		margin-top: var(--space-2);
	}

	.impact {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 3px var(--space-2);
		border-radius: var(--radius-sm);
		font-size: var(--text-xs);
		font-weight: 700;
		line-height: 1.45;
	}

	.impact .icon {
		--od-icon-size: 13px;
	}

	.impact--clear {
		background: var(--green-tint);
		color: var(--green-deep);
	}

	.impact--adds {
		background: var(--amber-tint);
		color: var(--amber);
	}

	.impact__note {
		color: var(--ink-soft);
		font-size: var(--text-xs);
		font-variant-numeric: tabular-nums;
	}

	.match-row__new {
		margin-top: var(--space-2);
		color: var(--ink-soft);
		font-size: var(--text-sm);
		line-height: 1.5;
		overflow-wrap: anywhere;
	}

	.match-row__new--clear {
		color: var(--ink-faint);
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

	.match-row__terms {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		list-style: none;
		padding: 0;
		margin-top: var(--space-2);
	}

	.match-row__terms .tag {
		white-space: normal;
		text-align: left;
	}

	.more-terms {
		display: inline-flex;
		align-items: center;
		color: var(--ink-faint);
		font-size: var(--text-xs);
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

	.empty__hint {
		color: var(--ink-faint);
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

	.shared__tools {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-5);
		margin-top: var(--space-4);
	}

	.pantry-toggle {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		min-height: 44px;
		font-size: var(--text-sm);
		font-weight: 600;
		cursor: pointer;
	}

	.pantry-toggle input {
		width: 20px;
		height: 20px;
		margin: 0;
		accent-color: var(--green);
		cursor: pointer;
	}

	.shared__tools p {
		color: var(--ink-faint);
		font-size: var(--text-xs);
		line-height: 1.45;
	}

	.shared__summary {
		margin-top: var(--space-1);
		color: var(--ink-soft);
		font-size: var(--text-sm);
		font-variant-numeric: tabular-nums;
	}

	.shared-group {
		margin-top: var(--space-5);
	}

	.shared-group__head {
		display: flex;
		align-items: baseline;
		gap: var(--space-2);
	}

	.shared-group__head h3 {
		font-size: var(--text-xl);
		letter-spacing: -0.01em;
	}

	.shared-group__head span {
		color: var(--ink-faint);
		font-size: var(--text-xs);
		font-variant-numeric: tabular-nums;
	}

	.shared-group__intro {
		margin-top: var(--space-1);
		margin-bottom: var(--space-2);
		color: var(--ink-faint);
		font-size: var(--text-sm);
	}

	.shared :global(.shared-item:first-of-type) {
		border-top-color: var(--line-strong);
	}

	.print-sheet {
		display: none;
		color: #000;
		background: #fff;
	}

	.print-sheet h1 {
		margin-top: 8pt;
		font-size: 26pt;
	}

	.print-sheet h2 {
		margin-top: 18pt;
		padding-bottom: 4pt;
		border-bottom: 1pt solid #000;
		font-size: 16pt;
	}

	.print-sheet h3 {
		margin-top: 12pt;
		font-family: var(--font-body);
		font-size: 10pt;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.print-sheet__eyebrow {
		font-size: 9pt;
		font-weight: 700;
		letter-spacing: 0.1em;
		text-transform: uppercase;
	}

	.print-sheet__meta,
	.print-sheet__note {
		margin-top: 6pt;
		font-size: 10pt;
	}

	.print-sheet__recipes,
	.print-sheet__ingredients,
	.print-sheet__shopping {
		margin-top: 6pt;
		padding-left: 16pt;
		font-size: 10pt;
	}

	.print-sheet__recipes li,
	.print-sheet__ingredients li,
	.print-sheet__shopping li {
		margin-top: 4pt;
		break-inside: avoid;
	}

	.print-sheet__recipes strong,
	.print-sheet__ingredients strong,
	.print-sheet__shopping strong {
		display: block;
	}

	.print-sheet__recipes span,
	.print-sheet__ingredients span,
	.print-sheet__shopping span {
		display: block;
		font-size: 9pt;
		overflow-wrap: anywhere;
	}

	@media (max-width: 980px) {
		.planner-hero {
			grid-template-columns: minmax(0, 1fr);
			gap: var(--space-5);
			align-items: start;
		}

		.planner-hero__note {
			max-width: 600px;
		}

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
		.mode-switch {
			grid-template-columns: minmax(0, 1fr);
		}

		.selection-bar__head {
			align-items: start;
		}

		.have-result__top {
			grid-template-columns: minmax(0, 1fr);
		}

		.have-result__top.has-media {
			grid-template-columns: 64px minmax(0, 1fr);
			gap: var(--space-3);
		}

		.have-result__media {
			width: 64px;
			height: 80px;
		}

		.have-result__actions {
			grid-column: 1 / -1;
			flex-direction: row;
			flex-wrap: wrap;
			justify-content: flex-start;
		}

		.shopping-row {
			grid-template-columns: 82px minmax(0, 1fr);
		}

		.match-row {
			grid-template-columns: minmax(0, 1fr);
			gap: var(--space-2);
			align-items: start;
		}

		.match-row__actions {
			flex-direction: row;
			flex-wrap: wrap;
			justify-content: flex-start;
		}

		.match-row__lead.has-media {
			grid-template-columns: 64px minmax(0, 1fr);
			gap: var(--space-3);
		}

		.match-row__media {
			width: 64px;
			height: 80px;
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
</style>
