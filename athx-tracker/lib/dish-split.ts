import type { Eater } from "./meal-dishes.ts";

/*
 * A shared meal's description cut into dishes as it was written: a line, or a
 * bullet, for each, or a comma or a period between them. A Chinese comma, an
 * enumeration comma, and a Chinese period count, and so does a semicolon.
 * A decimal point does not: "8.5 oz" is one weight. "with" is not a new dish,
 * and neither is "and", "plus", "+", "&" or "/": "beef with broccoli",
 * "tomato and egg" and "bean sprouts + chives" are one dish each. This is the
 * first cut, made on the phone without asking anyone. The estimate makes the
 * last one: it is given these dishes, and splits one that is plainly two,
 * such as "burger fries" written with only a space, or joins two that are
 * plainly one. It does not read "with" as a separator.
 *
 * A dish can say in brackets how it was shared: "sandwich (60% gators 40%
 * hippos)", "fries (80% h 20% g)", "coke (75% g)", "sprouts (50% each)", or
 * in pieces, "8pc hongshaorou (5.5pc gators)". So can a part of its own
 * after a comma, or on its own line, that is only a share: "donut, 90% g".
 * Glued to the dish, "pasta 60% g", it stays part of the name. A share is
 * not food, so it is taken off the dish before anything estimates it, and
 * becomes its share.
 */

/** A part that only says more about the dish before it: its size, its weight, or how it came. */
const DETAIL = new RegExp(
  [
    "^(?:\\d+(?:\\.\\d+)?|\\.\\d+)\\s*(?:-?\\s*inch(?:es)?|in|\"|cm|mm|g|gr|grams?|kg|oz|ounces?|ml|cl|l|liters?|litres?|lbs?|pounds?|cups?|tbsp|tsp|pints?|fl ?oz|servings?|portions?|orders?|helpings?|pcs?|pieces?)(?=\\s|$)(?:\\s+(?:cooked|raw|dry|uncooked|each|total|wide|across|pie))?$",
    "^(?:small|medium|large|regular|x?xl|extra large|grande|venti|tall|short|kids?|personal|single|double|triple)(?:\\s+(?:size|order|portion|serving|one))?$",
    "^(?:grilled|fried|deep fried|baked|steamed|raw|cooked|roasted|toasted|iced|hot|cold|warm|spicy|mild|well done|medium rare|rare|scrambled|poached|sunny side up|over easy|plain|unsweetened|sweetened)$",
    "^(?:no|without|extra|light|easy on|add(?:ed)?|with|w/|hold the|sub(?:stitute)?)(?=\\s|$)",
    "^(?:sauce|dressing|cheese)? ?on the side$",
  ].join("|"),
  "i",
);

const LIST_MARK = /^\s*(?:[-*•·▪◦‣]|\d+[.)])\s+/;
/**
 * A period that ends a word and not a sentence: a decimal point, or a title
 * in a name, "Mr. Donut", "Dr. Pepper", "St. Louis ribs".
 */
const NOT_A_STOP = String.raw`(?<!\d|\b(?:mr|mrs|ms|dr|st|mt|jr|sr)(?=\.))[.。．](?!\d)`;
/** A comma, a Chinese comma, an enumeration comma, a period, a Chinese period, a semicolon, or a bar. A decimal point or a title's period stays put. "and" right after a comma or a period belongs to that mark. */
const LINE_BETWEEN = new RegExp(String.raw`\s*[;；|｜]\s*|\s*[,，、]\s*(?:(?:and|plus|&)\s+)?|\s*${NOT_A_STOP}\s*(?:(?:and|plus|&)\s+)?`, "iu");
/** A comma that is part of the name, not a new dish: "bacon, egg and cheese". */
const COMMA_IN_THE_NAME = /(?:bacon|sausage|ham), egg and cheese/gi;

/**
 * Item expansion still cuts on "and", "plus", "+", "&" and "/". A dish does
 * not: "beef and broccoli" is one dish. Names that are one item with "and"
 * in them are kept whole on that cut.
 */
const AND = "\\s*(?:and|&|'n'?|n'|n)\\s*";
const ONE_ITEM = [
  "mac(?:aroni)? and cheese",
  "fish and chips",
  "salt and (?:pepper|vinegar)",
  "(?:sweet|hot) and sour",
  "surf and turf",
  "chips and (?:salsa|guac(?:amole)?|queso|dip)",
  "bread and butter",
  "(?:peanut butter|pb) and (?:jelly|jam|j)",
  "(?:red )?beans and rice",
  "rice and beans",
  "chicken and waffles",
  "biscuits and gravy",
  "bangers and mash",
  "shrimp and grits",
  "spaghetti and meatballs",
  "(?:franks|pork) and beans",
  "(?:bacon|sausage|ham),? egg and cheese",
  "(?:ham|egg|turkey) and cheese",
  "(?:cookies|strawberries|peaches) and cream",
  "half and half",
  "sour cream and onion",
  "steak and eggs",
  "corned beef and cabbage",
  "liver and onions",
  "black and white",
  "cheese and crackers",
].map((name) => new RegExp(`\\b${name.replace(/ and /g, AND)}\\b`, "gi"));
/** After one of these, "and" joins what is in the item: "burger with lettuce and tomato". */
const ON_IT = /(?:^|\s)(?:with|w\/|topped with|served with|no|without|extra|add)(?=\s|$)|:/i;
const WORD_BETWEEN = /(\s+[+&/]\s+|\s+(?:and|plus)\s+)/i;

/** Brackets hide what is in them: "pizza (ham and pineapple)" is one dish. */
function hide(text: string, kept: string[]) {
  let depth = 0;
  let out = "";
  let held = "";
  for (const char of text) {
    if ("([{".includes(char)) depth += 1;
    if (depth > 0) held += char;
    else out += char;
    if (")]}".includes(char) && depth > 0) {
      depth -= 1;
      if (depth === 0) {
        out += `\u0000${kept.push(held) - 1}\u0000`;
        held = "";
      }
    }
  }
  return out + held;
}

const show = (text: string, kept: string[]) =>
  text.replace(/\u0000(\d+)\u0000/g, (_, index: string) => kept[Number(index)]);

/** Who a share is for: either name, singular or plural, or its first letter. */
const WHO = "(gators?|hippos?|g|h)(?!\\p{L})";
const NUMBER = "(\\d+(?:\\.\\d+)?|\\.\\d+)";
const PIECES = "(?:pcs?|pieces?)\\.?";
const BOTH: readonly Eater[] = ["hippos", "gators"];
const BRACKETS = /\(([^()]*)\)|\[([^[\]]*)\]|\{([^{}]*)\}/g;

/** A share written with a dish, as percentages of it; whoever is missing was not written. */
export type WrittenShare = Partial<Record<Eater, number>>;

type Term = { who: Eater | "each"; value: number; unit: "%" | "pc" };
const eaterOf = (word: string): Eater => (word.toLowerCase().startsWith("g") ? "gators" : "hippos");

/**
 * Each way a share is written, tried where the last one left off. The % is
 * required, since "60 g" is grams; so is the "pc" on a count of pieces.
 */
const TERMS: [RegExp, (match: RegExpExecArray) => Term | null][] = [
  // What stands between two shares: spaces, punctuation, "and".
  [/(?:[\s,;/&+|-]|and(?!\p{L}))+/iuy, () => null],
  // "60% gators", "60%g"
  [new RegExp(`${NUMBER}\\s*%\\s*${WHO}`, "iuy"), (m) => ({ who: eaterOf(m[2]), value: Number(m[1]), unit: "%" })],
  // "50% each", "50% ea"
  [new RegExp(`${NUMBER}\\s*%\\s*(?:each|ea)\\.?(?!\\p{L})`, "iuy"), (m) => ({ who: "each", value: Number(m[1]), unit: "%" })],
  // "3 pc gators", "5.5pc g"
  [new RegExp(`${NUMBER}\\s*${PIECES}\\s*${WHO}`, "iuy"), (m) => ({ who: eaterOf(m[2]), value: Number(m[1]), unit: "pc" })],
  // "gators 60%", "g: 60%"
  [new RegExp(`${WHO}\\s*:?\\s*${NUMBER}\\s*%`, "iuy"), (m) => ({ who: eaterOf(m[1]), value: Number(m[2]), unit: "%" })],
  // "gators 3 pc", "g: 5.5pcs"
  [new RegExp(`${WHO}\\s*:?\\s*${NUMBER}\\s*${PIECES}(?!\\p{L})`, "iuy"), (m) => ({ who: eaterOf(m[1]), value: Number(m[2]), unit: "pc" })],
];

/** The next share, or what stands between two, at a place in the brackets; null when it is neither. */
function termAt(inside: string, at: number): { term: Term | null; next: number } | null {
  for (const [pattern, read] of TERMS) {
    pattern.lastIndex = at;
    const match = pattern.exec(inside);
    if (match) return { term: read(match), next: pattern.lastIndex };
  }
  return null;
}

/** Percentages, and counts of pieces, each person was written down for. */
type Shape = { percent: WrittenShare; pieces: WrittenShare };

/**
 * What is in a pair of brackets as a share, or null when it is anything else:
 * every word in it has to be a share, a percentage from 0 to 100 or a count
 * of pieces, and naming the same person twice has to say the same thing.
 */
function shapeOf(inside: string): Shape | null {
  const shape: Shape = { percent: {}, pieces: {} };
  let named = false;
  for (let at = 0; at < inside.length; ) {
    const step = termAt(inside, at);
    if (!step) return null;
    at = step.next;
    const { term } = step;
    if (!term) continue;
    if (term.unit === "%" && term.value > 100) return null;
    const [into, other] = term.unit === "%" ? [shape.percent, shape.pieces] : [shape.pieces, shape.percent];
    for (const eater of term.who === "each" ? BOTH : [term.who]) {
      if (other[eater] !== undefined || (into[eater] !== undefined && into[eater] !== term.value)) return null;
      into[eater] = term.value;
      named = true;
    }
  }
  return named ? shape : null;
}

const insideOf = (match: RegExpMatchArray) => match[1] ?? match[2] ?? match[3] ?? "";

/** The text with what is in brackets blanked out, at the same length, so nothing in them cuts it. */
function blanked(text: string) {
  let depth = 0;
  let out = "";
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at];
    if ("([{".includes(char)) depth += 1;
    out += depth > 0 ? "\u0002" : char;
    if (")]}".includes(char) && depth > 0) depth -= 1;
  }
  return out;
}

/**
 * Where one part of a text ends and the next begins: a line break, or a mark
 * that cuts a line into dishes. An "and" after the mark is left on the part,
 * so taking the part takes it too.
 */
const PART_BETWEEN = new RegExp(String.raw`\r?\n|\s*[;；|｜,，、]\s*|\s*${NOT_A_STOP}\s*`, "giu");
/** What a part can start with that is not part of it: a list mark, an "and", a stray mark. */
const PART_LEAD = /^\s*(?:(?:[-*•·▪◦‣]|\d+[.)])\s+)?(?:(?:and|plus|&)\s+)*(?:[\s,;:+&/-]|\.(?!\d))*/i;

/**
 * Somewhere a share could be written: a pair of brackets, or a part that is
 * only a share. Taking it out starts at `from`: for a part, where the part
 * starts, with its list mark or "and".
 */
type Spot = { whole: string; inside: string; bare: boolean; at: number; from: number };

/** Every pair of brackets in a text, and every part of it that is only a share, in the order written. */
function spotsOf(text: string): Spot[] {
  const spots: Spot[] = [...text.matchAll(BRACKETS)].map((match) => ({
    whole: match[0], inside: insideOf(match), bare: false, at: match.index, from: match.index,
  }));
  let start = 0;
  for (const cut of [...blanked(text).matchAll(PART_BETWEEN), undefined]) {
    const part = text.slice(start, cut?.index ?? text.length);
    const lead = PART_LEAD.exec(part)?.[0].length ?? 0;
    const whole = part.slice(lead).replace(/[\s.,;:+&/-]+$/, "");
    if (whole && shapeOf(whole)) spots.push({ whole, inside: whole, bare: true, at: start + lead, from: start });
    if (cut) start = cut.index + cut[0].length;
  }
  return spots.sort((a, b) => a.at - b.at);
}

/** Marks left at either end of a dish or its name. A point before a digit starts a number, ".5 lb", and stays. */
const STRAY_MARKS = /^(?:[\s,;:+&/-]|\.(?!\d))+|[\s.,;:+&/-]+$/g;

/** Taken out where a share was, until the line it was on is tidied. */
const GAP = "\u0001";

/** Every place a share could be written in a text, in order, and whether to take each out. */
type Step = Spot & { take: boolean };
const stepsOf = (text: string, take: (whole: string) => boolean): Step[] =>
  spotsOf(text).map((spot) => ({ ...spot, take: take(spot.whole) }));

/**
 * The text with some of its shares taken out, and the lines they were on
 * tidied: no double spaces, and no comma left dangling or doubled. Every
 * place is passed over in order, the ones kept as well, so a share taken out
 * of one dish is never mistaken for the same words kept in another. A share
 * without brackets is only ever found as a part of its own, never inside
 * other words: "90% gluten free bread, 90% g" loses the second.
 */
function cutOut(text: string, steps: readonly Step[]) {
  if (!steps.some((step) => step.take)) return text;
  const parts = spotsOf(text).filter((spot) => spot.bare);
  let out = "";
  let done = 0;
  for (const { whole, bare, take } of steps) {
    const index = text.indexOf(whole, done);
    const spot = bare
      ? parts.find((part) => part.from >= done && part.whole === whole)
      : index < 0 ? undefined : { at: index, from: index };
    if (!spot) continue;
    out += take ? text.slice(done, spot.from) + GAP : text.slice(done, spot.at) + whole;
    done = spot.at + whole.length;
  }
  return (out + text.slice(done)).replace(/[^\r\n]*\u0001[^\r\n]*/g, (line) =>
    line
      .replaceAll(GAP, "")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/[ \t]+([,;，、；])/gu, "$1")
      .replace(/([,;，、；])(?:[ \t]*[,;，、；])+/gu, "$1")
      .replace(/[\s,;，、；]+$/u, "")
      .replace(/^[ \t]+/, ""));
}

/** A dish without anything shaped like a share, worked out or not: a part that is only a share, or one in brackets. */
const unshared = (dish: string) =>
  shapeOf(dish) ? "" : dish.replace(BRACKETS, (whole, ...inside: (string | undefined)[]) =>
    shapeOf(inside[0] ?? inside[1] ?? inside[2] ?? "") ? "" : whole).trim();

/** Words after a number that make it a measure, not a count: "250g", "12 inch", "2 l". */
const MEASURES = "inch(?:es)?|in|cm|mm|g|gr|grams?|kg|oz|ounces?|ml|cl|l|liters?|litres?|lbs?|pounds?|cups?|tbsp|tsp|pints?|fl|x";
/** How many of something a dish starts with: "8pc hongshaorou", "5 shengjianbao", "3 blue crabs". */
const COUNT = new RegExp(`^\\s*(\\d+(?:\\.\\d+)?)\\s*(?:${PIECES})?(?=[\\s,]|$)(?!\\s*(?:(?:${MEASURES})(?!\\p{L})|["%]))`, "iu");

function countOf(dish: string) {
  const count = Number(COUNT.exec(dish)?.[1] ?? 0);
  return count > 0 ? count : undefined;
}

const tenThousandth = (value: number) => Math.round(value * 10000) / 10000;

/** A dish as written: its words without its share, the share, and how many pieces it was when they were counted. */
export type DishShare = {
  name: string;
  share: WrittenShare | null;
  /** "8 pc", when a share was written in pieces and the dish had no count of its own. */
  quantity?: string;
  /** Where the share came from, as written: its brackets, or its part. */
  taken: string[];
};

/**
 * A dish as written: its words without the share, and the share. A share in
 * pieces is a part of the dish's count, "8pc hongshaorou (5.5pc gators)" or
 * "5 shengjianbao (3 pc g)", or of the count in its quantity box when it has
 * one; with neither, of the pieces both of you were written down for. Two
 * shares written with one dish, in brackets or as parts of their own, make
 * one share, the later saying the last word. A dish with no share, or none
 * that can be worked out, keeps every word.
 */
export function readDishShare(text: string, counted?: number): DishShare {
  const found = spotsOf(text)
    .map(({ whole, inside }) => ({ whole, shape: shapeOf(inside) }))
    .filter((spot): spot is { whole: string; shape: Shape } => spot.shape !== null);
  if (!found.length) return { name: text, share: null, taken: [] };
  const own = countOf(cutOut(text, stepsOf(text, (whole) => found.some((spot) => spot.whole === whole))));
  let share: WrittenShare = {};
  let quantity: string | undefined;
  const taken: string[] = [];
  for (const { whole, shape } of found) {
    const percent = { ...shape.percent };
    const pieces = Object.entries(shape.pieces) as [Eater, number][];
    if (pieces.length) {
      const of = counted ?? own ?? (pieces.length === 2 ? pieces[0][1] + pieces[1][1] : undefined);
      if (!of || pieces.some(([, count]) => count > of)) continue;
      for (const [eater, count] of pieces) percent[eater] = tenThousandth((count / of) * 100);
      if (counted === undefined) quantity = `${of} pc`;
    }
    share = { ...share, ...percent };
    taken.push(whole);
  }
  if (!taken.length) return { name: text, share: null, taken: [] };
  return {
    name: cutOut(text, stepsOf(text, (whole) => taken.includes(whole))).replace(STRAY_MARKS, ""),
    share,
    ...(quantity ? { quantity } : {}),
    taken,
  };
}

/** The description with every share written in it taken out: what an estimate is given to read. */
export function withoutShares(text: string) {
  return cutOut(text, splitDishText(text, Number.MAX_SAFE_INTEGER).flatMap((dish) => {
    // The same share reads the same way within one dish, so what was taken is known by its words.
    const { taken } = readDishShare(dish);
    return stepsOf(dish, (whole) => taken.includes(whole));
  }));
}

/**
 * The dishes in a description, in its order. Every word of it is in one of
 * them, so nothing typed is lost; blank gives none. Past the limit, the rest
 * share the last dish. Item expansion passes splitWords, and then also cuts
 * on "and", "plus", "+", "&" and "/". A dish never does, and never on "with".
 */
export function splitDishText(text: string, limit = 20, splitWords = false): string[] {
  const parts: string[] = [];
  const add = (raw: string, kept: string[]) => {
    const dish = show(raw, kept)
      .trim()
      .replace(/^(?:(?:and|plus|&)\s+)+/i, "")
      .replace(STRAY_MARKS, "");
    if (!dish) return;
    // "pizza, 12 inch" is one dish, said in two goes, and so is "pizza, (60% g)".
    const bare = unshared(dish);
    if (parts.length && (!bare || DETAIL.test(bare))) parts[parts.length - 1] += `, ${dish}`;
    else parts.push(dish);
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(LIST_MARK, "").trim();
    if (!line) continue;
    const kept: string[] = [];
    let guarded = hide(line, kept);
    guarded = guarded.replace(COMMA_IN_THE_NAME, (match) => `\u0000${kept.push(match) - 1}\u0000`);
    if (splitWords) {
      for (const name of ONE_ITEM)
        guarded = guarded.replace(name, (match) => `\u0000${kept.push(match) - 1}\u0000`);
    }
    for (const segment of guarded.split(LINE_BETWEEN)) {
      if (!splitWords) {
        add(segment, kept);
        continue;
      }
      const pieces = segment.split(WORD_BETWEEN);
      let item = pieces[0] ?? "";
      for (let index = 1; index < pieces.length; index += 2) {
        if (ON_IT.test(show(item, kept))) item += pieces[index] + pieces[index + 1];
        else {
          add(item, kept);
          item = pieces[index + 1];
        }
      }
      add(item, kept);
    }
  }
  if (parts.length <= limit) return parts;
  return [...parts.slice(0, limit - 1), parts.slice(limit - 1).join(", ")];
}

/** A dish cut from a description, without the share it was written with, and that share. */
export type WrittenDish = Omit<DishShare, "taken">;

/**
 * The dishes in a description, each with the share written with it, if any.
 * A dish that was only a share, with nothing left to eat, is left out.
 */
export function writtenDishes(text: string, limit = 20): WrittenDish[] {
  return splitDishText(text, limit)
    .map((dish) => {
      const { name, share, quantity } = readDishShare(dish);
      return { name, share, ...(quantity ? { quantity } : {}) };
    })
    .filter((dish) => dish.name !== "");
}
