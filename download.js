import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  getOrCreateRecipe,
  updatePdf,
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
    await getOrCreateRecipe(listPath, slug);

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

      console.log("  → Generating PDF...");
      await page.pdf({ path: filePath, ...CONFIG.pdfOptions });

      // Update database with PDF path
      await updatePdf(listPath, slug, filePath);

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
