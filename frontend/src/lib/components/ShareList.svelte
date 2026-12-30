<script>
	import { base } from '$app/paths';
	import { listQuery, loadSaved } from '$lib/plan-store.js';

	let { className = 'btn btn--secondary' } = $props();
	let status = $state('');

	async function share() {
		const url = `${window.location.origin}${base}/shop?${listQuery(loadSaved())}`;
		status = '';
		if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
			try {
				await navigator.share({ title: 'Shopping list', url });
				return;
			} catch (error) {
				if (error.name === 'AbortError') return; // They closed the share sheet.
			}
		}
		try {
			await navigator.clipboard.writeText(url);
			status = 'Link copied';
			setTimeout(() => (status = ''), 2500);
		} catch {
			window.prompt('Copy this link:', url);
		}
	}
</script>

<button class={className} type="button" onclick={share}><span aria-live="polite">{status || 'Share list'}</span></button>
