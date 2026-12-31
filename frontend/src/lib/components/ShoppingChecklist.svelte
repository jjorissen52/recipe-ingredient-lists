<script>
	import { groupByAisle } from '$lib/aisles.js';
	import { isTicked } from '$lib/plan-store.js';

	let { summary, ticks, onToggle, hideTicked = false, large = false } = $props();

	let groups = $derived(
		groupByAisle(summary)
			.map((group) => ({ ...group, items: group.items.filter((item) => !hideTicked || !isTicked(ticks, item)) }))
			.filter((group) => group.items.length)
	);
	// With one recipe, how it's used fits on the same line.
	const extras = (item) => {
		const text = [item.about, ...item.detail, item.split.length === 1 && item.split[0].use].filter(Boolean).join(' · ');
		return text.charAt(0).toUpperCase() + text.slice(1);
	};
</script>

<div class="checklist" class:checklist--large={large}>
	{#each groups as group (group.title)}
		<section class="checklist__aisle">
			<h3>{group.title}</h3>
			<ul>
				{#each group.items as item (item.key)}
					{@const ticked = isTicked(ticks, item)}
					<li>
						<label class="check" class:is-ticked={ticked}>
							<input type="checkbox" checked={ticked} onchange={() => onToggle(item)} />
							<span class="check__body">
								<span class="check__main">
									<span class="check__name">{item.label}{#if item.optional}<small> optional</small>{/if}</span>
									<span class="check__amount">{item.amount}</span>
								</span>
								{#if extras(item)}<span class="check__more">{extras(item)}</span>{/if}
								{#if item.split.length > 1}
									<span class="check__more">
										For {item.split.map((part) => `${part.title.replace(/\s*\(.*$/s, '')} (${[part.amount.toLowerCase(), part.use].filter(Boolean).join(', ')})`).join(' and ')}
									</span>
								{/if}
							</span>
						</label>
					</li>
				{/each}
			</ul>
		</section>
	{/each}
</div>

<style>
	.checklist {
		columns: 2;
		column-gap: var(--space-7);
	}

	.checklist--large {
		columns: 1;
	}

	.checklist__aisle {
		margin-bottom: var(--space-5);
	}

	h3 {
		padding-bottom: var(--space-1);
		border-bottom: 1px solid var(--line-strong);
		font-size: var(--text-lg);
		break-after: avoid;
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		border-bottom: 1px solid var(--line);
		break-inside: avoid;
	}

	.check {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: var(--space-3);
		min-height: 44px;
		padding-block: 10px;
		cursor: pointer;
	}

	.check:hover {
		background: var(--green-tint);
	}

	input {
		width: 22px;
		height: 22px;
		margin: 0;
		accent-color: var(--green);
	}

	.checklist--large .check {
		min-height: 56px;
		padding-block: 14px;
		font-size: var(--text-lg);
	}

	.checklist--large input {
		width: 28px;
		height: 28px;
	}

	.check__body {
		display: grid;
		gap: 2px;
		min-width: 0;
	}

	.check__main {
		display: flex;
		justify-content: space-between;
		gap: var(--space-3);
		line-height: 1.4;
	}

	.check__name {
		font-weight: 600;
	}

	.check__name small {
		margin-left: var(--space-2);
		color: var(--ink-faint);
		font-size: var(--text-sm);
		font-weight: 400;
	}

	.check__amount {
		max-width: 55%;
		text-align: right;
		font-variant-numeric: tabular-nums;
	}

	.check__more {
		color: var(--ink-soft);
		font-size: var(--text-sm);
		line-height: 1.45;
	}

	.is-ticked .check__name,
	.is-ticked .check__amount {
		color: var(--ink-faint);
		text-decoration: line-through;
	}

	.is-ticked .check__more {
		display: none;
	}

	@media (max-width: 760px) {
		.checklist {
			columns: 1;
		}

		.checklist__aisle {
			margin-bottom: var(--space-3);
		}

		h3 {
			padding-bottom: 0;
			font-size: var(--text-base);
		}

		.check,
		.checklist--large .check {
			min-height: 44px;
			padding-block: 9px;
			font-size: var(--text-base);
		}

		.checklist--large input {
			width: 24px;
			height: 24px;
		}
	}
</style>
