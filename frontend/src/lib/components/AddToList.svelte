<script>
	import { onMount } from 'svelte';
	import { base } from '$app/paths';
	import { addSaved, daysOld, loadSaved, removeSaved, sameEntry, snapshot, watchPlan } from '$lib/plan-store.js';

	/* entry: this recipe as set up on the page: { id, variantId, prepId, servings, choices } */
	/* nudge: only speak up when the recipe is on the list but set up differently. */
	let { entry, saved = $bindable([]), nudge = false } = $props();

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

{#if nudge}
	{#if onList && !current}
		<div class="add" role="group" aria-label="Update shopping list">
			<p>Your shopping list still has this recipe the old way.</p>
			<button class="btn btn--primary" type="button" onclick={() => add()}>Update list</button>
		</div>
	{/if}
{:else}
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
{/if}

<style>
	.add {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-3);
	}

	@media print {
		.add {
			display: none;
		}
	}
</style>
