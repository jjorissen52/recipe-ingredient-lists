<script>
	import { base } from '$app/paths';

	let { active = '' } = $props();
</script>

<header class="site-header">
	<div class="container site-header__inner">
		<a class="brand" href="{base}/">
			<span>The Recipe Index</span>
			<span class="brand__dot" aria-hidden="true"></span>
		</a>

		<nav class="site-nav" aria-label="Main">
			<a
				class="site-nav__link"
				href="{base}/"
				aria-current={active === 'home' ? 'page' : undefined}
			>
				Recipes
			</a>
			<a class="site-nav__link" href="{base}/plan" aria-current={active === 'plan' ? 'page' : undefined}>
				Plan
			</a>
			<a class="site-nav__link" href="{base}/shop" aria-current={active === 'shop' ? 'page' : undefined}>
				Shop
			</a>
		</nav>
	</div>
</header>
