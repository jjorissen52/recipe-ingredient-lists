import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  getOrCreateRecipe,
  updatePdf,
  updateIngredients,
  getRecipesByList,
} from "./db/queries.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const CONFIG = {
  outputDir: "./pdfs",
  pdfOptions: {
    format: "A4",
    margin: { top: "0.5in", right: "0.5in", bottom: "0.5in", left: "0.5in" },
    printBackground: true,
  },
  timeout: 30000,
};

export function loadRecipes(recipePath = "recipes.txt") {
  const configPath = path.join(__dirname, recipePath);
  if (!fs.existsSync(configPath)) {
    console.error(`Error: ${recipePath} not found!`);
    process.exit(1);
  }

  const content = fs.readFileSync(configPath, "utf8");
  const recipes = content
    .split("\n")
    .map((line) => {
      line = line.trim();

      // Skip lines that start with # or //
      if (line.startsWith("#") || line.startsWith("//")) {
        return "";
      }

      // Remove inline comments (look for # or // after whitespace)
      let url = line
        .split(/\s+#/)[0]
        .split(/\s+\/\//)[0]
        .trim();
      return url;
    })
    .filter((url) => url.length > 0); // Remove empty lines

  return recipes;
}

export function getPrintUrl(urlString) {
  const url = new URL(urlString);
  const slug = url.pathname.split("/").filter(Boolean).pop();
  url.pathname = `/wprm_print/${slug}`;
  return url.toString();
}

export function getFileName(urlString) {
  const url = new URL(urlString);
  return url.pathname
    .split("/")
    .filter(Boolean)
    .pop()
    .replace(/[^a-z0-9-]/gi, "_");
}

/**
 * Extract ingredients from a recipe page
 * Extracts all <li> elements between "Ingredients" header and "Instructions" header
 * @param {import('playwright').Page} page - Playwright page object
 * @returns {Promise<Array<string>>} Flat array of ingredients
 */
export async function extractIngredients(page) {
  return await page.evaluate(() => {
    const ingredients = [];

    // Find the ingredients container (ends before instructions)
    const ingredientsContainer = document.querySelector(
      '[class*="ingredients-container"]',
    );

    if (!ingredientsContainer) {
      return ingredients;
    }

    // Find all ingredient list items across all groups
    const listItems = ingredientsContainer.querySelectorAll(
      "li.wprm-recipe-ingredient",
    );

    for (const li of listItems) {
      // Extract amount, unit, name, and notes
      const amount =
        li
          .querySelector(".wprm-recipe-ingredient-amount")
          ?.textContent.trim() || "";
      const unit =
        li.querySelector(".wprm-recipe-ingredient-unit")?.textContent.trim() ||
        "";
      const name =
        li.querySelector(".wprm-recipe-ingredient-name")?.textContent.trim() ||
        "";
      const notes =
        li.querySelector(".wprm-recipe-ingredient-notes")?.textContent.trim() ||
        "";

      // Build the ingredient string
      let ingredient = [amount, unit, name].filter(Boolean).join(" ");
      if (notes) {
        ingredient += ` (${notes})`;
      }

      if (ingredient) {
        ingredients.push(ingredient);
      }
    }

    return ingredients;
  });
}

/**
 * Sync recipes from recipes.txt to database
 * This treats the recipe file as the source of truth - recipes in the file are added/kept,
 * recipes not in the file (but in the database for this list) are removed.
 * @param {string} listPath - Path to the recipe list file
 * @returns {Promise<{added: number, existing: number, removed: number}>} Count of added, existing, and removed recipes
 */
export async function syncRecipesToDatabase(listPath = "recipes.txt") {
  const { getRecipesByList, deleteRecipe } = await import("./db/queries.js");

  const urls = loadRecipes(listPath);

  let addedCount = 0;
  let existingCount = 0;
  let removedCount = 0;

  // Get slugs from the file
  const fileSlugs = new Set(urls.map((url) => getFileName(url)));

  // Add or keep recipes from the file
  for (const url of urls) {
    const slug = getFileName(url);
    const { recipe, created } = await getOrCreateRecipe(listPath, slug);

    if (created) {
      addedCount++;
    } else {
      existingCount++;
    }
  }

  // Remove recipes in database that are not in the file (for this list only)
  const dbRecipes = await getRecipesByList(listPath);
  for (const dbRecipe of dbRecipes) {
    if (!fileSlugs.has(dbRecipe.slug)) {
      await deleteRecipe(listPath, dbRecipe.slug);
      removedCount++;
    }
  }

  console.log(
    `  Added ${addedCount} new recipe(s), ${existingCount} already in database, ${removedCount} removed`,
  );

  return { added: addedCount, existing: existingCount, removed: removedCount };
}

export async function downloadRecipes(urls, options = {}) {
  const { testMode = false, listPath = "recipes.txt" } = options;

  if (!fs.existsSync(CONFIG.outputDir)) {
    fs.mkdirSync(CONFIG.outputDir, { recursive: true });
  }

  // Get recipes from database to check what's already downloaded
  const dbRecipes = await getRecipesByList(listPath);
  const downloadedSlugs = new Set(
    dbRecipes.filter((r) => r.pdf !== null).map((r) => r.slug),
  );

  console.log(`Found ${downloadedSlugs.size} already downloaded recipe(s)`);

  console.log("Starting browser...");

  const browser = await chromium.launch({ headless: false });
  const page = await browser.newPage();
  page.setDefaultTimeout(CONFIG.timeout);

  let successCount = 0;
  let failCount = 0;
  let skipCount = 0;
  const failed = [];

  const recipesToProcess = testMode ? [urls[0]] : urls;

  for (const [index, url] of recipesToProcess.entries()) {
    console.log(`\n[${index + 1}/${urls.length}] Processing: ${url}`);

    const slug = getFileName(url);

    // Ensure recipe exists in database
    const { recipe } = await getOrCreateRecipe(listPath, slug);

    // Check if PDF already downloaded according to database
    if (downloadedSlugs.has(slug)) {
      console.log(`  ⊘ Skipped: ${slug} already downloaded`);
      skipCount++;
      continue;
    }

    try {
      const printUrl = getPrintUrl(url);
      console.log("  → Loading print page...");
      const response = await page.goto(printUrl, {
        waitUntil: "domcontentloaded",
      });
      await page.waitForTimeout(1000);

      // Check if we got redirected back to homepage
      if (
        page.url() === "https://www.veganricha.com/" ||
        page.url() === "https://www.veganricha.com"
      ) {
        console.log(
          "  → Print URL failed, trying original page with Print button...",
        );
        await page.goto(url, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(1000);

        const printLink = page.locator(".wprm-recipe-print").first();
        const printHref = await printLink.getAttribute("href");
        console.log(`  → Navigating to print link: ${printHref}`);
        await page.goto(printHref, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(1500);
      }

      const filePath = path.join(CONFIG.outputDir, `${slug}.pdf`);

      // Inject CSS to force Instructions section to start on a new page
      // Only break before the main container, not individual instruction groups
      console.log("  → Injecting page break CSS...");
      await page.addStyleTag({
        content: `
          .wprm-recipe-instructions-container {
            page-break-before: always !important;
            break-before: page !important;
          }
          .wprm-recipe-instruction-group {
            page-break-before: avoid !important;
            break-before: avoid !important;
          }
        `,
      });

      console.log("  → Generating PDF...");
      await page.pdf({ path: filePath, ...CONFIG.pdfOptions });

      // Update database with PDF path
      await updatePdf(listPath, slug, filePath);

      // Extract ingredients from the page
      console.log("  → Extracting ingredients...");
      const ingredientsList = await extractIngredients(page);

      if (ingredientsList.length > 0) {
        await updateIngredients(listPath, slug, ingredientsList);
        console.log(`  → Extracted ${ingredientsList.length} ingredient(s)`);
      } else {
        console.log("  ⚠ No ingredients found");
      }

      console.log(`  ✓ Saved: ${filePath}`);
      successCount++;
    } catch (error) {
      console.error(`  ✗ Failed: ${error.message}`);
      failCount++;
      failed.push({ url, error: error.message });
    }
  }

  await browser.close();

  console.log("\n" + "=".repeat(60));
  console.log("SUMMARY");
  console.log("=".repeat(60));
  console.log(`Total recipes: ${urls.length}`);
  console.log(`✓ Successful: ${successCount}`);
  console.log(`⊘ Skipped: ${skipCount}`);
  console.log(`✗ Failed: ${failCount}`);

  if (failed.length > 0) {
    console.log("\nFailed URLs:");
    failed.forEach(({ url, error }) => {
      console.log(`  - ${url}`);
      console.log(`    Reason: ${error}`);
    });
  }

  console.log(`\nPDFs saved in: ${path.resolve(CONFIG.outputDir)}`);
}
