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

test("a merged line keeps only the notes every recipe shares", () => {
  const { entry, runtime } = cheeseLine(cheeseRecipes);
  assert.doesNotMatch(formatGroceryExportEntry(entry, runtime), /grated/);
  const single = cheeseLine([cheeseRecipes[0]]);
  assert.match(formatGroceryExportEntry(single.entry, single.runtime), /\(grated\)/);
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
