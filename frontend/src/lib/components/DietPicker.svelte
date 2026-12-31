<script>
	import { DIETS } from '$lib/recipe-math.js';

	let { value = $bindable('any'), onchange = undefined } = $props();
</script>

<select class="diet" class:is-active={value !== 'any'} aria-label="Diet" bind:value onchange={() => onchange?.(value)}>
	{#each DIETS as diet (diet.id)}
		<option value={diet.id}>{diet.label}</option>
	{/each}
</select>

<style>
	.diet {
		min-height: 40px;
		padding: 0 var(--space-2);
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--paper-raised);
		color: var(--ink);
		font: inherit;
		font-size: var(--text-sm);
		font-weight: 600;
	}

	/* Like the chips beside it: green while it's hiding something. */
	.diet.is-active {
		border-color: var(--green);
		background: var(--green);
		color: var(--paper-raised);
	}

	.diet option {
		background: var(--paper-raised);
		color: var(--ink);
	}
</style>
