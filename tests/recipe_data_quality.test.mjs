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

test("real grocery lists read as kitchen measures at common multipliers and pairings", async () => {
  const recipes = normalizeRecipeBook(await loadRawRecipes()).recipes;
  const problems = new Set();
  const check = (selection, multiplier) => {
    const runtime = createRecipeRuntimeState({
      recipeMultipliersById: Object.fromEntries(selection.map((recipe) => [recipe.id, multiplier])),
    });
    selectAllRecipes(runtime, selection);
    Object.entries(runtime.grocery.totalsByKey).forEach(([key, totals]) => {
      const text = formatTotalsForKey(totals, { canonicalKey: key });
      const usText = text.split(" + ").filter((part) => !/\b(g|kg|ml|L)$/.test(part)).join(" + ");
      if (/\d\.\d/.test(usText)) problems.add(`decimal: ${key} ${text}`);
      if (/\+ 3 tsp\b/.test(text)) problems.add(`3 tsp not a tablespoon: ${key} ${text}`);
      for (const [, low, high] of text.matchAll(/(\d+(?: \d+\/\d+)?|\d+\/\d+)-(\d+(?: \d+\/\d+)?|\d+\/\d+)/g)) {
        if (low === high) problems.add(`range with equal ends: ${key} ${text}`);
      }
      if (/(?:^|\+ )(?:1|\d\/\d) (?:cups|tbsps|items)\b/.test(text)) problems.add(`plural for one or less: ${key} ${text}`);
    });
  };
  for (const multiplier of [1, 1.5, 2, 3]) recipes.forEach((recipe) => check([recipe], multiplier));
  recipes.forEach((recipe, index) => check([recipe, recipes[(index + 1) % recipes.length]], 1));
  assert.deepEqual([...problems], []);
});
test("distinct products are not filed under a similar product", async () => {
  const recipes = new Map((await loadRawRecipes()).map((recipe) => [recipe.id, recipe]));
  const items = (id) => recipes.get(id).groceryIngredients.map(({ item }) => item);
  assert.ok(items("mushroom-speck-fontina-white-pizza").includes("speck"));
  assert.ok(!items("mushroom-speck-fontina-white-pizza").includes("prosciutto"));
  assert.ok(items("a5-wagyu-burger").includes("A5 Wagyu burger patty"));
});

function recipeTextLines(recipe) {
  return ["ingredients", "instructions", "notes", "personalNotes"].flatMap((field) =>
    (recipe[field] || []).map((text, index) => ({ where: `${recipe.id} ${field}[${index}]`, text })),
  );
}

test("recipe steps end as complete sentences", async () => {
  const unfinished = (await loadRawRecipes()).flatMap((recipe) =>
    recipe.instructions.map((step, index) => ({ where: `${recipe.id} instructions[${index}]`, step }))
      .filter(({ step }) => !/(?:[.!?)"”'*:]|°[FC])$/.test(step.trim()))
      .map(({ where }) => where),
  );
  assert.deepEqual(unfinished, []);
});

test("recipe text repeats no words, phrases or sentences", async () => {
  const repeated = [];
  for (const recipe of await loadRawRecipes()) {
    for (const { where, text } of recipeTextLines(recipe)) {
      // Dish names such as mahi mahi or piri piri legitimately repeat a word.
      const doubledNames = new Set(["mahi", "bang", "dan", "piri", "yum", "had", "that"]);
      for (const phrase of text.matchAll(/\b([a-z]+(?:\s+[a-z]+){0,3})\s+\1\b/gi)) {
        if (!doubledNames.has(phrase[1].toLowerCase())) repeated.push(`${where}: ${phrase[0]}`);
      }
      const sentences = text.split(/(?<=[.!?])\s+/).map((sentence) => sentence.trim());
      sentences.forEach((sentence, index) => {
        if (index && sentence && sentence === sentences[index - 1]) repeated.push(`${where}: ${sentence}`);
      });
    }
  }
  assert.deepEqual(repeated, []);
});

test("step references point to steps that exist", async () => {
  const broken = [];
  for (const recipe of await loadRawRecipes()) {
    for (const { where, text } of recipeTextLines(recipe)) {
      // Covers "step 16", "steps 2 and 3" and "steps 4 to 6".
      for (const match of text.matchAll(/\bsteps? (\d+(?:(?:,\s*|\s+(?:and|or|to|through)\s+|\s*-\s*)\d+)*)/gi)) {
        for (const number of match[1].match(/\d+/g)) {
          if (Number(number) < 1 || Number(number) > recipe.instructions.length) broken.push(`${where}: ${match[0]}`);
        }
      }
    }
  }
  assert.deepEqual(broken, []);
});

test("corrected recipe text stays consistent with its ingredients", async () => {
  const recipes = new Map((await loadRawRecipes()).map((recipe) => [recipe.id, recipe]));
  const recipe = (id) => recipes.get(id);
  const baklava = recipe("baklava-croissant-bread-pudding");
  const custard = baklava.instructions.findIndex((step) => /^Make the vanilla bean custard/.test(step));
  assert.ok(custard >= 0 && custard < baklava.instructions.findIndex((step) => /^Pour the vanilla bean custard/.test(step)));
  assert.ok(baklava.ingredients.includes("1/2 cup brown sugar (for syrup)"));
  assert.deepEqual(baklava.groceryIngredients.filter(({ item }) => /sugar/.test(item)).map(({ item, quantity }) => [item, quantity]), [["brown sugar", 1.5], ["granulated sugar", 0.25]]);
  assert.match(recipe("hot-honey-cheese-pizza").instructions[0], /Do steps 2 and 3 .*then skip to step 16/);
  assert.ok(recipe("dutch-oven-chili").instructions.some((step) => /\bhoney\b/.test(step)));
  assert.ok(recipe("homemade-beignets-with-french-hot-chocolate").ingredients.some((line) => /powdered sugar, plus more for dusting/.test(line)));
  assert.ok(recipe("sourdough-fried-peaches-with-creme-anglaise").groceryIngredients.some(({ item }) => item === "avocado oil"));
  assert.deepEqual(recipe("korean-bbq-bulgogi").groceryIngredients.filter(({ item }) => item === "neutral high-heat oil").map(({ quantity, unit }) => [quantity, unit]), [[5, "tsp"]]);
  assert.match(recipe("chicken-fried-steak").notes.join(" "), /remaining 1\/4 cup whole milk/);
  assert.match(recipe("mojo-roast-pork-cubano-sandwiches").notes.join(" "), /1 teaspoon dried oregano instead of 1 tablespoon fresh.*only 1 tablespoon pan juices/);
  assert.match(recipe("vanilla-bean-cheesecake-with-white-chocolate-mousse").ingredients.join(" "), /24oz \(3 blocks; 680g\).*6oz \(170g\)/);
  assert.equal(recipe("crispy-and-chewy-chocolate-chip-cookies").totalTime, "47 minutes");
  const typos = [...recipes.values()].flatMap((entry) =>
    recipeTextLines(entry).filter(({ text }) => /\bpizza butter\b|\btention\b|\bto the of\b/i.test(text)).map(({ where }) => where),
  );
  assert.deepEqual(typos, []);
});

test("total time covers prep, cooking and additional time", async () => {
  const minutes = (value) => {
    const match = String(value || "").trim().match(/^(?:(\d+) hours?)?\s*(?:(\d+) minutes?)?$/);
    return match && (match[1] || match[2]) ? Number(match[1] || 0) * 60 + Number(match[2] || 0) : null;
  };
  // Additional time that happens during another phase, as the method describes.
  const overlapping = {
    "prime-rib": "the 3-hour room-temperature stand is part of the 3 hour 30 minute prep",
    "hush-puppies": "the batter rests while the oil heats",
  };
  const short = [];
  for (const recipe of await loadRawRecipes()) {
    const parts = [recipe.prepTime, recipe.cookTime, recipe.additionalTime].filter(Boolean).map(minutes);
    const total = minutes(recipe.totalTime);
    if (total === null || !parts.length || parts.includes(null) || recipe.id in overlapping) continue;
    const sum = parts.reduce((a, b) => a + b, 0);
    if (total < sum) short.push(`${recipe.id}: ${recipe.totalTime} < ${sum} minutes`);
  }
  assert.deepEqual(short, []);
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
