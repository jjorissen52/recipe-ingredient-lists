# Recipe versions (plan)

Status: proposed. Ingredient choices, dietary variants and methods already exist in the recipe files. Everything marked **new** does not.

A dish stays one recipe at one web address. Versions live inside it, so printed QR codes never change and shopping lists never count a dish twice.

## Three kinds of swap

| What changes | Example | How it is stored |
|---|---|---|
| Only what you buy | Spaghetti sauce instead of tomato purée | A choice on the ingredient |
| The pot, but not the steps | Saucepan to Dutch oven | A stand-in on the equipment, with a note (**new**) |
| The steps, times or amounts | Dutch oven to Instant Pot, white to brown rice | A separate method |

The test for the last two: if one or two sentences cover the difference, it is a stand-in. If you would have to rewrite steps, it is a method.

Dietary versions (gluten-free) are separate from all of these and combine with any method.

## Pot stand-ins (**new**)

Equipment gets a `standIns` list. Each has the pot, an optional size, and what to do differently:

    "standIns": [{ "kind": "dutch-oven", "label": "Dutch oven",
      "note": "Holds heat longer. Turn it down a notch, and take it off the heat a minute early." }]

Picking one shows the note on the steps that use that pot. Notes are written per recipe, not generated from a general rule. Baking dishes work the same way: the 9x11 can be a stand-in, with a note about depth and time where the size difference matters.

## Methods

A method has its own equipment, steps and changed amounts. Two fields are **new**:

- `origin`: `source` (the original author's instructions), `household` (ours), or `adapted` (worked out from another method)
- `cooked`: whether we have actually made it this way. Until then the site and book say "Not tried yet".

## Making an Instant Pot version

Each one is written and checked individually. The points to settle:

- Enough thin liquid for the cooker to reach pressure, following the cooker's manual
- Thick tomato sauce on top and not stirred in, so it doesn't scorch
- Cornstarch, flour, coconut milk, cream and vegan cheese added after pressure cooking
- Less liquid overall, because almost none boils off
- Pasta, rice and vegetable times, and quick or natural release
- Direct in the pot, or pot-in-pot, and whether the inner dish fits
- Doubling changes the amounts but not the pressure time, and has to stay under the fill line

## What you see

- **Site:** a "Cook it in" picker on each recipe. Ingredients, steps, shared containers and the shopping list all follow it. Links can carry the version.
- **Preferred version:** each recipe can name the version we usually make, and it opens first. The others stay one tap away (**new**).
- **Your kitchen:** list the pots you own once. Recipes then offer versions you can make and flag the ones you can't (**new**).
- **Book:** prints the preferred version, with a line listing the others and the QR code for them.
- **MCP:** "make me an Instant Pot version of the tortellini soup" drafts a method marked `adapted` and not tried. Nothing becomes public until Publish.

## Order of work

1. Step 2 (math) reads amounts from the chosen method, choice and dietary version together.
2. Step 3 adds stand-ins, `origin`, `cooked`, the preferred version and the picker, starting with recipes we cook most.
3. Step 5 adds the kitchen list and editing. Step 6 adds drafting through MCP.
