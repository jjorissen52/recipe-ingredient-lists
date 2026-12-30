<script>
	import { userData, toggleFavorite } from '$lib/user-data.js';

	let { recipeId, recipeTitle = 'this recipe', showLabel = false } = $props();
	let isFavorite = $derived($userData.favorites.includes(recipeId));
</script>

<button
	class="favorite-button"
	class:has-label={showLabel}
	class:is-favorite={isFavorite}
	type="button"
	aria-pressed={isFavorite}
	aria-label={isFavorite
		? `Remove ${recipeTitle} from favorites`
		: `Add ${recipeTitle} to favorites`}
	onclick={() => toggleFavorite(recipeId)}
>
	<svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
		<path
			d="M8 13.4 3.9 9.6a2.7 2.7 0 0 1 3.7-3.9l.4.4.4-.4a2.7 2.7 0 0 1 3.7 3.9L8 13.4Z"
			fill={isFavorite ? 'currentColor' : 'none'}
			stroke="currentColor"
			stroke-width="1.4"
			stroke-linecap="round"
			stroke-linejoin="round"
		/>
	</svg>
	{#if showLabel}
		<span>{isFavorite ? 'Favorited' : 'Favorite'}</span>
	{/if}
</button>

<style>
	.favorite-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-width: 44px;
		min-height: 44px;
		padding: 0;
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--paper-raised);
		color: var(--ink-soft);
		font-size: var(--text-sm);
		font-weight: 600;
		line-height: 1.2;
		transition:
			background-color var(--duration) var(--ease-out),
			border-color var(--duration) var(--ease-out),
			color var(--duration) var(--ease-out);
	}

	.favorite-button.has-label {
		padding: 0 var(--space-4);
	}

	.favorite-button .icon {
		--od-icon-size: 18px;
	}

	.favorite-button:hover {
		background: var(--green-tint);
		border-color: var(--green);
		color: var(--green-deep);
	}

	.favorite-button.is-favorite {
		background: var(--tomato-tint);
		border-color: var(--tomato);
		color: var(--tomato);
	}

	.favorite-button.is-favorite:hover {
		background: var(--tomato-tint);
		border-color: var(--tomato);
		color: var(--tomato);
	}
</style>
