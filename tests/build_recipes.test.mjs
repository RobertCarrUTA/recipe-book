import assert from "node:assert/strict";
import path from "node:path";

import { validateRecipeBundle, validateRecipeSource } from "../scripts/build-recipes.mjs";
import { rootDir } from "../scripts/build-contract.mjs";
import { test } from "./test_helpers.mjs";

const recipe = (overrides = {}, grocery = {}) => ({
  id: "bean-soup",
  collections: ["soups-stews"],
  title: "Bean Soup",
  ingredients: ["1 cup beans"],
  instructions: ["Simmer the beans."],
  groceryIngredients: [{ item: "beans", quantity: 1, unit: "cup", ...grocery }],
  ...overrides,
});
const source = (value) => validateRecipeSource(value, path.join(rootDir, "data", "recipes", `${value.id}.json`));

test("the recipe build rejects quantities the offline worker would reject", () => {
  for (const quantity of ["1-2-3", "1 to 2 to 3", "1Â½"]) {
    assert.throws(() => validateRecipeBundle([recipe({}, { quantity })]), /offline worker would reject.*bean-soup/, quantity);
  }
  assert.throws(() => validateRecipeBundle([recipe({}, { quantity: "about 2" })]), /validation failed|offline worker/);
  for (const quantity of [2, "1 1/2", "2-3", "1½", { min: 2, max: 3 }]) {
    assert.doesNotThrow(() => validateRecipeBundle([recipe({}, { quantity })]), String(quantity));
  }
});

test("the recipe build rejects zero quantities", () => {
  for (const quantity of [0, "0", { min: 0, max: 0 }]) {
    assert.throws(() => validateRecipeBundle([recipe({}, { quantity })]), /zero quantity/, JSON.stringify(quantity));
  }
});

test("recipe sources reject misspelled or undocumented fields instead of dropping them", () => {
  assert.throws(() => source(recipe({ yeild: "4 bowls" })), /unknown field "yeild"/);
  assert.throws(() => source(recipe({}, { quanity: 2 })), /groceryIngredients\[0\] has unknown field "quanity"/);
  assert.throws(() => source(recipe({}, { amount: "abc" })), /unknown field "amount"/);
  assert.doesNotThrow(() => source(recipe({ source: "Family recipe", yield: "4 bowls" })));
});

test("recipe sources reject note together with notes", () => {
  assert.throws(() => source(recipe({}, { note: "rinsed", notes: ["drained"] })), /both "note" and "notes"/);
});

test("recipe ids must fit what recipe links can open", () => {
  const long = Array.from({ length: 33 }, () => "long").join("-");
  assert.ok(long.length > 160);
  assert.throws(() => source(recipe({ id: long })), /longer than 160/);
  const longest = `${"a".repeat(159)}b`;
  assert.equal(longest.length, 160);
  assert.doesNotThrow(() => source(recipe({ id: longest })));
});
