import assert from "node:assert/strict";

import {
  addManualGroceryItem,
  createRecipeRuntimeState,
  selectAllRecipes,
  setGroceryChecked,
} from "../js/grocery_model.js";
import {
  createGroceryListText,
  formatGroceryExportEntry,
  getGroceryExportEntries,
} from "../js/grocery_list_exporter.js";
import { formatGrocerySourceDetail } from "../js/grocery_view_model.js";
import { test } from "./test_helpers.mjs";

const recipes = [
  {
    id: "chili",
    groceryIngredients: [
      { item: "yellow onion", quantity: 1 },
      { item: "kidney beans", quantity: 2, unit: "can" },
    ],
    ingredients: [],
    instructions: [],
    title: "Chili",
  },
];

test("getGroceryExportEntries creates display entries from recipe and manual grocery state", () => {
  const runtime = createRecipeRuntimeState();
  selectAllRecipes(runtime, recipes);
  addManualGroceryItem(runtime, "Paper towels", { id: "manual-1" });

  const entries = getGroceryExportEntries(runtime);

  assert.equal(entries.length, 3);
  assert.ok(entries.some((entry) => entry.canonicalKey === "kidney beans" && entry.group === "Pantry"));
  assert.ok(entries.some((entry) => entry.group === "Manual Items"));
});

test("formatGroceryExportEntry mirrors grocery item quantities and checkmarks", () => {
  const runtime = createRecipeRuntimeState();
  selectAllRecipes(runtime, recipes);
  setGroceryChecked(runtime, "kidney beans", true);

  const beans = getGroceryExportEntries(runtime).find((entry) => entry.canonicalKey === "kidney beans");

  assert.equal(formatGroceryExportEntry(beans, runtime), "[x] kidney beans - 2 cans");
});

test("createGroceryListText can copy a grouped visible shopping list", () => {
  const runtime = createRecipeRuntimeState();
  selectAllRecipes(runtime, recipes);
  addManualGroceryItem(runtime, "Paper towels", { id: "manual-1" });
  setGroceryChecked(runtime, "kidney beans", true);

  assert.equal(
    createGroceryListText(runtime, { groupItems: true, hideCheckedGroceryItems: true }),
    [
      "Grocery List",
      "",
      "2 visible items - 1 checked hidden",
      "",
      "Manual Items",
      "[ ] Paper towels",
      "",
      "Produce",
      "[ ] yellow onion - 1 yellow onion",
      "",
    ].join("\n")
  );
});

const soupWithGarnish = (garnishOptional, mainOptional = false) => ({
  id: "potato-soup",
  title: "Potato Soup",
  ingredients: [],
  instructions: [],
  groceryIngredients: [
    { item: "sour cream", quantity: 0.5, unit: "cup", ...(mainOptional ? { optional: true } : {}) },
    { item: "sour cream", ...(garnishOptional ? { optional: true } : {}), note: "for garnish" },
  ],
});
const sourCreamLine = (recipeList) => {
  const runtime = createRecipeRuntimeState();
  selectAllRecipes(runtime, recipeList);
  const entry = getGroceryExportEntries(runtime).find((candidate) => candidate.canonicalKey === "sour cream");
  return formatGroceryExportEntry(entry, runtime);
};

test("a line with any required use is not labeled optional", () => {
  assert.doesNotMatch(sourCreamLine([soupWithGarnish(true)]), /optional/);
  assert.match(sourCreamLine([soupWithGarnish(true)]), /^\[ \] sour cream - 1\/2 cup/);
});

test("a line whose every use is optional stays labeled optional", () => {
  assert.match(sourCreamLine([soupWithGarnish(true, true)]), /optional/);
});

test("a recipe's detail names only its optional part as optional", () => {
  const runtime = createRecipeRuntimeState();
  selectAllRecipes(runtime, [soupWithGarnish(true)]);
  const entry = getGroceryExportEntries(runtime).find((candidate) => candidate.canonicalKey === "sour cream");
  assert.equal(formatGrocerySourceDetail(entry.sources[0], { canonicalKey: "sour cream", displayName: "sour cream" }), "Potato Soup - 1/2 cup (for garnish, plus an optional amount)");
  const cinnamon = createRecipeRuntimeState();
  selectAllRecipes(cinnamon, [{ id: "pancakes", title: "Pancakes", ingredients: [], instructions: [], groceryIngredients: [{ item: "cinnamon", quantity: 2, unit: "tbsp" }, { item: "cinnamon", quantity: 2, unit: "tsp", optional: true }] }]);
  const line = getGroceryExportEntries(cinnamon).find((candidate) => candidate.canonicalKey === "cinnamon");
  assert.equal(formatGrocerySourceDetail(line.sources[0], { canonicalKey: "cinnamon", displayName: "cinnamon" }), "Pancakes - 2 2/3 tbsp (2 tsp optional)");
});
