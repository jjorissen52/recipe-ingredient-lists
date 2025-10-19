import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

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

export function loadRecipes() {
  const configPath = path.join(__dirname, "recipes.txt");
  if (!fs.existsSync(configPath)) {
    console.error("Error: recipes.txt not found!");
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

export function getExistingPdfs() {
  if (!fs.existsSync(CONFIG.outputDir)) {
    return new Set();
  }

  const files = fs.readdirSync(CONFIG.outputDir);
  const pdfFiles = files
    .filter((file) => file.endsWith(".pdf"))
    .map((file) => file.replace(".pdf", ""));

  return new Set(pdfFiles);
}

export async function downloadRecipes(urls, testMode = false) {
  if (!fs.existsSync(CONFIG.outputDir)) {
    fs.mkdirSync(CONFIG.outputDir, { recursive: true });
  }

  // Get existing PDFs to skip
  const existingPdfs = getExistingPdfs();
  console.log(
    `Found ${existingPdfs.size} existing PDF(s) in ${CONFIG.outputDir}`,
  );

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

    // Check if PDF already exists
    const fileName = getFileName(url);
    if (existingPdfs.has(fileName)) {
      console.log(`  ⊘ Skipped: ${fileName}.pdf already exists`);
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

      const fileName = getFileName(url);
      const filePath = path.join(CONFIG.outputDir, `${fileName}.pdf`);

      console.log("  → Generating PDF...");
      await page.pdf({ path: filePath, ...CONFIG.pdfOptions });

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

export async function main() {
  console.log("Recipe PDF Downloader");
  console.log("=".repeat(60));

  const testMode = process.argv.includes("--test");
  if (testMode) {
    console.log("Running in TEST MODE - will only process first recipe\n");
  }

  const recipes = loadRecipes();
  if (recipes.length === 0) {
    console.error("No recipes found in recipes.json!");
    process.exit(1);
  }

  console.log(`Found ${recipes.length} recipe(s) to process\n`);

  await downloadRecipes(recipes, testMode);
}

// Only run main if this file is being executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
