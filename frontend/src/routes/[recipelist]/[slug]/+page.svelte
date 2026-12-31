<script>
	import { onMount, tick } from 'svelte';
	import { base } from '$app/paths';
	import SiteHeader from '$lib/components/SiteHeader.svelte';
	import SiteFooter from '$lib/components/SiteFooter.svelte';
	import FavoriteButton from '$lib/components/FavoriteButton.svelte';
	import IngredientChoice from '$lib/components/IngredientChoice.svelte';
	import AddToList from '$lib/components/AddToList.svelte';
	import { loadSaved } from '$lib/plan-store.js';
	import AlertSign from '$lib/components/AlertSign.svelte';
	import SharedBowls from '$lib/components/SharedBowls.svelte';
	import RecipeTags from '$lib/components/RecipeTags.svelte';
	import { formatDuration } from '$lib/format.js';
	import { getRecipeImage } from '$lib/recipe-images.js';
	import {
		getLooseTips,
		getMethodGroups,
		getRecipePreparations,
		getCookware,
		getRecipeVariants,
		cookIn,
		getSharedBowls,
		parseServingCount,
		resolveIngredients,
		getUses,
		markSteps
	} from '$lib/recipe-math.js';

	let { data } = $props();
	const { recipe } = data;
	const recipeId = `${recipe.listName}/${recipe.slug}`;
	const image = getRecipeImage(recipe.listName, recipe.slug);
	const recipeVariants = getRecipeVariants(recipe);
	const preparations = getRecipePreparations(recipe);
	const methodGroups = getMethodGroups(preparations);
	const baseServings = parseServingCount(recipe.servings);

	let selectedVariantId = $state(recipeVariants[0].id);
	let selectedPreparationId = $state(preparations[0].id);
	let desiredServings = $state(baseServings);
	let choiceSelections = $state({});
	let potChoices = $state({});
	let fromList = $state(false);

	let currentVariant = $derived(
		recipeVariants.find((variant) => variant.id === selectedVariantId) || recipeVariants[0]
	);
	let currentPreparation = $derived(
		preparations.find((preparation) => preparation.id === selectedPreparationId) ||
			preparations[0]
	);
	let equipmentList = $derived(currentPreparation.equipment || []);
	let scaleFactor = $derived(
		baseServings && Number(desiredServings) > 0 ? Number(desiredServings) / baseServings : 1
	);
	/* What it can be cooked in: one choice, however many pots it takes. */
	let cookware = $derived(getCookware(currentPreparation));
	let cooking = $derived(cookware.find((way) => way.label === potChoices[currentPreparation.id]) || cookware[0]);
	let lines = $derived(
		resolveIngredients(recipe, {
			variantId: selectedVariantId,
			prepId: selectedPreparationId,
			pot: cooking?.pot,
			choices: choiceSelections,
			scale: scaleFactor
		})
	);
	let bowls = $derived(getSharedBowls(currentPreparation, lines));
	let sections = $derived(markSteps(cookIn(currentPreparation, cooking?.pot), bowls, lines, scaleFactor));
	let stepCount = $derived(sections.reduce((count, section) => count + section.steps.length, 0));
	/* The ingredient someone is looking for in the steps. */
	let found = $state(null);
	async function findInSteps(use) {
		found = found?.key === use.key ? null : use;
		if (!found) return;
		await tick();
		const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		(document.querySelector('.method .is-found') || document.getElementById(`step-${use.step}`))
			?.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
	}
	let looseTips = $derived(getLooseTips(currentPreparation, bowls));
	let savedPlan = $state([]);
	let listEntry = $derived({
		id: recipeId,
		variantId: selectedVariantId,
		prepId: selectedPreparationId,
		...(cooking?.pot ? { pot: cooking.pot } : {}),
		servings: Number(desiredServings) || baseServings || 1,
		choices: Object.fromEntries(Object.entries(choiceSelections).filter(([, option]) => Number(option) > 0))
	});
	// Long titles keep their explanation as a second, smaller line, like the book.
	const [, title, subtitle] = (recipe.title || recipe.slug).match(/^(.*?)(?:\s*\(\s*(.*)\))?$/s);
	let methodGroup = $derived(methodGroups.find((group) => group.ways.some((way) => way.id === currentPreparation.id)));
	// Another version keeps the pot you picked, if it can be made in it.
	function setMethodGroup(group) {
		const now = methodGroup.ways.find((way) => way.id === currentPreparation.id).label;
		setPreparationChoice((group.ways.find((way) => way.label === now) || group.ways[0]).id);
	}
	let hasTimes = $derived(currentPreparation.id === preparations[0].id && Boolean(recipe.prepTime || recipe.cookTime || recipe.totalTime));
	let gear = $derived(cooking?.equipment || equipmentList);
	let lineGroups = $derived.by(() => {
		const groups = [];
		for (const line of lines.filter((item) => !item.fromSteps)) {
			if (groups.at(-1)?.title !== line.section) groups.push({ title: line.section, lines: [] });
			groups.at(-1).lines.push(line);
		}
		return groups;
	});
	const forMethod = (note) => (note && typeof note === 'object' ? note[currentPreparation.id] : note) || '';
	let batchNote = $derived(
		scaleFactor >= 1.5
			? forMethod(recipe.bigBatch)
			: scaleFactor <= 0.6
				? forMethod(recipe.smallBatch)
				: ''
	);
	let stepLines = $derived(lines.filter((line) => line.fromSteps));
	let ingredientsText = $derived(
		lines
			.filter((line) => !line.madeFrom)
			.map((line) => line.text)
			.join('\n')
	);
	let assistantPromptText = $derived(
		`Please use this ingredient list to create a Google Keep shopping list for me:\n\n${recipe.title || recipe.slug}\n\n${ingredientsText}`
	);
	let planHref = $derived.by(() => {
		let href = `${base}/plan?with=${encodeURIComponent(recipeId)}`;
		if (selectedVariantId !== recipeVariants[0].id) {
			href += `&variant=${encodeURIComponent(selectedVariantId)}`;
		}
		if (selectedPreparationId !== preparations[0].id) {
			href += `&prep=${encodeURIComponent(selectedPreparationId)}`;
		}
		if (cooking?.pot) href += `&pot=${encodeURIComponent(cooking.pot)}`;
		if (baseServings && Number(desiredServings) !== baseServings) {
			href += `&servings=${encodeURIComponent(desiredServings)}`;
		}
		const chosenOptions = Object.entries(choiceSelections).filter(
			([, optionIndex]) => Number(optionIndex) > 0
		);
		if (chosenOptions.length > 0) {
			href += `&choices=${encodeURIComponent(chosenOptions.map(([id, option]) => `${id}:${option}`).join(','))}`;
		}
		return href;
	});

	let copyStatus = $state('idle');
	let promptStatus = $state('idle');
	let copyTimer;
	let promptTimer;

	function setServings(next) {
		const numeric = Number(next);
		if (!Number.isFinite(numeric)) return;
		desiredServings = Math.max(1, Math.min(24, Math.round(numeric)));
	}

	/* A link can name a version: ?method=stovetop&version=gluten-free. Printed
	   QR codes use this, so an unknown name just shows the main version. */
	onMount(() => {
		const params = new URLSearchParams(window.location.search);
		const method = params.get('method');
		const version = params.get('version');
		if (preparations.some((item) => item.id === method)) selectedPreparationId = method;
		if (recipeVariants.some((item) => item.id === version)) selectedVariantId = version;
		// Opened from the shopping list: show it the way it's set up there.
		const listed = params.has('list') && loadSaved().find((entry) => entry.id === recipeId);
		if (listed) {
			fromList = true;
			if (recipeVariants.some((item) => item.id === listed.variantId)) selectedVariantId = listed.variantId;
			if (preparations.some((item) => item.id === listed.prepId)) selectedPreparationId = listed.prepId;
			if (Number(listed.servings) > 0) desiredServings = Number(listed.servings);
			choiceSelections = { ...listed.choices };
			const way = getCookware(currentPreparation).find((item) => item.pot && item.pot === listed.pot);
			if (way) potChoices = { [currentPreparation.id]: way.label };
		}
	});

	/* Keeps the address in step, so copying it shares what's on screen. */
	function nameVersionInAddress() {
		if (window.location.hash.startsWith('#/')) return;
		const url = new URL(window.location.href);
		for (const [key, value, main] of [
			['method', selectedPreparationId, preparations[0].id],
			['version', selectedVariantId, recipeVariants[0].id]
		]) {
			if (value === main) url.searchParams.delete(key);
			else url.searchParams.set(key, value);
		}
		window.history.replaceState(window.history.state, '', url);
	}

	function setVariantChoice(value) {
		selectedVariantId = value;
		nameVersionInAddress();
	}

	function setPreparationChoice(value) {
		selectedPreparationId = value;
		nameVersionInAddress();
	}

	function setChoice(id, optionIndex) {
		choiceSelections = { ...choiceSelections, [id]: optionIndex };
	}

	function adjustServings(delta) {
		const current = Number(desiredServings) || baseServings || 1;
		setServings(current + delta);
	}

	async function writeClipboard(text) {
		if (navigator.clipboard?.writeText) {
			try {
				await navigator.clipboard.writeText(text);
				return true;
			} catch {
				// Fall through to the selection-based fallback.
			}
		}
		const field = document.createElement('textarea');
		field.value = text;
		field.setAttribute('readonly', '');
		field.style.position = 'fixed';
		field.style.opacity = '0';
		document.body.appendChild(field);
		field.select();
		let copied = false;
		try {
			copied = document.execCommand('copy');
		} catch {
			copied = false;
		}
		field.remove();
		return copied;
	}

	async function copyToClipboard() {
		const ok = await writeClipboard(ingredientsText);
		copyStatus = ok ? 'copied' : 'error';
		clearTimeout(copyTimer);
		copyTimer = setTimeout(() => (copyStatus = 'idle'), 2200);
	}

	async function copyPromptToClipboard() {
		const ok = await writeClipboard(assistantPromptText);
		promptStatus = ok ? 'copied' : 'error';
		clearTimeout(promptTimer);
		promptTimer = setTimeout(() => (promptStatus = 'idle'), 2200);
	}
</script>

{#snippet findStep(use, name)}
	<button
		class="find-step"
		class:is-on={found?.key === use.key}
		type="button"
		aria-pressed={found?.key === use.key}
		aria-label="Find {name} in step {use.step}"
		onclick={() => findInSteps(use)}
	>
		{use.step}
	</button>
{/snippet}

{#snippet letter(use)}
	<span class="ingredient-row__letter">
		{#if use?.letter}
			<span class="bowl-letter tone-{use.tone}"><span class="visually-hidden">Bowl </span>{use.letter}</span>
		{/if}
	</span>
{/snippet}

{#snippet ingredient(line)}
	{@const uses = getUses(line, currentPreparation, bowls)}
	{@const divided = uses.length > 1 && uses.some((use) => use.letter || use.text)}
	{@const only = divided ? undefined : uses.find((use) => use.letter)}
	<li class:ingredient-line--choice={line.options.length > 1}>
		<div class="ingredient-row">
			<div class="ingredient-row__steps">
				{#if !divided}
					{#each uses as use (use.key)}{@render findStep(use, line.display)}{/each}
				{/if}
			</div>
			{@render letter(only)}
			<div>
				{#if line.options.length > 1}
					<IngredientChoice {line} tone={only?.tone} onSelect={(option) => setChoice(line.id, option)} />
				{:else}
					<span class={only ? `mark tone-${only.tone}` : ''}>{line.display}</span>
				{/if}
			</div>
		</div>
		{#if divided}
			<ul class="divided">
				{#each uses as use (use.key)}
					<li class="ingredient-row">
						<div class="ingredient-row__steps">{@render findStep(use, line.display)}</div>
						{@render letter(use)}
						<span><span class={use.letter ? `mark tone-${use.tone}` : ''}>{use.text || 'some'}</span></span>
					</li>
				{/each}
			</ul>
		{/if}
	</li>
{/snippet}

<SiteHeader />

<main class="detail container">
	{#if recipe.suggested}
		<p class="suggested-note"><strong>{recipe.suggested.label}</strong> Not in the main list yet. {recipe.suggested.note}</p>
	{/if}
	<a class="back-link" href="{base}/{fromList ? 'plan' : ''}">
		<svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
			<path
				d="M13 8H4M7.5 4 3.5 8l4 4"
				fill="none"
				stroke="currentColor"
				stroke-width="1.5"
				stroke-linecap="round"
				stroke-linejoin="round"
			/>
		</svg>
		{fromList ? 'Shopping list' : 'All recipes'}
	</a>

	<header class="detail__head" class:has-photo={image}>
		<div class="detail__intro">
			<h1>{title}</h1>
			{#if subtitle}<p class="detail__subtitle">{subtitle}</p>{/if}
			<div class="detail__add">
				<AddToList entry={listEntry} bind:saved={savedPlan} />
			</div>
			{#if recipe.description}
				<p class="detail__description">{recipe.description}</p>
			{/if}
			<!-- The times are for the first method; the others don't have their own yet. -->
			{#if hasTimes || recipe.servings}
				<dl class="detail__facts">
					{#if hasTimes && recipe.prepTime}
						<div>
							<dt>Prep</dt>
							<dd>{formatDuration(recipe.prepTime)}</dd>
						</div>
					{/if}
					{#if hasTimes && recipe.cookTime}
						<div>
							<dt>Cook</dt>
							<dd>{formatDuration(recipe.cookTime)}</dd>
						</div>
					{/if}
					{#if hasTimes && recipe.totalTime}
						<div>
							<dt>Total</dt>
							<dd>{formatDuration(recipe.totalTime)}</dd>
						</div>
					{/if}
					{#if recipe.servings}
						<div>
							<dt>Serves</dt>
							<dd>{desiredServings ?? recipe.servings}</dd>
						</div>
					{/if}
				</dl>
			{/if}
			{#if recipe.url}
				<a
					class="original-link"
					href={recipe.url}
					target="_blank"
					rel="noopener noreferrer"
				>
					View original recipe
					<svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
						<path
							d="M6 3h7v7M13 3 5 11"
							fill="none"
							stroke="currentColor"
							stroke-width="1.5"
							stroke-linecap="round"
							stroke-linejoin="round"
						/>
					</svg>
				</a>
			{/if}
		</div>

		{#if image}
			<figure class="detail__photo">
				<img
					src={image.src}
					alt="Photo of {recipe.title || recipe.slug}"
					width={image.width}
					height={image.height}
					fetchpriority="high"
				/>
			</figure>
		{/if}
	</header>

	<div class="detail__actions">
		<a class="btn btn--secondary" href={planHref}>Find similar recipes</a>
		<button
			class="btn btn--secondary"
			type="button"
			onclick={copyToClipboard}
			aria-describedby="ingredient-copy-help"
		>
			{copyStatus === 'copied'
				? 'Ingredients copied'
				: copyStatus === 'error'
					? 'Copy failed — try again'
					: 'Copy ingredients'}
		</button>
		<FavoriteButton
			recipeId={recipeId}
			recipeTitle={recipe.title || recipe.slug}
			showLabel={true}
		/>
		<span id="ingredient-copy-help" class="visually-hidden" aria-live="polite">
			{copyStatus === 'copied'
				? 'Ingredients copied to the clipboard.'
				: copyStatus === 'error'
					? 'Could not copy ingredients. Try again.'
					: ''}
		</span>
	</div>

	{#if recipeVariants.length > 1 || preparations.length > 1 || baseServings}
		<div class="recipe-settings" aria-label="Recipe options">
			{#if recipeVariants.length > 1}
				<div class="setting">
					<span class="setting__label" id="recipe-variant-label">Made as</span>
					<div class="segmented" role="group" aria-labelledby="recipe-variant-label">
						{#each recipeVariants as variant}
							<button
								class="segmented__option"
								class:is-selected={selectedVariantId === variant.id}
								type="button"
								aria-pressed={selectedVariantId === variant.id}
								onclick={() => setVariantChoice(variant.id)}
							>
								{variant.label}
							</button>
						{/each}
					</div>
				</div>
			{/if}

			{#if methodGroups.length > 1}
				<div class="setting">
					<span class="setting__label" id="recipe-group-label">Version</span>
					<div class="segmented" role="group" aria-labelledby="recipe-group-label">
						{#each methodGroups as group (group.name)}
							<button
								class="segmented__option"
								class:is-selected={group === methodGroup}
								type="button"
								aria-pressed={group === methodGroup}
								onclick={() => setMethodGroup(group)}
							>
								{group.name}
							</button>
						{/each}
					</div>
				</div>
			{/if}

			{#if methodGroup.ways.length > 1}
				<div class="setting">
					<span class="setting__label" id="recipe-prep-label">Method</span>
					<div class="segmented" role="group" aria-labelledby="recipe-prep-label">
						{#each methodGroup.ways as way (way.id)}
							<button
								class="segmented__option"
								class:is-selected={currentPreparation.id === way.id}
								type="button"
								aria-pressed={currentPreparation.id === way.id}
								onclick={() => setPreparationChoice(way.id)}
							>
								{way.label}
							</button>
						{/each}
					</div>
				</div>
			{/if}

			{#if baseServings}
				<div class="setting">
					<span class="setting__label" id="detail-servings-label">Servings</span>
					<div class="setting__servings">
						<div class="servings-stepper" role="group" aria-labelledby="detail-servings-label">
							<button
								type="button"
								onclick={() => adjustServings(-1)}
								disabled={desiredServings <= 1}
								aria-label="Decrease servings"
							>
								−
							</button>
							<input
								type="number"
								min="1"
								max="24"
								step="1"
								value={desiredServings}
								aria-label="Desired servings"
								onchange={(event) => setServings(event.currentTarget.value)}
							/>
							<button
								type="button"
								onclick={() => adjustServings(1)}
								disabled={desiredServings >= 24}
								aria-label="Increase servings"
							>
								+
							</button>
						</div>
						<span class="setting__hint">
							{#if desiredServings !== baseServings}
								Scaled from {baseServings}
							{:else}
								Serves {baseServings}
							{/if}
						</span>
					</div>
				</div>
			{/if}

			{#if currentVariant.note}
				<p class="detail__variant-note">{currentVariant.note}</p>
			{/if}
			<AddToList entry={listEntry} bind:saved={savedPlan} nudge />
		</div>
	{/if}

	{#if equipmentList.length > 0}
		<div class="detail__equipment" aria-label="Equipment">
			<span class="setting__label">Equipment</span>
			<ul class="equipment-list">
				{#each gear.filter((item) => item.required) as item}
					<li class="equipment-chip" class:is-specialty={item.specialty}>{item.label}</li>
				{/each}
				{#each gear.filter((item) => !item.required) as item}
					<li class="equipment-chip is-optional">
						{item.label}
						<span class="equipment-chip__optional">optional</span>
					</li>
				{/each}
			</ul>
			{#if currentPreparation.note}
				<p class="detail__variant-note">{currentPreparation.note}</p>
			{/if}
			{#if cookware.length > 1}
				<div class="setting">
					<span class="setting__label" id="cookware-label">Cook it in</span>
					<div class="segmented" role="group" aria-labelledby="cookware-label">
						{#each cookware as way (way.label)}
							<button
								class="segmented__option"
								class:is-selected={cooking === way}
								type="button"
								aria-pressed={cooking === way}
								onclick={() => (potChoices = { ...potChoices, [currentPreparation.id]: way.label })}
							>
								{way.label}
							</button>
						{/each}
					</div>
				</div>
				{#if cooking?.note}
					<p class="detail__variant-note">{cooking.rewritten ? 'The recipe below is now written for this. ' : ''}{cooking.note}</p>
				{/if}
			{/if}
		</div>
	{/if}

	<div class="detail__body">
		<section class="ingredients" aria-labelledby="ingredients-title">
			<header class="ingredients__head">
				<h2 id="ingredients-title">Ingredients</h2>
				<p>
					{lines.length} items{#if scaleFactor !== 1}
						· scaled for {desiredServings}{/if}
				</p>
			</header>
			<p class="list-key">
				<b>1</b> its step, tap to find it
				{#if bowls.length > 0}<span class="bowl-letter tone-0">A</span> same letter, same bowl{/if}
			</p>
			{#each lineGroups as group}
				{#if group.title}
					<h3 class="ingredients__section">{group.title}</h3>
				{/if}
				<ul class="ingredient-list">
					{#each group.lines as line (line.id)}
						{@render ingredient(line)}
					{/each}
				</ul>
			{/each}
			{#if stepLines.length > 0}
				<h3 class="ingredients__section">Also used in the steps</h3>
				<ul class="ingredient-list">
					{#each stepLines as line (line.id)}
						{@render ingredient(line)}
					{/each}
				</ul>
			{/if}
		</section>

		<section class="instructions" aria-labelledby="instructions-title">
			<header class="instructions__head">
				<h2 id="instructions-title">Method</h2>
				<p>{stepCount} {stepCount === 1 ? 'step' : 'steps'}</p>
			</header>
			{#if scaleFactor !== 1}
				<p class="instructions__scaled">
					Amounts in the steps match your servings. Pan sizes and times are still for {baseServings}. {batchNote}
				</p>
			{/if}
			{#if cooking?.note && !cooking.rewritten}
				<p class="instructions__scaled"><strong>Using the {cooking.pot}{scaleFactor === 1 ? '' : ` (written for ${baseServings} servings)`}:</strong> {cooking.note}</p>
			{/if}
			{#if bowls.length > 0 || looseTips.length > 0}
				<SharedBowls {bowls} tips={looseTips} />
			{/if}
			{#if sections.length > 0}
				<div class="method-sections">
					{#each sections as section}
						<section class="method-section">
							{#if section.title}
								<h3>{section.title}</h3>
							{/if}
							<ol class="method">
								{#each section.steps as step, index}
									{@const number = section.first + index}
									<li
										id="step-{number}"
										class:is-found={found?.step === number && !step.some((part) => part.keys?.includes(found.key))}
									>
										<!-- Kept on one line so no stray spaces land in the text. -->
										{#each step as part}{#if part.warning}<span class="alert-sign"><AlertSign /><span class="visually-hidden"> Warning below. </span></span>{:else if part.letter}<span class="mark tone-{part.tone}" class:is-found={part.keys.includes(found?.key)}>{part.text}<span class="mark__letter"><span class="visually-hidden"> bowl </span>{part.letter}</span></span>{:else if part.named}<strong class="mark mark--alone" class:is-found={part.keys.includes(found?.key)}>{part.text}</strong>{:else}{part.text}{/if}{/each}
										{#each step.filter((part) => part.warning) as { warning } (warning.n)}
											<p class="alert"><AlertSign /> <span>{warning.text}</span></p>
										{/each}
									</li>
								{/each}
							</ol>
						</section>
					{/each}
				</div>
			{:else}
				<p class="instructions__fallback">
					The method for this recipe isn’t in the local index yet.
					{#if recipe.url}
						<a href={recipe.url} target="_blank" rel="noopener noreferrer">
							Read it at the original source
						</a>.
					{/if}
				</p>
			{/if}
		</section>

		<aside class="prompt-panel" aria-labelledby="prompt-title">
			<details>
				<summary>
					<span class="prompt-panel__title" id="prompt-title">Assistant prompt</span>
					<span class="prompt-panel__hint">Turn this list into a Google Keep checklist</span>
				</summary>
				<div class="prompt-panel__body">
					<p>
						Use this ready-made prompt with an assistant to turn the ingredient list into a
						Google Keep shopping list.
					</p>
					<pre>{assistantPromptText}</pre>
					<button class="btn btn--secondary" type="button" onclick={copyPromptToClipboard}>
						{promptStatus === 'copied'
							? 'Prompt copied'
							: promptStatus === 'error'
								? 'Copy failed — try again'
								: 'Copy assistant prompt'}
					</button>
					<span class="visually-hidden" aria-live="polite">
						{promptStatus === 'copied'
							? 'Assistant prompt copied to the clipboard.'
							: promptStatus === 'error'
								? 'Could not copy the assistant prompt. Try again.'
								: ''}
					</span>
				</div>
			</details>
		</aside>
	</div>

	<RecipeTags recipeId={recipeId} recipeTitle={recipe.title || recipe.slug} />
</main>

<SiteFooter />

<style>
	.suggested-note {
		margin: var(--space-3) 0;
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--green-tint);
		font-size: var(--text-sm);
	}

	.detail {
		padding-top: var(--space-2);
	}

	.back-link {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		min-height: 44px;
		color: var(--ink-soft);
		font-size: var(--text-sm);
		font-weight: 600;
		text-decoration: none;
	}

	.back-link:hover {
		color: var(--green-deep);
	}

	.back-link .icon {
		--od-icon-size: 16px;
	}

	.detail__head {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-5) var(--space-7);
		align-items: center;
		padding-block: var(--space-2) var(--space-4);
		border-bottom: 2px solid var(--ink);
	}

	.detail__head.has-photo {
		grid-template-columns: minmax(0, 1fr) minmax(320px, 420px);
	}

	.detail__photo {
		justify-self: end;
		width: 100%;
		max-width: 420px;
		padding: var(--space-3);
		border: 1px solid var(--line);
		background: var(--paper-raised);
	}

	.detail__photo img {
		display: block;
		width: 100%;
		height: auto;
	}

	.detail__intro h1 {
		max-width: 22ch;
		font-size: clamp(2rem, 4vw, 3rem);
	}

	.detail__subtitle {
		margin-top: var(--space-1);
		color: var(--ink-soft);
		font-family: var(--font-display);
		font-size: var(--text-lg);
		font-style: italic;
		line-height: 1.3;
	}

	.detail__description {
		max-width: 62ch;
		margin-top: var(--space-4);
		color: var(--ink-soft);
		font-size: var(--text-lg);
		line-height: 1.6;
		text-wrap: pretty;
	}

	.detail__facts {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3) var(--space-6);
		margin-top: var(--space-4);
		padding-top: var(--space-3);
		border-top: 1px solid var(--line);
	}

	.detail__facts div {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.detail__facts dt {
		color: var(--ink-faint);
		font-size: var(--text-xs);
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.detail__facts dd {
		font-size: var(--text-base);
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}

	.original-link {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		min-height: 44px;
		margin-top: var(--space-1);
		font-size: var(--text-sm);
		font-weight: 600;
	}

	.original-link .icon {
		--od-icon-size: 14px;
	}

	.detail__add {
		margin-block: var(--space-4);
	}

	.detail__actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		padding-block: var(--space-4);
		border-bottom: 1px solid var(--line);
	}

	.recipe-settings {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: var(--space-4) var(--space-7);
		padding-block: var(--space-4);
		border-bottom: 1px solid var(--line);
	}

	.setting {
		display: grid;
		gap: 8px;
		align-content: start;
		justify-items: start;
	}

	.detail__equipment .setting {
		margin-top: var(--space-4);
	}

	.setting__label {
		color: var(--ink-faint);
		font-size: var(--text-xs);
		font-weight: 700;
		letter-spacing: 0.08em;
		line-height: 1.3;
		text-transform: uppercase;
	}

	.segmented {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 1px;
		max-width: 100%;
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--line-strong);
		overflow: hidden;
	}

	.segmented__option {
		flex: 1 0 auto;
		max-width: 100%;
		min-height: 44px;
		padding: 0 var(--space-4);
		border: 0;
		background: var(--paper-raised);
		color: var(--ink-soft);
		font-size: var(--text-sm);
		font-weight: 600;
		line-height: 1.2;
		cursor: pointer;
		transition:
			background-color var(--duration) var(--ease-out),
			color var(--duration) var(--ease-out);
	}

	.segmented__option:hover {
		background: var(--green-tint);
		color: var(--ink);
	}

	.segmented__option.is-selected {
		background: var(--green);
		color: var(--paper-raised);
	}

	.segmented__option:focus-visible {
		outline-offset: -2px;
	}

	.setting__servings {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-3);
	}

	.setting__hint {
		color: var(--ink-faint);
		font-size: var(--text-xs);
		white-space: nowrap;
	}

	.detail__variant-note {
		flex-basis: 100%;
		max-width: 70ch;
		color: var(--ink-soft);
		font-size: var(--text-sm);
		line-height: 1.5;
	}

	.detail__equipment {
		display: grid;
		gap: var(--space-2);
		padding-block: var(--space-4);
		border-bottom: 1px solid var(--line);
	}

	.detail__body {
		display: grid;
		grid-template-columns: minmax(250px, 0.78fr) minmax(0, 1.22fr);
		grid-template-areas:
			'ingredients instructions'
			'prompt prompt';
		gap: var(--space-6) var(--space-8);
		align-items: start;
		padding-top: var(--space-6);
	}

	.ingredients {
		grid-area: ingredients;
		min-width: 0;
	}

	.instructions {
		grid-area: instructions;
		min-width: 0;
	}

	.ingredients__head,
	.instructions__head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-4);
		padding-bottom: var(--space-3);
		border-bottom: 1px solid var(--line-strong);
	}

	.ingredients__head h2,
	.instructions__head h2 {
		font-size: var(--text-2xl);
	}

	.ingredients__head p,
	.instructions__head p {
		color: var(--ink-faint);
		font-size: var(--text-xs);
		text-align: right;
		white-space: nowrap;
	}

	.ingredient-list {
		list-style: none;
		padding: 0;
	}

	.ingredients__section {
		margin-top: var(--space-5);
		color: var(--tomato);
		font-family: var(--font-body);
		font-size: var(--text-xs);
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.ingredient-list li {
		position: relative;
		padding: var(--space-3) 0 var(--space-3) var(--space-5);
		border-bottom: 1px solid var(--line);
		font-size: 1.03rem;
		line-height: 1.55;
		text-wrap: pretty;
	}

	.ingredient-list li::before {
		content: '';
		position: absolute;
		left: 2px;
		top: 1.05em;
		width: 5px;
		height: 5px;
		border-radius: 50%;
		background: var(--tomato);
	}

	.instructions__scaled {
		margin-top: var(--space-4);
		padding: var(--space-3) var(--space-4);
		border-left: 3px solid var(--tomato);
		background: var(--green-tint);
		font-size: var(--text-sm);
		line-height: 1.5;
	}

	.method-sections {
		display: grid;
		gap: var(--space-5);
		counter-reset: step;
		padding-top: var(--space-4);
	}

	.method-section h3 {
		margin-bottom: var(--space-3);
		color: var(--tomato);
		font-family: var(--font-body);
		font-size: var(--text-xs);
		font-weight: 700;
		letter-spacing: 0.08em;
		line-height: 1.4;
		text-transform: uppercase;
	}

	.method {
		display: grid;
		gap: var(--space-4);
		list-style: none;
		padding: 0;
		margin: 0;
	}

	.method li {
		position: relative;
		padding-left: 42px;
		color: var(--ink);
		font-size: 1.02rem;
		line-height: 1.65;
		text-wrap: pretty;
		counter-increment: step;
	}

	.method li::before {
		content: counter(step);
		position: absolute;
		left: 0;
		top: 1px;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		border-radius: 5px;
		background: var(--ink);
		color: var(--paper-raised);
		font-family: var(--font-body);
		font-size: 0.9375rem;
		font-weight: 700;
		line-height: 1;
		font-variant-numeric: tabular-nums;
	}

	.instructions__fallback {
		padding-block: var(--space-4);
		color: var(--ink-soft);
	}

	.prompt-panel {
		grid-area: prompt;
		justify-self: start;
		width: 100%;
		max-width: 640px;
		border-top: 2px solid var(--ink);
		border-bottom: 1px solid var(--line-strong);
		background: var(--paper-raised);
	}

	.prompt-panel summary {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-height: 64px;
		padding: var(--space-3) var(--space-4);
		cursor: pointer;
		list-style: none;
	}

	.prompt-panel summary::-webkit-details-marker {
		display: none;
	}

	.prompt-panel summary::after {
		content: '+';
		grid-column: 2;
		grid-row: 1 / span 2;
		align-self: center;
		font-size: 1.4rem;
		font-weight: 400;
		line-height: 1;
		color: var(--tomato);
	}

	.prompt-panel summary {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-content: center;
	}

	.prompt-panel details[open] summary::after {
		content: '−';
	}

	.prompt-panel__title {
		font-family: var(--font-display);
		font-size: var(--text-xl);
		font-weight: 600;
		line-height: 1.2;
	}

	.prompt-panel__hint {
		color: var(--ink-faint);
		font-size: var(--text-xs);
		line-height: 1.4;
	}

	.prompt-panel__body {
		display: grid;
		gap: var(--space-3);
		padding: 0 var(--space-4) var(--space-4);
	}

	.prompt-panel__body p {
		color: var(--ink-soft);
		font-size: var(--text-sm);
	}

	.prompt-panel pre {
		margin: 0;
		padding: var(--space-3);
		border: 1px solid var(--line);
		background: var(--paper);
		font-family: var(--font-body);
		font-size: var(--text-sm);
		line-height: 1.55;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		max-height: 280px;
		overflow: auto;
	}

	@media (max-width: 900px) {
		.detail__head,
		.detail__head.has-photo {
			grid-template-columns: minmax(0, 1fr);
			align-items: start;
		}

		.detail__photo {
			justify-self: start;
			max-width: 420px;
		}

		.detail__body {
			grid-template-columns: minmax(0, 1fr);
			grid-template-areas:
				'ingredients'
				'instructions'
				'prompt';
			gap: var(--space-6);
		}

		.prompt-panel {
			max-width: 640px;
		}
	}

	@media (max-width: 560px) {
		.detail__photo {
			max-width: 100%;
			padding: 0;
			border: 0;
		}

		.detail__photo img {
			height: 160px;
			object-fit: cover;
		}

		.method li {
			padding-left: 38px;
		}
	}

	/* Three straight columns: step, bowl letter, ingredient. */
	.ingredient-row {
		display: grid;
		grid-template-columns: 28px 24px minmax(0, 1fr);
		align-items: start;
		column-gap: var(--space-2);
	}

	.ingredient-row__steps {
		display: grid;
		gap: var(--space-1);
	}

	.ingredient-list > li {
		padding-left: 0;
	}

	.ingredient-list > li::before,
	.ingredient-list .divided li::before {
		display: none;
	}

	.divided {
		display: grid;
		gap: 6px;
		margin: var(--space-2) 0 0;
		padding: 0;
		list-style: none;
	}

	.ingredient-list .divided li {
		padding: 0;
		border: 0;
		font-size: var(--text-sm);
	}

	.find-step {
		position: relative;
		height: 26px;
		padding: 0;
		border: 0;
		border-radius: 5px;
		background: var(--ink);
		color: var(--paper-raised);
		font: 700 0.875rem / 1 var(--font-body);
		cursor: pointer;
	}

	/* A bigger target for thumbs than the square looks. */
	.find-step::after {
		content: '';
		position: absolute;
		inset: -7px -6px;
	}

	.find-step:hover,
	.find-step.is-on {
		background: var(--tomato);
	}

	.list-key {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1) var(--space-2);
		margin-top: var(--space-3);
		color: var(--ink-soft);
		font-size: var(--text-xs);
	}

	.list-key b {
		display: inline-grid;
		place-items: center;
		width: 20px;
		height: 20px;
		border-radius: 4px;
		background: var(--ink);
		color: var(--paper-raised);
	}

	.list-key .bowl-letter {
		width: 20px;
		height: 20px;
		margin-left: var(--space-2);
	}

	/* Goes in on its own, so it gets gray instead of a bowl color. */
	.mark--alone {
		--tone: #d9ddd5;
		font-weight: 600;
	}

	.method .is-found {
		outline: 3px solid var(--tomato);
		outline-offset: 2px;
		border-radius: 3px;
	}

	.alert-sign {
		margin-left: 3px;
		white-space: nowrap;
		user-select: none;
	}

	.alert {
		display: flex;
		align-items: flex-start;
		gap: var(--space-2);
		margin-top: var(--space-2);
		padding: var(--space-2) var(--space-3);
		border: 2px solid #c4281a;
		border-radius: 6px;
		background: #fff1ee;
		font-size: 0.95rem;
		font-weight: 600;
		line-height: 1.45;
	}

	.mark__letter {
		user-select: none;
		margin-left: 3px;
		font-size: 0.7em;
		font-weight: 700;
		vertical-align: 0.25em;
	}

	/* Phones: less scrolling. */
	@media (max-width: 560px) {
		.detail,
		.detail__head {
			padding-top: 0;
		}

		.detail__head {
			gap: var(--space-3);
			padding-bottom: var(--space-3);
		}

		.detail__intro h1 {
			font-size: 1.75rem;
		}

		.detail__add {
			margin-block: var(--space-3);
		}

		.detail__description {
			margin-top: 0;
			font-size: var(--text-base);
			line-height: 1.5;
		}

		.detail__facts {
			gap: var(--space-1) var(--space-4);
			margin-top: var(--space-3);
			padding-top: var(--space-2);
		}

		.detail__facts div {
			flex-direction: row;
			align-items: baseline;
			gap: 5px;
		}

		.detail__facts dd {
			font-size: var(--text-sm);
		}

		.original-link {
			margin-top: 0;
		}

		.detail__actions,
		.recipe-settings,
		.detail__equipment {
			padding-block: var(--space-3);
		}

		.detail__actions :global(.btn),
		.detail__actions :global(.favorite-button) {
			flex: 1 1 auto;
			padding-inline: var(--space-3);
		}

		.recipe-settings {
			gap: var(--space-2);
		}

		/* The name beside the choice, not above it. */
		.setting {
			grid-template-columns: 74px minmax(0, 1fr);
			gap: var(--space-2);
			align-items: center;
			width: 100%;
		}

		.detail__equipment .setting {
			margin-top: var(--space-1);
		}

		.segmented__option {
			min-height: 40px;
			padding: 0 var(--space-3);
		}

		.detail__body {
			gap: var(--space-5);
			padding-top: var(--space-4);
		}

		.ingredients__head,
		.instructions__head {
			padding-bottom: var(--space-1);
		}

		.ingredients__head h2,
		.instructions__head h2 {
			font-size: var(--text-xl);
		}

		.list-key {
			margin-block: var(--space-2) 0;
		}

		.ingredients__section {
			margin-top: var(--space-3);
		}

		.ingredient-list > li {
			padding-block: 7px;
			line-height: 1.45;
		}

		.divided {
			margin-top: var(--space-1);
		}

		.method-sections {
			gap: var(--space-4);
			padding-top: var(--space-3);
		}

		.method {
			gap: var(--space-3);
		}

		.method li {
			font-size: 1rem;
			line-height: 1.55;
		}
	}
</style>
