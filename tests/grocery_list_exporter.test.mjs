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

test("the copied list is ordered by the names shown, including manual items", () => {
  const runtime = createRecipeRuntimeState();
  selectAllRecipes(runtime, recipes);
  addManualGroceryItem(runtime, "Zucchini", { id: "a" });
  addManualGroceryItem(runtime, "Apples", { id: "b" });
  const lines = createGroceryListText(runtime, { groupItems: false }).split("\n").filter((line) => line.startsWith("["));
  assert.deepEqual(lines.map((line) => line.replace(/^\[.\] /, "").split(" - ")[0]), ["Apples", "kidney beans", "yellow onion", "Zucchini"]);
});

test("numbers in names sort naturally", () => {
  const runtime = createRecipeRuntimeState();
  addManualGroceryItem(runtime, "10-inch tortillas", { id: "a" });
  addManualGroceryItem(runtime, "9-inch pie crust", { id: "b" });
  const lines = createGroceryListText(runtime, { groupItems: false }).split("\n").filter((line) => line.startsWith("["));
  assert.deepEqual(lines.map((line) => line.slice(4)), ["9-inch pie crust", "10-inch tortillas"]);
});
const cheeseRecipes = [
  { id: "chicken-parmesan", title: "Chicken Parmesan", ingredients: [], instructions: [], groceryIngredients: [{ item: "parmesan cheese", quantity: 1, unit: "cup", note: "grated" }] },
  { id: "pepperoni-pizza", title: "Pepperoni Pizza", ingredients: [], instructions: [], groceryIngredients: [{ item: "Pecorino Romano or Parmesan cheese", display: "Pecorino Romano cheese", quantity: 1, unit: "oz", note: "finely grated" }] },
];
const cheeseLine = (recipeList) => {
  const runtime = createRecipeRuntimeState();
  selectAllRecipes(runtime, recipeList);
  const entry = getGroceryExportEntries(runtime).find((candidate) => candidate.canonicalKey === "parmesan cheese");
  return { runtime, entry, name: runtime.displayNamesByKey["parmesan cheese"] };
};

test("a merged line's name does not depend on the order recipes were added", () => {
  const forward = cheeseLine(cheeseRecipes);
  const reverse = cheeseLine([...cheeseRecipes].reverse());
  assert.equal(forward.name, "parmesan cheese");
  assert.equal(reverse.name, forward.name);
});

test("each recipe's own product stays visible on a merged line", () => {
  const { entry, name } = cheeseLine(cheeseRecipes);
  const details = entry.sources.map((source) => formatGrocerySourceDetail(source, { canonicalKey: entry.canonicalKey, displayName: name }));
  assert.deepEqual(details.sort(), ["Chicken Parmesan - 1 cup (grated)", "Pepperoni Pizza - Pecorino Romano cheese: 1 oz (finely grated)"]);
});

test("a merged line drops per-recipe totals but keeps notes that help the shopper", () => {
  const runtime = createRecipeRuntimeState();
  selectAllRecipes(runtime, [
    { id: "chili", title: "Chili", ingredients: [], instructions: [], groceryIngredients: [{ item: "diced tomatoes", quantity: 1, unit: "can", notes: ["14.5 oz can", "drained"] }, { item: "salt", quantity: 1, unit: "tsp", note: "4.5 g total" }] },
    { id: "stew", title: "Stew", ingredients: [], instructions: [], groceryIngredients: [{ item: "diced tomatoes", quantity: 1, unit: "can", notes: ["28 oz can", "drained"] }, { item: "salt", quantity: 1, unit: "tsp" }] },
  ]);
  const line = (key) => formatGroceryExportEntry(getGroceryExportEntries(runtime).find((entry) => entry.canonicalKey === key), runtime);
  assert.equal(line("diced tomatoes"), "[ ] diced tomatoes - 2 cans (14.5 oz can, drained, 28 oz can)");
  assert.equal(line("salt"), "[ ] salt - 2 tsp");
});

test("a merged line names the other products it includes", () => {
  const { entry, runtime } = cheeseLine(cheeseRecipes);
  assert.equal(formatGroceryExportEntry(entry, runtime), "[ ] parmesan cheese - 1 cup + 1 oz (grated, finely grated, includes Pecorino Romano cheese)");
});

test("name collisions are resolved even through a chain", () => {
  const runtime = createRecipeRuntimeState();
  selectAllRecipes(runtime, [
    { id: "a", title: "A", ingredients: [], instructions: [], groceryIngredients: [{ item: "salt", display: "kosher salt", quantity: 1, unit: "tsp" }] },
    { id: "b", title: "B", ingredients: [], instructions: [], groceryIngredients: [{ item: "kosher salt", display: "flaky sea salt", quantity: 1, unit: "tsp" }] },
    { id: "c", title: "C", ingredients: [], instructions: [], groceryIngredients: [{ item: "flaky sea salt", quantity: 1, unit: "tsp" }] },
  ]);
  const names = Object.values(runtime.displayNamesByKey).map((name) => name.toLowerCase());
  assert.equal(new Set(names).size, names.length, names.join(", "));
});

test("a tie between names prefers the line's own name", () => {
  const runtime = createRecipeRuntimeState();
  selectAllRecipes(runtime, [
    { id: "cake", title: "Cake", ingredients: [], instructions: [], groceryIngredients: [{ item: "sour cream", quantity: 0.5, unit: "cup" }] },
    { id: "pizza", title: "Pizza", ingredients: [], instructions: [], groceryIngredients: [{ item: "sour cream", display: "Mexican crema or full-fat sour cream", quantity: 2, unit: "tbsp" }] },
  ]);
  assert.equal(runtime.displayNamesByKey["sour cream"], "sour cream");
});

test("two lines never share a name", () => {
  const runtime = createRecipeRuntimeState();
  selectAllRecipes(runtime, [
    { id: "pizza", title: "Pizza", ingredients: [], instructions: [], groceryIngredients: [{ item: "salt", display: "fine sea salt", quantity: 1, unit: "tsp" }] },
    { id: "bread", title: "Bread", ingredients: [], instructions: [], groceryIngredients: [{ item: "fine sea salt", quantity: 2, unit: "tsp" }] },
  ]);
  assert.equal(runtime.displayNamesByKey.salt, "salt");
  assert.equal(runtime.displayNamesByKey["fine sea salt"], "fine sea salt");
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
  assert.equal(formatGrocerySourceDetail(line.sources[0], { canonicalKey: "cinnamon", displayName: "cinnamon" }), "Pancakes - 2 tbsp + 2 tsp (2 tsp optional)");
});
