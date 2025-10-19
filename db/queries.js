import { db, recipes } from "./index.js";
import { eq, and } from "drizzle-orm";

/**
 * Get or create a recipe
 * @param {string} listPath - Path to the recipe list file
 * @param {string} slug - Recipe slug
 * @returns {Promise<{recipe: Object, created: boolean}>} Recipe record and whether it was newly created
 */
export async function getOrCreateRecipe(listPath, slug) {
  const existing = await db
    .select()
    .from(recipes)
    .where(and(eq(recipes.listPath, listPath), eq(recipes.slug, slug)))
    .get();

  if (existing) {
    return { recipe: existing, created: false };
  }

  const newRecipe = await db
    .insert(recipes)
    .values({
      listPath,
      slug,
    })
    .returning()
    .get();

  return { recipe: newRecipe, created: true };
}

/**
 * Update a recipe's PDF path
 * @param {string} listPath - Path to the recipe list file
 * @param {string} slug - Recipe slug
 * @param {string} pdfPath - Path to downloaded PDF
 * @returns {Promise<Object>} Updated recipe
 */
export async function updatePdf(listPath, slug, pdfPath) {
  return await db
    .update(recipes)
    .set({
      pdf: pdfPath,
    })
    .where(and(eq(recipes.listPath, listPath), eq(recipes.slug, slug)))
    .returning()
    .get();
}

/**
 * Update a recipe's ingredients
 * @param {string} listPath - Path to the recipe list file
 * @param {string} slug - Recipe slug
 * @param {Array} ingredientsList - Array of ingredients
 * @returns {Promise<Object>} Updated recipe
 */
export async function updateIngredients(listPath, slug, ingredientsList) {
  return await db
    .update(recipes)
    .set({
      ingredients: ingredientsList,
    })
    .where(and(eq(recipes.listPath, listPath), eq(recipes.slug, slug)))
    .returning()
    .get();
}

/**
 * Get all recipes
 * @returns {Promise<Array>} All recipe records
 */
export async function getAllRecipes() {
  return await db.select().from(recipes).all();
}

/**
 * Get recipes for a specific list
 * @param {string} listPath - Path to the recipe list file
 * @returns {Promise<Array>} Recipes from that list
 */
export async function getRecipesByList(listPath) {
  return await db
    .select()
    .from(recipes)
    .where(eq(recipes.listPath, listPath))
    .all();
}

/**
 * Get recipes that need PDFs downloaded
 * @param {string} listPath - Optional: filter by list path
 * @returns {Promise<Array>} Recipes without PDFs
 */
export async function getRecipesNeedingPdf(listPath = null) {
  const query = db.select().from(recipes);

  if (listPath) {
    return query
      .where(and(eq(recipes.listPath, listPath), eq(recipes.pdf, null)))
      .all();
  }

  return query.where(eq(recipes.pdf, null)).all();
}

/**
 * Get recipes that need ingredients extracted
 * @param {string} listPath - Optional: filter by list path
 * @returns {Promise<Array>} Recipes with PDFs but no ingredients
 */
export async function getRecipesNeedingIngredients(listPath = null) {
  const query = db.select().from(recipes);

  if (listPath) {
    return query
      .where(and(eq(recipes.listPath, listPath), eq(recipes.ingredients, null)))
      .all();
  }

  // Note: this won't work with IS NOT NULL in the simple eq() form
  // We need recipes where pdf is NOT null and ingredients IS null
  const allRecipes = await query.all();
  return allRecipes.filter((r) => r.pdf !== null && r.ingredients === null);
}

/**
 * Get a recipe by list path and slug
 * @param {string} listPath - Path to the recipe list file
 * @param {string} slug - Recipe slug
 * @returns {Promise<Object|undefined>} Recipe record or undefined
 */
export async function getRecipe(listPath, slug) {
  return await db
    .select()
    .from(recipes)
    .where(and(eq(recipes.listPath, listPath), eq(recipes.slug, slug)))
    .get();
}

/**
 * Delete a recipe
 * @param {string} listPath - Path to the recipe list file
 * @param {string} slug - Recipe slug
 * @returns {Promise<void>}
 */
export async function deleteRecipe(listPath, slug) {
  await db
    .delete(recipes)
    .where(and(eq(recipes.listPath, listPath), eq(recipes.slug, slug)));
}
