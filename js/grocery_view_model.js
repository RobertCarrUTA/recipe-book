import {
  DEFAULT_RECIPE_MULTIPLIER,
  formatRecipeMultiplier,
  normalizeRecipeMultiplier,
} from "./recipe_multiplier.js";
import { formatTotalsForKey } from "./units.js";

const GROCERY_SEARCH_URL = "https://www.google.com/search";

export function formatCount(count, singular, plural) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function normalizeGrocerySearchPart(value) {
  return String(value || "").trim().replace(/\s+/g, " ");
}

export function getGrocerySearchQuery(searchText, searchSuffix = "") {
  const item = normalizeGrocerySearchPart(searchText);
  if (!item) return "";

  const suffix = normalizeGrocerySearchPart(searchSuffix);
  return [item, suffix].filter(Boolean).join(" ");
}

export function createGrocerySearchUrl(searchText, searchSuffix = "") {
  const query = getGrocerySearchQuery(searchText, searchSuffix);
  if (!query) return "";

  const url = new URL(GROCERY_SEARCH_URL);
  url.searchParams.set("q", query);
  return url.href;
}

export function formatCheckedGroceryGroupMessage(group) {
  const groupName = String(group || "").trim();
  return groupName ? `Everything in ${groupName} is checked.` : "Everything in this section is checked.";
}

export function getSortedGrocerySourceNames(sources) {
  return getSortedGrocerySources(sources).map((source) => source.title);
}

export function formatGrocerySourceSummary(sources, selectedRecipeCount) {
  if (!Array.isArray(sources) || sources.length === 0) return "";

  const sortedSources = getSortedGrocerySources(sources);
  const sourceNames = sortedSources.map((source) => source.title);
  const scaledSource = sortedSources.find((source) => isScaledSource(source));
  if (!sourceNames.length) return "";
  if (selectedRecipeCount <= 1 && !scaledSource) return "";
  if (sourceNames.length === 1) {
    const multiplierText = scaledSource ? ` ${formatRecipeMultiplier(scaledSource.multiplier)}` : "";
    if (selectedRecipeCount <= 1) return `From ${sourceNames[0]}${multiplierText}`;
    return selectedRecipeCount > 8 ? `From 1 recipe${multiplierText}` : `From ${sourceNames[0]}${multiplierText}`;
  }

  return `From ${formatCount(sourceNames.length, "recipe", "recipes")}`;
}

function isScaledSource(source) {
  const multiplier = normalizeRecipeMultiplier(source?.multiplier);
  return Math.abs(multiplier - DEFAULT_RECIPE_MULTIPLIER) > 1e-9;
}

function sourceHasNote(source, note) {
  const target = String(note || "").toLowerCase();
  return (source?.notes || []).some((sourceNote) => String(sourceNote).toLowerCase() === target);
}

function shouldShowOptionalNote(sources) {
  if (!Array.isArray(sources) || sources.length === 0) return true;
  return sources.every((source) => !source?.required && sourceHasNote(source, "optional"));
}

export function getDisplayNotes(notes, sources = [], displayName = "") {
  const hiddenNotes = new Set([
    "amount not specified",
    "as needed",
    "divided",
    "for filling",
    "for frosting",
    "for syrup",
    "for topping",
    "manual item",
    "plus more",
    "to taste",
  ]);

  // On a line merged from several recipes, a recipe's own total ("4.5 g total") no
  // longer matches the combined amount; it stays on that recipe's detail. Other notes,
  // such as can sizes, still help the shopper and stay on the line.
  const merged = Array.isArray(sources) && sources.length > 1;
  const shown = (notes || []).filter((note) => {
    const lower = String(note).toLowerCase();
    if (lower === "optional") return shouldShowOptionalNote(sources);
    if (merged && /\btotal\b/.test(lower) && !sources.every((source) => sourceHasNote(source, note))) return false;
    return !hiddenNotes.has(lower) && !/^juice of\b/.test(lower);
  });
  // Name other products merged into this line, so none hides under the line's name.
  const lineName = String(displayName || "").toLowerCase();
  const others = [];
  (sources || []).forEach((source) => {
    Object.keys(source?.displayCounts || {}).forEach((display) => {
      if (lineName && display.toLowerCase() !== lineName && !others.includes(display)) others.push(display);
    });
  });
  if (others.length) shown.push(`includes ${others.join(", ")}`);
  return shown;
}

export function getSourceDetailNotes(notes) {
  const hiddenNotes = new Set([
    "as needed",
    "divided",
    "for filling",
    "for frosting",
    "for syrup",
    "for topping",
    "manual item",
    "plus more",
    "to taste",
  ]);

  return (notes || []).filter((note) => !hiddenNotes.has(String(note).toLowerCase()));
}

export function getSortedGrocerySources(sources) {
  return (sources || [])
    .filter((source) => source && source.title)
    .sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }));
}

export function getGrocerySourceDetail(source, options = {}) {
  const title = source && source.title ? source.title : "";
  if (!title) return { metaText: "", title: "" };

  let notes = getSourceDetailNotes(source.notes);
  // A recipe that needs some of this and may add more: name the optional part.
  if (source.required && notes.some((note) => String(note).toLowerCase() === "optional")) {
    notes = notes.filter((note) => !["optional", "amount not specified"].includes(String(note).toLowerCase()));
    if (source.optionalTotals) notes.push(`${formatTotalsForKey(source.optionalTotals, options)} optional`);
    if (source.optionalUnquantified) notes.push("plus an optional amount");
  }
  const totalsText = source.totals ? formatTotalsForKey(source.totals, options) : "";
  const multiplierText = isScaledSource(source) ? formatRecipeMultiplier(source.multiplier) : "";
  const notesText = [...notes, multiplierText].filter(Boolean).join(", ");
  // Name the product this recipe actually uses when it differs from the line's name.
  const lineName = String(options.displayName || "").toLowerCase();
  const productText = Object.keys(source.displayCounts || {})
    .filter((display) => display.toLowerCase() !== lineName)
    .join(", ");
  let metaText = "";

  if (totalsText && notesText) metaText = `${totalsText} (${notesText})`;
  else metaText = totalsText || notesText;
  if (productText) metaText = metaText ? `${productText}: ${metaText}` : productText;

  return { metaText, title };
}

export function formatGrocerySourceDetail(source, options = {}) {
  const detail = getGrocerySourceDetail(source, options);
  if (!detail.title) return "";
  return detail.metaText ? `${detail.title} - ${detail.metaText}` : detail.title;
}
