import assert from "node:assert/strict";
import test from "node:test";
import {
  ITEM_LIST_HEAD,
  anchorItem,
  assumptionSources,
  blankSeeds,
  breakdown,
  dishItemCheck,
  emptyItem,
  expandDish,
  fitItems,
  itemBlocks,
  itemDraft,
  itemDraftsOf,
  itemSums,
  itemTotals,
  listedCount,
  readItems,
  scaleItem,
  seedsFromIngredients,
  setItemFigure,
  setItemGrams,
  withItemList,
  withoutItemList,
} from "./meal-items.ts";
import { emptyDish, openScale, scaleDish, setFigure } from "./meal-dishes.ts";
import { blendEstimates } from "./estimate-blend.ts";

const totals = (calories: number, protein: number, carbs: number, fat: number, fiber = 0, alcohol = 0) =>
  ({ calories, protein, carbs, fat, fiber, alcohol });

const BOWL = [
  "Chicken breast, 150 g cooked [248 kcal, 47P, 0C, 5F]",
  "USDA reference for grilled breast.",
  "",
  "White rice, 200 g [260 kcal, 5P, 56C, 1F, 1 fiber]",
  "",
  "**2 large eggs** [140 kcal, 12P, 1C, 10F] - boiled, no oil",
  "",
  "Assumed no sauce.",
].join("\n");

test("an estimate's working lists its items, each with what it said about that item", () => {
  const rows = itemBlocks(BOWL);
  assert.deepEqual(rows.map((row) => [row.name, row.grams, row.macros.calories, row.working]), [
    ["Chicken breast", 150, 248, "USDA reference for grilled breast."],
    ["White rice", 200, 260, ""],
    ["2 large eggs", 0, 140, "boiled, no oil"],
  ]);
  assert.equal(rows[0].label, "Chicken breast, 150 g cooked");
});

test("a blend's summary lines and a split meal's whole dishes are not items", () => {
  const blended = "Weighted average of Codex 60% and Claude 40%.\n\nFrom Codex [700 kcal, 40P, 60C, 20F]:\nRice, 200 g [260 kcal, 5P, 56C, 1F]";
  assert.deepEqual(itemBlocks(blended).map((row) => row.name), ["Rice"]);

  const shared = [
    "50% of Pizza, 400 g (4 of 8 slices) [1000 kcal, 40P, 120C, 40F]",
    "The whole dish [2000 kcal, 80P, 240C, 80F]",
    "Crust, 300 g [1200 kcal, 40P, 200C, 20F]",
    "",
    "100% of Fries [400 kcal, 5P, 50C, 20F]",
  ].join("\n");
  const rows = itemBlocks(shared);
  assert.deepEqual(rows.map((row) => [row.name, row.grams, row.macros.calories]), [
    ["50% of Pizza, 400 g (4 of 8 slices)", 0, 1000],
    ["100% of Fries", 0, 400],
  ]);
});

test("items are shared out to add up to the meal's figures exactly, with fiber inside each item's carbs", () => {
  const seeds = breakdown([{ assumptions: BOWL, weight: 1 }], totals(650, 63.3, 57, 16, 1));
  assert.equal(seeds.length, 3);
  const sum = (key: keyof NonNullable<(typeof seeds)[number]["macros"]>) =>
    Math.round(seeds.reduce((total, seed) => total + seed.macros![key] * 10, 0)) / 10;
  assert.deepEqual([sum("calories"), sum("protein"), sum("carbs"), sum("fat"), sum("fiber")], [650, 63.3, 57, 16, 1]);
  for (const seed of seeds) assert.ok(seed.macros!.fiber <= seed.macros!.carbs);
  // A weighed item keeps its weight and scales from it; a counted one keeps its count in the name.
  assert.deepEqual(seeds.map((seed) => [seed.name, seed.grams, seed.per?.grams ?? null]), [
    ["Chicken breast", 150, 150],
    ["White rice", 200, 200],
    ["2 large eggs", 0, null],
  ]);

  // Rounding goes to whoever lost most to it.
  assert.deepEqual(fitItems([totals(1, 0, 0, 0), totals(1, 0, 0, 0), totals(1, 0, 0, 0)], totals(10, 0, 0, 0))
    .map((item) => item.calories), [3.4, 3.3, 3.3]);
  // Fiber nobody listed follows the carbs.
  const fitted = fitItems([totals(100, 0, 20, 0), totals(100, 0, 0, 0)], totals(200, 0, 24, 0, 4));
  assert.deepEqual(fitted.map((item) => [item.carbs, item.fiber]), [[24, 4], [0, 0]]);
});

test("one item is not a breakdown", () => {
  assert.deepEqual(breakdown([{ assumptions: "Burrito bowl [800 kcal, 40P, 90C, 30F]", weight: 1 }], totals(800, 40, 90, 30)), []);
  assert.deepEqual(breakdown([{ assumptions: "No items here.", weight: 1 }], totals(800, 40, 90, 30)), []);
});

test("estimators that list the same foods are averaged by weight; one that lists them otherwise is left out", () => {
  const codex = "Chicken, 150 g [200 kcal, 40P, 0C, 4F]\n\nRice, 200 g [300 kcal, 6P, 60C, 2F]";
  const claude = "Rice, 180 g [100 kcal, 2P, 20C, 1F]\n\nChicken, 160 g [400 kcal, 44P, 0C, 6F]";
  const grok = "Chicken and rice [900 kcal, 50P, 80C, 10F]";
  const sources = [
    { assumptions: codex, weight: 75 },
    { assumptions: claude, weight: 25 },
    { assumptions: grok, weight: 100 },
  ];
  // Grok counts most but lists one item, so it gives no list; Codex leads.
  // Chicken 200 x 0.75 + 400 x 0.25 = 250, rice 300 x 0.75 + 100 x 0.25 = 250,
  // shared out over the 600 on the meal.
  const seeds = breakdown(sources, totals(600, 50, 60, 8));
  assert.deepEqual(seeds.map((seed) => [seed.name, seed.grams, seed.macros!.calories]), [
    ["Chicken", 150, 300],
    ["Rice", 200, 300],
  ]);

  const apart = breakdown([
    { assumptions: codex, weight: 75 },
    { assumptions: "Beef, 100 g [250 kcal, 26P, 0C, 15F]\n\nRice, 200 g [260 kcal, 5P, 56C, 1F]", weight: 25 },
  ], totals(500, 46, 60, 6));
  // Codex's own split, 200 to 300.
  assert.deepEqual(apart.map((seed) => seed.macros!.calories), [200, 300]);
});

// Four Shang Gong Chu leftovers, as the three estimators answered them: Codex
// and Grok one item a dish, Claude every dish cut into its oil, starch and broth.
const LEFTOVERS = [
  "shang gong chu leftovers:",
  "1 serving of niangao w mustard greens",
  "1/2 serving of pork ribs",
  "1 serving wintermelon w/ pork rib soup",
  "1/2 serving of xiaocaohuangniurou",
].join("\n");
const LEFTOVERS_CODEX = [
  "Niangao with mustard greens, 1 serving [550 kcal, 10P, 118C, 16F, 4 fiber]. Matched G4 on the menu.",
  "Taro pork ribs, 1/2 serving [240 kcal, 20P, 22C, 15F, 3 fiber]. Matched A2.",
  "Wintermelon with pork rib soup, 1 serving [210 kcal, 21P, 5C, 12F, 1 fiber]. Matched F3.",
  "Xiaocaohuangniurou, 1/2 serving [240 kcal, 24P, 2C, 15F, 1 fiber]. Matched B3.",
].join("\n\n");
const LEFTOVERS_GROK = [
  "Stir-fried pickled mustard greens with rice cakes, 1 serving [460 kcal, 7P, 68C, 18F, 3 fiber] Shang Gong Chu G4 雪菜炒年糕.",
  "Pressure-cooked taro pork ribs, 0.5 serving [400 kcal, 21P, 30C, 22F, 4 fiber] Shang Gong Chu A2.",
  "Winter melon and pork ribs soup, 1 serving [400 kcal, 28P, 10C, 22F, 3 fiber] Shang Gong Chu F3.",
  "Sauteed beef with celery (xiaocaohuangniurou), 0.5 serving [320 kcal, 26P, 6C, 22F, 1 fiber] Shang Gong Chu B3.",
].join("\n\n");
const LEFTOVERS_CLAUDE = [
  "Niangao (Shanghai-style rice cakes), stir-fried, 200 g [280 kcal, 6P, 60C, 1F, 1 fiber]: assumed one serving.",
  "Mustard greens stir-fried, 100 g [25 kcal, 2P, 4C, 0F, 2 fiber]: cooked leafy greens.",
  "Cooking oil for the niangao dish, 10 g [90 kcal, 0P, 0C, 10F]: 1 tablespoon.",
  "Taro pork ribs, pork spare rib meat (edible), 110 g cooked [330 kcal, 28P, 0C, 24F]: half a serving.",
  "Taro, cooked, 60 g [67 kcal, 1P, 16C, 0F, 2 fiber]: half a serving of taro.",
  "Starch coating for the taro ribs, 10 g [40 kcal, 0P, 10C, 0F]: a light coating.",
  "Frying oil for the taro ribs, 15 g [135 kcal, 0P, 0C, 15F]: absorbed in frying.",
  "Wintermelon, cooked in soup, 150 g [28 kcal, 1P, 5C, 0F, 2 fiber]: one serving.",
  "Pork rib meat in the soup, 60 g edible [180 kcal, 15P, 0C, 13F]: fatty rib.",
  "Pork rib broth, 250 g [40 kcal, 2P, 3C, 2F]: a standard bowl.",
  "Xiaochaohuangniurou (stir-fried yellow beef), beef, cooked, 120 g [276 kcal, 32P, 0C, 16F]: half a serving.",
  "Green pepper and onion, 50 g [15 kcal, 1P, 3C, 0F, 1 fiber]: half the vegetables.",
  "Cooking oil for the beef dish, 10 g [90 kcal, 0P, 0C, 10F]: 1 tablespoon.",
  "Chili and soy seasoning sauce, 10 g [8 kcal, 1P, 1C, 0F]: a light mix.",
].join("\n\n");

test("several dishes written open into one item a dish, from the lists that kept them whole", () => {
  const sources = [
    { assumptions: LEFTOVERS_CODEX, weight: 15 },
    { assumptions: LEFTOVERS_CLAUDE, weight: 45 },
    { assumptions: LEFTOVERS_GROK, weight: 40 },
  ];
  const meal = totals(1566.1, 83.3, 113.9, 84.8, 8.9);
  // Claude counts most, and its fourteen used to be the list.
  assert.equal(breakdown(sources, meal).length, 14);

  // Four dishes were written, under a heading that is none of them. Grok
  // leads the two lists of four, and Codex is averaged in by place, since
  // "Niangao with mustard greens" and "Stir-fried pickled mustard greens with
  // rice cakes" share too few words to match by name. The soup is
  // (400 x 40 + 210 x 15) / 55 = 348.2 of the 1487.3 the two lists average
  // to, shared out over the 1566.1 on the meal.
  const seeds = breakdown(sources, meal, LEFTOVERS);
  assert.deepEqual(seeds.map((seed) => seed.name), [
    "Stir-fried pickled mustard greens with rice cakes, 1 serving",
    "Pressure-cooked taro pork ribs, 0.5 serving",
    "Winter melon and pork ribs soup, 1 serving",
    "Sauteed beef with celery (xiaocaohuangniurou), 0.5 serving",
  ]);
  assert.deepEqual(seeds.map((seed) => seed.macros!.calories), [510.2, 375.3, 366.6, 314]);
  assert.equal(Math.round(seeds.reduce((sum, seed) => sum + seed.macros!.calories * 10, 0)) / 10, 1566.1);

  // Two lists of two for three foods written follow neither, so they are not
  // paired by place: the one that counts most gives the split alone.
  const apart = breakdown([
    { assumptions: "Gai lan, 150 g [100 kcal, 4P, 8C, 6F]\n\nJasmine rice, 200 g [260 kcal, 5P, 56C, 1F]", weight: 60 },
    { assumptions: "Chinese broccoli, 150 g [300 kcal, 4P, 8C, 6F]\n\nSteamed rice, 200 g [60 kcal, 5P, 56C, 1F]", weight: 40 },
  ], totals(360, 9, 64, 7), "gai lan, rice, oyster sauce");
  assert.deepEqual(apart.map((seed) => seed.macros!.calories), [100, 260]);

  // A name that does match, in another place, says the order differs, so the
  // rest are not paired by place: rice is 500 in both, never gai lan's.
  const reordered = breakdown([
    { assumptions: "Gai lan, 150 g [50 kcal, 4P, 8C, 1F]\n\nRice, 200 g [500 kcal, 5P, 56C, 1F]", weight: 60 },
    { assumptions: "Rice, 200 g [500 kcal, 5P, 56C, 1F]\n\nChinese broccoli, 150 g [50 kcal, 4P, 8C, 1F]", weight: 40 },
  ], totals(550, 9, 64, 2), "gai lan, rice");
  assert.deepEqual(reordered.map((seed) => [seed.name, seed.macros!.calories]), [["Gai lan", 50], ["Rice", 500]]);
});

test("an answer weighed at nothing cannot lead the list over one that counts", () => {
  const sources = [
    { assumptions: "Chicken, 150 g [100 kcal, 30P, 0C, 2F]\n\nRice with broccoli, 250 g [500 kcal, 8P, 90C, 3F]", weight: 0 },
    { assumptions: "Chicken, 150 g [500 kcal, 40P, 0C, 4F]\n\nRice, 200 g [80 kcal, 5P, 56C, 1F]\n\nBroccoli, 80 g [20 kcal, 2P, 5C, 0F]", weight: 100 },
  ];
  // Two foods were written, and the list of two is nearer, but it counts for nothing.
  assert.deepEqual(breakdown(sources, totals(600, 47, 61, 5), "chicken, rice with broccoli")
    .map((seed) => [seed.name, seed.macros!.calories]), [["Chicken", 500], ["Rice", 80], ["Broccoli", 20]]);
  // With nothing else listed, it is still the only list there is.
  assert.equal(breakdown([sources[0], { assumptions: "Bowl [600 kcal, 47P, 61C, 5F]", weight: 100 }],
    totals(600, 47, 61, 5), "chicken, rice with broccoli").length, 2);
});

test("a description's foods are counted by the dish cut, with a heading counting for none", () => {
  assert.equal(listedCount(LEFTOVERS), 4);
  assert.equal(listedCount("番茄炒蛋、宫保鸡丁，米饭"), 3);
  assert.equal(listedCount("beef with broccoli"), 1);
  assert.equal(listedCount("Mains:\n- mapo tofu\n- kung pao chicken\nSides:\n- rice"), 3);
  assert.equal(listedCount("sushi platter: 2 rolls and 6 nigiri"), 1);
  // A line on its own is the food, colon or not.
  assert.equal(listedCount("leftovers:"), 1);
  assert.equal(listedCount(""), 0);
});

test("a blended meal's working gives each estimator's items with its share", () => {
  const blend = blendEstimates([
    { provider: "codex", estimate: { name: "Bowl", calories: 500, protein: 46, carbs: 60, fat: 6, fiber: 0, alcohol: 0, confidence: "medium", assumptions: "Chicken, 150 g [200 kcal, 40P, 0C, 4F]\n\nRice, 200 g [300 kcal, 6P, 60C, 2F]" } },
    { provider: "claude", estimate: { name: "Bowl", calories: 500, protein: 46, carbs: 60, fat: 6, fiber: 0, alcohol: 0, confidence: "medium", assumptions: "Chicken, 150 g [400 kcal, 40P, 0C, 4F]\n\nRice, 200 g [100 kcal, 6P, 60C, 2F]" } },
  ], { codex: 50, claude: 50, grok: 0 })!;
  const sources = assumptionSources(blend.estimate.assumptions);
  assert.deepEqual(sources.map((source) => source.weight), [50, 50]);
  assert.deepEqual(breakdown(sources, totals(500, 46, 60, 6)).map((seed) => seed.macros!.calories), [300, 200]);
});

// A hotel breakfast as three estimators wrote it, every item with a long working.
const said = (item: string) =>
  `${item}\n${"Judged from the photo against a standard hotel portion and a published reference. ".repeat(4).trim()}`;
const HOTEL = {
  codex: { calories: 1039, protein: 44, carbs: 108, fat: 49, fiber: 6, confidence: "low", items: [
    "Mister Donut Pon De Ring, 2 doughnuts [436 kcal, 2.4P, 53C, 24F, 1 fiber]",
    "Braised beef brisket with white rice, 110 g brisket and 130 g rice [420 kcal, 32P, 41C, 15F, 1 fiber]",
    "Miso soup, 1 bowl [40 kcal, 3P, 4C, 1F, 1 fiber]",
    "Half the side dishes [143 kcal, 6.6P, 10C, 9F, 3 fiber]",
  ] },
  claude: { calories: 1265, protein: 61, carbs: 113, fat: 63, fiber: 7, confidence: "medium", items: [
    "Mr. Donut Pon de Ring x2 [436 kcal, 2.4P, 53C, 24F]",
    "Braised beef brisket, 120 g [380 kcal, 35P, 5C, 25F]",
    "White rice, 160 g [210 kcal, 4P, 46C, 0F, 1 fiber]",
    "Miso soup [45 kcal, 3P, 4C, 2F, 1 fiber]",
    "Half the sides [194 kcal, 16.6P, 5C, 12F, 5 fiber]",
  ] },
  grok: { calories: 1112, protein: 47, carbs: 112, fat: 52, fiber: 3, confidence: "medium", items: [
    "Mister Donut Pon de Ring, 2 pieces [436 kcal, 2.4P, 53C, 24F]",
    "White rice, 156 g [203 kcal, 4.2P, 43.9C, 0.4F, 0.6 fiber]",
    "Beef brisket, 120 g [330 kcal, 30P, 6C, 21F]",
    "Clear soup [40 kcal, 3P, 4C, 1F]",
    "Half the sides [103 kcal, 7.4P, 5C, 5.6F, 2.4 fiber]",
  ] },
} as const;
const HOTEL_TEXT = "Hotel breakfast: 2 Mr. Donut Pon de Ring, beef brisket with rice, soup and half the sides";
const HOTEL_TOTALS = totals(1160.7, 52.2, 111.3, 56, 5.3);

test("a blend cut short that lost items is no breakdown, rather than the meal shared over the items it kept", () => {
  // As blends were saved before: each working cut at the last blank line that
  // fit, which kept the first item or two of four or five.
  const head = "Weighted average of Codex 25%, Claude 44% and Grok 31%, Codex low confidence, Claude medium confidence, Grok medium confidence, a high answer counting double its weight and a low one half. A 0 is left out of that figure's average.";
  const section = (provider: keyof typeof HOTEL, kept: number) => {
    const { calories, protein, carbs, fat, fiber, items } = HOTEL[provider];
    const name = provider[0].toUpperCase() + provider.slice(1);
    const working = items.map(said);
    const text = kept < items.length ? `${working.slice(0, kept).join("\n\n")}…` : working.join("\n\n");
    return `From ${name} [${calories} kcal, ${protein}P, ${carbs}C, ${fat}F, ${fiber} fiber]:\n${text}`;
  };
  const cut = [head, section("codex", 2), section("claude", 1), section("grok", 2)].join("\n\n");
  // Before, Grok's donut and rice took the whole 1,160.7 kcal: 792 and 368.7.
  assert.deepEqual(breakdown(assumptionSources(cut), HOTEL_TOTALS, HOTEL_TEXT), []);
  // A list that is whole still leads, and one cut short that lost items is not averaged into it.
  const whole = [head, section("codex", 2), section("claude", 5), section("grok", 2)].join("\n\n");
  assert.deepEqual(
    breakdown(assumptionSources(whole), HOTEL_TOTALS, HOTEL_TEXT).map((seed) => seed.label),
    HOTEL.claude.items.map((item) => item.slice(0, item.indexOf(" ["))),
  );
  // Cut short of only what came after its items, a working still adds up and still counts.
  const pair = "Weighted average of Codex 45% and Grok 55%, each medium confidence. A 0 is left out of that figure's average.";
  const notes = `${section("codex", 4)}\n\nAssumed the hotel's standard portions…`;
  assert.deepEqual(
    breakdown(assumptionSources([pair, notes, section("grok", 2)].join("\n\n")), HOTEL_TOTALS, HOTEL_TEXT)
      .map((seed) => seed.macros!.calories),
    [487.1, 469.2, 44.7, 159.7],
  );
});

test("a blend keeps every estimator's items when it cuts their workings to fit", () => {
  const blend = blendEstimates((["codex", "claude", "grok"] as const).map((provider) => {
    const { items, ...figures } = HOTEL[provider];
    return {
      provider,
      estimate: { name: "Hotel breakfast", ...figures, alcohol: 0, assumptions: `${items.map(said).join("\n\n")}\n\nNo drinks seen.` },
    };
  }))!;
  const text = blend.estimate.assumptions;
  assert.ok(text.length <= 3000);
  for (const { items } of Object.values(HOTEL)) for (const item of items) assert.ok(text.includes(item), item);
  const sources = assumptionSources(text);
  assert.deepEqual(sources.map((source) => [source.weight, source.total]), [[25, 1039], [44, 1265], [31, 1112]]);
  const seeds = breakdown(sources, HOTEL_TOTALS, HOTEL_TEXT);
  // Codex's four are nearest the three foods written, scaled from its 1,039 kcal to the meal's.
  assert.deepEqual(seeds.map((seed) => seed.macros!.calories), [487.1, 469.2, 44.7, 159.7]);
});

test("a changed item list is written first, replaces the last one, and is what opening the items reads", () => {
  const items = [
    { name: "Chicken breast", grams: 200, nutrition: { grams: 200, macros: totals(330.7, 62.7, 0, 6.7) } },
    { name: "2 large eggs", grams: 0, nutrition: { grams: 0, macros: totals(140, 12, 1, 10, 0.5) } },
  ];
  const written = withItemList(BOWL, items);
  assert.equal(written.split("\n\n")[0], [
    ITEM_LIST_HEAD,
    "Chicken breast, 200 g [330.7 kcal, 62.7P, 0C, 6.7F]",
    "2 large eggs [140 kcal, 12P, 1C, 10F, 0.5 fiber]",
  ].join("\n"));
  assert.ok(written.endsWith("Assumed no sauce."));
  assert.equal(withoutItemList(written), BOWL);
  assert.equal(withItemList(written, items), written);

  const seeds = breakdown(assumptionSources(written), totals(470.7, 74.7, 1, 16.7, 0.5));
  assert.deepEqual(seeds.map((seed) => [seed.name, seed.grams, seed.macros!.calories]), [
    ["Chicken breast", 200, 330.7],
    ["2 large eggs", 0, 140],
  ]);
  assert.ok(withItemList("x".repeat(5000), items).length <= 3000);
});

test("saved ingredients open at the grams they are at, and keep scaling from their reference", () => {
  const seeds = seedsFromIngredients([
    { name: "yogurt", grams: 450, nutrition: { grams: 225, macros: totals(120, 23, 7, 0) } },
    { name: "granola", grams: 0, nutrition: { grams: 30, macros: totals(130, 4, 18, 5, 3) } },
  ], totals(240, 46, 14, 0));
  assert.deepEqual(seeds.map((seed) => [seed.grams, seed.macros!.calories, seed.per?.grams]), [
    [450, 240, 225],
    [0, 0, 30],
  ]);
  const slid = setItemGrams(itemDraft("g", seeds[1]), "15");
  assert.deepEqual([slid.calories, slid.fiber, slid.carbs], ["65", "1.5", "9"]);
  assert.deepEqual(seedsFromIngredients([{ name: "yogurt", grams: 100 }], totals(1, 1, 1, 1)), []);

  // Eggs slid from the two they were estimated for up to four count double.
  const counted = seedsFromIngredients([
    { name: "oats", grams: 80, nutrition: { grams: 80, macros: totals(300, 10, 54, 6) } },
    { name: "4 eggs", grams: 0, nutrition: { grams: 0, macros: totals(140, 12, 1, 10), count: 2 } },
  ], totals(580, 34, 56, 26));
  assert.deepEqual(counted.map((seed) => [seed.name, seed.macros!.calories]), [["oats", 300], ["4 eggs", 280]]);
});

test("a meal with no figures opens into blank items where it was written as several", () => {
  assert.deepEqual(blankSeeds("2 eggs, toast and a flat white").map((seed) => [seed.name, seed.macros]), [
    ["2 eggs", null],
    ["toast", null],
    ["a flat white", null],
  ]);
  assert.deepEqual(blankSeeds("mac and cheese"), []);
  assert.deepEqual(blankSeeds(LEFTOVERS).map((seed) => seed.name), [
    "1 serving of niangao w mustard greens",
    "1/2 serving of pork ribs",
    "1 serving wintermelon w/ pork rib soup",
    "1/2 serving of xiaocaohuangniurou",
  ]);
});

test("grams scale a weighed item's figures, typing a figure sets them at its weight, and leaving the box ties them", () => {
  const [chicken] = breakdown([{ assumptions: BOWL, weight: 1 }], totals(648, 64, 57, 16, 1));
  const item = itemDraft("a", chicken);
  const doubled = setItemGrams(item, "300");
  assert.equal(Number(doubled.calories), Math.round(Number(item.calories) * 20) / 10);
  // Sliding to nothing and back loses nothing.
  assert.equal(setItemGrams(setItemGrams(item, "0"), "150").calories, item.calories);
  assert.equal(setItemGrams(item, "abc").calories, item.calories);

  const typed = setItemFigure(doubled, "calories", "500");
  assert.deepEqual(typed.per, { grams: 300, macros: { ...typed.per!.macros, calories: 500 } });
  assert.equal(setItemGrams(typed, "150").calories, "250");

  // An item with no weight takes one without scaling, digit by digit.
  let blank = setItemFigure({ ...emptyItem("b"), name: "Oil" }, "fat", "10");
  assert.equal(blank.per, null);
  blank = setItemGrams(setItemGrams(blank, "1"), "10");
  assert.deepEqual([blank.fat, blank.per], ["10", null]);
  blank = anchorItem(blank);
  assert.equal(setItemGrams(blank, "20").fat, "20");
});

test("an item with no weight resizes by a percentage, from its figures at 100%", () => {
  // Niangao with mustard greens, 1 serving, as it opened from the estimate.
  const niangao = { ...emptyItem("n"), name: "Niangao with mustard greens", calories: "550", protein: "10", carbs: "118", fat: "16", fiber: "4" };
  const half = scaleItem(niangao, 50);
  assert.deepEqual([half.calories, half.protein, half.carbs, half.fat, half.fiber, half.ethanol], ["275", "5", "59", "8", "2", ""]);
  assert.equal(half.scale?.percent, 50);
  const more = scaleItem(half, 150);
  assert.deepEqual([more.calories, more.protein, more.carbs, more.fat, more.fiber], ["825", "15", "177", "24", "6"]);
  // Back to 100% loses nothing, and the same size changes nothing.
  assert.deepEqual([scaleItem(more, 100).calories, scaleItem(more, 100).carbs], ["550", "118"]);
  assert.equal(scaleItem(more, 150), more);
  // A size the box cannot take changes nothing.
  assert.equal(scaleItem(niangao, 0), niangao);
  assert.equal(scaleItem(niangao, 1001), niangao);

  // A figure typed at 50% is that figure at 50%, so 100% follows it.
  const typed = setItemFigure(half, "calories", "300");
  assert.equal(typed.scale?.base.calories, 600);
  assert.equal(scaleItem(typed, 100).calories, "600");
  // A box that does not read is left as typed.
  assert.equal(scaleItem({ ...niangao, protein: "1o" }, 50).protein, "1o");

  // Given a weight, its grams take over, and the size goes.
  assert.equal(anchorItem(setItemGrams(half, "200")).scale, null);
  assert.equal(setItemFigure({ ...half, grams: "200" }, "fat", "9").scale, null);
});

test("the meal's boxes are the items added up, blank where nothing was typed", () => {
  const items = [
    { ...emptyItem("a"), calories: "0.1", protein: "10" },
    { ...emptyItem("b"), calories: "0.2", protein: "" },
  ];
  assert.deepEqual(itemTotals(items), {
    calories: "0.3", protein: "10", carbs: "", fat: "", fiber: "", ethanol: "",
  });
});

test("saving reads every item strictly, at the grams it is at", () => {
  const good = [
    { ...emptyItem("a"), name: "Rice", grams: "200", calories: "260", protein: "5", carbs: "56", fat: "1", fiber: "1", ethanol: "3" },
    { ...emptyItem("b"), name: "Black coffee", calories: "" },
  ];
  const read = readItems(good);
  assert.ok(read.ok);
  assert.deepEqual(read.items, [
    { name: "Rice", grams: 200, nutrition: { grams: 200, macros: totals(260, 5, 56, 1, 1, 3) } },
    { name: "Black coffee", grams: 0, nutrition: { grams: 0, macros: totals(0, 0, 0, 0) } },
  ], "ethanol counts on any sitting");
  assert.deepEqual(readItems([{ ...good[0], ethanol: "501" }]), { ok: false, error: "Item 1: Ethanol looks too high." });

  assert.deepEqual(readItems([{ ...good[0], name: " " }]), { ok: false, error: "Name item 1." });
  assert.deepEqual(readItems([good[1], { ...good[0], fiber: "60" }]), {
    ok: false,
    error: "Item 2: Fiber is part of total carbs, so it cannot be higher.",
  });
  assert.deepEqual(readItems([{ ...good[0], grams: "6000" }]), {
    ok: false,
    error: "Item 1: Grams need a number up to 5000.",
  });
  assert.deepEqual(readItems([{ ...good[0], protein: "x" }]), {
    ok: false,
    error: "Item 1: Protein needs a number of zero or more.",
  });
  assert.deepEqual(readItems([]), { ok: false, error: "Add an item." });
});

test("items survive a draft, and a damaged one keeps what still reads", () => {
  const [chicken] = breakdown([{ assumptions: BOWL, weight: 1 }], totals(648, 64, 57, 16, 1));
  const item = itemDraft("a", chicken);
  assert.deepEqual(itemDraftsOf(JSON.parse(JSON.stringify([item, { id: "" }, null, { id: "b", per: { grams: 5 } }]))), [
    item,
    { ...emptyItem("b") },
  ]);
  assert.deepEqual(itemDraftsOf("nope"), []);
  // A size outlives a draft; one damaged in storage, or from before sizes, is none.
  const sized = scaleItem({ ...emptyItem("s"), name: "Soup", calories: "400", protein: "28", carbs: "10", fat: "22" }, 75);
  assert.deepEqual(itemDraftsOf(JSON.parse(JSON.stringify([sized]))), [sized]);
  assert.equal(itemDraftsOf([{ ...sized, scale: { percent: 0, base: sized.scale!.base } }])[0].scale, null);
  assert.equal(itemDraftsOf([{ ...sized, scale: { percent: 75 } }])[0].scale, null);
});

test("a shared dish opens into dishes of its own, each with the dish's share and a weighed one counted in grams", () => {
  let next = 0;
  const id = () => `d${++next}`;
  const dish = {
    ...emptyDish("bowl"),
    name: "Burrito bowl",
    calories: "648", protein: "64", carbs: "57", fat: "16", fiber: "1", ethanol: "0",
    quantity: "1 bowl",
    share: { hippos: "30", gators: "70" },
    source: "grok" as const,
    estimator: "codex" as const,
    confidence: "medium" as const,
    assumptions: BOWL,
  };
  const dishes = expandDish(dish, id);
  assert.deepEqual(dishes.map((made) => [made.id, made.name, made.quantity, made.share.gators, made.assumptions]), [
    ["d1", "Chicken breast, 150 g cooked", "150 g", "70", "USDA reference for grilled breast."],
    ["d2", "White rice, 200 g", "200 g", "70", ""],
    ["d3", "2 large eggs", "", "70", "boiled, no oil"],
  ]);
  assert.equal(dishes.reduce((sum, made) => sum + Number(made.calories) * 10, 0) / 10, 648);
  assert.ok(dishes.every((made) => made.source === "grok" && made.estimator === "codex" && made.confidence === "medium"));
  assert.deepEqual(expandDish({ ...dish, assumptions: "One thing [648 kcal, 64P, 57C, 16F]" }, id), []);
});

// BOWL's items: 248 + 260 + 140 = 648 kcal.
const BLEND = [
  "Weighted average of Codex 60% and Claude 40%.",
  "",
  "From Codex [700 kcal, 46P, 60C, 6F]:",
  "Chicken, 150 g [300 kcal, 40P, 0C, 4F]",
  "",
  "Rice, 200 g [400 kcal, 6P, 60C, 2F]",
  "",
  "From Claude [650 kcal, 46P, 60C, 6F]:",
  "Chicken, 160 g [200 kcal, 44P, 0C, 6F]",
  "",
  "Rice, 180 g [300 kcal, 2P, 60C, 0F]",
].join("\n");

test("a working's items are added up against the calories it gave, in a blend each against its own", () => {
  const sums = (text: string, total: number | null) =>
    itemSums(text, total).map(({ by, count, sum, total: meant, addsUp, off }) => [by, count, sum, meant, addsUp, off]);
  assert.deepEqual(sums(BOWL, 648), [[null, 3, 648, 648, true, false]]);
  // Rounding each of three items and the total is up to 2 kcal, and is not a gap.
  assert.deepEqual(sums(BOWL, 650), [[null, 3, 648, 650, true, false]]);
  // Past rounding but within 5%, it is said, quietly.
  assert.deepEqual(sums(BOWL, 670), [[null, 3, 648, 670, false, false]]);
  // Past 5% as well, it is worth a look.
  assert.deepEqual(sums(BOWL, 700), [[null, 3, 648, 700, false, true]]);
  assert.deepEqual(sums(BOWL, null), [], "nothing to hold one estimate to");
  assert.deepEqual(sums("Assumed a standard bowl.", 648), [], "no items, nothing to add up");
  // A blend: Codex's come to its 700; Claude's 500 are 150 short of its 650.
  assert.deepEqual(sums(BLEND, 1000), [
    ["Codex", 2, 700, 700, true, false],
    ["Claude", 2, 500, 650, false, true],
  ]);
  // Cut short to fit, a working may have lost items, so it is not checked.
  assert.deepEqual(sums(`${BLEND.slice(0, BLEND.lastIndexOf("\n\n"))}…`, 1000), [["Codex", 2, 700, 700, true, false]]);
  assert.deepEqual(sums(`${BOWL}\n\nWhite rice, 2…`, 648), []);
  // A changed item list is what the items are; the working after it is not counted again.
  const listed = withItemList(BOWL, [
    { name: "Chicken breast", grams: 150, nutrition: { grams: 150, macros: totals(248, 47, 0, 5) } },
    { name: "Eggs", grams: 0, nutrition: { grams: 0, macros: totals(152, 12, 1, 11) } },
  ]);
  assert.deepEqual(sums(listed, 400), [[null, 2, 400, 400, true, false]]);
});

test("a dish's item check says whether its items add up, and never more than it can tell", () => {
  const bowl = {
    ...emptyDish("bowl"),
    name: "Burrito bowl",
    calories: "648", protein: "64", carbs: "57", fat: "16", fiber: "1",
    source: "grok" as const,
    assumptions: BOWL,
  };
  assert.deepEqual(dishItemCheck(bowl), [{ text: "The 3 items listed add up to this dish's 648 kcal.", off: false }]);
  assert.deepEqual(dishItemCheck({ ...bowl, calories: "670" }), [
    { text: "The 3 items listed come to 648 kcal, 22 kcal below this dish's 670 kcal.", off: false },
  ]);
  assert.deepEqual(dishItemCheck({ ...bowl, calories: "600.5" }), [
    { text: "The 3 items listed come to 648 kcal, 47.5 kcal above this dish's 600.5 kcal.", off: true },
  ]);
  // Edited by hand, the figure is still held to the items, and only said.
  assert.deepEqual(dishItemCheck(setFigure(bowl, "calories", "800")), [
    { text: "The 3 items listed come to 648 kcal, 152 kcal below this dish's 800 kcal.", off: true },
  ]);
  // Scaled, the working is still for 100%, so that is what it is held to.
  const bigger = scaleDish(openScale(bowl), 150);
  assert.equal(bigger.calories, "972");
  assert.deepEqual(dishItemCheck(bigger), [{ text: "The 3 items listed add up to this dish's 648 kcal at 100%.", off: false }]);
  // A lone item is the dish itself: said only when it is out.
  const fries = { ...bowl, calories: "470", assumptions: "French fries, 150 g [470 kcal, 5P, 60C, 23F]" };
  assert.deepEqual(dishItemCheck(fries), []);
  assert.deepEqual(dishItemCheck({ ...fries, calories: "520" }), [
    { text: "The item listed comes to 470 kcal, 50 kcal below this dish's 520 kcal.", off: true },
  ]);
  assert.deepEqual(dishItemCheck({ ...bowl, calories: "" }), [], "a blank figure has nothing to be held to");
  assert.deepEqual(dishItemCheck({ ...bowl, assumptions: "" }), []);

  // A blend holds each estimator to its own figure, whatever the dish's says.
  const blended = { ...bowl, calories: "680", assumptions: BLEND };
  assert.deepEqual(dishItemCheck(blended), [
    { text: "Codex's 2 items add up to its 700 kcal.", off: false },
    { text: "Claude's 2 items come to 500 kcal, 150 kcal below its 650 kcal.", off: true },
  ]);
  const agreed = BLEND.replace("From Claude [650 kcal", "From Claude [500 kcal");
  assert.deepEqual(dishItemCheck({ ...blended, assumptions: agreed }), [
    { text: "Codex's and Claude's items each add up to their own total.", off: false },
  ]);
  const alone = `${BLEND.slice(0, BLEND.indexOf("\n\nFrom Claude"))}`;
  assert.deepEqual(dishItemCheck({ ...blended, assumptions: alone }), [
    { text: "Codex's 2 items add up to its 700 kcal.", off: false },
  ]);
});
