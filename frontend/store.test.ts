import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppStore, type AppStore } from "./store";
import { normalizeRecipes } from "./domain";
import { storageKeys, currentStorageVersion } from "../js/storage.js";

const soup = {
  id: "bean-soup",
  title: "Bean Soup",
  ingredients: ["1 cup beans"],
  instructions: ["Simmer the beans."],
  groceryIngredients: [{ item: "beans", quantity: 1, unit: "cup" }],
};
const rice = {
  id: "rice-bowl",
  title: "Rice Bowl",
  ingredients: ["1 cup rice"],
  instructions: ["Cook the rice."],
  groceryIngredients: [{ item: "rice", quantity: 1, unit: "cup" }],
};
const recipes = normalizeRecipes([soup, rice]);
let stores: AppStore[] = [];
const visibility = (value: DocumentVisibilityState) => {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value,
  });
  document.dispatchEvent(new Event("visibilitychange"));
};
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};
const response = (data: unknown) =>
  ({ ok: true, status: 200, json: async () => data }) as Response;
function storeAt(url = "/") {
  history.replaceState({}, "", url);
  const store = createAppStore();
  stores.push(store);
  return store;
}
function saved() {
  const raw = localStorage.getItem(storageKeys.snapshot);
  return raw ? JSON.parse(raw).data : null;
}
function durable(store: AppStore) {
  const { runtime, mealPlan, ui } = store.getSnapshot();
  return structuredClone({ runtime, mealPlan, ui });
}
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  history.replaceState({}, "", "/");
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: "visible",
  });
  vi.stubGlobal("scrollTo", vi.fn());
});
afterEach(() => {
  for (const store of stores) store.dispose();
  stores = [];
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("durable state lifecycle", () => {
  it("persists a history return to the recipe collection across a subsequent reload", () => {
    const store = storeAt();
    store.navigate("settings");
    store.flush();
    history.replaceState({}, "", "/");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(store.getSnapshot().view).toBe("recipes");
    store.flush();
    expect(storeAt().getSnapshot().view).toBe("recipes");
  });
  it.each(["hidden", "pagehide"])(
    "flushes the latest dirty edits on %s before the debounce runs",
    (event) => {
      const store = storeAt();
      const original = localStorage.getItem(storageKeys.snapshot);
      store.setUi({ recipeSearch: "beans", theme: "dark" });
      store.mutate((draft) => {
        draft.mealPlan.days.monday = ["bean-soup"];
      });
      expect(localStorage.getItem(storageKeys.snapshot)).toBe(original);
      if (event === "hidden") visibility("hidden");
      else window.dispatchEvent(new Event("pagehide"));
      expect(saved().ui.recipeSearch).toBe("beans");
      expect(saved().ui.theme).toBe("dark");
      expect(saved().mealPlan.days.monday).toEqual(["bean-soup"]);
      const raw = localStorage.getItem(storageKeys.snapshot);
      vi.advanceTimersByTime(1000);
      expect(localStorage.getItem(storageKeys.snapshot)).toBe(raw);
    },
  );

  it("does not flush on a visible notification, but still saves when debounce expires", () => {
    const store = storeAt();
    const original = localStorage.getItem(storageKeys.snapshot);
    store.setUi({ recipeSearch: "rice" });
    visibility("visible");
    expect(localStorage.getItem(storageKeys.snapshot)).toBe(original);
    vi.advanceTimersByTime(180);
    expect(saved().ui.recipeSearch).toBe("rice");
  });

  it("flushes on disposal and removes lifecycle listeners", () => {
    const store = storeAt();
    store.setUi({ recipeSearch: "last edit" });
    store.dispose();
    expect(saved().ui.recipeSearch).toBe("last edit");
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    visibility("hidden");
    window.dispatchEvent(new Event("pagehide"));
    vi.advanceTimersByTime(1000);
    expect(setItem).not.toHaveBeenCalled();
  });

  it("keeps dirty data available and retries it after a failed hidden flush", () => {
    const store = storeAt();
    store.setUi({ recipeSearch: "unsaved beans" });
    const write = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new DOMException("Quota reached", "QuotaExceededError");
      });
    visibility("hidden");
    expect(store.getSnapshot().persistenceError).toMatch(/could not be saved/);
    expect(store.getSnapshot().ui.recipeSearch).toBe("unsaved beans");
    write.mockRestore();
    window.dispatchEvent(new Event("pagehide"));
    expect(saved().ui.recipeSearch).toBe("unsaved beans");
    expect(store.getSnapshot().persistenceError).toBe("");
  });
});

describe("two open tabs", () => {
  // Each tab has its own handle on the same origin storage, as browsers do. The
  // storage layer tracks the snapshot each handle last read or wrote, and only
  // the tab that did not write receives the browser's storage event.
  const sameOrigin = () => {
    const shared = localStorage;
    return {
      getItem: (key: string) => shared.getItem(key),
      setItem: (key: string, value: string) => shared.setItem(key, value),
      removeItem: (key: string) => shared.removeItem(key),
      clear: () => shared.clear(),
      key: (index: number) => shared.key(index),
      get length() {
        return shared.length;
      },
    };
  };
  const tellHere = (
    oldValue: string | null,
    newValue = localStorage.getItem(storageKeys.snapshot),
  ) =>
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: storageKeys.snapshot,
        oldValue,
        newValue,
      }),
    );
  function openTabs(prepareHere?: (here: AppStore) => void) {
    const here = storeAt();
    here.patch({ recipes, loadState: "ready" });
    prepareHere?.(here);
    here.flush();
    const realStorage = localStorage;
    const otherStorage = sameOrigin();
    const inOther = <T>(run: () => T): T => {
      vi.stubGlobal("localStorage", otherStorage);
      try {
        return run();
      } finally {
        vi.stubGlobal("localStorage", realStorage);
      }
    };
    const openOther = () => {
      const other = inOther(() => createAppStore());
      stores.push(other);
      other.patch({ recipes, loadState: "ready" });
      return other;
    };
    // The other tab saves through its own handle, closes, and this tab is told.
    const saveInOther = (
      change: (other: AppStore) => void,
      other = openOther(),
    ) => {
      const oldValue = localStorage.getItem(storageKeys.snapshot);
      inOther(() => {
        change(other);
        expect(other.flush()).toBe(true);
        other.dispose();
      });
      tellHere(oldValue);
    };
    // Saves through the other tab's handle without telling this tab yet.
    const saveQuietly = (
      other: AppStore,
      change: (other: AppStore) => void,
    ) => {
      const oldValue = localStorage.getItem(storageKeys.snapshot);
      inOther(() => {
        change(other);
        expect(other.flush()).toBe(true);
      });
      return { oldValue, newValue: localStorage.getItem(storageKeys.snapshot) };
    };
    return { here, inOther, openOther, saveInOther, saveQuietly };
  }
  it.each([
    ["switching views", (other: AppStore) => other.navigate("plan")],
    ["changing the theme", (other: AppStore) => other.setUi({ theme: "dark" })],
    ["searching", (other: AppStore) => other.setUi({ recipeSearch: "soup" })],
  ])("%s in another tab never blocks saving here", (_name, change) => {
    const { here, saveInOther } = openTabs();
    saveInOther(change);
    expect(here.getSnapshot().persistenceError).toBe("");
    here.setFavorite(recipes[0], true);
    vi.advanceTimersByTime(200);
    expect(here.getSnapshot().persistenceError).toBe("");
    expect(saved().favoriteRecipeIds).toEqual({ "bean-soup": true });
  });
  it("follows another tab's saved data and preferences and keeps this tab's view state", () => {
    const { here, saveInOther } = openTabs((here) =>
      here.setUi({ recipeSearch: "rice" }),
    );
    saveInOther((other) => {
      other.setFavorite(recipes[1], true);
      other.setUi({
        recipeSearch: "soup",
        keepScreenAwake: true,
        grocerySearchSuffix: "Kroger",
      });
    });
    const state = here.getSnapshot();
    expect(state.runtime.favoriteRecipeIds).toEqual({ "rice-bowl": true });
    expect(state.ui.keepScreenAwake).toBe(true);
    expect(state.ui.grocerySearchSuffix).toBe("Kroger");
    expect(state.ui.recipeSearch).toBe("rice");
    here.setFavorite(recipes[0], true);
    vi.advanceTimersByTime(200);
    expect(saved().favoriteRecipeIds).toEqual({
      "rice-bowl": true,
      "bean-soup": true,
    });
    expect(saved().ui.grocerySearchSuffix).toBe("Kroger");
  });
  it("keeps a pending search and still follows another tab's save", () => {
    const { here, saveInOther } = openTabs();
    here.setUi({ recipeSearch: "beans" });
    saveInOther((other) => other.setFavorite(recipes[1], true));
    expect(here.getSnapshot().persistenceError).toBe("");
    vi.advanceTimersByTime(200);
    expect(saved().favoriteRecipeIds).toEqual({ "rice-bowl": true });
    expect(saved().ui.recipeSearch).toBe("beans");
  });
  it("never drops recipes that only the other tab's newer catalog knows", () => {
    const { here, saveInOther } = openTabs();
    here.patch({ recipes: [recipes[0]] });
    saveInOther((other) => {
      other.setFavorite(recipes[1], true);
      other.planAdd("tuesday", "rice-bowl");
    });
    here.navigate("plan");
    vi.advanceTimersByTime(200);
    expect(here.getSnapshot().persistenceError).toBe("");
    expect(saved().favoriteRecipeIds).toEqual({ "rice-bowl": true });
    expect(saved().mealPlan.days.tuesday).toEqual(["rice-bowl"]);
  });
  it("keeps grocery checks for recipes only the other tab's catalog knows", () => {
    const { here, saveInOther } = openTabs();
    here.patch({ recipes: [recipes[0]] });
    saveInOther((other) => {
      other.setSelected(recipes[1], true);
      other.mutate((draft) => {
        draft.runtime.groceryCheckedByKey.rice = true;
      });
    });
    here.navigate("plan");
    vi.advanceTimersByTime(200);
    expect(saved().groceryCheckedByKey).toEqual({ rice: true });
    // Changing this tab's list still keeps the other catalog's check.
    here.setSelected(recipes[0], true);
    vi.advanceTimersByTime(200);
    expect(saved().groceryCheckedByKey).toEqual({ rice: true });
    expect(saved().selectedRecipeIds).toEqual({
      "rice-bowl": true,
      "bean-soup": true,
    });
  });
  it("still warns instead of overwriting when this tab has unsaved changes", () => {
    const { here, saveInOther } = openTabs();
    here.setFavorite(recipes[0], true);
    saveInOther((other) => other.setFavorite(recipes[1], true));
    expect(here.getSnapshot().persistenceError).toMatch(/another tab/);
    expect(here.getSnapshot().runtime.favoriteRecipeIds).toEqual({
      "bean-soup": true,
    });
    vi.advanceTimersByTime(200);
    expect(saved().favoriteRecipeIds).toEqual({ "rice-bowl": true });
  });
  it("keeps this tab's copy after storage is cleared, even once a new snapshot appears", () => {
    const { here, inOther, openOther } = openTabs();
    here.setFavorite(recipes[0], true);
    vi.advanceTimersByTime(200);
    inOther(() => localStorage.clear());
    window.dispatchEvent(new StorageEvent("storage", { key: null }));
    expect(here.getSnapshot().persistenceError).toMatch(/another tab/);
    // A fresh tab writes a new, empty snapshot over the cleared storage.
    const fresh = openOther();
    inOther(() => fresh.dispose());
    tellHere(null);
    expect(here.getSnapshot().runtime.favoriteRecipeIds).toEqual({
      "bean-soup": true,
    });
    expect(here.getSnapshot().persistenceError).toMatch(/another tab/);
  });
  it("follows late events in order, each bringing only the save it describes", () => {
    const { here, openOther, saveQuietly } = openTabs();
    const other = openOther();
    const first = saveQuietly(other, (tab) =>
      tab.setFavorite(recipes[1], true),
    );
    const second = saveQuietly(other, (tab) =>
      tab.setFavorite(recipes[0], true),
    );
    tellHere(first.oldValue, first.newValue);
    expect(here.getSnapshot().runtime.favoriteRecipeIds).toEqual({
      "rice-bowl": true,
    });
    tellHere(second.oldValue, second.newValue);
    expect(here.getSnapshot().persistenceError).toBe("");
    expect(here.getSnapshot().runtime.favoriteRecipeIds).toEqual({
      "rice-bowl": true,
      "bean-soup": true,
    });
  });
  it("a late save event never brings in a snapshot written after storage was cleared", () => {
    const { here, inOther, openOther, saveQuietly } = openTabs();
    const other = openOther();
    const save = saveQuietly(other, (tab) => tab.setFavorite(recipes[1], true));
    inOther(() => localStorage.clear());
    const fresh = openOther();
    inOther(() => fresh.dispose());
    tellHere(save.oldValue, save.newValue);
    window.dispatchEvent(new StorageEvent("storage", { key: null }));
    tellHere(null);
    expect(here.getSnapshot().runtime.favoriteRecipeIds).toEqual({
      "rice-bowl": true,
    });
    expect(here.getSnapshot().persistenceError).toMatch(/another tab/);
  });
  it("ignores a new tab rewriting the current storage version", () => {
    const { here } = openTabs();
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: storageKeys.version,
        oldValue: null,
        newValue: String(currentStorageVersion),
      }),
    );
    expect(here.getSnapshot().persistenceError).toBe("");
  });
  it("resumes following after this tab's own save succeeds", () => {
    const { here, saveInOther } = openTabs();
    // An event this tab cannot match pauses following without changing storage.
    tellHere("unknown", localStorage.getItem(storageKeys.snapshot));
    expect(here.getSnapshot().persistenceError).toMatch(/another tab/);
    here.setFavorite(recipes[0], true);
    vi.advanceTimersByTime(200);
    expect(here.getSnapshot().persistenceError).toBe("");
    saveInOther((other) => other.setFavorite(recipes[1], true));
    expect(here.getSnapshot().persistenceError).toBe("");
    expect(here.getSnapshot().runtime.favoriteRecipeIds).toEqual({
      "bean-soup": true,
      "rice-bowl": true,
    });
  });
  it("does not follow a save that replaced a snapshot this tab never saw", () => {
    const { here, inOther, openOther, saveInOther } = openTabs();
    const other = openOther();
    // The first save's event never reaches this tab (for example, it was asleep).
    inOther(() => {
      other.setFavorite(recipes[1], true);
      expect(other.flush()).toBe(true);
    });
    saveInOther((tab) => tab.setUi({ keepScreenAwake: true }), other);
    expect(here.getSnapshot().persistenceError).toMatch(/another tab/);
    expect(here.getSnapshot().runtime.favoriteRecipeIds).toEqual({});
  });
});

describe("recipe request lifecycle", () => {
  it("restores valid saved collections and removes only collections missing from a successful load", async () => {
    const previous = storeAt();
    previous.setUi({
      filters: {
        collection: ["health-conscious", "soups-stews"],
        difficulty: ["easy"],
      },
      recipeSearch: "beans",
    });
    previous.dispose();
    const store = storeAt();
    const available = {
      ...soup,
      collections: ["health-conscious", "soups-stews"],
    };
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(response([available]))
        .mockResolvedValueOnce(
          response([{ ...soup, collections: ["soups-stews"] }]),
        )
        .mockResolvedValueOnce(
          response([{ ...soup, collections: ["main-dishes"] }]),
        ),
    );
    await store.loadRecipes();
    expect(store.getSnapshot().ui.filters).toEqual({
      collection: ["health-conscious", "soups-stews"],
      difficulty: ["easy"],
    });
    await store.loadRecipes();
    expect(store.getSnapshot().ui.filters).toEqual({
      collection: ["soups-stews"],
      difficulty: ["easy"],
    });
    await store.loadRecipes();
    expect(store.getSnapshot().ui.filters).toEqual({ difficulty: ["easy"] });
    expect(store.getSnapshot().ui.recipeSearch).toBe("beans");
    store.flush();
    expect(saved().ui.filters).toEqual({ difficulty: ["easy"] });
  });

  it("retains collection filters after a failed or obsolete catalog load", async () => {
    const body = deferred<unknown>();
    const store = storeAt();
    store.setUi({
      filters: { collection: ["health-conscious"], rating: ["great"] },
    });
    const filters = structuredClone(store.getSnapshot().ui.filters);
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockRejectedValueOnce(new Error("Offline"))
        .mockResolvedValueOnce({ ok: true, json: () => body.promise })
        .mockResolvedValueOnce(
          response([{ ...soup, collections: ["health-conscious"] }]),
        ),
    );
    await store.loadRecipes();
    expect(store.getSnapshot().ui.filters).toEqual(filters);
    const obsolete = store.loadRecipes();
    await Promise.resolve();
    await store.loadRecipes();
    body.resolve([soup]);
    await obsolete;
    expect(store.getSnapshot().ui.filters).toEqual(filters);
  });

  it.each(["network", "status", "json", "schema"])(
    "retains saved choices and the current catalog after a %s failure",
    async (kind) => {
      const store = storeAt();
      store.patch({ recipes, loadState: "ready" });
      store.setSelected(recipes[0], true);
      store.setFavorite(recipes[1], true);
      store.setMultiplier(recipes[0], 2);
      store.planAdd("tuesday", "bean-soup");
      store.setUi({ recipeSearch: "beans" });
      store.flush();
      const before = durable(store),
        persisted = localStorage.getItem(storageKeys.snapshot);
      const fetch = vi.fn();
      if (kind === "network")
        fetch.mockRejectedValue(new TypeError("Network unavailable"));
      if (kind === "status")
        fetch.mockResolvedValue({ ok: false, status: 503 });
      if (kind === "json")
        fetch.mockResolvedValue({
          ok: true,
          json: async () => {
            throw new SyntaxError("Malformed JSON");
          },
        });
      if (kind === "schema") fetch.mockResolvedValue(response([null]));
      vi.stubGlobal("fetch", fetch);
      await store.loadRecipes();
      expect(store.getSnapshot().loadState).toBe("error");
      expect(store.getSnapshot().recipes).toEqual(recipes);
      expect(durable(store)).toEqual(before);
      expect(localStorage.getItem(storageKeys.snapshot)).toBe(persisted);
    },
  );

  it("uses fresh requests and aborts the obsolete request without showing an error", async () => {
    const first = deferred<Response>();
    const fetch = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(response([soup, rice]));
    vi.stubGlobal("fetch", fetch);
    const store = storeAt();
    const oldLoad = store.loadRecipes();
    const oldSignal = fetch.mock.calls[0][1].signal as AbortSignal;
    vi.advanceTimersByTime(10);
    const latestLoad = store.loadRecipes();
    expect(oldSignal.aborted).toBe(true);
    first.reject(new DOMException("Aborted", "AbortError"));
    await Promise.all([oldLoad, latestLoad]);
    expect(fetch.mock.calls[0][0]).toMatch(/^\/data\/recipes\.json\?load=\d+$/);
    expect(fetch.mock.calls[1][0]).not.toBe(fetch.mock.calls[0][0]);
    expect(fetch.mock.calls[1][1].cache).toBe("no-store");
    expect(store.getSnapshot().loadState).toBe("ready");
    expect(store.getSnapshot().loadError).toBe("");
  });

  it("ignores obsolete JSON that finishes after a newer catalog and user edits", async () => {
    const body = deferred<unknown>();
    const readBody = vi.fn(() => body.promise);
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: readBody })
      .mockResolvedValueOnce(response([soup, rice]));
    vi.stubGlobal("fetch", fetch);
    const store = storeAt();
    const oldLoad = store.loadRecipes();
    await Promise.resolve();
    expect(readBody).toHaveBeenCalledOnce();
    await store.loadRecipes();
    store.setSelected(store.getSnapshot().recipes[1], true);
    store.planAdd("friday", "rice-bowl");
    const before = durable(store);
    body.resolve([soup]);
    await oldLoad;
    expect(store.getSnapshot().recipes.map((recipe) => recipe.id)).toEqual([
      "bean-soup",
      "rice-bowl",
    ]);
    expect(durable(store)).toEqual(before);
    expect(store.getSnapshot().loadState).toBe("ready");
  });

  it("ignores a stale parse failure after a newer successful catalog", async () => {
    const body = deferred<unknown>();
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: () => body.promise })
      .mockResolvedValueOnce(response([soup]));
    vi.stubGlobal("fetch", fetch);
    const store = storeAt();
    const oldLoad = store.loadRecipes();
    await Promise.resolve();
    await store.loadRecipes();
    body.reject(new SyntaxError("Old truncated response"));
    await oldLoad;
    expect(store.getSnapshot().loadState).toBe("ready");
    expect(store.getSnapshot().loadError).toBe("");
  });

  it("aborts pending work on dispose and ignores its late non-abort failure", async () => {
    const request = deferred<Response>();
    const fetch = vi.fn(
      (_input: RequestInfo | URL, _init?: RequestInit) => request.promise,
    );
    vi.stubGlobal("fetch", fetch);
    const store = storeAt();
    const loading = store.loadRecipes();
    store.dispose();
    expect((fetch.mock.calls[0][1] as RequestInit).signal?.aborted).toBe(true);
    const before = store.getSnapshot();
    request.reject(new TypeError("Late network failure"));
    await loading;
    expect(store.getSnapshot()).toBe(before);
  });
});

describe("cooking and browser history", () => {
  const back = (state: unknown) => {
    history.replaceState(state, "", location.href);
    window.dispatchEvent(new PopStateEvent("popstate"));
  };
  it("Back leaves cooking and keeps the recipe it was started from", () => {
    const store = storeAt();
    store.patch({ recipes, loadState: "ready" });
    store.openRecipe("bean-soup");
    const recipeEntry = history.state;
    store.cook(recipes[0]);
    expect(history.state.cooking).toBe("bean-soup");
    back(recipeEntry);
    expect(store.getSnapshot().cooking).toBeNull();
    expect(store.getSnapshot().recipeId).toBe("bean-soup");
  });
  it("closing cooking keeps the view beneath a recipe opened from groceries", () => {
    const store = storeAt();
    store.patch({ recipes, loadState: "ready" });
    store.navigate("grocery");
    store.openRecipe("bean-soup", true);
    const recipeEntry = history.state;
    store.cook(recipes[0]);
    const cookingEntry = history.state;
    back(recipeEntry);
    expect(store.getSnapshot().recipeId).toBe("bean-soup");
    expect(store.getSnapshot().view).toBe("grocery");
    back(cookingEntry);
    expect(store.getSnapshot().cooking?.recipeId).toBe("bean-soup");
    expect(store.getSnapshot().view).toBe("grocery");
    back({ ...recipeEntry, view: "nonsense" });
    expect(store.getSnapshot().view).toBe("recipes");
  });
  it("Back from cooking started in the planner stays on the planner", () => {
    const store = storeAt();
    store.patch({ recipes, loadState: "ready" });
    store.navigate("plan");
    const planEntry = history.state;
    store.cook(recipes[0]);
    back(planEntry);
    expect(store.getSnapshot().cooking).toBeNull();
    expect(store.getSnapshot().view).toBe("plan");
  });
  it("finishing cooking removes its history entry", () => {
    const store = storeAt();
    store.patch({ recipes, loadState: "ready" });
    store.cook(recipes[0]);
    const goBack = vi.spyOn(history, "back").mockImplementation(() => {});
    store.setCooking(null);
    expect(goBack).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().cooking).toBeNull();
  });
  it("Forward into a cooking entry reopens cooking", () => {
    const store = storeAt();
    store.patch({ recipes, loadState: "ready" });
    back({ recipeBook: true, cooking: "rice-bowl" });
    expect(store.getSnapshot().cooking).toEqual({
      recipeId: "rice-bowl",
      step: 0,
    });
  });
  it("a reload during cooking resumes cooking at its step", async () => {
    history.replaceState(
      { recipeBook: true, cooking: "bean-soup", step: 1 },
      "",
      "/bean-soup",
    );
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response([soup, rice])));
    const store = createAppStore();
    stores.push(store);
    expect(store.getSnapshot().cooking).toBeNull();
    await store.loadRecipes();
    // Cooking opens just after the recipe beneath it.
    vi.advanceTimersByTime(1);
    expect(store.getSnapshot().cooking).toEqual({
      recipeId: "bean-soup",
      step: 1,
    });
    expect(store.getSnapshot().recipeId).toBe("bean-soup");
  });
  it("a reload during cooking of a removed recipe drops the cooking marker", async () => {
    history.replaceState(
      { recipeBook: true, cooking: "gone", step: 2 },
      "",
      "/",
    );
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response([soup, rice])));
    const store = createAppStore();
    stores.push(store);
    await store.loadRecipes();
    expect(store.getSnapshot().cooking).toBeNull();
    expect(history.state.cooking).toBeUndefined();
  });
  it("moving between steps records the step for Forward and reloads", () => {
    const store = storeAt();
    store.patch({ recipes, loadState: "ready" });
    store.cook(recipes[0]);
    store.setCooking({ recipeId: "bean-soup", step: 1 });
    expect(history.state.step).toBe(1);
  });
});

describe("recipe deep links", () => {
  it.each([
    "/bean-soup",
    "/bean%2Dsoup/",
    "/#recipe=bean%2Dsoup",
    "/rice-bowl#recipe=bean-soup",
  ])("resolves safe loaded recipe link %s", async (url) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response([soup, rice])));
    const store = storeAt(url);
    await store.loadRecipes();
    expect(store.getSnapshot().recipeId).toBe("bean-soup");
    expect(store.getSnapshot().view).toBe("recipes");
  });

  it.each([
    "/#recipe=Bean-Soup",
    "/#recipe=..%2Fdata%2Frecipes.json",
    "/#recipe=%3Cscript%3Ealert(1)%3C%2Fscript%3E",
    "/#recipe=%E0%A4%A",
    "/%E0%A4%A",
    "/..%2Fdata%2Frecipes.json",
    "/%3Cscript%3E",
    `/#recipe=${"a".repeat(161)}`,
    "/#recipe=bean-soup&recipe=rice-bowl",
    "/#recipe=bean-soup&recipe=bean-soup",
  ])("ignores unsafe, malformed or ambiguous recipe link %s", (url) => {
    expect(storeAt(url).getSnapshot().recipeId).toBeNull();
  });

  it("clears unknown loaded recipe links and keeps the collection usable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response([soup])));
    const store = storeAt("/missing-recipe");
    await store.loadRecipes();
    expect(store.getSnapshot().recipeId).toBeNull();
    expect(store.getSnapshot().loadState).toBe("ready");
    expect(store.getSnapshot().recipes).toHaveLength(1);
    expect(store.getSnapshot().message).toMatch(/could not be found/);
    expect(location.pathname).toBe("/");
  });

  it("validates stale IDs encountered by browser history after recipes have loaded", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response([soup])));
    const store = storeAt();
    await store.loadRecipes();
    history.replaceState({}, "", "/missing-recipe");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(store.getSnapshot().recipeId).toBeNull();
    expect(store.getSnapshot().recipes).toHaveLength(1);
    expect(store.getSnapshot().message).toMatch(/could not be found/);
  });

  it("keeps known history routes and returns to the saved grocery view", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response([soup])));
    const store = storeAt();
    await store.loadRecipes();
    history.replaceState({}, "", "/bean-soup");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(store.getSnapshot().recipeId).toBe("bean-soup");
    expect(store.getSnapshot().message).toBe("");
    history.replaceState({}, "", "/?view=grocery");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(store.getSnapshot().recipeId).toBeNull();
    expect(store.getSnapshot().view).toBe("grocery");
    expect(location.search).toBe("?view=grocery");
  });
});
