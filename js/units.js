/* ================================
UNIT CONVERSIONS
  - volume base: tsp
  - weight base: oz
================================ */
export function convertToBaseUnits(quantityRange, unitKey) {
  if (!quantityRange || !unitKey) return null;

  const volumeFactorsToTsp = {
    tsp: 1,
    tbsp: 3,
    cup: 48,
  };

  const weightFactorsToOz = {
    oz: 1,
    lb: 16,
  };

  const metricWeightFactorsToG = {
    g: 1,
    kg: 1000,
  };

  const metricVolumeFactorsToMl = {
    ml: 1,
    l: 1000,
  };

  if (Object.prototype.hasOwnProperty.call(volumeFactorsToTsp, unitKey)) {
    const factor = volumeFactorsToTsp[unitKey];
    return {
      baseUnit: "tsp",
      min: quantityRange.min * factor,
      max: quantityRange.max * factor,
    };
  }

  if (Object.prototype.hasOwnProperty.call(weightFactorsToOz, unitKey)) {
    const factor = weightFactorsToOz[unitKey];
    return {
      baseUnit: "oz",
      min: quantityRange.min * factor,
      max: quantityRange.max * factor,
    };
  }

  if (Object.prototype.hasOwnProperty.call(metricWeightFactorsToG, unitKey)) {
    const factor = metricWeightFactorsToG[unitKey];
    return {
      baseUnit: "g",
      min: quantityRange.min * factor,
      max: quantityRange.max * factor,
    };
  }

  if (Object.prototype.hasOwnProperty.call(metricVolumeFactorsToMl, unitKey)) {
    const factor = metricVolumeFactorsToMl[unitKey];
    return {
      baseUnit: "ml",
      min: quantityRange.min * factor,
      max: quantityRange.max * factor,
    };
  }

  return {
    baseUnit: unitKey,
    min: quantityRange.min,
    max: quantityRange.max,
  };
}

export function addRange(existingRange, addRangeValue) {
  return {
    min: (existingRange ? existingRange.min : 0) + addRangeValue.min,
    max: (existingRange ? existingRange.max : 0) + addRangeValue.max,
  };
}

/* ================================
DISPLAY FORMATTING
================================ */
// Kitchen amounts are a whole number plus a common fraction; any other value is rounded
// to the nearest eighth or third (a sixteenth below 3/32) rather than shown as a decimal.
// Metric amounts keep decimals, which is how metric is usually written.
function roundToKitchenFraction(value) {
  if (value > 0 && value < 3 / 32) return 1 / 16;
  const eighths = Math.round(value * 8) / 8;
  const thirds = Math.round(value * 3) / 3;
  return Math.abs(thirds - value) < Math.abs(eighths - value) ? thirds : eighths;
}

export function formatRange(rangeValue, { metric = false } = {}) {
  const min = rangeValue.min;
  const max = rangeValue.max;

  function roundForDisplay(value) {
    return Math.round(value * 100) / 100;
  }

  function formatQuantity(value) {
    const rounded = roundForDisplay(value);
    const whole = Math.trunc(rounded);
    const fraction = rounded - whole;
    const commonFractions = [
      [1 / 8, "1/8"],
      [1 / 6, "1/6"],
      [1 / 4, "1/4"],
      [1 / 3, "1/3"],
      [3 / 8, "3/8"],
      [1 / 2, "1/2"],
      [5 / 8, "5/8"],
      [2 / 3, "2/3"],
      [3 / 4, "3/4"],
      [7 / 8, "7/8"],
      [5 / 6, "5/6"],
    ];
    const fractionMatch = commonFractions.find(([valuePart]) => Math.abs(fraction - valuePart) < 0.01);

    if (Math.abs(rounded - Math.round(rounded)) < 0.01) return String(Math.round(rounded));
    if (!fractionMatch) {
      if (metric) return String(rounded);
      const kitchen = roundToKitchenFraction(value);
      return kitchen === 1 / 16 ? "1/16" : formatQuantity(kitchen);
    }
    if (whole === 0) return fractionMatch[1];
    return `${whole} ${fractionMatch[1]}`;
  }

  // Two ends that read the same are one amount ("1 1/2", never "1 1/2-1 1/2").
  const minText = formatQuantity(min);
  const maxText = formatQuantity(max);
  return minText === maxText ? minText : `${minText}-${maxText}`;
}

export function formatScaledRange(rangeValue, divisor) {
  return formatRange({
    min: rangeValue.min / divisor,
    max: rangeValue.max / divisor,
  });
}

export function formatTotalsForKey(totals, options = {}) {
  const parts = [];

  const unitLabels = {
    bag: ["bag", "bags"],
    block: ["block", "blocks"],
    bottle: ["bottle", "bottles"],
    bunch: ["bunch", "bunches"],
    can: ["can", "cans"],
    clove: ["clove", "cloves"],
    cup: ["cup", "cups"],
    egg: ["egg", "eggs"],
    "egg white": ["egg white", "egg whites"],
    g: ["g", "g"],
    item: ["item", "items"],
    jar: ["jar", "jars"],
    kg: ["kg", "kg"],
    leaf: ["leaf", "leaves"],
    lb: ["lb", "lb"],
    ml: ["ml", "ml"],
    oz: ["oz", "oz"],
    package: ["package", "packages"],
    sheet: ["sheet", "sheets"],
    slice: ["slice", "slices"],
    sprig: ["sprig", "sprigs"],
    stalk: ["stalk", "stalks"],
    stick: ["stick", "sticks"],
    tbsp: ["tbsp", "tbsp"],
    tsp: ["tsp", "tsp"],
    yolk: ["yolk", "yolks"],
  };

  const countLabelsByKey = {
    "9-inch unbaked pie crust": ["pie crust", "pie crusts"],
    avocado: ["avocado", "avocados"],
    "beef short rib": ["short rib", "short ribs"],
    banana: ["banana", "bananas"],
    "bone-in beef short rib": ["short rib", "short ribs"],
    "boneless skinless chicken breast": ["chicken breast", "chicken breasts"],
    carrot: ["carrot", "carrots"],
    "chicken breast": ["chicken breast", "chicken breasts"],
    "dried chile de arbol": ["dried chile de arbol", "dried chiles de arbol"],
    "dried guajillo chile": ["dried guajillo chile", "dried guajillo chiles"],
    "english cucumber": ["English cucumber", "English cucumbers"],
    croissants: ["croissant", "croissants"],
    "ciabatta roll or sturdy hoagie roll": ["roll", "rolls"],
    "green bell pepper": ["green bell pepper", "green bell peppers"],
    "green onion": ["green onion", "green onions"],
    "italian sub roll or sturdy hoagie roll": ["roll", "rolls"],
    jalapeno: ["jalapeno", "jalapenos"],
    "10-inch flour tortilla": ["tortilla", "tortillas"],
    "large 12-inch burrito-size flour tortilla": ["tortilla", "tortillas"],
    "large burrito-size flour tortilla": ["tortilla", "tortillas"],
    "large orange": ["large orange", "large oranges"],
    lemon: ["lemon", "lemons"],
    lime: ["lime", "limes"],
    "maraschino cherries": ["cherry", "cherries"],
    onion: ["onion", "onions"],
    orange: ["orange", "oranges"],
    peach: ["peach", "peaches"],
    "poblano pepper": ["poblano pepper", "poblano peppers"],
    potato: ["potato", "potatoes"],
    "potato bun": ["bun", "buns"],
    "potato bun or brioche bun": ["bun", "buns"],
    "red bell pepper": ["red bell pepper", "red bell peppers"],
    "red onion": ["red onion", "red onions"],
    "roma tomato": ["Roma tomato", "Roma tomatoes"],
    "serrano pepper": ["serrano pepper", "serrano peppers"],
    "sourdough tortillas": ["tortilla", "tortillas"],
    "sweet potato": ["sweet potato", "sweet potatoes"],
    tomatillo: ["tomatillo", "tomatillos"],
    tomatoes: ["tomato", "tomatoes"],
    "white onion": ["white onion", "white onions"],
    "whole nutmeg": ["whole nutmeg", "whole nutmegs"],
    "yellow onion": ["yellow onion", "yellow onions"],
    "yukon gold potato": ["Yukon gold potato", "Yukon gold potatoes"],
  };

  function labelsForUnit(unit) {
    if (unit !== "item") return unitLabels[unit];
    const key = String(options.canonicalKey || options.displayName || "").toLowerCase();
    return countLabelsByKey[key] || unitLabels.item;
  }

  // Singular or plural follows the amount as displayed: "1 cup", "7/8 cup", "1-2 cups".
  function labelUnit(unit, amountText) {
    const labels = labelsForUnit(unit);
    if (!labels) return unit;
    if (amountText.includes("-")) return labels[1];
    const shown = amountText.split(" ").reduce((sum, part) => {
      const [numerator, denominator] = part.split("/");
      return sum + (denominator ? Number(numerator) / Number(denominator) : Number(numerator));
    }, 0);
    return shown > 0 && shown <= 1 ? labels[0] : labels[1];
  }

  function formatUnitAmount(unit, rangeValue) {
    const text = formatRange(rangeValue);
    return `${text} ${labelUnit(unit, text)}`;
  }

  function formatMetric(unit, rangeValue) {
    const text = formatRange(rangeValue, { metric: true });
    return `${text} ${labelUnit(unit, text)}`;
  }

  // Kitchen measures are counted in whole eighths of a teaspoon (a sixteenth below an
  // eighth) and whole eighths of an ounce, so float leftovers from authored decimals
  // such as 0.333333 cup never turn 1 cup into "3/4 cup + 3 tbsp + 3 tsp".
  const tspEighths = (tsp) => (tsp > 0 && tsp < 3 / 32 ? 0.5 : Math.round(tsp * 8));
  const CUP = 384;
  const QUARTER_CUP = 96;
  const THIRD_CUP = 128;
  const TBSP = 24;
  const TSP = 8;
  // Cups in eighths, thirds or sixths; tablespoons in halves.
  const cupFits = (eighths) => eighths >= QUARTER_CUP && (eighths % 48 === 0 || eighths % 64 === 0);
  // Up to 8 tablespoons (half a cup); past that, cups plus the rest read better.
  const tbspFits = (eighths) => eighths >= TBSP && eighths <= 8 * TBSP && eighths % 12 === 0;

  function composeVolume(eighths) {
    const compose = (cupStep) => {
      const parts = [];
      let rest = eighths;
      const cups = Math.floor(rest / cupStep) * cupStep;
      if (cups) parts.push(["cup", cups / CUP]);
      rest -= cups;
      const tablespoons = Math.floor(rest / TBSP);
      if (tablespoons) parts.push(["tbsp", tablespoons]);
      rest -= tablespoons * TBSP;
      if (rest) parts.push(["tsp", rest / TSP]);
      return parts;
    };
    // Quarter or third cups, whichever needs fewer parts (1/3 cup + 2 tbsp, not
    // 1/4 cup + 3 tbsp + 1 tsp).
    const quarters = compose(QUARTER_CUP);
    const thirds = compose(THIRD_CUP);
    return (thirds.length < quarters.length ? thirds : quarters)
      .map(([unit, value]) => formatUnitAmount(unit, { min: value, max: value }))
      .join(" + ");
  }

  function formatVolume(rangeValue) {
    const min = tspEighths(rangeValue.min);
    const max = tspEighths(rangeValue.max);
    const range = (size) => ({ min: min / size, max: max / size });
    if (min === max) {
      if (cupFits(min)) return formatUnitAmount("cup", range(CUP));
      if (tbspFits(min)) return formatUnitAmount("tbsp", range(TBSP));
      // Small amounts read best in teaspoons ("3 1/4 tsp"); larger ones split
      // into tablespoons and teaspoons ("3 tbsp + 2 1/4 tsp").
      if (min < 2 * TBSP) return formatUnitAmount("tsp", range(TSP));
      return composeVolume(min);
    }
    // A range keeps one unit for both ends.
    if (cupFits(min) && cupFits(max)) return formatUnitAmount("cup", range(CUP));
    if (tbspFits(min) && tbspFits(max)) return formatUnitAmount("tbsp", range(TBSP));
    if (max < TBSP) return formatUnitAmount("tsp", range(TSP));
    if (min >= QUARTER_CUP) return formatUnitAmount("cup", range(CUP));
    return formatUnitAmount("tbsp", { min: Math.round(min / 12) / 2, max: Math.round(max / 12) / 2 });
  }

  function formatWeight(rangeValue) {
    const LB = 128;
    const eighths = (oz) => Math.max(1, Math.round(oz * 8));
    const min = eighths(rangeValue.min);
    const max = eighths(rangeValue.max);
    const lbFits = (value) => value >= LB && value % 32 === 0;
    const range = (size) => ({ min: min / size, max: max / size });
    if (min === max) {
      if (lbFits(min)) return formatUnitAmount("lb", range(LB));
      if (min < LB) return formatUnitAmount("oz", range(8));
      const pounds = Math.floor(min / LB);
      const ounces = (min % LB) / 8;
      return `${formatUnitAmount("lb", { min: pounds, max: pounds })} ${formatUnitAmount("oz", { min: ounces, max: ounces })}`;
    }
    if (lbFits(min) && lbFits(max)) return formatUnitAmount("lb", range(LB));
    if (max < LB) return formatUnitAmount("oz", range(8));
    return formatUnitAmount("lb", { min: Math.round(min / 32) / 4, max: Math.round(max / 32) / 4 });
  }

  function formatUnitRange(unit, rangeValue) {
    if (unit === "tsp") return formatVolume(rangeValue);
    if (unit === "oz") return formatWeight(rangeValue);

    if (unit === "g") {
      if (rangeValue.min >= 1000) return formatMetric("kg", { min: rangeValue.min / 1000, max: rangeValue.max / 1000 });
      return formatMetric("g", rangeValue);
    }

    if (unit === "ml") {
      if (rangeValue.min >= 1000) return `${formatRange({ min: rangeValue.min / 1000, max: rangeValue.max / 1000 }, { metric: true })} L`;
      return formatMetric("ml", rangeValue);
    }

    if (labelsForUnit(unit)) return formatUnitAmount(unit, rangeValue);
    return `${formatRange(rangeValue)} ${unit}`;
  }

  const unitSortOrder = [
    "tsp",
    "oz",
    "g",
    "ml",
    "cup",
    "tbsp",
    "lb",
    "kg",
    "l",
    "item",
  ];

  function sortUnits(a, b) {
    const aIndex = unitSortOrder.indexOf(a);
    const bIndex = unitSortOrder.indexOf(b);

    if (aIndex !== -1 || bIndex !== -1) {
      return (aIndex === -1 ? unitSortOrder.length : aIndex) - (bIndex === -1 ? unitSortOrder.length : bIndex);
    }
    return a.localeCompare(b);
  }

  Object.keys(totals)
    .sort(sortUnits)
    .forEach((baseUnit) => {
      const rangeValue = totals[baseUnit];
      parts.push(formatUnitRange(baseUnit, rangeValue));
    });

  return parts.join(" + ");
}
