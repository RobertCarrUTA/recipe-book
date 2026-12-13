export const recipeSortModes = Object.freeze({
  default: "default",
  easiest: "easiest",
  fastest: "fastest",
  favoritesFirst: "favorites-first",
  highestRated: "highest-rated",
  selectedFirst: "selected-first",
});

const validRecipeSortModes = new Set(Object.values(recipeSortModes));

export function normalizeRecipeSort(value) {
  return validRecipeSortModes.has(value) ? value : recipeSortModes.default;
}

const unicodeFractions = { "½": "1/2", "⅓": "1/3", "⅔": "2/3", "¼": "1/4", "¾": "3/4" };
const durationUnit = "days?|d|hours?|hrs?|hr|h|minutes?|mins?|min|m";
const durationTermPattern = new RegExp(
  String.raw`(\d+(?:\.\d+)?(?:\s+\d+\/\d+)?|\d+\/\d+)\s*(${durationUnit})\b`,
  "g"
);

function amountValue(text) {
  return text
    .trim()
    .split(/\s+/)
    .reduce((sum, part) => {
      const [numerator, denominator] = part.split("/");
      return sum + (denominator ? Number(numerator) / Number(denominator) : Number(numerator));
    }, 0);
}

function unitMinutes(unit) {
  if (unit.startsWith("d")) return 24 * 60;
  if (unit.startsWith("h")) return 60;
  return 1;
}

// Reads times as a cook writes them. "1 hour 45 minutes" is one duration; joined
// durations add up ("50 minutes plus 20 minutes"); a range ("1 hour 45 minutes to
// 2 hours 15 minutes", "60 to 90 minutes", "2-3 hours") counts once, from its
// shortest end, the soonest the dish can be ready. "3 1/2 hours" is 210 minutes.
function parseDurationPhrases(text) {
  let normalized = text;
  Object.entries(unicodeFractions).forEach(([symbol, fraction]) => {
    normalized = normalized.replaceAll(symbol, ` ${fraction}`);
  });
  // "1-1/2 hours" is one and a half hours, not a range.
  normalized = normalized.replace(/(\d)-(\d+\/\d+)/g, "$1 $2");
  // "60 to 90 minutes" or "3 to 3 1/2 hours" -> "60 minutes to 90 minutes"
  const amount = String.raw`\d+(?:\.\d+)?(?:\s+\d+\/\d+)?|\d+\/\d+`;
  normalized = normalized.replace(
    new RegExp(String.raw`(${amount})\s*(?:-|–|—|\bto\b)\s*(${amount})\s*(${durationUnit})\b`, "g"),
    "$1 $3 to $2 $3"
  );

  const terms = [...normalized.matchAll(durationTermPattern)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    minutes: amountValue(match[1]) * unitMinutes(match[2]),
    scale: unitMinutes(match[2]),
  }));
  if (!terms.length) return null;

  // Group "1 hour 45 minutes" into one phrase: larger units followed by smaller ones.
  const phrases = [];
  terms.forEach((term) => {
    const previous = phrases[phrases.length - 1];
    const between = previous ? normalized.slice(previous.end, term.start) : "";
    if (previous && /^\s*(?:,|and)?\s*$/.test(between) && term.scale < previous.scale) {
      previous.minutes += term.minutes;
      previous.end = term.end;
      previous.scale = term.scale;
    } else {
      phrases.push({ ...term, connector: between });
    }
  });

  const items = [];
  phrases.forEach((phrase, index) => {
    // Only "to", "or" or a lone dash between two times makes a range; a hyphen
    // inside a word ("steam-dry", "warm-up") does not.
    const isRange = index > 0 && /(?:^|[\s,])(?:to|or)\s*$|^\s*[-–—]\s*$/.test(phrase.connector);
    if (isRange) items[items.length - 1] = Math.min(items[items.length - 1], phrase.minutes);
    else items.push(phrase.minutes);
  });
  const total = items.reduce((sum, minutes) => sum + minutes, 0);
  return Number.isFinite(total) && total > 0 ? total : null;
}

export function parseRecipeDurationMinutes(value) {
  const text = String(value || "").trim().toLowerCase();
  if (!text) return null;

  const isoMatch = text.match(/^pt(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m)?$/i);
  if (isoMatch) {
    const hours = Number(isoMatch[1] || 0);
    const minutes = Number(isoMatch[2] || 0);
    const total = hours * 60 + minutes;
    return total > 0 ? total : null;
  }

  const fromPhrases = parseDurationPhrases(text);
  if (fromPhrases !== null) return fromPhrases;

  const hourMinuteMatch = text.match(/^(\d+)\s*:\s*(\d{1,2})$/);
  if (hourMinuteMatch) {
    const hours = Number(hourMinuteMatch[1]);
    const minutes = Number(hourMinuteMatch[2]);
    const total = hours * 60 + minutes;
    if (Number.isFinite(hours) && Number.isFinite(minutes) && minutes < 60 && total > 0) return total;
  }

  return null;
}

export function getRecipeDurationMinutes(recipe) {
  if (!recipe) return null;

  const totalTime = parseRecipeDurationMinutes(recipe.totalTime);
  if (totalTime !== null) return totalTime;

  const parts = [recipe.prepTime, recipe.cookTime, recipe.additionalTime]
    .map(parseRecipeDurationMinutes)
    .filter((minutes) => minutes !== null);

  if (!parts.length) return null;
  return parts.reduce((sum, minutes) => sum + minutes, 0);
}

function parseNumber(value) {
  const normalized = String(value ?? "").replace(/,/g, "").trim();
  if (!normalized) return null;

  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
}

export function getRecipeRatingScore(recipe) {
  const numericRating = parseNumber(recipe?.rating?.value);
  if (numericRating !== null) return numericRating;

  const ratingRanks = {
    great: 5,
    good: 4,
    okay: 3,
  };
  const tagRating = String(recipe?.tags?.rating || "").toLowerCase();
  return ratingRanks[tagRating] || null;
}

export function getRecipeReviewCount(recipe) {
  return parseNumber(recipe?.rating?.count) || 0;
}

function getRecipeDifficultyScore(recipe) {
  const difficultyRanks = {
    easy: 1,
    medium: 2,
    hard: 3,
  };
  const difficulty = String(recipe?.tags?.difficulty || "").toLowerCase();
  return difficultyRanks[difficulty] || null;
}

function compareNullableAscending(left, right) {
  const leftMissing = left === null || left === undefined || Number.isNaN(left);
  const rightMissing = right === null || right === undefined || Number.isNaN(right);
  if (leftMissing && rightMissing) return 0;
  if (leftMissing) return 1;
  if (rightMissing) return -1;
  return left - right;
}

function compareNullableDescending(left, right) {
  const leftMissing = left === null || left === undefined || Number.isNaN(left);
  const rightMissing = right === null || right === undefined || Number.isNaN(right);
  if (leftMissing && rightMissing) return 0;
  if (leftMissing) return 1;
  if (rightMissing) return -1;
  return right - left;
}

function compareBooleanDescending(left, right) {
  return Number(Boolean(right)) - Number(Boolean(left));
}

function compareIndex(leftIndex, rightIndex) {
  return leftIndex - rightIndex;
}

function createIndexCache(computeValue) {
  const cache = new Map();

  return (index) => {
    if (!cache.has(index)) cache.set(index, computeValue(index));
    return cache.get(index);
  };
}

export function sortRecipeIndexes(recipeIndexes, recipes, options = {}) {
  const indexes = Array.isArray(recipeIndexes) ? recipeIndexes.slice() : [];
  const items = Array.isArray(recipes) ? recipes : [];
  const sortMode = normalizeRecipeSort(options.sortMode);
  const isFavorite = typeof options.isFavorite === "function" ? options.isFavorite : () => false;
  const isSelected = typeof options.isSelected === "function" ? options.isSelected : () => false;

  if (sortMode === recipeSortModes.default) return indexes;

  const recipeAt = (index) => items[index];
  const difficultyScoreAt = createIndexCache((index) => getRecipeDifficultyScore(recipeAt(index)));
  const durationMinutesAt = createIndexCache((index) => getRecipeDurationMinutes(recipeAt(index)));
  const favoriteAt = createIndexCache((index) => isFavorite(recipeAt(index), index));
  const ratingScoreAt = createIndexCache((index) => getRecipeRatingScore(recipeAt(index)));
  const reviewCountAt = createIndexCache((index) => getRecipeReviewCount(recipeAt(index)));
  const selectedAt = createIndexCache((index) => isSelected(recipeAt(index), index));

  return indexes.sort((leftIndex, rightIndex) => {
    if (sortMode === recipeSortModes.favoritesFirst) {
      return (
        compareBooleanDescending(favoriteAt(leftIndex), favoriteAt(rightIndex)) ||
        compareBooleanDescending(selectedAt(leftIndex), selectedAt(rightIndex)) ||
        compareIndex(leftIndex, rightIndex)
      );
    }

    if (sortMode === recipeSortModes.selectedFirst) {
      return (
        compareBooleanDescending(selectedAt(leftIndex), selectedAt(rightIndex)) ||
        compareBooleanDescending(favoriteAt(leftIndex), favoriteAt(rightIndex)) ||
        compareIndex(leftIndex, rightIndex)
      );
    }

    if (sortMode === recipeSortModes.fastest) {
      return (
        compareNullableAscending(durationMinutesAt(leftIndex), durationMinutesAt(rightIndex)) ||
        compareNullableDescending(ratingScoreAt(leftIndex), ratingScoreAt(rightIndex)) ||
        compareIndex(leftIndex, rightIndex)
      );
    }

    if (sortMode === recipeSortModes.highestRated) {
      return (
        compareNullableDescending(ratingScoreAt(leftIndex), ratingScoreAt(rightIndex)) ||
        reviewCountAt(rightIndex) - reviewCountAt(leftIndex) ||
        compareNullableAscending(durationMinutesAt(leftIndex), durationMinutesAt(rightIndex)) ||
        compareIndex(leftIndex, rightIndex)
      );
    }

    if (sortMode === recipeSortModes.easiest) {
      return (
        compareNullableAscending(difficultyScoreAt(leftIndex), difficultyScoreAt(rightIndex)) ||
        compareNullableAscending(durationMinutesAt(leftIndex), durationMinutesAt(rightIndex)) ||
        compareNullableDescending(ratingScoreAt(leftIndex), ratingScoreAt(rightIndex)) ||
        compareIndex(leftIndex, rightIndex)
      );
    }

    return compareIndex(leftIndex, rightIndex);
  });
}
