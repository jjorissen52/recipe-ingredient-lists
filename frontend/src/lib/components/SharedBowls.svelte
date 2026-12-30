<script>
	/* Which ingredients can be measured together before cooking starts. */
	let { bowls, tips = [] } = $props();
	const list = (bowl) => bowl.items.map((item) => item.text).join(', ');
	let shared = $derived(bowls.filter((bowl) => !bowl.direct));
	let direct = $derived(bowls.filter((bowl) => bowl.direct));
</script>

<details class="bowls" open>
	<summary>Fewer dishes: what can share a bowl</summary>
	{#if shared.length > 0}
		<p>Each group goes in at the same moment, so measure it into one bowl. The letters match the ingredient list.</p>
		<ul>
			{#each shared as bowl (bowl.letter)}
				<li>
					<span class="bowls__letter" aria-hidden="true">{bowl.letter}</span>
					<span>
						<strong><span class="visually-hidden">Bowl {bowl.letter}, </span>Step {bowl.step}:</strong>
						{list(bowl)}
						{#if bowl.tip}<em>{bowl.tip}</em>{/if}
					</span>
				</li>
			{/each}
		</ul>
	{/if}
	{#if direct.length > 0}
		<p>No bowl needed. Measure these straight into what the step uses:</p>
		<ul>
			{#each direct as bowl}
				<li>
					<span class="bowls__letter bowls__letter--none" aria-hidden="true">→</span>
					<span>
						<strong>Step {bowl.step}, {bowl.into.toLowerCase()}:</strong>
						{list(bowl)}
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
					<span class="bowls__letter bowls__letter--none" aria-hidden="true">!</span>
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
		grid-template-columns: auto minmax(0, 1fr);
		gap: var(--space-3);
	}

	em {
		display: block;
		color: var(--ink-soft);
	}

	.bowls__letter {
		display: grid;
		place-items: center;
		width: 22px;
		height: 22px;
		border-radius: 50%;
		background: var(--green);
		color: var(--paper-raised);
		font-size: var(--text-xs);
		font-weight: 700;
	}

	.bowls__letter--none {
		background: var(--green-tint);
		color: var(--green-deep);
	}
</style>
