<script>
	/* `tone` is the bowl's highlighter color, put on the option that's chosen. */
	let { line, onSelect, tone } = $props();
	let mark = $derived(tone === undefined ? '' : `mark tone-${tone}`);
</script>

{#if line.labels.prefix}
	<span class="ingredient-choice__prefix {mark}">{line.labels.prefix}</span>
{:else if !line.compact}
	<span class={mark}>{line.display}</span>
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
				<span class={line.selected === index ? mark : ''}>{name}</span>
			</button>
		{/each}
	</span>
	{#if line.note}
		<span class="ingredient-choice__note">{line.note}</span>
	{/if}
</span>

