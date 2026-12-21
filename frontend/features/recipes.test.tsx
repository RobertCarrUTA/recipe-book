import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { render, screen, cleanup, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppProvider, createAppStore, type AppStore } from "../store";
import { normalizeRecipes } from "../domain";
import { Recipes } from "./Recipes";
import { RecipeDetail } from "./RecipeDetail";
import { createPersistentStateBackup, storageKeys } from "../../js/storage.js";
let store: AppStore;
const recipes = normalizeRecipes([
  {
    id: "bean-soup",
    title: "Bean Soup",
    collections: ["soups-stews"],
    ingredients: ["Beans"],
    groceryIngredients: [{ item: "beans", quantity: 1, unit: "cup" }],
    instructions: ["Simmer."],
    notes: ["Crème fraîche"],
    tags: { difficulty: "easy", equipment: ["stovetop"] },
    totalTime: "20 minutes",
  },
  {
    id: "rice-bowl",
    title: "Rice Bowl",
    collections: ["main-dishes"],
    ingredients: ["Rice"],
    groceryIngredients: [{ item: "rice", quantity: 2, unit: "cup" }],
    instructions: ["Cook."],
    tags: { difficulty: "medium", equipment: ["rice-cooker"] },
    totalTime: "40 minutes",
  },
]);
beforeEach(() => {
  localStorage.clear();
  history.replaceState({}, "", "/");
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  store = createAppStore();
  store.patch({ recipes, loadState: "ready" });
});
afterEach(() => {
  cleanup();
  store.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function mount() {
  return render(
    <AppProvider store={store}>
      <Recipes />
      <RecipeDetail />
    </AppProvider>,
  );
}
it("searches normalized authored notes and supports no-result recovery", async () => {
  const user = userEvent.setup();
  mount();
  const search = screen.getByRole("searchbox", { name: "Search recipes" });
  await user.type(search, "creme fraiche");
  await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(1));
  expect(screen.getByRole("link", { name: "Bean Soup" })).toBeTruthy();
  await user.clear(search);
  await user.type(search, "no such recipe");
  await screen.findByRole("heading", { name: "No recipes found" });
  await user.click(screen.getByRole("button", { name: "Show all recipes" }));
  expect(screen.getAllByRole("article")).toHaveLength(2);
});
it("updates favorites and selected filters from authoritative state", async () => {
  const user = userEvent.setup();
  mount();
  await user.click(screen.getByRole("button", { name: "Favorite Rice Bowl" }));
  await user.click(screen.getByRole("button", { name: "Favorites" }));
  expect(screen.getAllByRole("article")).toHaveLength(1);
  expect(screen.getByRole("link", { name: "Rice Bowl" })).toBeTruthy();
  await user.click(
    screen.getByRole("button", { name: "Unfavorite Rice Bowl" }),
  );
  await screen.findByRole("heading", { name: "No recipes found" });
});
it("includes the latest typed query in an immediate backup before delayed persistence", async () => {
  const user = userEvent.setup();
  mount();
  await user.type(
    screen.getByRole("searchbox", { name: "Search recipes" }),
    "bean",
  );
  expect(
    createPersistentStateBackup(store.getSnapshot()).data.ui.recipeSearch,
  ).toBe("bean");
});
it("opens detail and navigates directly to groceries without queuing history.back", async () => {
  const user = userEvent.setup();
  mount();
  await user.click(screen.getByRole("link", { name: "Bean Soup" }));
  await user.click(screen.getByRole("button", { name: "Add to groceries" }));
  const back = vi.spyOn(history, "back");
  await user.click(screen.getByRole("button", { name: /View grocery list/ }));
  expect(back).not.toHaveBeenCalled();
  expect(store.getSnapshot().view).toBe("grocery");
  expect(store.getSnapshot().recipeId).toBeNull();
  expect(new URL(location.href).searchParams.get("view")).toBe("grocery");
});
it("keeps authored ingredient prose unchanged when scaling groceries", async () => {
  const user = userEvent.setup();
  mount();
  await user.click(screen.getByRole("link", { name: "Bean Soup" }));
  await user.click(screen.getByRole("button", { name: "Add to groceries" }));
  await user.click(
    screen.getByRole("button", { name: "Increase grocery quantity" }),
  );
  expect(store.getSnapshot().runtime.recipeMultipliersById["bean-soup"]).toBe(
    1.25,
  );
  expect(screen.getByText("Beans", { exact: true })).toBeTruthy();
  expect(recipes[0].ingredients).toEqual(["Beans"]);
});
it("canonicalizes a restored grocery view so source Back can return to the list", () => {
  store.dispose();
  localStorage.setItem(storageKeys.mobileView, "grocery");
  localStorage.removeItem(storageKeys.snapshot);
  store = createAppStore();
  expect(store.getSnapshot().view).toBe("grocery");
  expect(new URL(location.href).searchParams.get("view")).toBe("grocery");
});
it("shows initial persistence problems without waiting for a destructive interaction", () => {
  store.dispose();
  localStorage.setItem(storageKeys.snapshot, "broken");
  store = createAppStore();
  expect(store.getSnapshot().persistenceError).toMatch(
    /could not be safely opened/,
  );
});
it("ignores malformed URL escapes without crashing", () => {
  store.dispose();
  history.replaceState({}, "", "/%zz");
  store = createAppStore();
  expect(store.getSnapshot().recipeId).toBeNull();
});
it("does not turn cross-tab theme changes into data conflicts", () => {
  act(() =>
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: "offline_recipebook_theme_v1",
        newValue: "dark",
      }),
    ),
  );
  expect(store.getSnapshot().persistenceError).toBe("");
  // An idle tab follows another tab's save of the snapshot it last read.
  const snapshotChanged = () =>
    act(() =>
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: storageKeys.snapshot,
          oldValue: localStorage.getItem(storageKeys.snapshot),
          newValue: localStorage.getItem(storageKeys.snapshot),
        }),
      ),
    );
  snapshotChanged();
  expect(store.getSnapshot().persistenceError).toBe("");
  // Unsaved personal changes here are never silently replaced.
  act(() => store.setUi({ keepScreenAwake: true }));
  snapshotChanged();
  expect(store.getSnapshot().persistenceError).toMatch(/another tab/);
});
it("warns when another tab changes the storage version", () => {
  act(() =>
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: storageKeys.version,
        newValue: "99",
      }),
    ),
  );
  expect(store.getSnapshot().persistenceError).toMatch(/another tab/);
});
it("offers recipe files as real download links and releases them", () => {
  // jsdom has no blob URLs; provide them for this test only.
  const urls = URL as unknown as Record<string, unknown>;
  const original = {
    create: urls.createObjectURL,
    revoke: urls.revokeObjectURL,
  };
  let created = 0;
  const revoke = vi.fn();
  urls.createObjectURL = () => `blob:recipe-${++created}`;
  urls.revokeObjectURL = revoke;
  try {
    act(() => store.openRecipe("bean-soup"));
    const view = mount();
    const text = screen.getByRole("link", { name: "Text file" });
    const json = screen.getByRole("link", { name: "JSON file" });
    expect(text.getAttribute("download")).toBe("bean-soup.txt");
    expect(json.getAttribute("download")).toBe("bean-soup.json");
    expect(text.getAttribute("href")).toMatch(/^blob:/);
    expect(json.getAttribute("href")).toMatch(/^blob:/);
    const hrefs = [text.getAttribute("href"), json.getAttribute("href")];
    view.unmount();
    expect(revoke.mock.calls.map(([url]) => url)).toEqual(
      expect.arrayContaining(hrefs),
    );
  } finally {
    urls.createObjectURL = original.create;
    urls.revokeObjectURL = original.revoke;
  }
});
it("says a download failed when no file could be prepared", async () => {
  const user = userEvent.setup();
  const urls = URL as unknown as Record<string, unknown>;
  const original = urls.createObjectURL;
  urls.createObjectURL = () => {
    throw new Error("No blob support");
  };
  try {
    act(() => store.openRecipe("bean-soup"));
    mount();
    await user.click(screen.getByText("Text file"));
    expect(store.getSnapshot().message).toMatch(/Download failed/);
  } finally {
    urls.createObjectURL = original;
  }
});
const reviewedPie = () =>
  normalizeRecipes([
    {
      id: "pie",
      title: "Pie",
      collections: ["desserts"],
      ingredients: ["Apples"],
      groceryIngredients: [{ item: "apples", quantity: 4 }],
      instructions: ["Bake."],
      rating: { value: 5, count: 1 },
    },
  ])[0];
it("says 1 review, not 1 reviews", () => {
  act(() => {
    store.patch({ recipes: [...recipes, reviewedPie()] });
    store.openRecipe("pie");
  });
  mount();
  expect(screen.getByText(/Rating 5 · 1 review$/)).toBeTruthy();
});
it("says Show 1 recipe, not Show 1 recipes", async () => {
  const user = userEvent.setup();
  act(() => {
    store.patch({ recipes: [...recipes, reviewedPie()] });
    store.setUi({ recipeSearch: "pie" });
  });
  mount();
  await user.click(screen.getByRole("button", { name: /^Filters/ }));
  expect(screen.getByRole("button", { name: "Show 1 recipe" })).toBeTruthy();
});
it("a tag click shows exactly that tag, without leftover filters", async () => {
  const user = userEvent.setup();
  act(() => {
    store.setUi({ filters: { collection: ["main-dishes"] } });
    store.openRecipe("bean-soup");
  });
  mount();
  await user.click(screen.getByRole("button", { name: "Easy" }));
  expect(store.getSnapshot().ui.filters).toEqual({ difficulty: ["easy"] });
  expect(screen.getAllByText("Bean Soup").length).toBeGreaterThan(0);
});
it("names every chosen collection in the heading, tabs and select", () => {
  act(() =>
    store.setUi({ filters: { collection: ["soups-stews", "main-dishes"] } }),
  );
  mount();
  const heading = document.querySelector(".section-heading h2")!.textContent!;
  expect(heading).toMatch(/ and /);
  const pressed = Array.from(
    document.querySelectorAll(".collection-tabs [aria-pressed='true']"),
    (node) => node.textContent,
  );
  expect(pressed).toHaveLength(2);
  expect(
    (screen.getByRole("combobox", { name: "Collection" }) as HTMLSelectElement)
      .selectedOptions[0].textContent,
  ).toBe("2 collections");
});
it("labels nutrition facts in words", () => {
  const [withNutrition] = normalizeRecipes([
    {
      id: "chili",
      title: "Chili",
      collections: ["soups-stews"],
      ingredients: ["Beans"],
      groceryIngredients: [{ item: "beans", quantity: 1, unit: "cup" }],
      instructions: ["Simmer."],
      nutrition: { saturatedFat: "8 g", calories: "520 kcal" },
    },
  ]);
  act(() => {
    store.patch({ recipes: [...recipes, withNutrition] });
    store.openRecipe("chili");
  });
  mount();
  const labels = Array.from(
    document.querySelectorAll(".nutrition dt"),
    (node) => node.textContent,
  );
  expect(labels).toEqual(["Calories", "Saturated Fat"]);
});
it("follows a quantity changed in another tab instead of undoing it", async () => {
  const user = userEvent.setup();
  mount();
  await user.click(screen.getByRole("link", { name: "Bean Soup" }));
  await user.click(screen.getByRole("button", { name: "Add to groceries" }));
  const quantity = screen.getByRole<HTMLInputElement>("spinbutton");
  const saved = () =>
    store.getSnapshot().runtime.recipeMultipliersById["bean-soup"];
  act(() => store.setMultiplier(recipes[0], 3));
  expect(quantity.value).toBe("3");
  await user.click(quantity);
  await user.tab();
  expect(saved()).toBe(3);
  // A quantity being typed here is kept, and committing it still works.
  await user.clear(quantity);
  await user.type(quantity, "5");
  act(() => store.setMultiplier(recipes[0], 2));
  expect(quantity.value).toBe("5");
  await user.tab();
  expect(saved()).toBe(5);
});
