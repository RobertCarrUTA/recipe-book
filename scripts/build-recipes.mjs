import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { normalizeRecipeBook } from "../js/recipe_schema.js";
import { isRecipeCollectionId } from "../js/recipe_collections.js";
import { getRecipeGroceryIngredients } from "../js/grocery_model.js";
import { isEntrypoint } from "./build-contract.mjs";
import { validRecipeCollection } from "./recipe-cache-validation.js";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const recipeSourceDir = path.join(rootDir, "data", "recipes");
const recipeBundlePath = path.join(rootDir, "data", "recipes.json");
const recipeIdPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// The app's router accepts recipe IDs up to this length.
const maxRecipeIdLength = 160;
// Documented fields (docs/recipe-schema.md). Unknown keys were silently dropped,
// so a typo such as "quanity" or "yeild" lost data without any warning.
const recipeFields = new Set([
  "id", "collections", "title", "author", "description", "category",
  "prepTime", "cookTime", "additionalTime", "totalTime", "servings", "yield",
  "rating", "tags", "equipment", "ingredients", "groceryIngredients",
  "instructions", "notes", "personalNotes", "nutrition", "link",
  // Legacy attribution kept in older sources; the runtime drops it.
  "source",
]);
const groceryFields = new Set([
  "item", "quantity", "unit", "display", "note", "notes", "optional", "marker", "original",
]);

function formatJson(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function relativePath(filePath) {
  return path.relative(rootDir, filePath).replaceAll(path.sep, "/");
}

export function validateRecipeSource(recipe, filePath) {
  if (!recipe || typeof recipe !== "object" || Array.isArray(recipe)) {
    throw new Error(`${relativePath(filePath)} must contain one recipe object.`);
  }

  if (typeof recipe.id !== "string" || !recipeIdPattern.test(recipe.id)) {
    throw new Error(`${relativePath(filePath)} must include a simple slug id.`);
  }

  if (recipe.id.length > maxRecipeIdLength) {
    throw new Error(`${relativePath(filePath)} has an id longer than ${maxRecipeIdLength} characters, which recipe links cannot open.`);
  }

  const unknownFields = Object.keys(recipe).filter((key) => !recipeFields.has(key));
  if (unknownFields.length) {
    throw new Error(`${relativePath(filePath)} has unknown field ${unknownFields.map((key) => `"${key}"`).join(", ")}.`);
  }

  (Array.isArray(recipe.groceryIngredients) ? recipe.groceryIngredients : []).forEach((entry, index) => {
    const where = `${relativePath(filePath)} groceryIngredients[${index}]`;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error(`${where} must be an object.`);
    const unknown = Object.keys(entry).filter((key) => !groceryFields.has(key));
    if (unknown.length) throw new Error(`${where} has unknown field ${unknown.map((key) => `"${key}"`).join(", ")}.`);
    if ("note" in entry && "notes" in entry) throw new Error(`${where} uses both "note" and "notes"; use one.`);
  });

  const expectedFileName = `${recipe.id}.json`;
  if (path.basename(filePath) !== expectedFileName) {
    throw new Error(`${relativePath(filePath)} must be named ${expectedFileName}.`);
  }

  if (!Array.isArray(recipe.collections) || !recipe.collections.length) {
    throw new Error(`${relativePath(filePath)} must include at least one recipe collection.`);
  }

  const seenCollections = new Set();
  recipe.collections.forEach((collectionId) => {
    if (typeof collectionId !== "string" || !isRecipeCollectionId(collectionId)) {
      throw new Error(`${relativePath(filePath)} has unknown recipe collection "${collectionId}".`);
    }
    if (seenCollections.has(collectionId)) {
      throw new Error(`${relativePath(filePath)} repeats recipe collection "${collectionId}".`);
    }
    seenCollections.add(collectionId);
  });
}

async function readJsonFile(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, "utf8"));
  } catch (error) {
    throw new Error(`Unable to read ${relativePath(filePath)}: ${error.message}`);
  }
}

async function collectRecipeSourceFiles() {
  const entries = await fs.readdir(recipeSourceDir, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => path.join(recipeSourceDir, entry.name))
    .sort((a, b) => path.basename(a).localeCompare(path.basename(b)));
}

async function loadRecipeSources() {
  const filePaths = await collectRecipeSourceFiles();
  if (!filePaths.length) {
    throw new Error(`${relativePath(recipeSourceDir)} must contain recipe JSON files.`);
  }

  const recipes = [];
  const seenIds = new Set();

  for (const filePath of filePaths) {
    const recipe = await readJsonFile(filePath);
    validateRecipeSource(recipe, filePath);

    if (seenIds.has(recipe.id)) {
      throw new Error(`Duplicate recipe id "${recipe.id}" found in ${relativePath(filePath)}.`);
    }

    seenIds.add(recipe.id);
    recipes.push(recipe);
  }

  validateRecipeBundle(recipes);
  return recipes;
}

// The bundle must pass every reader: the runtime normalizer, the grocery parser, and
// the offline worker, which refuses the whole collection if any recipe fails its check.
export function validateRecipeBundle(recipes) {
  const { warnings } = normalizeRecipeBook(recipes);
  if (warnings.length) {
    throw new Error(`Recipe validation failed:\n- ${warnings.join("\n- ")}`);
  }

  for (const recipe of recipes) {
    (recipe.groceryIngredients || []).forEach((entry, index) => {
      const parsed = getRecipeGroceryIngredients({ groceryIngredients: [entry] });
      if (parsed.some(({ quantityRange }) => quantityRange && quantityRange.max <= 0)) {
        throw new Error(`data/recipes/${recipe.id}.json groceryIngredients[${index}] has a zero quantity; omit it or give the amount.`);
      }
    });
  }

  if (!validRecipeCollection(recipes)) {
    const rejected = recipes.filter((recipe) => !validRecipeCollection([recipe])).map((recipe) => `data/recipes/${recipe.id}.json`);
    throw new Error(`The offline worker would reject the recipe collection${rejected.length ? ` because of ${rejected.join(", ")}` : ""}. Check quantities and field types against scripts/recipe-cache-validation.js.`);
  }
}

async function readExistingBundleOrder() {
  try {
    const bundle = await readJsonFile(recipeBundlePath);
    if (!Array.isArray(bundle)) return [];
    return bundle.map((recipe) => recipe?.id).filter((id) => typeof id === "string");
  } catch (error) {
    return [];
  }
}

function orderRecipesForBundle(recipes, existingOrder) {
  const existingIndexById = new Map(existingOrder.map((id, index) => [id, index]));
  const newRecipeIndex = Number.MAX_SAFE_INTEGER;

  return [...recipes].sort((a, b) => {
    const aIndex = existingIndexById.has(a.id) ? existingIndexById.get(a.id) : newRecipeIndex;
    const bIndex = existingIndexById.has(b.id) ? existingIndexById.get(b.id) : newRecipeIndex;

    if (aIndex !== bIndex) return aIndex - bIndex;
    return a.id.localeCompare(b.id);
  });
}

async function buildRecipeBundle() {
  const recipes = await loadRecipeSources();
  const existingOrder = await readExistingBundleOrder();
  return orderRecipesForBundle(recipes, existingOrder);
}

async function checkRecipeBundle(nextText) {
  let currentText = "";

  try {
    currentText = await fs.readFile(recipeBundlePath, "utf8");
  } catch (error) {
    throw new Error(`Unable to read ${relativePath(recipeBundlePath)}: ${error.message}`);
  }

  if (currentText !== nextText) {
    console.error("data/recipes.json is out of date. Run npm run build:recipes.");
    process.exit(1);
  }

  console.log("Recipe bundle is up to date.");
}

async function main() {
  const args = process.argv.slice(2);
  const unknownArgs = args.filter((arg) => arg !== "--check");
  if (unknownArgs.length) {
    throw new Error(`Unknown option: ${unknownArgs.join(", ")}`);
  }

  const bundle = await buildRecipeBundle();
  const nextText = formatJson(bundle);

  if (args.includes("--check")) {
    await checkRecipeBundle(nextText);
    return;
  }

  await fs.writeFile(recipeBundlePath, nextText);
  console.log(`Built ${relativePath(recipeBundlePath)} from ${bundle.length} recipe source files.`);
}

if (isEntrypoint(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
