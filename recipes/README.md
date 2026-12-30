# Recipes

One JSON file per recipe, at `<list>/<slug>.json`. These files are the only place to edit a recipe; the website's data is generated from them on every build, and the build stops if a recipe has a problem.

- Check recipes: `node recipes/tools/build-site-data.mjs`
- Test the checker: `node --test recipes/tools/*.test.mjs`
- `order.json` sets the order recipes appear in. Recipes it doesn't list go last.
- `list` and `slug` form the web address printed in the cookbook's QR codes. Never change them for a printed recipe (`frontend/published-paths.json` guards this).

## Ingredients

- `text`: the line as the source wrote it, shown to the cook.
- `choices`: what to buy. The first is the default, the rest are swaps. Each choice is a list of items, because a swap can be several things ("3 cloves garlic + 1 inch ginger").
- `item`: the plain name used to match ingredients across recipes ("onion"). `buy`: the wording for the shopping list when it matters ("red onion").
- `amount`: `{min, max}`, equal unless the source gives a range. `null` means "to taste" or "for garnish".
- `choiceNotes`: what changes in the method if that choice (by position) is used.
- `madeFrom`: measured or mixed earlier in the same recipe, so nothing extra to buy.
- `fromSteps`: only mentioned in the steps, not in the source's ingredient list. Not yet shown on the website.
- `optional`: safe to leave off.
- `keepSeparate`: never pre-measure into a container with anything else.

## Methods

Each way of cooking the recipe has its own equipment and steps. The first is the default. `overrides` changes or omits an ingredient for that method.

A step's `adds` lists what goes in, one entry per moment, in order. `into` is a piece of equipment; `add` holds ingredients, or `from` for the contents of other equipment. `portion` is a fraction or a short description when something is divided.

### Which ingredients can share a container

Ingredients in the same `adds` entry go into the same vessel at the same moment, so they can be measured into one container, except:

- anything with `amount: null` (garnishes and to-taste items)
- anything with `keepSeparate`

## Gluten-free

`glutenFree` is `as-written`, or `variant` when the recipe has a gluten-free entry in `variants` that swaps ingredients. All recipes are vegan. Miso, stock and similar products vary by brand, so check labels.

## Open questions

`questions` records places where the source was silent and a choice was made for it.
