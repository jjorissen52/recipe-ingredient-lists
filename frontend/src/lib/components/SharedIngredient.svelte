<script>
	import { labelWeight, scaleIngredientLine } from '$lib/ingredients.js';

	let { row, recipes } = $props();
</script>

<article class="shared-item">
	<div class="shared-item__head">
		<h4>{row.label}</h4>
		<span class="shared-item__count">
			{row.totalCount} of {row.presence.length} recipes
		</span>
	</div>

	<ul class="presence-list" aria-label="Recipes using {row.label}, with quantities">
		{#each recipes as recipe, index}
			{#if row.presence[index] !== 'no'}
				{@const term = recipe.terms.get(row.key)}
				<li class="presence presence--{row.presence[index]}">
					<div class="presence__head">
						<span class="presence__recipe">{recipe.title}</span>
						{#if row.presence[index] === 'yes'}
							<span class="tag">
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
								Included
							</span>
						{:else}
							<span class="tag tag--maybe">Maybe</span>
						{/if}
					</div>
					<ul class="presence__lines">
						{#each term?.occurrences || [] as occurrence}
							<li>{labelWeight(scaleIngredientLine(occurrence.line, recipe.scale || 1))}</li>
						{/each}
					</ul>
				</li>
			{/if}
		{/each}
	</ul>
</article>

<style>
	.shared-item {
		padding-block: var(--space-4);
		border-top: 1px solid var(--line);
	}

	.shared-item__head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-4);
	}

	.shared-item__head h4 {
		font-family: var(--font-display);
		font-size: var(--text-xl);
		font-weight: 600;
		line-height: 1.2;
		letter-spacing: -0.01em;
		text-wrap: pretty;
	}

	.shared-item__count {
		flex: 0 0 auto;
		color: var(--ink-faint);
		font-size: var(--text-xs);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	.presence-list {
		display: grid;
		gap: var(--space-3);
		list-style: none;
		padding: 0;
		margin-top: var(--space-3);
	}

	.presence {
		display: grid;
		gap: 4px;
	}

	.presence__head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}

	.presence__recipe {
		color: var(--ink-soft);
		font-size: var(--text-sm);
		font-weight: 600;
		line-height: 1.4;
	}

	.presence .icon {
		--od-icon-size: 13px;
	}

	.presence__lines {
		display: grid;
		gap: 2px;
		list-style: none;
		margin: 0;
		padding-left: var(--space-3);
		border-left: 2px solid var(--line-strong);
		color: var(--ink-soft);
		font-size: var(--text-sm);
		line-height: 1.5;
		overflow-wrap: anywhere;
	}

	.presence--maybe .presence__lines {
		border-left-color: var(--line);
	}
</style>
