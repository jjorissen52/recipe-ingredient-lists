<script>
	import { onMount } from 'svelte';
	import HomePage from '../routes/+page.svelte';
	import DetailPage from '../routes/[recipelist]/[slug]/+page.svelte';
	import PlannerPage from '../routes/plan/+page.svelte';
	import { hydrateUserData } from '$lib/user-data.js';
	import recipes from '../../static/recipes.json';

	const base = '/recipe-ingredient-lists';

	let route = $state({ name: 'home', key: 'home' });

	function parseHash() {
		const hash = window.location.hash;
		if (!hash.startsWith('#/')) return null;

		const raw = hash.slice(1);
		const path = raw.split('?')[0].replace(/\/+$/, '') || '/';

		if (path === '/') return { name: 'home', key: 'home' };
		if (path === '/plan') return { name: 'plan', key: hash };

		const segments = path
			.split('/')
			.filter(Boolean)
			.map((segment) => {
				try {
					return decodeURIComponent(segment);
				} catch {
					return segment;
				}
			});

		if (segments.length === 2) {
			const recipe = recipes.find(
				(item) => item.listName === segments[0] && item.slug === segments[1]
			);
			if (recipe) {
				return { name: 'detail', recipe, key: `detail:${recipe.listName}/${recipe.slug}` };
			}
		}

		return { name: 'missing', key: hash };
	}

	function applyHash() {
		const next = parseHash();
		if (!next) return;
		route = next;
		document.title =
			next.name === 'detail'
				? `${next.recipe.title || next.recipe.slug} · The Recipe Index`
				: next.name === 'plan'
					? 'Shopping list · The Recipe Index'
					: 'The Recipe Index';
		requestAnimationFrame(() => window.scrollTo(0, 0));
	}

	function handleClick(event) {
		if (
			event.defaultPrevented ||
			event.button !== 0 ||
			event.metaKey ||
			event.ctrlKey ||
			event.shiftKey ||
			event.altKey
		) {
			return;
		}

		const target = event.target instanceof Element ? event.target.closest('a') : null;
		if (!target || target.target === '_blank' || target.hasAttribute('download')) return;

		const href = target.getAttribute('href');
		if (!href) return;
		if (href.startsWith('#')) {
			if (href.length > 1 && !href.startsWith('#/')) {
				let id = href.slice(1);
				try {
					id = decodeURIComponent(id);
				} catch {
					// Keep the raw fragment if it is not valid percent-encoding.
				}
				const targetElement = document.getElementById(id);
				if (targetElement) {
					event.preventDefault();
					targetElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
				}
			}
			return;
		}
		if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) return;

		let path = href;
		if (base && (path === base || path.startsWith(`${base}/`))) {
			path = path.slice(base.length) || '/';
		} else if (!path.startsWith('/')) {
			return;
		}

		event.preventDefault();
		const nextHash = `#${path.startsWith('/') ? path : `/${path}`}`;
		if (window.location.hash === nextHash) {
			applyHash();
			window.scrollTo(0, 0);
		} else {
			window.location.hash = nextHash;
		}
	}

	onMount(() => {
		hydrateUserData();
		applyHash();
		window.addEventListener('hashchange', applyHash);
		document.addEventListener('click', handleClick);
		return () => {
			window.removeEventListener('hashchange', applyHash);
			document.removeEventListener('click', handleClick);
		};
	});
</script>

{#key route.key}
	{#if route.name === 'home'}
		<HomePage data={{ recipes }} />
	{:else if route.name === 'plan'}
		<PlannerPage data={{ recipes }} />
	{:else if route.name === 'detail'}
		<DetailPage data={{ recipe: route.recipe }} />
	{:else}
		<main class="container" style="padding-block: 64px;">
			<span class="eyebrow">Not found</span>
			<h1 style="margin-top: 12px; font-size: clamp(2.5rem, 6vw, 4rem);">Recipe not found</h1>
			<p style="margin-top: 16px; color: var(--ink-soft);">
				This preview link does not match a recipe in the index.
			</p>
			<p style="margin-top: 24px;">
				<a class="btn btn--primary" href="{base}/">Back to recipes</a>
			</p>
		</main>
	{/if}
{/key}
