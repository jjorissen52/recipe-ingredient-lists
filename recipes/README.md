# Recipes

One JSON file per recipe, at `<list>/<slug>.json`. The website and the book are built from them, and the build stops if a recipe has a problem.

The recipe server (`server/`) holds the current recipes. The files here are what it started from, and it doesn't read them again, so change recipes through its MCP tools, not in git.

- Check recipes: `node recipes/tools/build-site-data.mjs`
- Test the checker: `node --test recipes/tools/*.test.mjs`
- `order.json` sets the order recipes appear in. Recipes it doesn't list go last.
- `list` and `slug` form the web address printed in the cookbook's QR codes. Never change them for a printed recipe (`frontend/published-paths.json` guards this).

## Ingredients

- `text`: the line shown to the cook. It is the source's wording unless the household cooks it differently.
- `original`: the source's wording, kept when `text` is a household change. To record a preference, put it first in `choices` and leave the source's options after it.
- `choices`: what to buy. The first is the default, the rest are swaps. Each choice is a list of items, because a swap can be several things ("3 cloves garlic + 1 inch ginger").
- Stock and broth are different ingredients. Use whichever the recipe says.
- `item`: the plain name used to match ingredients across recipes ("onion"). `buy`: the wording for the shopping list when it matters ("red onion").
- `use`: a few words on how it ends up ("thinly sliced"), plus the kinds that suit when the recipe says, so the shopping list can help someone choose. One text for every choice, or a list by position.
- `amount`: `{min, max}`, equal unless the source gives a range. `null` means "to taste" or "for garnish".
- `unit`: `oz` is always weight and `fl oz` is always volume. The website labels weights for you, so leave `text` alone. When a source just says "oz", assume weight unless something else in the line contradicts it, and then record a question.
- `choiceNotes`: what changes in the method if that choice (by position) is used.
- `choiceDrops`: ingredients to leave out when that choice (by position) is used.
- `alsoScale`: other amounts in `text` that must grow with the servings, like the "3 cups" in "2 cups water (3 cups for saucier)".
- `can`: the can's size in oz, on an item the recipe measures by the can. The shopping list then counts cans.
- `madeFrom`: measured or mixed earlier in the same recipe, so nothing extra to buy.
- `fromSteps`: only mentioned in the steps, not in the source's ingredient list. Not yet shown on the website.
- `optional`: safe to leave off.
- `keepSeparate`: never pre-measure into a container with anything else.

## Methods

A swap that only changes what you buy is a choice on the ingredient. A swap that also changes the cooking (brown rice needs an hour, not 25 minutes) gets its own method.

Each way of cooking the recipe has its own equipment and steps. The first is the default. `overrides` changes or omits an ingredient for that method, by ingredient id: `{"omit": true}`, or any of `text`, `amount` with `unit`, `use` and `optional`. When the amount changes, change the `text` to match.

`minutes` is how long a method takes start to finish, prep included: `{"min": 180, "max": 210}`, or just `min`. It shows on the method's button and in the book, so nobody picks the slow pot without knowing. Give it to every method when one takes much longer than another. Don't put the time in a step or a warning instead.

When a recipe has both versions and ways to cook them, name every method `Version · Way`, like `Classic · Instant Pot`. The page then shows two short pickers instead of one long list. Keep both halves to a few words, and spell each the same way every time.

A step's `scales` lists the amounts in its text, word for word, that grow with the servings. Leave out ones that don't, like "add a splash" or a pan size. `original` keeps the source's wording when a step was reworded.

A recipe's `bigBatch` and `smallBatch` are advice shown when making a lot more or less: one text, or one per method id.

A step's `adds` lists what goes in, one entry per moment, in order. `into` is a piece of equipment; `add` holds ingredients, or `from` for the contents of other equipment. `portion` is a fraction or a short description when something is divided.

### Which ingredients can share a container

Ingredients in the same `adds` entry go into the same vessel at the same moment, so they can be measured into one container, except:

- anything with `amount: null` (garnishes and to-taste items)
- anything with `keepSeparate`
- anything listed in that entry's `apart`

An entry's `tip` is one short line that makes sharing easier. When `into` is a bowl, blender or grinder, the site says to measure straight into it. Set `straight` when a pan or dish is still cold and empty, for the same reason. Whole cans are left out, since they get poured and not measured.

### Words to highlight

Every ingredient in `adds` has `said`: the exact words in that step that name it, so the site can highlight them in the bowl's color. Include the amount and preparation when they're right beside it (`"1/4 teaspoon of the salt"`). Several ingredients can share a phrase (`"all the spices"`). Use `"salt#2"` for the second time the step says it, a list for two places, and `null` if the step never names it. The build fails if the words aren't in the step.

A mix made earlier (`from`) can have `said` too. If the ingredient list has its own line for it ("1/2 of the rara masala from above"), put that line's id in `as`. The same works on an ingredient with a second line of its own ("3 tbsp of pesto from above").

### Safety warnings

Anything that could hurt someone or break a dish goes in the step's `warnings`, never in a `tip` or a stand-in's note alone, because people skip those. Each has `at`, the exact words in the step it's about, and `text`, at most 25 words: what to do, then why. The site shows a sign at those words with the warning under the step. The book puts it in a footnote on the same page. Leave out the obvious, so the signs keep meaning something. A warning is a heads-up ("add cool liquid slowly"), and must never tell the cook to do something other than what the step says. If the step itself is wrong, change the step.

### Pots that can stand in

A piece of equipment can have `standIns`: a `label`, a `kind` and a `note` on what to do differently in this dish. Sizes assume the household's 5 quart Dutch oven and its dishes: two 9x11 and one 9x13. Only one piece of equipment per method can have them, so the site asks one question. If one pot does the job of two, list the other's id in `alsoReplaces` and write the note for cooking the whole dish in it. When someone picks a stand-in, its `overrides` change ingredient amounts (same shape as a method's) and its `stepChanges` (`step`, `from`, `to`) reword the steps. The note still has to make sense alone, because the book prints only the note.

## Diets

`glutenFree` is `as-written`, or `variant` when the recipe has a gluten-free entry in `variants` that swaps ingredients. Recipes are written with regular dairy. The `vegan` entry in `variants` holds the original dairy-free wording, with `choices` where there is more than one pick. `diet` says what the recipe is as written: `vegan`, `vegetarian` (dairy, egg or honey, no meat) or `omnivore`. A recipe without a `vegan` entry has to have it. The badge on the site comes from it. The site adds a combined vegan and gluten-free version by itself; a gluten-free swap that contains dairy carries its own `vegan` wording. `originalTitle` keeps the name a recipe came with. Miso, stock and similar products vary by brand, so check labels.

## Open questions

`questions` records places where the source was silent and a choice was made for it.
