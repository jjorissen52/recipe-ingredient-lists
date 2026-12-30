<script>
	import { labelWeight, scaleIngredientLine } from '$lib/ingredients.js';

	let { choice, selected = 0, scale = 1, onSelect } = $props();

	let prefixText = $derived(
		choice.prefix
			? labelWeight(scaleIngredientLine(`${choice.prefix} x`, scale).replace(/ x$/, ''))
			: ''
	);

	function optionLabel(option) {
		if (choice.kind === 'separate') return labelWeight(scaleIngredientLine(option.line, scale));
		return option.text;
	}
</script>

<span
	class="ingredient-choice"
	role="group"
	aria-label="Choose one: {choice.options.map((option) => option.text).join(' or ')}"
>
	{#if prefixText}
		<span class="ingredient-choice__prefix">{prefixText}</span>
	{/if}
	<span class="ingredient-choice__options">
		{#each choice.options as option, index}
			{#if index > 0}
				<span class="ingredient-choice__or" aria-hidden="true">or</span>
			{/if}
			<button
				class="ingredient-choice__option"
				class:is-selected={selected === index}
				type="button"
				aria-pressed={selected === index}
				onclick={() => onSelect(index)}
			>
				{optionLabel(option)}
			</button>
		{/each}
	</span>
</span>
