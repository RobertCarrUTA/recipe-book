import assert from "node:assert/strict";

import {
  getRecipeDurationMinutes,
  normalizeRecipeSort,
  parseRecipeDurationMinutes,
  recipeSortModes,
  sortRecipeIndexes,
} from "../js/recipe_sort.js";
import { test } from "./test_helpers.mjs";

const recipes = [
  {
    id: "slow",
    rating: { value: "4.9", count: "10" },
    tags: { difficulty: "hard", rating: "great" },
    title: "Slow Braise",
    totalTime: "2 hrs 15 mins",
  },
  {
    id: "quick",
    rating: { value: "4.2", count: "1,250" },
    tags: { difficulty: "easy", rating: "good" },
    title: "Quick Pasta",
    totalTime: "25 mins",
  },
  {
    id: "medium",
    rating: { value: "4.8", count: "80" },
    tags: { difficulty: "medium", rating: "great" },
    title: "Skillet Dinner",
    prepTime: "10 mins",
    cookTime: "20 mins",
  },
  {
    id: "unknown",
    tags: { difficulty: "easy", rating: "okay" },
    title: "Mystery Bake",
  },
];

test("parseRecipeDurationMinutes handles common recipe time labels", () => {
  assert.equal(parseRecipeDurationMinutes("1 hr 15 mins"), 75);
  assert.equal(parseRecipeDurationMinutes("2 hours"), 120);
  assert.equal(parseRecipeDurationMinutes("PT1H30M"), 90);
  assert.equal(parseRecipeDurationMinutes("1:05"), 65);
  assert.equal(parseRecipeDurationMinutes("1:99"), null);
  assert.equal(parseRecipeDurationMinutes("0:00"), null);
  assert.equal(parseRecipeDurationMinutes(""), null);
});

test("getRecipeDurationMinutes falls back to prep and cook time parts", () => {
  assert.equal(getRecipeDurationMinutes(recipes[2]), 30);
});

test("normalizeRecipeSort protects persisted sort values", () => {
  assert.equal(normalizeRecipeSort(recipeSortModes.fastest), recipeSortModes.fastest);
  assert.equal(normalizeRecipeSort("surprise-me"), recipeSortModes.default);
});

test("sortRecipeIndexes ranks recipes by fastest known total time", () => {
  assert.deepEqual(
    sortRecipeIndexes([0, 1, 2, 3], recipes, { sortMode: recipeSortModes.fastest }),
    [1, 2, 0, 3]
  );
});

test("sortRecipeIndexes ranks favorites and selected recipes first without losing stable order", () => {
  assert.deepEqual(
    sortRecipeIndexes([0, 1, 2, 3], recipes, {
      isFavorite: (_recipe, index) => index === 2,
      isSelected: (_recipe, index) => index === 1,
      sortMode: recipeSortModes.favoritesFirst,
    }),
    [2, 1, 0, 3]
  );

  assert.deepEqual(
    sortRecipeIndexes([0, 1, 2, 3], recipes, {
      isFavorite: (_recipe, index) => index === 2,
      isSelected: (_recipe, index) => index === 1,
      sortMode: recipeSortModes.selectedFirst,
    }),
    [1, 2, 0, 3]
  );
});

test("sortRecipeIndexes caches runtime recipe state during a sort", () => {
  let favoriteChecks = 0;
  let selectedChecks = 0;

  sortRecipeIndexes([0, 1, 2, 3], recipes, {
    isFavorite: (_recipe, index) => {
      favoriteChecks += 1;
      return index === 2;
    },
    isSelected: (_recipe, index) => {
      selectedChecks += 1;
      return index === 1;
    },
    sortMode: recipeSortModes.favoritesFirst,
  });

  assert.ok(favoriteChecks <= recipes.length);
  assert.ok(selectedChecks <= recipes.length);
});

test("sortRecipeIndexes ranks by rating and difficulty signals", () => {
  const recipesWithUnrated = [
    ...recipes,
    {
      id: "unrated",
      title: "No-Rating Snack",
      totalTime: "5 mins",
    },
  ];

  assert.deepEqual(
    sortRecipeIndexes([0, 1, 2, 3, 4], recipesWithUnrated, { sortMode: recipeSortModes.highestRated }),
    [0, 2, 1, 3, 4]
  );
  assert.deepEqual(
    sortRecipeIndexes([0, 1, 2, 3], recipes, { sortMode: recipeSortModes.easiest }),
    [1, 3, 2, 0]
  );
});

test("recipe times read ranges once and mixed fractions correctly", () => {
  const cases = [
    ["1 hour 45 minutes to 2 hours 15 minutes", 105],
    ["1 hour plus 30 minutes to 2 hours", 90],
    ["3 1/2 hours", 210],
    ["1 1/2 hours", 90],
    ["1½ hours", 90],
    ["60 to 90 minutes", 60],
    ["2-3 hours", 120],
    ["50 minutes plus 30 minutes to 12 hours marinating", 80],
    ["1 hour and 10 minutes", 70],
    ["1 hour 30 minutes", 90],
    ["3 to 3 1/2 hours", 180],
    ["1-1/2 hours", 90],
    ["45 minutes - 1 hour", 45],
    ["10 minutes potato steam-dry time, 10 minutes chile soak, 10 minutes sauce rest, plus 3 minutes resting", 33],
    ["1 hour dough chill, at least 2 hours shaped-crust chill, 15 minutes par-baked-crust cooling, and at least 4 hours setting", 435],
    ["4 to 6 minutes for the pizza, plus 3 to 3 1/2 hours for the birria", 184],
  ];
  for (const [text, minutes] of cases) assert.equal(parseRecipeDurationMinutes(text), minutes, text);
});
