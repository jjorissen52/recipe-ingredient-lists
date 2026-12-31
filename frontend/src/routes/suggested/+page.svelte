<script>
	import { base } from '$app/paths';
	import SiteHeader from '$lib/components/SiteHeader.svelte';
	import SiteFooter from '$lib/components/SiteFooter.svelte';

	let { data } = $props();
</script>

<svelte:head><title>Suggested recipes</title></svelte:head>

<SiteHeader />

<main class="container">
	<h1>Suggested recipes</h1>
	{#if data.recipes.length}
		<p>These aren't in the main list yet.</p>
		<ul>
			{#each data.recipes as recipe}
				<li>
					<a href="{base}/{recipe.listName}/{recipe.slug}">{recipe.title}</a>
					<span>{recipe.suggested.label}{recipe.suggested.note ? ` ${recipe.suggested.note}` : ''}</span>
				</li>
			{/each}
		</ul>
	{:else}
		<p>Nothing is waiting. <a href="{base}/">See all recipes</a></p>
	{/if}
</main>

<SiteFooter />

<style>
	main {
		padding-block: var(--space-4);
	}

	ul {
		margin: var(--space-3) 0 0;
		padding: 0;
		list-style: none;
	}

	li {
		padding: var(--space-2) 0;
		border-top: 1px solid var(--line-strong);
	}

	li a {
		display: block;
		font-weight: 600;
	}

	li span {
		color: var(--ink-faint);
		font-size: var(--text-sm);
	}
</style>
