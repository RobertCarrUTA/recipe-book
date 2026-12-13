import assert from "node:assert/strict";
import fs from "node:fs/promises";

import {
  createRecipeRuntimeState,
  getRecipeGroceryIngredients,
  selectAllRecipes,
} from "../js/grocery_model.js";
import { analyzeRecipeDataQuality } from "../js/recipe_quality_report.js";
import { recipeCollectionDefinitions } from "../js/recipe_collections.js";
import { normalizeRecipeBook } from "../js/recipe_schema.js";
import { formatTotalsForKey } from "../js/units.js";
import { test } from "./test_helpers.mjs";

async function loadRawRecipes() {
  const recipeDataUrl = new URL("../data/recipes.json", import.meta.url);
  return JSON.parse(await fs.readFile(recipeDataUrl, "utf8"));
}

async function loadNormalizedRecipes() {
  return normalizeRecipeBook(await loadRawRecipes());
}

test("current recipe data uses nonempty known collections", async () => {
  const rawRecipes = await loadRawRecipes();
  const knownCollectionIds = new Set(recipeCollectionDefinitions.map(({ id }) => id));
  const missingCollections = rawRecipes
    .filter((recipe) => !Array.isArray(recipe.collections) || !recipe.collections.length)
    .map((recipe) => recipe.id);
  const unknownCollections = rawRecipes.flatMap((recipe) =>
    (Array.isArray(recipe.collections) ? recipe.collections : [])
      .filter((collectionId) => !knownCollectionIds.has(collectionId))
      .map((collectionId) => `${recipe.id}: ${collectionId}`)
  );
  const duplicateCollections = rawRecipes
    .filter((recipe) =>
      Array.isArray(recipe.collections) &&
      new Set(recipe.collections).size !== recipe.collections.length
    )
    .map((recipe) => recipe.id);
  const usedCollectionIds = new Set(rawRecipes.flatMap((recipe) => recipe.collections || []));
  const unusedCollections = recipeCollectionDefinitions
    .map(({ id }) => id)
    .filter((collectionId) => !usedCollectionIds.has(collectionId));

  assert.deepEqual(missingCollections, []);
  assert.deepEqual(unknownCollections, []);
  assert.deepEqual(duplicateCollections, []);
  assert.deepEqual(unusedCollections, []);
});

test("current recipe data preserves representative collection overlaps", async () => {
  const rawRecipes = await loadRawRecipes();
  const recipesById = Object.fromEntries(rawRecipes.map((recipe) => [recipe.id, recipe]));
  const expectedMemberships = {
    "baking-steel-pepperoni-sausage-ricotta-pizza": ["main-dishes", "pizza", "baking"],
    "best-chewy-chocolate-chip-cookies": ["baking", "cookies", "desserts"],
    "garlic-steak-sandwiches": ["main-dishes", "sandwiches", "steak"],
    "nonalcoholic-pina-colada": ["drinks"],
  };

  Object.entries(expectedMemberships).forEach(([recipeId, expectedCollections]) => {
    const recipe = recipesById[recipeId];
    assert.ok(recipe, `${recipeId} should exist`);
    expectedCollections.forEach((collectionId) => {
      assert.ok(
        recipe.collections.includes(collectionId),
        `${recipeId} should belong to ${collectionId}`
      );
    });
  });
});

test("current recipe data keeps bundled grocery labels out of Other", async () => {
  const { recipes, warnings } = await loadNormalizedRecipes();
  const report = analyzeRecipeDataQuality(recipes, { schemaWarnings: warnings });
  const ungroupedLabels = report.grocery.ungroupedLabels
    .map((item) => `${item.display} (${item.count})`);

  assert.deepEqual(ungroupedLabels, []);
});

test("current recipe data has no grocery parse failures or unknown units", async () => {
  const { recipes, warnings } = await loadNormalizedRecipes();
  const report = analyzeRecipeDataQuality(recipes, { schemaWarnings: warnings });

  assert.deepEqual(report.grocery.parseFailures, []);
  assert.deepEqual(report.grocery.unknownUnits, []);
});

test("Robert Carr grocery labels keep shopping-specific recipe wording", async () => {
  const { recipes } = await loadNormalizedRecipes();
  const recipesById = Object.fromEntries(recipes.map((recipe) => [recipe.id, recipe]));
  const expectedLabels = [
    ["oven-reverse-seared-wagyu-ribeye", "thick-cut ribeye steak"],
    ["garlic-steak-sandwiches", "top sirloin steak, strip steak, or flat iron steak"],
    ["korean-bbq-bulgogi", "boneless ribeye, top sirloin, or skirt steak"],
    ["chicken-fried-steak", "low-sodium beef broth"],
    ["nashville-hot-chicken-sandwich", "plain shredded cabbage and carrot coleslaw mix"],
    ["nashville-hot-chicken-sandwich", "celery seed"],
    ["mojo-roast-pork-cubano-sandwiches", "yellow mustard seed"],
    ["mojo-roast-pork-cubano-sandwiches", "lard or unsalted butter"],
    ["mojo-roast-pork-cubano-sandwiches", "low-sodium chicken broth"],
    ["hot-honey-chicken-cutlet-sandwiches", "boneless skinless chicken breast"],
    ["garlic-steak-sandwiches", "extra-virgin olive oil"],
    ["korean-bbq-bulgogi", "butter lettuce or red leaf lettuce"],
    ["korean-bbq-galbi", "red leaf lettuce"],
  ];

  expectedLabels.forEach(([recipeId, label]) => {
    const recipe = recipesById[recipeId];
    assert.ok(recipe, `${recipeId} should exist`);

    const parsed = getRecipeGroceryIngredients(recipe).find((entry) => entry.original === label);
    assert.ok(parsed, `${recipeId} should include ${label}`);
    assert.equal(parsed.canonical.base, label);
    assert.equal(parsed.canonical.display, label);
  });
});

test("current salsa recipe data keeps white onion quantities recipe-specific", async () => {
  const { recipes } = await loadNormalizedRecipes();
  const recipeIds = [
    "fresh-table-salsa",
    "roasted-tomato-tomatillo-taqueria-roja-salsa",
    "sausage-egg-potato-cheese-breakfast-burritos-with-simmered-guajillo-arbol-drip-sauce",
  ];
  const selectedRecipes = recipeIds.map((recipeId) => recipes.find((recipe) => recipe.id === recipeId));
  assert.equal(selectedRecipes.filter(Boolean).length, recipeIds.length);

  const runtime = createRecipeRuntimeState();
  selectAllRecipes(runtime, selectedRecipes);

  assert.deepEqual(runtime.grocery.totalsByKey["white onion"], {
    item: { min: 0.625, max: 0.625 },
    tsp: { min: 16, max: 16 },
  });
  assert.equal(
    formatTotalsForKey(runtime.grocery.totalsByKey["white onion"], { canonicalKey: "white onion" }),
    "1/3 cup + 5/8 white onion"
  );

  const sourceTotalsById = Object.fromEntries(
    runtime.grocery.sourcesByKey["white onion"].map((source) => [
      source.id,
      formatTotalsForKey(source.totals, { canonicalKey: "white onion" }),
    ])
  );

  assert.deepEqual(sourceTotalsById, {
    "fresh-table-salsa": "1/3 cup",
    "roasted-tomato-tomatillo-taqueria-roja-salsa": "1/2 white onion",
    "sausage-egg-potato-cheese-breakfast-burritos-with-simmered-guajillo-arbol-drip-sauce": "1/8 white onion",
  });
});


test("editorial collections are assigned only to the fifteen individually reviewed recipes", async () => {
  const rawRecipes = await loadRawRecipes();
  const soupIds = [
    "beef-mushroom-barley-soup",
    "harissa-red-lentil-sweet-potato-chickpea-soup",
    "lemon-rosemary-chicken-white-bean-kale-soup",
    "roasted-tomatillo-chicken-pozole-verde",
    "thai-red-curry-chicken-edamame-vegetable-soup"
  ];
  const expectedIds = [
    "beef-mushroom-barley-soup",
    "berbere-turkey-lentil-braise",
    "chermoula-chickpea-cauliflower-farro",
    "chipotle-lime-chicken-with-sweet-potatoes",
    "citrus-mojo-pork-with-black-bean-quinoa",
    "ginger-sesame-chicken-soba",
    "harissa-red-lentil-sweet-potato-chickpea-soup",
    "lemon-rosemary-chicken-white-bean-kale-soup",
    "oatmeal-with-fruit",
    "orange-ginger-chicken-with-brown-rice",
    "roasted-tomatillo-chicken-pozole-verde",
    "smoky-lemon-chicken-with-brown-rice",
    "thai-red-curry-chicken-edamame-vegetable-soup",
    "tomato-balsamic-chicken-with-white-beans",
    "zaatar-pistachio-salmon-with-lemon-dill-barley"
  ];
  const { recipes, warnings } = normalizeRecipeBook(rawRecipes);
  assert.deepEqual(warnings, []);
  for (const collectionId of ["health-conscious", "meal-prep-friendly"]) {
    for (const catalog of [rawRecipes, recipes]) {
      assert.deepEqual(
        catalog.filter((recipe) => recipe.collections.includes(collectionId)).map(({ id }) => id).sort(),
        expectedIds
      );
    }
  }
  for (const id of expectedIds) {
    const recipe = rawRecipes.find((entry) => entry.id === id);
    assert.deepEqual(recipe.collections, [
      id === "oatmeal-with-fruit" ? "breakfast" : "main-dishes",
      ...(soupIds.includes(id) ? ["soups-stews"] : []),
      "health-conscious",
      "meal-prep-friendly",
    ]);
  }
});

test("grocery entries are optional when every ingredient line naming them is optional", async () => {
  const words = (text) => String(text).toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((word) => word.length > 2);
  const required = [];
  for (const recipe of await loadRawRecipes()) {
    recipe.groceryIngredients.forEach((entry, index) => {
      const notes = [entry.note, ...(entry.notes || [])].join(" ");
      if (entry.optional || /\boptional\b/i.test(notes)) return;
      const keys = words(entry.display || entry.item);
      const lines = recipe.ingredients.filter((line) => {
        const lineWords = new Set(words(line));
        return keys.length && keys.every((key) => lineWords.has(key) || lineWords.has(`${key}s`) || lineWords.has(key.replace(/s$/, "")));
      });
      if (lines.length && lines.every((line) => /\boptional\b/i.test(line))) required.push(`${recipe.id} groceryIngredients[${index}] ${entry.item}`);
    });
  }
  assert.deepEqual(required, []);
});

test("corrected shopping-list entries agree with their ingredient lines", async () => {
  const recipes = new Map((await loadRawRecipes()).map((recipe) => [recipe.id, recipe]));
  const entry = (id, item) => recipes.get(id).groceryIngredients.filter((candidate) => candidate.item === item);
  const expectations = [
    ["skillet-meatball-subs", "red wine vinegar", [{ quantity: 0.5, unit: "tsp" }]],
    ["hot-turkey-provolone-sandwiches", "Dijon mustard", [{ quantity: 1, unit: "tsp" }]],
    ["hot-turkey-provolone-sandwiches", "low-sodium chicken broth", [{ quantity: 2, unit: "tbsp" }]],
    ["hot-honey-chicken-cutlet-sandwiches", "honey", [{ quantity: 4, unit: "tsp" }]],
    ["nashville-hot-chicken-sandwich", "Louisiana-style cayenne hot sauce", [{ quantity: 1, unit: "tbsp" }, { quantity: 0.5, unit: "tsp" }]],
    ["nashville-hot-chicken-sandwich", "mayonnaise", [{ quantity: 2, unit: "tbsp" }]],
    ["korean-bbq-bulgogi", "fresh ginger", [{ quantity: 1.5, unit: "tsp" }]],
    ["korean-bbq-bulgogi", "green onion", [{ quantity: 3, unit: undefined }]],
    ["banana-coffee-cake-pancakes", "banana", [{ quantity: { max: 3, min: 2 }, unit: undefined }]],
    ["carne-asada-burritos-with-crispy-potatoes-and-roasted-arbol-tomatillo-drip-hot-sauce", "kosher salt", [{ quantity: 5.125, unit: "tsp" }]],
    ["carne-asada-burritos-with-crispy-potatoes-and-roasted-arbol-tomatillo-drip-hot-sauce", "black pepper", [{ quantity: 1.375, unit: "tsp" }]],
    ["sourdough-tortilla-smash-burger-tacos", "sourdough tortillas", []],
    ["cold-italian-grinder-sandwiches", "pickles", []],
    ["cold-italian-grinder-sandwiches", "giardiniera", [{ quantity: 12, unit: "oz" }]],
  ];
  for (const [id, item, expected] of expectations) {
    assert.deepEqual(entry(id, item).map(({ quantity, unit }) => ({ quantity, unit })), expected, `${id} ${item}`);
  }
  assert.match(recipes.get("pan-seared-steak-garlic-butter").ingredients[0], /^1 lb .*\(1 steak\)/);
  // Optional lines the name-matching check above cannot pair with their entries.
  const optional = (id, item) => recipes.get(id).groceryIngredients.filter((candidate) => candidate.item === item).map((candidate) => candidate.optional === true);
  assert.deepEqual(optional("cured-meat-cheese-snack-plate", "yellow onion"), [true]);
  assert.deepEqual(optional("pickle-cheddar-sandwich", "yellow onion"), [true]);
  assert.deepEqual(optional("brown-butter-blueberry-crumble-cake", "almond butter"), [true]);
  assert.deepEqual(optional("brown-butter-blueberry-crumble-cake", "avocado oil or coconut oil"), [true]);
});
