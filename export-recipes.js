#!/usr/bin/env node

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { getAllRecipes } from "./db/queries.js";
import { extractRecipeTitle } from "./lib/pdf-builder.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Export recipes from database to JSON for the frontend SPA
 */
async function exportRecipes() {
  console.log("Exporting recipes from database...");

  try {
    // Get all recipes from database
    const recipes = await getAllRecipes();

    if (recipes.length === 0) {
      console.warn("No recipes found in database!");
      process.exit(1);
    }

    // Transform data for frontend
    const exportData = recipes.map((recipe) => ({
      listName: path.basename(recipe.listPath, path.extname(recipe.listPath)),
      slug: recipe.slug,
      ingredients: recipe.ingredients || [],
      hasPdf: !!recipe.pdf,
      // Extract group/title from listPath if available
      // We'll need to load from the JSONL file to get groups
    }));

    // Load the JSONL files to get group information
    const listsWithGroups = new Map();

    // Get unique list paths
    const uniqueLists = [...new Set(recipes.map((r) => r.listPath))];

    for (const listPath of uniqueLists) {
      const fullPath = path.join(__dirname, listPath);

      // Only process JSONL files
      if (!listPath.endsWith(".jsonl")) {
        continue;
      }

      if (fs.existsSync(fullPath)) {
        const content = fs.readFileSync(fullPath, "utf8");
        const lines = content
          .split("\n")
          .filter((line) => line.trim())
          .map((line) => JSON.parse(line));

        lines.forEach((line) => {
          const slug = line.url.split("/").filter(Boolean).pop();
          const listName = path.basename(listPath, path.extname(listPath));
          listsWithGroups.set(`${listName}-${slug}`, {
            group: line.group,
            url: line.url,
          });
        });
      }
    }

    // Extract titles from PDFs
    console.log("  → Extracting titles from PDFs...");
    const titlesMap = new Map();
    for (const recipe of recipes) {
      if (recipe.pdf && fs.existsSync(recipe.pdf)) {
        try {
          const title = await extractRecipeTitle(recipe.pdf);
          titlesMap.set(`${path.basename(recipe.listPath, path.extname(recipe.listPath))}-${recipe.slug}`, title);
        } catch (error) {
          console.warn(`    Warning: Could not extract title for ${recipe.slug}`);
        }
      }
    }

    // The database stores ingredients and PDF paths; recipe steps and timing
    // are carried forward from the existing frontend export when available.
    const outputPath = path.join(
      __dirname,
      "frontend",
      "static",
      "recipes.json",
    );
    const existingDetails = new Map();
    if (fs.existsSync(outputPath)) {
      try {
        const existingRecipes = JSON.parse(fs.readFileSync(outputPath, "utf8"));
        for (const existing of existingRecipes) {
          if (existing.instructions?.length) {
            existingDetails.set(`${existing.listName}/${existing.slug}`, {
              description: existing.description,
              prepTime: existing.prepTime,
              cookTime: existing.cookTime,
              totalTime: existing.totalTime,
              servings: existing.servings,
              instructions: existing.instructions,
              variants: existing.variants,
              equipment: existing.equipment,
              preparations: existing.preparations,
            });
          }
        }
      } catch (error) {
        console.warn("Warning: could not read existing recipe details:", error.message);
      }
    }

    // Merge the data
    const finalData = exportData.map((recipe) => {
      const key = `${recipe.listName}-${recipe.slug}`;
      const extra = listsWithGroups.get(key) || {};
      const title = titlesMap.get(key);
      const details = existingDetails.get(`${recipe.listName}/${recipe.slug}`) || {};
      return {
        ...recipe,
        group: extra.group,
        url: extra.url,
        title,
        ...details,
      };
    });

    // Write to frontend/static directory (SvelteKit convention)
    const outputDir = path.dirname(outputPath);

    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }

    fs.writeFileSync(outputPath, JSON.stringify(finalData, null, 2));

    console.log(`✓ Exported ${finalData.length} recipes to ${outputPath}`);

    // Show summary
    const byList = finalData.reduce((acc, recipe) => {
      if (!acc[recipe.listName]) {
        acc[recipe.listName] = 0;
      }
      acc[recipe.listName]++;
      return acc;
    }, {});

    console.log("\nRecipes by list:");
    Object.entries(byList).forEach(([list, count]) => {
      console.log(`  ${list}: ${count}`);
    });
  } catch (error) {
    console.error("Error exporting recipes:", error);
    process.exit(1);
  }
}

exportRecipes();
