#!/usr/bin/env node

import { Command } from "commander";
import { loadRecipes, downloadRecipes } from "./download.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const program = new Command();

program
  .name("recipe-dl")
  .description("Automated recipe PDF downloader for veganricha.com")
  .version("1.0.0");

// Download command
program
  .command("download")
  .description("Download recipes from a recipe list as PDFs")
  .option("-t, --test", "Test mode - only process first recipe")
  .option("-f, --file <file>", "Recipe list file", "recipes.jsonl")
  .action(async (options) => {
    console.log("Recipe PDF Downloader");
    console.log("=".repeat(60));

    if (options.test) {
      console.log("Running in TEST MODE - will only process first recipe\n");
    }

    const listPath = options.file;
    console.log(`Using recipe list: ${listPath}\n`);

    try {
      const recipes = loadRecipes(listPath);
      if (recipes.length === 0) {
        console.error(`No recipes found in ${listPath}!`);
        process.exit(1);
      }

      console.log(`Found ${recipes.length} recipe(s) to process\n`);
      await downloadRecipes(recipes, {
        testMode: options.test,
        listPath: listPath,
      });
    } catch (error) {
      console.error("Error:", error.message);
      process.exit(1);
    }
  });

// Add command
program
  .command("add <url>")
  .description("Add a recipe URL to recipes.txt")
  .action((url) => {
    const recipesPath = path.join(__dirname, "recipes.txt");

    // Validate URL
    try {
      new URL(url);
    } catch (error) {
      console.error("Error: Invalid URL format");
      process.exit(1);
    }

    // Check if it's a veganricha.com URL
    if (!url.includes("veganricha.com")) {
      console.warn(
        "Warning: This URL is not from veganricha.com. The downloader is optimized for that site.",
      );
    }

    // Check if URL already exists
    if (fs.existsSync(recipesPath)) {
      const content = fs.readFileSync(recipesPath, "utf8");
      if (content.includes(url)) {
        console.log("This URL is already in recipes.txt");
        return;
      }
    }

    // Append URL to recipes.txt
    const urlToAdd = `\n${url}`;
    fs.appendFileSync(recipesPath, urlToAdd, "utf8");
    console.log(`✓ Added to recipes.txt: ${url}`);
  });

// Database command group
const dbCommand = program
  .command("db")
  .description("Database operations for recipes");

// db list subcommand
dbCommand
  .command("list")
  .description("List all recipes from database (syncs from recipes.txt first)")
  .option("-f, --file <file>", "Recipe list file", "recipes.jsonl")
  .action(async (options) => {
    const { getAllRecipes } = await import("./db/queries.js");
    const { syncRecipesToDatabase } = await import("./download.js");

    try {
      // First, sync recipes from recipes.txt to database
      console.log(`Syncing recipes from ${options.file} to database...`);
      await syncRecipesToDatabase(options.file);

      // Then fetch and display all recipes
      const recipes = await getAllRecipes();

      if (recipes.length === 0) {
        console.log("\nNo recipes found in database");
        return;
      }

      console.log(`\nFound ${recipes.length} recipe(s) in database:\n`);

      // Display as table
      console.log(
        "┌─────┬──────────────────────────────────────────┬─────────────┬────────────────┐",
      );
      console.log(
        "│ No. │ Slug                                     │ PDF         │ Ingredients    │",
      );
      console.log(
        "├─────┼──────────────────────────────────────────┼─────────────┼────────────────┤",
      );

      recipes.forEach((recipe, index) => {
        const num = (index + 1).toString().padEnd(3);
        const slug = recipe.slug.padEnd(40).substring(0, 40);
        const hasPdf = recipe.pdf ? "✓" : "✗";
        const pdfStatus = hasPdf.padEnd(11);
        const ingredientsCount = recipe.ingredients
          ? recipe.ingredients.length.toString()
          : "-";
        const ingredientsStatus = ingredientsCount.padEnd(14);

        console.log(
          `│ ${num} │ ${slug} │ ${pdfStatus} │ ${ingredientsStatus} │`,
        );
      });

      console.log(
        "└─────┴──────────────────────────────────────────┴─────────────┴────────────────┘",
      );

      // Summary stats
      const withPdf = recipes.filter((r) => r.pdf).length;
      const withIngredients = recipes.filter((r) => r.ingredients).length;
      console.log(
        `\nSummary: ${withPdf}/${recipes.length} with PDFs, ${withIngredients}/${recipes.length} with ingredients`,
      );
    } catch (error) {
      console.error("Error:", error.message);
      process.exit(1);
    }
  });

// db remove subcommand
dbCommand
  .command("remove <slug>")
  .description("Remove a recipe from the database by slug")
  .option("-f, --file <file>", "Recipe list file", "recipes.jsonl")
  .action(async (slug, options) => {
    const { deleteRecipe, getRecipe } = await import("./db/queries.js");

    try {
      const listPath = options.file;

      // Check if recipe exists
      const recipe = await getRecipe(listPath, slug);
      if (!recipe) {
        console.error(
          `Error: Recipe '${slug}' not found in database for list '${listPath}'`,
        );
        process.exit(1);
      }

      // Delete the recipe
      await deleteRecipe(listPath, slug);
      console.log(`✓ Removed recipe '${slug}' from database`);

      // Show what was removed
      if (recipe.pdf || recipe.ingredients) {
        console.log("\nRemoved data:");
        if (recipe.pdf) console.log(`  - PDF: ${recipe.pdf}`);
        if (recipe.ingredients)
          console.log(`  - Ingredients: ${recipe.ingredients.length} items`);
      }
    } catch (error) {
      console.error("Error:", error.message);
      process.exit(1);
    }
  });

// Build command
program
  .command("build")
  .description("Build a complete recipe book from downloaded PDFs")
  .option("-f, --file <file>", "Recipe list file", "recipes.jsonl")
  .action(async (options) => {
    console.log("Recipe Book Builder");
    console.log("=".repeat(60));

    const listPath = options.file;
    console.log(`Using recipe list: ${listPath}\n`);

    try {
      const { loadRecipes, getFileName } = await import("./download.js");
      const { syncRecipesToDatabase } = await import("./download.js");
      const { getRecipesByList } = await import("./db/queries.js");
      const { buildBook } = await import("./lib/pdf-builder.js");

      // Step 1: Load recipes from file
      console.log("Loading recipes from file...");
      const recipes = loadRecipes(listPath);
      if (recipes.length === 0) {
        console.error(`No recipes found in ${listPath}!`);
        process.exit(1);
      }
      console.log(`  Found ${recipes.length} recipe(s) in ${listPath}`);

      // Step 2: Sync to database
      console.log("\nSyncing recipes to database...");
      await syncRecipesToDatabase(listPath);

      // Step 3: Get recipes from database in the order they appear in the file
      console.log("\nVerifying recipes in database...");
      const dbRecipes = await getRecipesByList(listPath);

      // Create a map for quick lookup
      const dbRecipeMap = new Map(dbRecipes.map((r) => [r.slug, r]));

      // Build ordered list based on file order
      const orderedRecipes = [];
      const missingPdfs = [];
      const missingIngredients = [];

      for (const recipe of recipes) {
        const slug = getFileName(recipe.url);
        const dbRecipe = dbRecipeMap.get(slug);

        if (!dbRecipe) {
          console.warn(`  ⚠ Warning: Recipe '${slug}' not found in database`);
          continue;
        }

        // Check for missing data
        if (!dbRecipe.pdf || !fs.existsSync(dbRecipe.pdf)) {
          missingPdfs.push(slug);
        } else if (!dbRecipe.ingredients) {
          missingIngredients.push(slug);
        } else {
          // Recipe is complete
          orderedRecipes.push({
            slug: dbRecipe.slug,
            pdfPath: dbRecipe.pdf,
            group: recipe.group,
            ingredients: dbRecipe.ingredients,
          });
        }
      }

      // Show warnings
      if (missingPdfs.length > 0) {
        console.warn(
          `\n⚠ Warning: ${missingPdfs.length} recipe(s) missing PDFs:`,
        );
        missingPdfs.forEach((slug) => console.warn(`  - ${slug}`));
      }

      if (missingIngredients.length > 0) {
        console.warn(
          `\n⚠ Warning: ${missingIngredients.length} recipe(s) missing ingredients:`,
        );
        missingIngredients.forEach((slug) => console.warn(`  - ${slug}`));
      }

      if (orderedRecipes.length === 0) {
        console.error(
          "\nError: No complete recipes found (all recipes need both PDF and ingredients)",
        );
        process.exit(1);
      }

      console.log(`\n✓ ${orderedRecipes.length} recipe(s) ready to build`);

      // Step 4: Build the book
      const listName = path.basename(listPath, path.extname(listPath));
      const outputPath = path.join(__dirname, `${listName}.pdf`);
      const stats = await buildBook(orderedRecipes, outputPath, listPath);

      // Step 5: Print summary
      console.log("\n" + "=".repeat(60));
      console.log("BUILD COMPLETE");
      console.log("=".repeat(60));
      console.log(`Recipes included: ${stats.recipeCount}`);
      console.log(`Table of Contents: ${stats.tocPages} page(s)`);
      console.log(`Recipe pages: ${stats.totalPages - stats.tocPages}`);
      console.log(`Padding added: ${stats.totalPadding} page(s)`);
      console.log(`Total pages: ${stats.totalPages}`);
      console.log(`\nOutput: ${outputPath}`);
    } catch (error) {
      console.error("Error:", error.message);
      console.error(error.stack);
      process.exit(1);
    }
  });

program.parse();
