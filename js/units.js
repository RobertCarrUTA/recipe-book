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

  const minRounded = roundForDisplay(min);
  const maxRounded = roundForDisplay(max);

  if (Math.abs(minRounded - maxRounded) < 1e-9) {
    return formatQuantity(minRounded);
  }
  return `${formatQuantity(minRounded)}-${formatQuantity(maxRounded)}`;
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

  function labelUnit(unit, rangeValue) {
    const labels = labelsForUnit(unit);
    if (!labels) return unit;

    if (
      Math.abs(rangeValue.min - rangeValue.max) < 1e-9 &&
      rangeValue.min > 0 &&
      rangeValue.min <= 1
    ) {
      return labels[0];
    }
    return labels[1];
  }

  function formatUnitAmount(unit, rangeValue) {
    return `${formatRange(rangeValue)} ${labelUnit(unit, rangeValue)}`;
  }

  function formatMetric(unit, rangeValue) {
    return `${formatRange(rangeValue, { metric: true })} ${labelUnit(unit, rangeValue)}`;
  }

  // Amounts measured as in a kitchen: the largest unit whose amount is a whole number
  // or common fraction (5 tbsp, not 0.31 cup), otherwise cups or pounds plus the rest.
  const isWholeOrFraction = (value, fractions) => {
    const part = Math.round((value - Math.floor(value + 1e-9)) * 48) / 48;
    return part < 1e-9 || fractions.some((fraction) => Math.abs(part - fraction) < 1e-9);
  };
  const cupFractions = [1 / 8, 1 / 6, 1 / 4, 1 / 3, 3 / 8, 1 / 2, 5 / 8, 2 / 3, 3 / 4, 5 / 6, 7 / 8];
  const tbspFractions = [1 / 2];
  const tspFractions = [1 / 8, 1 / 4, 3 / 8, 1 / 2, 5 / 8, 3 / 4, 7 / 8];
  const scaled = (rangeValue, size) => ({ min: rangeValue.min / size, max: rangeValue.max / size });
  const fits = (rangeValue, size, fractions) =>
    isWholeOrFraction(rangeValue.min / size, fractions) && isWholeOrFraction(rangeValue.max / size, fractions);

  function formatVolume(rangeValue) {
    const { min, max } = rangeValue;
    if (min >= 12 && fits(rangeValue, 48, cupFractions)) return formatUnitAmount("cup", scaled(rangeValue, 48));
    if (min >= 3 && max < 48 && fits(rangeValue, 3, tbspFractions)) return formatUnitAmount("tbsp", scaled(rangeValue, 3));
    if (max < 12 && fits(rangeValue, 1, tspFractions)) return formatUnitAmount("tsp", rangeValue);
    if (min !== max) {
      // A range keeps one unit, rounded to the nearest kitchen fraction.
      if (min >= 12) return formatUnitAmount("cup", scaled(rangeValue, 48));
      if (max >= 3) return formatUnitAmount("tbsp", scaled(rangeValue, 3));
      return formatUnitAmount("tsp", rangeValue);
    }
    const parts = [];
    let rest = min;
    if (rest >= 12) {
      const quarterCups = Math.floor(rest / 12 + 1e-9);
      parts.push(formatUnitAmount("cup", { min: quarterCups / 4, max: quarterCups / 4 }));
      rest -= quarterCups * 12;
    }
    if (rest >= 3 - 1e-9) {
      const tablespoons = Math.floor(rest / 3 + 1e-9);
      parts.push(formatUnitAmount("tbsp", { min: tablespoons, max: tablespoons }));
      rest -= tablespoons * 3;
    }
    // Measuring spoons come in eighths of a teaspoon.
    const teaspoons = rest < 3 / 32 ? (rest > 1e-6 ? 1 / 16 : 0) : Math.round(rest * 8) / 8;
    if (teaspoons > 0) parts.push(formatUnitAmount("tsp", { min: teaspoons, max: teaspoons }));
    return parts.join(" + ") || formatUnitAmount("tsp", { min: 0, max: 0 });
  }

  function formatWeight(rangeValue) {
    const { min, max } = rangeValue;
    const quarters = [1 / 4, 1 / 2, 3 / 4];
    if (min >= 16 && fits(rangeValue, 16, quarters)) return formatUnitAmount("lb", scaled(rangeValue, 16));
    if (max < 16 || min !== max) return formatUnitAmount(max >= 16 && min >= 16 ? "lb" : "oz", max >= 16 && min >= 16 ? scaled(rangeValue, 16) : rangeValue);
    const pounds = Math.floor(min / 16 + 1e-9);
    const ounces = min - pounds * 16;
    return `${formatUnitAmount("lb", { min: pounds, max: pounds })} ${formatUnitAmount("oz", { min: ounces, max: ounces })}`;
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
