<script>
	let { line, onSelect } = $props();
</script>

{#if line.labels.prefix}
	<span class="ingredient-choice__prefix">{line.labels.prefix}</span>
{:else if !line.compact}
	{line.display}
{/if}
<span class="ingredient-choice" role="group" aria-label="Choose one: {line.labels.names.join(' or ')}">
	<span class="ingredient-choice__options">
		{#each line.labels.names as name, index}
			{#if index > 0}
				<span class="ingredient-choice__or" aria-hidden="true">or</span>
			{/if}
			<button
				class="ingredient-choice__option"
				class:is-selected={line.selected === index}
				type="button"
				aria-pressed={line.selected === index}
				onclick={() => onSelect(index)}
			>
				{name}
			</button>
		{/each}
	</span>
	{#if line.note}
		<span class="ingredient-choice__note">{line.note}</span>
	{/if}
</span>

