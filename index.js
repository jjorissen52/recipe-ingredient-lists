import {
  CONFIG,
  loadRecipes,
  getPrintUrl,
  getFileName,
  downloadRecipes,
} from "./download.js";

// Re-export everything for backward compatibility
export { CONFIG, loadRecipes, getPrintUrl, getFileName, downloadRecipes };

export async function main() {
  console.log("Recipe PDF Downloader");
  console.log("=".repeat(60));

  const testMode = process.argv.includes("--test");
  if (testMode) {
    console.log("Running in TEST MODE - will only process first recipe\n");
  }

  const listPath = "recipes.txt";
  const recipes = loadRecipes(listPath);
  if (recipes.length === 0) {
    console.error("No recipes found in recipes.txt!");
    process.exit(1);
  }

  console.log(`Found ${recipes.length} recipe(s) to process\n`);

  await downloadRecipes(recipes, { testMode, listPath });
}

// Only run main if this file is being executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
