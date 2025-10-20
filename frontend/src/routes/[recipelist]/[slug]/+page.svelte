<script>
	import { base } from '$app/paths';

	let { data } = $props();
	const { recipe } = data;

	// Join ingredients with newlines
	const ingredientsText = recipe.ingredients.join('\n');

	// Copy to clipboard functionality
	let copyButtonText = $state('Copy To Clipboard');
	let copyPromptButtonText = $state('Copy To Clipboard');

	async function copyToClipboard() {
		try {
			await navigator.clipboard.writeText(ingredientsText);
			copyButtonText = 'Copied!';
			setTimeout(() => {
				copyButtonText = 'Copy To Clipboard';
			}, 2000);
		} catch (err) {
			console.error('Failed to copy:', err);
			copyButtonText = 'Failed to copy';
			setTimeout(() => {
				copyButtonText = 'Copy To Clipboard';
			}, 2000);
		}
	}

	// Assistant prompt text
	const assistantPromptText = `Please use this ingredient list to create a Google Keep shopping list for me:\n\n${recipe.title || recipe.slug}\n\n${ingredientsText}`;

	async function copyPromptToClipboard() {
		try {
			await navigator.clipboard.writeText(assistantPromptText);
			copyPromptButtonText = 'Copied!';
			setTimeout(() => {
				copyPromptButtonText = 'Copy To Clipboard';
			}, 2000);
		} catch (err) {
			console.error('Failed to copy:', err);
			copyPromptButtonText = 'Failed to copy';
			setTimeout(() => {
				copyPromptButtonText = 'Copy To Clipboard';
			}, 2000);
		}
	}
</script>

<div class="min-h-screen bg-gray-50 p-8">
	<nav class="mb-4">
		<a href="{base}/" class="text-blue-600 hover:underline">← Back to lists</a>
	</nav>

	<h1 class="text-3xl font-bold mb-2">{recipe.title || recipe.slug}</h1>

	{#if recipe.group}
		<p class="text-gray-600 mb-4">Category: {recipe.group}</p>
	{/if}

	{#if recipe.url}
		<p class="mb-4">
			<a href={recipe.url} target="_blank" rel="noopener noreferrer" class="text-blue-600 hover:underline">
				View original recipe
			</a>
		</p>
	{/if}

	<div class="flex items-center justify-between mb-2">
		<h2 class="text-xl font-semibold">Assistant Prompt</h2>
		<button
			onclick={copyPromptToClipboard}
			class="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition-colors"
		>
			{copyPromptButtonText}
		</button>
	</div>

	<pre class="bg-white p-4 rounded border border-gray-300 whitespace-pre-wrap font-mono text-sm mb-8">{assistantPromptText}</pre>

	<div class="flex items-center justify-between mb-2">
		<h2 class="text-xl font-semibold">Ingredients</h2>
		<button
			onclick={copyToClipboard}
			class="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition-colors"
		>
			{copyButtonText}
		</button>
	</div>

	<pre class="bg-white p-4 rounded border border-gray-300 whitespace-pre-wrap font-mono text-sm">{ingredientsText}</pre>
</div>
