<script>
	import { base } from '$app/paths';
	import { formatDuration } from '$lib/format.js';
	import { getRecipeImage } from '$lib/recipe-images.js';
	import {
		getMethodGroups,
		getRecipePreparations,
		getRecipeVariants,
		resolveIngredients
	} from '$lib/recipe-math.js';

	/* compact: for narrow lists that already show the photo beside the title. */
	let { recipe, id = undefined, compact = false } = $props();
	const shown = compact ? 8 : 5;

	/* In a scrolling list, one opened near the bottom would be cut off. Bring its
	   row to the top, moving only the list, so the name and arrow stay in view. */
	function reveal(node) {
		const row = node.closest('li');
		const list = row?.parentElement;
		if (!compact || !list) return;
		const box = list.getBoundingClientRect();
		if (node.getBoundingClientRect().bottom > box.bottom) {
			list.scrollTop += row.getBoundingClientRect().top - box.top;
		}
	}

	const image = getRecipeImage(recipe.listName, recipe.slug);
	const previewIngredients = resolveIngredients(recipe, { variantId: recipe.variantId });
	const variants = getRecipeVariants(recipe);
	const preparations = getRecipePreparations(recipe);
	const methodGroups = getMethodGroups(preparations);
	const primaryPreparation = preparations[0];
	const equipment = primaryPreparation?.equipment || [];
	const requiredEquipment = equipment.filter((item) => item.required);
	const optionalEquipment = equipment.filter((item) => !item.required);
	const detailHref = `${base}/${recipe.listName}/${recipe.slug}`;
</script>

<div class="recipe-preview" class:is-compact={compact} {id} use:reveal>
	<div class="recipe-preview__inner">
		{#if image && !compact}
			<figure class="recipe-preview__photo">
				<img
					src={image.src}
					alt="Photo of {recipe.title || recipe.slug}"
					width={image.width}
					height={image.height}
					loading="lazy"
					decoding="async"
				/>
			</figure>
		{/if}

		<div class="recipe-preview__content">
			{#if recipe.description}
				<p class="recipe-preview__desc">{recipe.description}</p>
			{/if}

			<dl class="recipe-preview__facts">
				{#if recipe.prepTime}
					<div>
						<dt>Prep</dt>
						<dd>{formatDuration(recipe.prepTime)}</dd>
					</div>
				{/if}
				{#if recipe.cookTime}
					<div>
						<dt>Cook</dt>
						<dd>{formatDuration(recipe.cookTime)}</dd>
					</div>
				{/if}
				{#if recipe.totalTime}
					<div>
						<dt>Total</dt>
						<dd>{formatDuration(recipe.totalTime)}</dd>
					</div>
				{/if}
				{#if recipe.servings}
					<div>
						<dt>Serves</dt>
						<dd>{recipe.servings}</dd>
					</div>
				{/if}
			</dl>

			{#if variants.length > 1 || preparations.length > 1}
				<p class="recipe-preview__options">
					{#if variants.length > 1}
						<span><strong>Variants:</strong> {variants.map((item) => item.label).join(' or ')}</span>
					{/if}
					{#if preparations.length > 1}
						<span>
							<strong>Preparations:</strong>
							{methodGroups.length > 1 ? methodGroups.map((group) => group.name).join(' or ') : preparations.map((item) => item.label).join(' or ')}
						</span>
					{/if}
				</p>
			{/if}

			{#if requiredEquipment.length > 0 || optionalEquipment.length > 0}
				<div class="recipe-preview__equipment">
					<p class="recipe-preview__label">
						Equipment{#if preparations.length > 1}
							<span> · {primaryPreparation.label}</span>{/if}
					</p>
					<ul class="equipment-list">
						{#each requiredEquipment as item}
							<li class="equipment-chip" class:is-specialty={item.specialty}>{item.label}</li>
						{/each}
						{#each optionalEquipment as item}
							<li class="equipment-chip is-optional">
								{item.label}
								<span class="equipment-chip__optional">optional</span>
							</li>
						{/each}
					</ul>
				</div>
			{/if}

			<div class="recipe-preview__ingredients">
				<p class="recipe-preview__label">Ingredients</p>
				<ul>
					{#each previewIngredients.slice(0, shown) as ingredient}
						<li>{ingredient.display}</li>
					{/each}
				</ul>
				{#if previewIngredients.length > shown}
					<p class="recipe-preview__more">
						+{previewIngredients.length - shown} more in the full recipe
					</p>
				{/if}
			</div>

			<div class="recipe-preview__actions">
				<a class="btn btn--primary btn--small" href={detailHref}>Open full recipe</a>
				{#if recipe.url}
					<a
						class="btn btn--secondary btn--small"
						href={recipe.url}
						target="_blank"
						rel="noopener noreferrer"
					>
						Original source
					</a>
				{/if}
			</div>
		</div>
	</div>
</div>

<style>
	.recipe-preview {
		container-type: inline-size;
		padding: var(--space-2) 0 var(--space-5);
		animation: preview-in 200ms var(--ease-out);
	}

	.recipe-preview__inner {
		display: grid;
		grid-template-columns: minmax(240px, 340px) minmax(0, 1fr);
		gap: var(--space-7);
		align-items: start;
	}

	.is-compact .recipe-preview__inner {
		grid-template-columns: minmax(0, 1fr);
	}

	.is-compact .recipe-preview__desc {
		font-size: var(--text-sm);
		line-height: 1.5;
	}

	.recipe-preview__photo {
		width: 100%;
		max-width: 340px;
		margin: 0;
	}

	.recipe-preview__photo img {
		display: block;
		width: 100%;
		height: auto;
		border: 1px solid var(--line);
		background: var(--paper-raised);
	}

	.recipe-preview__content {
		display: grid;
		gap: var(--space-3);
		min-width: 0;
	}

	.recipe-preview__desc {
		color: var(--ink-soft);
		font-size: var(--text-base);
		line-height: 1.6;
	}

	.recipe-preview__facts {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-5);
	}

	.recipe-preview__facts div {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.recipe-preview__facts dt {
		color: var(--ink-faint);
		font-size: var(--text-xs);
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.recipe-preview__facts dd {
		font-size: var(--text-sm);
		font-weight: 600;
	}

	.recipe-preview__options {
		display: flex;
		flex-wrap: wrap;
		gap: 4px var(--space-5);
		color: var(--ink-soft);
		font-size: var(--text-sm);
		line-height: 1.5;
	}

	.recipe-preview__options strong {
		color: var(--ink);
		font-weight: 600;
	}

	.recipe-preview__equipment {
		display: grid;
		gap: var(--space-1);
	}

	.recipe-preview__label {
		margin-bottom: var(--space-1);
		color: var(--ink-faint);
		font-size: var(--text-xs);
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.recipe-preview__label span {
		font-weight: 500;
		letter-spacing: 0.04em;
		text-transform: none;
	}

	.recipe-preview__ingredients ul {
		display: grid;
		gap: 2px;
		list-style: none;
		padding: 0;
		color: var(--ink-soft);
		font-size: var(--text-sm);
		line-height: 1.45;
	}

	.recipe-preview__ingredients li {
		position: relative;
		padding-left: 14px;
		overflow-wrap: anywhere;
	}

	.recipe-preview__ingredients li::before {
		content: '';
		position: absolute;
		left: 2px;
		top: 0.6em;
		width: 4px;
		height: 4px;
		border-radius: 50%;
		background: var(--tomato);
	}

	.recipe-preview__more {
		margin-top: var(--space-1);
		color: var(--ink-faint);
		font-size: var(--text-xs);
	}

	.recipe-preview__actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}

	@keyframes preview-in {
		from {
			opacity: 0;
			transform: translateY(-4px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}

	@container (max-width: 620px) {
		.recipe-preview__inner {
			grid-template-columns: minmax(0, 1fr);
			gap: var(--space-4);
		}

		.recipe-preview__photo {
			max-width: 360px;
		}
	}
</style>
