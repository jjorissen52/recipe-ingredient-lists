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
		<span>Favorite</span>
	{/if}
</button>

<style>
	.favorite-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		width: 44px;
		height: 44px;
		flex: none;
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: transparent;
		color: var(--ink-soft);
		font-size: var(--text-sm);
		font-weight: 600;
		line-height: 1.2;
		cursor: pointer;
	}

	.favorite-button.has-label {
		width: auto;
		padding: 0 var(--space-4);
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--paper-raised);
		color: var(--ink);
	}

	.icon {
		--od-icon-size: 24px;
	}

	.has-label .icon {
		--od-icon-size: 20px;
	}

	.is-favorite .icon {
		color: var(--tomato);
		animation: beat 220ms var(--ease-out);
	}

	@keyframes beat {
		50% {
			transform: scale(1.25);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.is-favorite .icon {
			animation: none;
		}
	}

	/* On a touch screen, hover would stay stuck on after a tap. */
	@media (hover: hover) {
		.favorite-button:hover {
			background: var(--tomato-tint);
		}
	}
</style>
