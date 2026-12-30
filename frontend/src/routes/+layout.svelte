<script>
	import { onMount } from 'svelte';
	import '../app.css';
	import favicon from '$lib/assets/favicon.svg';
	import { hydrateUserData } from '$lib/user-data.js';

	let { children } = $props();

	onMount(() => {
		hydrateUserData();
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

{@render children?.()}
