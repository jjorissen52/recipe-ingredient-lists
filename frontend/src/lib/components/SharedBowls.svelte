<script>
	import { onMount } from 'svelte';

	/* Which ingredients can be measured together before cooking starts. */
	let { bowls, tips = [] } = $props();
	let open = $state(true);

	/* The colors already show this, so on a phone it starts folded up. */
	onMount(() => (open = window.matchMedia('(min-width: 561px)').matches));
</script>

<details class="bowls" bind:open>
	<summary>Fewer dishes: what can share a bowl</summary>
	{#if bowls.length > 0}
		<p>Each color goes in at the same moment, so measure it together. Look for the same color in the list and the steps. Gray in the steps means it goes in on its own.</p>
		<ul>
			{#each bowls as bowl (bowl.letter)}
				<li>
					<span class="bowl-letter tone-{bowl.tone}"><span class="visually-hidden">Bowl </span>{bowl.letter}</span>
					<span>
						<strong>Step {bowl.step}{#if bowl.direct}, straight into the {bowl.into.toLowerCase()}{/if}:</strong>
						{bowl.items.map((item) => item.text).join(', ')}
						{#if bowl.tip}<em>{bowl.tip}</em>{/if}
					</span>
				</li>
			{/each}
		</ul>
	{/if}
	{#if tips.length > 0}
		<p>Also worth knowing:</p>
		<ul>
			{#each tips as { step, tip }}
				<li>
					<span class="bowls__note" aria-hidden="true">!</span>
					<span><strong>Step {step}:</strong> {tip}</span>
				</li>
			{/each}
		</ul>
	{/if}
</details>

<style>
	.bowls {
		margin-top: var(--space-4);
		padding: var(--space-3) var(--space-4);
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--paper-raised);
		font-size: var(--text-sm);
		line-height: 1.5;
	}

	summary {
		min-height: 32px;
		font-size: var(--text-base);
		font-weight: 700;
		cursor: pointer;
	}

	p {
		margin-block: var(--space-2);
		color: var(--ink-soft);
	}

	ul {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		display: grid;
		grid-template-columns: 24px minmax(0, 1fr);
		gap: var(--space-3);
	}

	em {
		display: block;
		color: var(--ink-soft);
	}

	.bowls__note {
		font-weight: 700;
		text-align: center;
	}

	@media (max-width: 560px) {
		.bowls {
			margin-top: var(--space-3);
			padding: var(--space-2) var(--space-3);
		}

		summary {
			font-size: var(--text-sm);
			line-height: 32px;
		}
	}
</style>
