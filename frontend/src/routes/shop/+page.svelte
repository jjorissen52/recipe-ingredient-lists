<script>
	import { onMount } from 'svelte';
	import { base } from '$app/paths';
	import SiteHeader from '$lib/components/SiteHeader.svelte';
	import ShareList from '$lib/components/ShareList.svelte';
	import ShoppingChecklist from '$lib/components/ShoppingChecklist.svelte';
	import { buildRecipeIndex, buildShoppingSummary } from '$lib/recipe-math.js';
	import {
		clearTicks, isTicked, loadPlan, loadTicks, readListQuery, resolveEntry, savePlan, saveTicks, toggleTick, watchPlan
	} from '$lib/plan-store.js';

	let { data } = $props();
	const index = buildRecipeIndex(data.recipes);

	let entries = $state([]);
	let ticks = $state({});
	let hideTicked = $state(false);
	let confirming = $state(false);
	let ready = $state(false);
	let offered = $state(null);
	let missing = $state(0);

	let recipes = $derived(entries.map((entry) => resolveEntry(index, entry)));
	let summary = $derived(buildShoppingSummary(recipes));
	let items = $derived([...summary.main, ...summary.pantry]);
	let left = $derived(items.filter((item) => !isTicked(ticks, item)).length);

	function refresh() {
		entries = loadPlan(index);
		ticks = loadTicks();
	}

	onMount(() => {
		refresh();
		const linked = readListQuery(index, window.location.search);
		missing = linked.missing;
		if (linked.entries.length) {
			const mine = JSON.stringify(entries);
			// Someone's own list is never replaced without asking.
			if (entries.length && mine !== JSON.stringify(linked.entries)) offered = linked.entries;
			else take(linked.entries);
		}
		ready = true;
		return watchPlan(refresh);
	});

	const titles = (list) => list.map((entry) => index[entry.idx].title).join(', ');

	function take(list) {
		savePlan(index, list);
		// Drop the link's list, or a refresh would bring it back after changes.
		window.history.replaceState(window.history.state, '', window.location.pathname);
		offered = null;
		refresh();
	}

	function useLinked() {
		clearTicks();
		take(offered);
	}

	function addLinked() {
		const both = new Map([...entries, ...offered].map((entry) => [entry.idx, entry]));
		take([...both.values()]);
	}

	function setTicks(next) {
		ticks = next;
		saveTicks(ticks, summary);
	}

	function startOver() {
		entries = [];
		setTicks({});
		savePlan(index, []);
		confirming = false;
	}
</script>

<svelte:head><title>Shopping checklist | The Recipe Index</title></svelte:head>

<SiteHeader active="shop" />

<main class="shop container">
	<a class="shop__back" href="{base}/plan">Change recipes or versions</a>
	<h1>Shopping checklist</h1>

	{#if missing}
		<p class="shop__soft">{missing === 1 ? 'One recipe' : `${missing} recipes`} in that link couldn’t be found, so check nothing is missing.</p>
	{/if}
	{#if !ready}
		<p class="shop__soft">Loading your list…</p>
	{:else if offered}
		<section class="shop__offer">
			<h2>This link has a list for:</h2>
			<p>{titles(offered)}</p>
			<h2>You already have one for:</h2>
			<p>{titles(entries)}</p>
			<button class="btn btn--primary" type="button" onclick={addLinked}>Put them together</button>
			<button class="btn btn--secondary" type="button" onclick={useLinked}>Use the new one instead</button>
			<button class="btn btn--quiet" type="button" onclick={() => take(entries)}>Keep mine</button>
		</section>
	{:else if !recipes.length}
		<p class="shop__soft">Your list is empty.</p>
		<a class="btn btn--primary" href="{base}/plan">Pick recipes</a>
	{:else}
		<ul class="shop__recipes" aria-label="Recipes on this list">
			{#each recipes as recipe (recipe.id)}
				<li>
					<a href="{base}/{recipe.listName}/{recipe.slug}?list">{recipe.title.replace(/\s*\(.*$/s, '')}</a>
					<span>{[recipe.variants.length > 1 && recipe.variantLabel, recipe.preparations.length > 1 && recipe.prepLabel, recipe.pot, `serves ${recipe.servings}`].filter(Boolean).join(', ')}</span>
				</li>
			{/each}
		</ul>
		<div class="shop__bar">
			<strong aria-live="polite">{left === 0 ? 'You’ve got everything' : `${left} of ${items.length} left`}</strong>
			<label><input type="checkbox" bind:checked={hideTicked} /> Hide ticked items</label>
		</div>

		<ShoppingChecklist {summary} {ticks} {hideTicked} large onToggle={(item) => setTicks(toggleTick(ticks, item))} />

		<div class="shop__end">
			{#if confirming}
				<p>This takes all {recipes.length === 1 ? 'your recipes' : `${recipes.length} recipes`} off the list.</p>
				<button class="btn btn--primary" type="button" onclick={startOver}>Clear the list</button>
				<button class="btn btn--quiet" type="button" onclick={() => (confirming = false)}>Keep it</button>
			{:else}
				<ShareList />
				<button class="btn btn--secondary" type="button" onclick={() => (confirming = true)}>Done, start a new list</button>
				{#if left < items.length}
					<button class="btn btn--quiet" type="button" onclick={() => setTicks({})}>Untick everything</button>
				{/if}
			{/if}
		</div>
	{/if}
</main>

<style>
	.shop {
		max-width: 680px;
		padding-block: var(--space-2) var(--space-8);
	}

	h1 {
		font-size: var(--text-2xl);
	}

	.shop__back {
		display: inline-flex;
		align-items: center;
		min-height: 44px;
	}

	.shop__soft {
		margin-block: var(--space-2) var(--space-4);
		color: var(--ink-soft);
		line-height: 1.5;
	}

	.shop__bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		margin-bottom: var(--space-4);
		padding-block: var(--space-2);
		border-bottom: 2px solid var(--ink);
	}

	.shop__bar label {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		min-height: 44px;
		cursor: pointer;
	}

	.shop__bar input {
		width: 20px;
		height: 20px;
		accent-color: var(--green);
	}

	.shop__end {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3);
	}

	.shop__offer {
		display: grid;
		gap: var(--space-3);
	}

	.shop__offer h2 {
		font-size: var(--text-lg, 1.2rem);
	}

	.shop__offer p {
		margin-bottom: var(--space-3);
		line-height: 1.5;
	}

	.shop__end p {
		width: 100%;
	}

	.shop__recipes {
		margin: var(--space-2) 0 0;
		padding: 0;
		list-style: none;
	}

	.shop__recipes li {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 var(--space-2);
	}

	.shop__recipes a {
		padding-block: 6px;
		color: var(--ink);
		font-weight: 600;
		text-underline-offset: 3px;
	}

	.shop__recipes span {
		color: var(--ink-soft);
		font-size: var(--text-sm);
	}
</style>
