<script>
	import { userData, addTag, removeTag } from '$lib/user-data.js';

	let { recipeId, recipeTitle } = $props();
	let tagDraft = $state('');
	let message = $state('');
	let messageKind = $state('ok');
	let tagInput = $state(null);

	let tags = $derived($userData.tags[recipeId] || []);

	function submitTag() {
		const value = tagDraft.trim();
		if (!value) {
			message = 'Type a tag first.';
			messageKind = 'error';
			tagInput?.focus();
			return;
		}
		const result = addTag(recipeId, value);
		if (result === 'duplicate') {
			message = `“${value}” is already on this recipe.`;
			messageKind = 'error';
		} else if (result === 'added') {
			tagDraft = '';
			message = `Added “${value}”.`;
			messageKind = 'ok';
		} else {
			message = 'Type a tag first.';
			messageKind = 'error';
		}
		tagInput?.focus();
	}

	function handleKeydown(event) {
		if (event.key === 'Enter') {
			event.preventDefault();
			submitTag();
		}
	}
</script>

<section class="tags-editor" aria-labelledby="tags-title">
	<header class="tags-editor__head">
		<h2 id="tags-title">Your tags</h2>
		<p>Private to this browser. Group recipes your way.</p>
	</header>

	{#if tags.length > 0}
		<ul class="tag-chips" aria-label="Tags on {recipeTitle}">
			{#each tags as tag (tag)}
				<li class="tag-chip">
					<span>{tag}</span>
					<button
						class="tag-chip__remove"
						type="button"
						aria-label="Remove tag {tag} from {recipeTitle}"
						onclick={() => {
							removeTag(recipeId, tag);
							message = `Removed “${tag}”.`;
							messageKind = 'ok';
						}}
					>
						<svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
							<path
								d="m4 4 8 8M12 4l-8 8"
								fill="none"
								stroke="currentColor"
								stroke-width="1.6"
								stroke-linecap="round"
							/>
						</svg>
					</button>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="tags-editor__empty">No tags yet. Add one like “Weeknight” or “To try”.</p>
	{/if}

	<div class="tag-add">
		<label class="tag-add__label" for="recipe-tag-input">Add a tag</label>
		<div class="tag-add__row">
			<input
				id="recipe-tag-input"
				class="tag-add__input"
				type="text"
				maxlength="32"
				placeholder="Weeknight"
				autocomplete="off"
				bind:this={tagInput}
				bind:value={tagDraft}
				onkeydown={handleKeydown}
			/>
			<button class="btn btn--secondary btn--small" type="button" onclick={submitTag}>
				Add tag
			</button>
		</div>
	</div>

	{#if message}
		<p class="tags-editor__message" class:is-error={messageKind === 'error'} role="status">
			{message}
		</p>
	{/if}
</section>

<style>
	.tags-editor {
		display: grid;
		gap: var(--space-3);
		max-width: 640px;
		margin-top: var(--space-6);
		padding-top: var(--space-4);
		border-top: 2px solid var(--ink);
	}

	.tags-editor__head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--space-2) var(--space-4);
	}

	.tags-editor__head h2 {
		font-size: var(--text-xl);
	}

	.tags-editor__head p,
	.tags-editor__empty {
		color: var(--ink-faint);
		font-size: var(--text-sm);
	}

	.tag-chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		list-style: none;
		padding: 0;
	}

	.tag-chip {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		min-height: 44px;
		padding-left: var(--space-3);
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--paper-raised);
		color: var(--ink);
		font-size: var(--text-sm);
		font-weight: 600;
	}

	.tag-chip__remove {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 44px;
		height: 44px;
		border: 0;
		background: transparent;
		color: var(--ink-soft);
	}

	.tag-chip__remove .icon {
		--od-icon-size: 13px;
	}

	.tag-chip__remove:hover {
		background: var(--tomato-tint);
		color: var(--tomato);
	}

	.tag-add {
		display: grid;
		gap: var(--space-2);
		margin-top: var(--space-1);
	}

	.tag-add__label {
		color: var(--ink);
		font-size: var(--text-sm);
		font-weight: 600;
	}

	.tag-add__row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}

	.tag-add__input {
		flex: 1 1 200px;
		min-height: 44px;
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--paper-raised);
		color: var(--ink);
		font-size: 1rem;
	}

	.tag-add__input:hover {
		border-color: var(--green);
	}

	.tags-editor__message {
		color: var(--green-deep);
		font-size: var(--text-sm);
	}

	.tags-editor__message.is-error {
		color: var(--tomato);
	}
</style>
