<script>
	import { onMount } from 'svelte';
	import { base } from '$app/paths';
	import { addSaved, daysOld, loadSaved, removeSaved, sameEntry, snapshot, watchPlan } from '$lib/plan-store.js';

	/* entry: this recipe as set up on the page: { id, variantId, prepId, servings, choices } */
	let { entry } = $props();

	let saved = $state([]);
	let ready = $state(false);
	let asking = $state('');
	let undo = $state(null);

	let onList = $derived(saved.find((item) => item.id === entry.id));
	let current = $derived(onList && sameEntry(onList, entry));
	const count = (n) => `${n} ${n === 1 ? 'recipe' : 'recipes'}`;

	const refresh = () => (saved = loadSaved());
	onMount(() => {
		refresh();
		ready = true;
		return watchPlan(refresh);
	});

	function add(fresh = false) {
		undo = snapshot();
		addSaved(entry, fresh);
		asking = '';
		refresh();
	}

	/* Last week's list shouldn't quietly mix with this week's. */
	function start() {
		refresh();
		asking = onList ? '' : daysOld();
		if (!asking) add();
	}

	function takeOff() {
		if (undo) undo();
		else removeSaved(entry.id);
		undo = null;
		refresh();
	}
</script>

<div class="add" role="group" aria-label="Shopping list">
	{#if asking}
		<p>You have a list from {asking} with {count(saved.length)}.</p>
		<button class="btn btn--primary" type="button" onclick={() => add(true)}>Start a new list</button>
		<button class="btn btn--secondary" type="button" onclick={() => add()}>Add to that one</button>
	{:else if current}
		<p aria-live="polite"><strong>{undo ? 'Added.' : 'On your list.'}</strong> {count(saved.length)} in all</p>
		<a class="btn btn--primary" href="{base}/shop">See list</a>
		<button class="btn btn--secondary" type="button" onclick={takeOff}>{undo ? 'Undo' : 'Remove'}</button>
	{:else if onList}
		<p>On your list, but set up differently.</p>
		<button class="btn btn--primary" type="button" onclick={() => add()}>Update list</button>
		<a class="btn btn--secondary" href="{base}/shop">See list</a>
	{:else}
		<button class="btn btn--primary add__main" type="button" disabled={!ready} onclick={start}>Add to shopping list</button>
		{#if saved.length}
			<a class="btn btn--secondary" href="{base}/shop">See list ({saved.length})</a>
		{/if}
	{/if}
</div>

<style>
	.add {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-3);
	}

	/* On a phone it stays under your thumb, wherever you are in the recipe. */
	@media (max-width: 720px) {
		:global(body:has(.add)) {
			padding-bottom: 130px;
		}

		.add {
			position: fixed;
			inset: auto 0 0;
			z-index: 20;
			padding: var(--space-3) var(--space-4) calc(var(--space-3) + env(safe-area-inset-bottom));
			border-top: 2px solid var(--ink);
			background: var(--paper);
		}

		.add p {
			width: 100%;
		}

		.add .btn {
			flex: 1;
			min-height: 48px;
			justify-content: center;
		}

		.add .add__main {
			flex: 2;
		}
	}

	@media print {
		.add {
			display: none;
		}
	}
</style>
