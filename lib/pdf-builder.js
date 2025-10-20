import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import fs from "fs";
import path from "path";
import QRCode from "qrcode";

/**
 * Get the number of pages in a PDF file
 * @param {string} pdfPath - Path to the PDF file
 * @returns {Promise<number>} Number of pages
 */
export async function getPageCount(pdfPath) {
  const existingPdfBytes = await fs.promises.readFile(pdfPath);
  const pdfDoc = await PDFDocument.load(existingPdfBytes);
  return pdfDoc.getPageCount();
}

/**
 * Clean up recipe title by removing common prefixes/suffixes
 * @param {string} title - Recipe title to clean
 * @returns {string} Cleaned title
 */
function cleanRecipeTitle(title) {
  let cleaned = title;

  // Remove " - Vegan Richa" suffix (common in PDF metadata)
  cleaned = cleaned.replace(/\s*-\s*Vegan\s+Richa\s*$/i, "");

  // Remove standalone "Vegan" and "Richa" words
  cleaned = cleaned.replace(/\bVegan\b/gi, "").replace(/\bRicha\b/gi, "");

  // Clean up extra spaces and dashes
  cleaned = cleaned
    .replace(/\s+/g, " ") // Replace multiple spaces with single space
    .replace(/\s*-\s*$/, "") // Remove trailing dash
    .replace(/^\s*-\s*/, "") // Remove leading dash
    .trim();

  return cleaned;
}

/**
 * Extract recipe title from PDF content (best effort)
 * Falls back to slug if extraction fails
 * @param {string} pdfPath - Path to the PDF file
 * @returns {Promise<string>} Recipe title
 */
export async function extractRecipeTitle(pdfPath) {
  try {
    const existingPdfBytes = await fs.promises.readFile(pdfPath);
    const pdfDoc = await PDFDocument.load(existingPdfBytes);

    // Try to get title from PDF metadata
    const title = pdfDoc.getTitle();
    if (title && title.trim()) {
      return cleanRecipeTitle(title.trim());
    }

    // Fallback: extract from filename
    const basename = path.basename(pdfPath, ".pdf");
    // Convert slug to title case (e.g., "creamy-tortellini-soup" -> "Creamy Tortellini Soup")
    const titleCased = basename
      .split("-")
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" ");

    return cleanRecipeTitle(titleCased);
  } catch (error) {
    // Last resort: return basename
    return path.basename(pdfPath, ".pdf");
  }
}

/**
 * Generate QR code URL for a recipe
 * @param {string} listPath - Path to the recipe list file (e.g., "recipes.jsonl")
 * @param {string} slug - Recipe slug
 * @returns {string} URL for the recipe
 */
function generateRecipeUrl(listPath, slug) {
  // Extract just the filename without extension
  const listName = path.basename(listPath, path.extname(listPath));
  return `https://jjorissen52.github.io/recipe-ingredient-lists/${listName}/${slug}`;
}

/**
 * Add QR code to the last page of a recipe PDF
 * @param {PDFDocument} recipePdf - The recipe PDF document
 * @param {string} listPath - Path to the recipe list file
 * @param {string} slug - Recipe slug
 * @returns {Promise<void>}
 */
async function addQRCodeToRecipe(recipePdf, listPath, slug) {
  const url = generateRecipeUrl(listPath, slug);

  // Generate QR code as PNG data URL
  const qrDataUrl = await QRCode.toDataURL(url, {
    errorCorrectionLevel: "M",
    margin: 1,
    width: 200,
  });

  // Convert data URL to buffer
  const base64Data = qrDataUrl.replace(/^data:image\/png;base64,/, "");
  const qrImageBytes = Buffer.from(base64Data, "base64");

  // Embed the QR code image
  const qrImage = await recipePdf.embedPng(qrImageBytes);

  // Get the first page (where ingredients are)
  const pages = recipePdf.getPages();
  const firstPage = pages[0];
  const { width, height } = firstPage.getSize();

  // Position QR code on the right side, upper portion of page
  const qrSize = 120; // Size of QR code on page
  const rightMargin = 30 + 36 - 9 + 4.5 - 1; // Distance from right edge (adjusted: -1px right)
  const xPosition = width - qrSize - rightMargin;
  const yPosition = height / 2 + 144 - 18 + 3; // Half page + 2 inches - 1/4 inch + 3px up

  // Draw the QR code
  firstPage.drawImage(qrImage, {
    x: xPosition,
    y: yPosition,
    width: qrSize,
    height: qrSize,
  });
}

/**
 * Calculate padding needed for each recipe
 * @param {Array<{slug: string, pdfPath: string, pageCount: number}>} recipes
 * @returns {Map<string, number>} Map of slug -> padding pages needed (0 or 1)
 */
export function calculatePadding(recipes) {
  const paddingMap = new Map();

  for (const recipe of recipes) {
    // If page count is odd, we need 1 padding page
    const padding = recipe.pageCount % 2 === 1 ? 1 : 0;
    paddingMap.set(recipe.slug, padding);
  }

  return paddingMap;
}

/**
 * Generate Table of Contents PDF pages
 * Ensures ToC always has an odd number of pages
 * @param {Array<{title: string, pageNumber: number, group: string}>} recipeMetadata - Recipe titles, page numbers, and groups
 * @returns {Promise<PDFDocument>} PDF document containing ToC
 */
export async function generateToc(recipeMetadata) {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28; // A4 width in points
  const pageHeight = 841.89; // A4 height in points
  const margin = 50;
  const lineHeight = 20;
  const titleFontSize = 24;
  const groupFontSize = 14;
  const entryFontSize = 12;

  let currentPage = pdfDoc.addPage([pageWidth, pageHeight]);
  let yPosition = pageHeight - margin - titleFontSize;

  // Draw title
  currentPage.drawText("Table of Contents", {
    x: margin,
    y: yPosition,
    size: titleFontSize,
    font: boldFont,
    color: rgb(0, 0, 0),
  });

  yPosition -= lineHeight * 2; // Extra space after title

  // Track current group to show headers
  let currentGroup = null;

  // Draw entries
  for (const recipe of recipeMetadata) {
    // Check if we need to draw a group header
    if (recipe.group && recipe.group !== currentGroup) {
      // Check if we need a new page for the group header
      if (yPosition < margin + lineHeight * 3) {
        currentPage = pdfDoc.addPage([pageWidth, pageHeight]);
        yPosition = pageHeight - margin;
      }

      // Add some space before group header (unless it's the first group)
      if (currentGroup !== null) {
        yPosition -= lineHeight * 0.5;
      }

      // Draw group header
      currentPage.drawText(recipe.group, {
        x: margin,
        y: yPosition,
        size: groupFontSize,
        font: boldFont,
        color: rgb(0, 0, 0),
      });

      yPosition -= lineHeight * 1.2;
      currentGroup = recipe.group;
    }
    // Check if we need a new page
    if (yPosition < margin + lineHeight) {
      currentPage = pdfDoc.addPage([pageWidth, pageHeight]);
      yPosition = pageHeight - margin;
    }

    // Draw recipe title
    const titleText = recipe.title;
    const pageNumberText = recipe.pageNumber.toString();

    // Calculate widths to position page number at right
    const titleWidth = font.widthOfTextAtSize(titleText, entryFontSize);
    const pageNumberWidth = font.widthOfTextAtSize(
      pageNumberText,
      entryFontSize,
    );
    const maxTitleWidth = pageWidth - margin * 2 - pageNumberWidth - 20;

    // Truncate title if too long
    let displayTitle = titleText;
    if (titleWidth > maxTitleWidth) {
      // Binary search for maximum characters that fit
      let left = 0;
      let right = titleText.length;
      while (left < right) {
        const mid = Math.floor((left + right + 1) / 2);
        const testText = titleText.substring(0, mid) + "...";
        const testWidth = font.widthOfTextAtSize(testText, entryFontSize);
        if (testWidth <= maxTitleWidth) {
          left = mid;
        } else {
          right = mid - 1;
        }
      }
      displayTitle = titleText.substring(0, left) + "...";
    }

    currentPage.drawText(displayTitle, {
      x: margin,
      y: yPosition,
      size: entryFontSize,
      font: font,
      color: rgb(0, 0, 0),
    });

    currentPage.drawText(pageNumberText, {
      x: pageWidth - margin - pageNumberWidth,
      y: yPosition,
      size: entryFontSize,
      font: font,
      color: rgb(0, 0, 0),
    });

    yPosition -= lineHeight;
  }

  // Ensure ToC has odd number of pages
  const currentPageCount = pdfDoc.getPageCount();
  if (currentPageCount % 2 === 0) {
    // Add a blank page to make it odd
    pdfDoc.addPage([pageWidth, pageHeight]);
  }

  return pdfDoc;
}

/**
 * Add page numbers and recipe section footers to all pages in a PDF document
 * @param {PDFDocument} pdfDoc - PDF document to add page numbers to
 * @param {Array<{title: string, group: string, startPage: number, endPage: number, instructionsPage: number}>} recipePageMap - Map of recipes to their page ranges
 * @param {number} tocPages - Number of ToC pages
 * @returns {Promise<void>}
 */
export async function addPageNumbers(pdfDoc, recipePageMap = [], tocPages = 0) {
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const pages = pdfDoc.getPages();
  const fontSize = 10;
  const margin = 30;

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const pageNumber = (i + 1).toString();
    const textWidth = font.widthOfTextAtSize(pageNumber, fontSize);
    const { width, height } = page.getSize();

    // Draw page number at bottom right
    page.drawText(pageNumber, {
      x: width - margin - textWidth,
      y: margin,
      size: fontSize,
      font: font,
      color: rgb(0, 0, 0),
    });

    // Find which recipe this page belongs to
    const currentPageNum = i + 1;
    const recipe = recipePageMap.find(
      (r) => currentPageNum >= r.startPage && currentPageNum <= r.endPage,
    );

    if (recipe) {
      // Determine section based on page position within recipe
      let section = "Ingredients";

      if (currentPageNum >= recipe.instructionsPage) {
        section = "Instructions";
      }

      // Check if this is near the end of the recipe (last page or two might have notes/nutrition)
      const pagesFromEnd = recipe.endPage - currentPageNum;
      if (pagesFromEnd === 0 && recipe.endPage > recipe.instructionsPage + 1) {
        // Last page might have notes/nutrition, but only if recipe is multi-page
        section = "Instructions / Notes";
      }

      // Draw group, recipe name, and section at bottom left
      const footerText = `${recipe.group} - ${recipe.title} - ${section}`;
      page.drawText(footerText, {
        x: margin,
        y: margin,
        size: fontSize,
        font: font,
        color: rgb(0, 0, 0),
      });
    }
  }
}

/**
 * Build the complete recipe book
 * @param {Array<{slug: string, pdfPath: string, group: string, ingredients: Array<string>}>} recipes - Recipes in order with their PDF paths, groups, and ingredients
 * @param {string} outputPath - Path where book.pdf should be written
 * @param {string} listPath - Path to the recipe list file (e.g., "recipes.jsonl")
 * @returns {Promise<{totalPages: number, totalPadding: number, recipeCount: number}>} Build statistics
 */
export async function buildBook(
  recipes,
  outputPath,
  listPath = "recipes.jsonl",
) {
  console.log("\nBuilding recipe book...");

  // Step 1: Read all PDFs and get metadata
  console.log("  → Reading PDF metadata...");
  const recipeData = [];
  for (const recipe of recipes) {
    const pageCount = await getPageCount(recipe.pdfPath);
    const title = await extractRecipeTitle(recipe.pdfPath);
    recipeData.push({
      slug: recipe.slug,
      pdfPath: recipe.pdfPath,
      pageCount,
      title,
      group: recipe.group,
      ingredients: recipe.ingredients,
    });
  }

  // Step 2: Calculate padding
  console.log("  → Calculating padding...");
  const paddingMap = calculatePadding(recipeData);

  // Step 3: Build page map
  console.log("  → Building page map...");
  const recipeMetadata = [];
  let currentPage = 1; // Will be adjusted after ToC is created

  for (const recipe of recipeData) {
    recipeMetadata.push({
      title: recipe.title,
      pageNumber: currentPage,
      slug: recipe.slug,
      group: recipe.group,
    });

    currentPage += recipe.pageCount + paddingMap.get(recipe.slug);
  }

  // Step 4: Generate ToC
  console.log("  → Generating table of contents...");
  const tocDoc = await generateToc(recipeMetadata);
  const tocPageCount = tocDoc.getPageCount();

  // Adjust page numbers in metadata to account for ToC
  for (const recipe of recipeMetadata) {
    recipe.pageNumber += tocPageCount;
  }

  // Regenerate ToC with corrected page numbers
  const finalTocDoc = await generateToc(recipeMetadata);

  // Step 5: Create merged document
  console.log("  → Merging PDFs...");
  const mergedPdf = await PDFDocument.create();

  // Add ToC
  const tocPages = await mergedPdf.copyPages(
    finalTocDoc,
    finalTocDoc.getPageIndices(),
  );
  for (const page of tocPages) {
    mergedPdf.addPage(page);
  }

  // Add each recipe with padding and track page ranges
  let totalPadding = 0;
  const recipePageMap = [];
  let currentMergedPage = tocPageCount + 1; // Start after ToC

  for (const recipe of recipeData) {
    const startPage = currentMergedPage;

    // Load and copy recipe PDF
    const recipeBytes = await fs.promises.readFile(recipe.pdfPath);
    const recipePdf = await PDFDocument.load(recipeBytes);

    // Add QR code to the recipe PDF before copying pages
    await addQRCodeToRecipe(recipePdf, listPath, recipe.slug);

    const recipePages = await mergedPdf.copyPages(
      recipePdf,
      recipePdf.getPageIndices(),
    );

    for (const page of recipePages) {
      mergedPdf.addPage(page);
    }

    // Add padding if needed
    const padding = paddingMap.get(recipe.slug);
    if (padding > 0) {
      const blankPage = mergedPdf.addPage([595.28, 841.89]); // A4 size
      totalPadding += padding;
    }

    const endPage = currentMergedPage + recipe.pageCount + padding - 1;

    // Assume Instructions starts on second page (after Ingredients)
    // This is a heuristic - in reality, we injected CSS to make Instructions start on new page
    // For single-page recipes, everything is on page 1
    const instructionsPage = recipe.pageCount > 1 ? startPage + 1 : startPage;

    recipePageMap.push({
      title: recipe.title,
      group: recipe.group,
      startPage: startPage,
      endPage: endPage,
      instructionsPage: instructionsPage,
    });

    currentMergedPage = endPage + 1;
  }

  // Step 6: Add page numbers and recipe footers to all pages
  console.log("  → Adding page numbers and recipe footers...");
  await addPageNumbers(mergedPdf, recipePageMap, tocPageCount);

  // Step 7: Save merged PDF
  console.log("  → Writing book.pdf...");
  const mergedPdfBytes = await mergedPdf.save();
  await fs.promises.writeFile(outputPath, mergedPdfBytes);

  const totalPages = mergedPdf.getPageCount();

  return {
    totalPages,
    totalPadding,
    recipeCount: recipes.length,
    tocPages: tocPageCount,
  };
}
