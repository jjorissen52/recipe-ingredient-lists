<script>
	let { open = false, controls, title, onclick } = $props();
</script>

<button
	class="preview-toggle"
	type="button"
	aria-expanded={open}
	aria-controls={controls}
	aria-label="{open ? 'Hide' : 'Show'} a preview of {title}"
	{onclick}
>
	<svg class="icon" class:is-open={open} viewBox="0 0 16 16" aria-hidden="true">
		<path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
	</svg>
</button>

<style>
	.preview-toggle {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 44px;
		height: 44px;
		flex: none;
		border: 0;
		border-radius: 50%;
		background: transparent;
		color: var(--ink-soft);
		cursor: pointer;
	}

	.icon {
		--od-icon-size: 20px;
		transition: transform var(--duration) var(--ease-out);
	}

	.is-open {
		transform: rotate(180deg);
	}

	.preview-toggle[aria-expanded='true'] {
		color: var(--green-deep);
	}

	/* On a touch screen, hover would stay stuck on after a tap. */
	@media (hover: hover) {
		.preview-toggle:hover {
			background: var(--green-tint);
			color: var(--green-deep);
		}
	}
</style>
