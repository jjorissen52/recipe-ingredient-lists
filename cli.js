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
  .option("-l, --list <file>", "Recipe list file", "recipes.txt")
  .action(async (options) => {
    console.log("Recipe PDF Downloader");
    console.log("=".repeat(60));

    if (options.test) {
      console.log("Running in TEST MODE - will only process first recipe\n");
    }

    const listPath = options.list;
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

// List command
program
  .command("list")
  .description("List all recipes in recipes.txt")
  .action(() => {
    const recipesPath = path.join(__dirname, "recipes.txt");

    if (!fs.existsSync(recipesPath)) {
      console.error("Error: recipes.txt not found!");
      process.exit(1);
    }

    try {
      const recipes = loadRecipes();

      if (recipes.length === 0) {
        console.log("No recipes found in recipes.txt");
        return;
      }

      console.log(`Found ${recipes.length} recipe(s):\n`);
      recipes.forEach((url, index) => {
        console.log(`${index + 1}. ${url}`);
      });
    } catch (error) {
      console.error("Error:", error.message);
      process.exit(1);
    }
  });

program.parse();
