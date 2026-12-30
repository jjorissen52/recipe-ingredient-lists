<script>
	import { base } from '$app/paths';
	import { getRecipeImage } from '$lib/recipe-images.js';
	import PreviewToggle from './PreviewToggle.svelte';

	/* One recipe someone might add: a line about why, a button, and the rest behind the arrow. */
	let { recipe, id, open = false, added = false, onToggle, onAdd, why, children } = $props();
	const image = $derived(getRecipeImage(recipe.listName, recipe.slug));
	const title = $derived(recipe.title.replace(/\s*\(.*$/s, ''));
</script>

<li class="suggest">
	<div class="suggest__row">
		<a class="suggest__link" class:has-media={image} href="{base}/{recipe.listName}/{recipe.slug}">
			{#if image}
				<img src={image.src} alt="" width={image.width} height={image.height} loading="lazy" decoding="async" />
			{/if}
			<span>
				<span class="suggest__title">{title}</span>
				<span class="suggest__why">{@render why()}</span>
			</span>
		</a>
		<button
			class="btn btn--secondary suggest__add"
			class:is-added={added}
			type="button"
			aria-pressed={added}
			aria-label="{added ? 'Added' : 'Add'}: {title}"
			onclick={onAdd}
		>
			{added ? 'Added' : 'Add'}
		</button>
		<PreviewToggle {open} controls={id} {title} onclick={onToggle} />
	</div>
	{#if open}
		<div class="suggest__more" {id}>{@render children()}</div>
	{/if}
</li>

<style>
	.suggest {
		border-bottom: 1px solid var(--line);
	}

	.suggest__row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto 36px;
		align-items: center;
		gap: var(--space-2);
		padding-block: var(--space-2);
	}

	.suggest__link {
		display: grid;
		align-items: center;
		gap: var(--space-3);
		color: var(--ink);
		text-decoration: none;
	}

	.suggest__link.has-media {
		grid-template-columns: 48px minmax(0, 1fr);
	}

	img {
		display: block;
		width: 48px;
		height: 48px;
		object-fit: cover;
	}

	.suggest__title,
	.suggest__why {
		display: block;
	}

	.suggest__title {
		font-family: var(--font-display);
		font-size: 1.15rem;
		font-weight: 500;
		line-height: 1.2;
		letter-spacing: -0.012em;
		text-wrap: pretty;
	}

	.suggest__link:hover .suggest__title {
		color: var(--green-deep);
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.suggest__why {
		margin-top: 3px;
		color: var(--ink-soft);
		font-size: var(--text-xs);
		line-height: 1.45;
		font-variant-numeric: tabular-nums;
	}

	.suggest__add {
		min-height: 40px;
		padding-inline: var(--space-3);
	}

	/* Same width either way, so the row doesn't shift when it's tapped. */
	.suggest__add {
		min-width: 70px;
	}

	.suggest__add.is-added {
		border-color: var(--green);
		background: var(--green);
		color: var(--paper-raised);
	}

	.suggest__more {
		display: grid;
		gap: var(--space-3);
		padding-block: var(--space-1) var(--space-4);
	}
</style>
