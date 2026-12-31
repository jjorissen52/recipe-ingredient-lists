# Printed recipe book

Turns the recipe files into a US Letter PDF for a double-sided, spiral bound book. Each recipe opens on two facing pages: what to get out on the left, what to do on the right.

```bash
npm install
node build.mjs sample        # writes out/sample.pdf
node check-codes.mjs sample  # reads every QR code back off the PDF
```

`books/full.json` is the draft of the whole book. To look through it on screen, open https://recipes.mtb-crew.com/book. That copy is built with the site, and its codes open that site instead of GitHub Pages, so use it for checking and never print from it.

Print double-sided, flipped on the long edge, at 100% size.

## Book files

`books/<name>.json` says what's in a book and in what order. For each recipe:

- `slug`: the recipe. Its first method goes on the main two pages.
- `also`: other methods that get their own two pages, right after the main ones. Their QR codes open the site with that method selected.
- `notes`: methods that only change a few steps. Just those steps are printed, in a box under the main method. `short` holds shorter wording for a step when space is tight. When the steps don't line up, `instead` holds the whole note, by step number of the printed version. A note goes with the printed version it's another way to cook. The build lists changed steps an `instead` note skips; `unchanged` gives the reason for leaving one out.
- `leaveOut`: asides to drop from the printed steps when a page is full, copied exactly. The recipe and the site keep them. Never leave out an amount, a time that matters or a safety warning.

The build uses the biggest type that fits each page. It stops with an error and names the page if a recipe doesn't fit at a readable size, so someone can decide what to trim.

## Ingredient index

A long book ends with an index of every ingredient (`ingredient-index.mjs`), made from the recipes' own ingredient data, so nothing is kept by hand. Spices, and anything in more than 20 recipes, list page numbers only. Its code opens the site's "Use what I have" page (`/plan?have`).
