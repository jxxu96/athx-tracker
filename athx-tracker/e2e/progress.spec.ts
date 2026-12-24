import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { PASSPHRASE } from "../playwright.config.ts";
import { chooseTheme } from "./theme.ts";
import { addDays } from "../lib/client.ts";
import { DEFAULT_SETTINGS } from "../lib/domain.ts";
import { previousWeek } from "../lib/protein-week.ts";
import { chooseType } from "./session-form.ts";

/** Pounds as the session form stores them. */
const kg = (lb: number) => Math.round((lb / 2.20462262) * 100) / 100;

type Lift = { name: string; kg: number; sets: number; reps: number };

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Passphrase").fill(PASSPHRASE);
  await page.getByRole("button", { name: "Open journal" }).click();
  await expect(page.getByRole("button", { name: "Session", exact: true })).toBeVisible();
}

async function logLifts(page: Page, sessions: { athlete: string; day: string; lifts: Lift[] }[]) {
  await page.evaluate(async (sessions) => {
    for (const { athlete, day, lifts } of sessions) {
      const response = await fetch("/api/records", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: crypto.randomUUID(), kind: "workout", athlete, day, title: "Lifts",
          category: "Strength", customCategory: "", seconds: 0, notes: "", segments: [],
          fatigue: 10, transition: 0, goal: null, context: "solo", lifts,
        }),
      });
      if (!response.ok) throw new Error(await response.text());
    }
  }, sessions);
}

/**
 * Reloads, and waits until this phone has asked for the other phone's bests
 * and kept the answer, so what it is told, or not told, is on screen.
 */
async function reopen(page: Page) {
  const [response] = await Promise.all([
    page.waitForResponse((answer) => new URL(answer.url()).pathname === "/api/bests"),
    page.reload(),
  ]);
  const { now } = (await response.json()) as { now: string };
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("athx-partner-bests") ?? "{}").since))
    .toBe(now);
}

const chooseLifts = (page: Page) =>
  page.getByRole("group", { name: "Progress view" })
    .getByRole("button", { name: "Main lifts", exact: true })
    .click();

/** Progress opens on Race day; these specs read its main lifts. */
async function openLifts(page: Page) {
  await page.getByRole("navigation", { name: "Sections" })
    .getByRole("button", { name: "Progress", exact: true })
    .click();
  await chooseLifts(page);
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
  // An empty journal and the settings as they come, so no other spec's
  // sessions or targets leak into these numbers.
  await page.evaluate(async (settings) => {
    const data = await fetch("/api/records").then((r) => r.json());
    for (const record of data.records as { id: string }[]) {
      await fetch("/api/records", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: record.id }),
      });
    }
    const { revision } = await fetch("/api/settings").then((r) => r.json());
    await fetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings, revision }),
    });
  }, DEFAULT_SETTINGS);
});

test("each main lift shows its start, latest, best and target, at the race's rep max", async ({ page }) => {
  await logLifts(page, [
    { athlete: "gators", day: "2026-03-02", lifts: [{ name: "Split jerk", kg: kg(135), sets: 5, reps: 3 }] },
    {
      athlete: "gators",
      day: "2026-04-06",
      lifts: [
        // The warm-up is not the day's figure.
        { name: "Split jerk", kg: kg(95), sets: 2, reps: 3 },
        { name: "Split jerk", kg: kg(160), sets: 1, reps: 1 },
        // A different lift, which must not stand in for the back squat.
        { name: "Front squat", kg: kg(200), sets: 3, reps: 3 },
      ],
    },
    { athlete: "gators", day: "2026-05-04", lifts: [{ name: "Split jerk", kg: kg(150), sets: 4, reps: 2 }] },
  ]);
  await page.reload();
  await openLifts(page);

  const jerk = page.getByRole("group", { name: "Gators split jerk" });
  await expect(jerk.getByRole("heading")).toHaveText("Split jerk · 1RM");
  // Each day at the most its sets show for one, never carried up, beside the set it comes from.
  await expect(jerk.getByRole("definition")).toContainText([
    "135 lb", "135 lb × 3", // start
    "150 lb", "150 lb × 2", // latest
    "160 lb", "160 lb × 1", // best
    "175 lb", "15 lb to go", // target
  ]);
  await expect(jerk.getByText("+25 lb since start · 91% of target · 3 sessions")).toBeVisible();
  // Pounds on screen are pounds alone, with no kilograms beside them.
  await expect(jerk).not.toContainText("kg");
  const total = page.getByRole("group", { name: "Gators total" });
  // The 175 lb jerk target is shoulder to overhead's, over the 135 lb press.
  await expect(total).toContainText("765 lb");
  await expect(total).not.toContainText("kg");
  const order = await jerk.locator("[data-progress-mark]").evaluateAll((nodes) =>
    nodes
      .map((node) => ({
        mark: node.getAttribute("data-progress-mark"),
        x: node.getBoundingClientRect().left,
      }))
      .sort((a, b) => a.x - b.x)
      .map((item) => item.mark),
  );
  expect(order).toEqual(["start", "latest", "best", "target"]);
  // Start is the light grey dot. Latest is an empty ring, best is that ring
  // hatched, and the target is solid in the athlete's colour.
  const paint = await jerk.locator("[data-progress-mark]").evaluateAll((nodes) =>
    nodes.map((node) => {
      const style = getComputedStyle(node);
      return {
        mark: node.getAttribute("data-progress-mark"),
        backgroundImage: style.backgroundImage,
        backgroundColor: style.backgroundColor,
        borderWidth: style.borderTopWidth,
        borderColor: style.borderTopColor,
        opacity: style.opacity,
      };
    }),
  );
  const face = Object.fromEntries(paint.map((item) => [item.mark, item]));
  expect(face.start.opacity).toBe("0.5");
  expect(face.start.borderWidth).toBe("0px");
  expect(face.start.backgroundImage).toBe("none");
  expect(face.latest.borderWidth).toBe("2px");
  expect(face.latest.borderColor).toBe("rgb(40, 118, 83)");
  expect(face.latest.backgroundImage).toBe("none");
  expect(face.latest.backgroundColor).not.toBe("rgb(40, 118, 83)");
  expect(face.best.borderWidth).toBe("2px");
  expect(face.best.borderColor).toBe("rgb(40, 118, 83)");
  expect(face.best.backgroundImage).toContain("linear-gradient");
  expect(face.target.borderWidth).toBe("0px");
  expect(face.target.backgroundImage).toBe("none");
  expect(face.target.backgroundColor).toBe("rgb(40, 118, 83)");

  // Gators' other targets are there before anything is logged against them.
  await expect(page.getByRole("group", { name: "Gators overhead press" }))
    .toContainText("Not logged yet · target 135 lb");
  await expect(
    page.getByRole("group", { name: "Gators overhead press" }).locator("[data-progress-mark]"),
  ).toHaveAttribute("data-progress-mark", "target");
  await expect(page.getByRole("group", { name: "Gators back squat" }).getByRole("heading"))
    .toHaveText("Back squat · 2RM");
  await expect(page.getByRole("group", { name: "Gators back squat" }))
    .toContainText("Not logged yet · target 255 lb");
  await expect(page.getByRole("group", { name: "Gators deadlift" }).getByRole("heading"))
    .toHaveText("Deadlift · 3RM");
  await expect(page.getByRole("group", { name: "Gators deadlift" }))
    .toContainText("Not logged yet · target 335 lb");
  await expect(page.getByRole("group", { name: "Hippos split jerk" }))
    .toContainText("Not logged yet · no target");
  // Hippos follows the push press in place of the overhead press.
  await expect(page.getByRole("group", { name: "Hippos push press" }))
    .toContainText("Not logged yet · no target");
  await expect(page.getByRole("group", { name: "Hippos overhead press" })).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Gators push press" })).toHaveCount(0);
});

test("a best carried down from fewer reps is marked apart from one lifted", async ({ page }) => {
  await logLifts(page, [
    { athlete: "hippos", day: "2026-03-02", lifts: [{ name: "Back squat", kg: kg(185), sets: 3, reps: 2 }] },
    // A single read as a 2RM: about 199 lb, worked out rather than lifted.
    { athlete: "hippos", day: "2026-04-06", lifts: [{ name: "Back squat", kg: kg(205), sets: 1, reps: 1 }] },
  ]);
  await page.reload();
  await openLifts(page);

  const squat = page.getByRole("group", { name: "Hippos back squat" });
  const best = squat.locator('[data-progress-mark="best"]');
  const lifted = squat.locator('[data-progress-mark="lifted"]');
  // The double actually lifted stands beside the estimate, each in its own column.
  await expect(squat.getByRole("term")).toHaveText(["Start", "Latest", "Best", /Est\. best/, "Target"]);
  await expect(squat.getByText("Estimated best")).toHaveClass(/sr-only/);
  await expect(squat.getByRole("definition")).toContainText(["185 lb", "185 lb × 2", "199.3 lb", "205 lb × 1"]);
  await expect(best).toHaveAttribute("data-estimated", "true");
  // A ring with a dot in the middle, not the hatched ring.
  expect(await best.evaluate((node) => getComputedStyle(node).backgroundImage)).toContain("radial-gradient");
  expect(await lifted.evaluate((node) => getComputedStyle(node).backgroundImage)).toContain("linear-gradient");

  // A heavier double is the best now, and it was lifted.
  await logLifts(page, [
    { athlete: "hippos", day: "2026-05-04", lifts: [{ name: "Back squat", kg: kg(200), sets: 2, reps: 2 }] },
  ]);
  await page.reload();
  await openLifts(page);
  await expect(squat.getByRole("term")).toHaveText(["Start", "Latest", "Best", "Target"]);
  await expect(squat.getByRole("definition")).toContainText(["200 lb", "200 lb × 2"]);
  await expect(best).not.toHaveAttribute("data-estimated");
  await expect(lifted).toHaveCount(0);
  expect(await best.evaluate((node) => getComputedStyle(node).backgroundImage)).toContain("linear-gradient");
});

test("a filled-in Progress tab is usable without sight, in both themes", async ({ page }) => {
  // The accessibility spec sees this tab empty, which draws none of the
  // figures, keys or meters.
  await logLifts(page, [
    { athlete: "gators", day: "2026-03-02", lifts: [{ name: "Deadlift", kg: kg(225), sets: 3, reps: 5 }] },
    { athlete: "gators", day: "2026-04-06", lifts: [{ name: "Deadlift", kg: kg(275), sets: 3, reps: 3 }] },
    { athlete: "hippos", day: "2026-04-06", lifts: [{ name: "Back squat", kg: kg(95), sets: 5, reps: 5 }] },
  ]);
  await page.reload();
  await openLifts(page);
  await expect(page.getByRole("group", { name: "Gators deadlift" })).toContainText("2 sessions");
  for (const theme of ["Light", "Dark"]) {
    await chooseTheme(page, theme as "Light" | "Dark");
    // Progress opens on Race day again after Setup.
    await chooseLifts(page);
    // Let colour transitions land before contrast is read.
    await page.waitForTimeout(500);
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    const described = violations.map(
      (v) => `${theme}: ${v.id} (${v.impact}) — ${v.help} [${v.nodes.length}]`,
    );
    expect(described, described.join("\n")).toEqual([]);
  }
});

test("a target set in Setup is what Progress measures against", async ({ page }) => {
  await logLifts(page, [
    { athlete: "hippos", day: "2026-03-02", lifts: [{ name: "Deadlift", kg: kg(135), sets: 3, reps: 3 }] },
  ]);
  await page.reload();
  await page.getByRole("button", { name: "Setup", exact: true }).click();

  const hippos = page.getByRole("group", { name: "Hippos", exact: true });
  // A target is the rep max the race asks for, and Setup says which.
  await hippos.getByLabel("Deadlift 3RM (lb)").fill("185");
  await expect(hippos.getByLabel("Back squat 2RM (lb)")).toBeVisible();
  // Hippos' press target is the push press; Gators' stays the overhead press.
  await expect(hippos.getByLabel("Overhead press 1RM (lb)")).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Gators", exact: true }).getByLabel("Push press 1RM (lb)"))
    .toHaveCount(0);
  await hippos.getByLabel("Push press 1RM (lb)").fill("95");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved", { exact: true })).toBeVisible();

  // Stored in kilograms, like every other weight.
  const stored = await page.evaluate(async () =>
    (await fetch("/api/settings").then((r) => r.json())).settings.liftTargets,
  );
  expect(stored.hippos.deadlift).toBe(kg(185));
  expect(stored.hippos.pushPress).toBe(kg(95));
  expect(stored.gators.splitJerk).toBeCloseTo(175 / 2.20462262, 6);

  await openLifts(page);
  const deadlift = page.getByRole("group", { name: "Hippos deadlift" });
  await expect(deadlift.getByRole("definition")).toContainText(["135 lb", "185 lb", "50 lb to go"]);
  await expect(deadlift).not.toContainText("kg");
  await expect(deadlift.getByText("73% of target")).toBeVisible();
  await expect(page.getByRole("group", { name: "Hippos push press" }))
    .toContainText("Not logged yet · target 95 lb");

  // The header's unit switch carries Setup's boxes across with it, and keeps
  // what was typed there and not yet saved.
  await page.getByRole("button", { name: "Setup", exact: true }).click();
  await hippos.getByLabel("Deadlift 3RM (lb)").fill("200");
  await page.getByRole("group", { name: "Weight unit" }).getByRole("button", { name: "kg", exact: true }).click();
  await expect(page.getByRole("group", { name: "Gators", exact: true }).getByLabel("Split jerk 1RM (kg)"))
    .toHaveValue("79.4");
  await expect(hippos.getByLabel("Deadlift 3RM (kg)")).toHaveValue("90.7");
  await expect.poll(async () =>
    page.evaluate(async () => (await fetch("/api/settings").then((r) => r.json())).settings.weightUnit),
  ).toBe("kg");

  // And every other screen follows it.
  await openLifts(page);
  await expect(deadlift.getByRole("definition")).toContainText(["61.2 kg", "83.9 kg", "22.7 kg to go"]);
  await expect(deadlift).not.toContainText("lb");
});

test("a start older than the loaded slice is in the figures without loading it", async ({ page }) => {
  // The app opens with the latest 400 entries. The first split jerk sits
  // behind them, and the server works Progress out over the whole journal.
  await logLifts(page, [
    { athlete: "gators", day: "2025-01-06", lifts: [{ name: "Split jerk", kg: kg(115), sets: 3, reps: 1 }] },
  ]);
  await page.evaluate(async () => {
    const meals = Array.from({ length: 400 }, () => ({
      id: crypto.randomUUID(), kind: "meal", athlete: "hippos", day: "2026-05-01",
      name: "Seeded meal", meal: "Lunch", source: "manual", assumptions: "",
      macros: { calories: 400, protein: 30, carbs: 40, fat: 12 },
    }));
    for (let i = 0; i < meals.length; i += 25) {
      await Promise.all(meals.slice(i, i + 25).map((meal) =>
        fetch("/api/records", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(meal),
        })));
    }
  });
  await page.reload();
  await openLifts(page);

  // Main lifts come from the server over the whole journal, so no banner there.
  await expect(page.getByText(/Using the latest/)).toHaveCount(0);
  for (const view of ["ATHX benchmarks", "Weekly review"]) {
    await page.getByRole("button", { name: view, exact: true }).click();
    await expect(page.getByText(/Using the latest 400 of 401 entries/)).toBeVisible();
  }
  await page.getByRole("button", { name: "Include the full journal" }).click();
  await expect(page.getByText(/Using the latest/)).toHaveCount(0);
  await page.getByRole("button", { name: "Main lifts", exact: true }).click();
  await expect(page.getByRole("group", { name: "Gators split jerk" }).getByRole("definition").first())
    .toHaveText("115 lb");
  await expect(page.getByText(/Using the latest/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Include the full journal" })).toHaveCount(0);
});

test("a lift's figure is the rep max its sets show, never carried up, beside the volume of each week", async ({ page }) => {
  const today = await page.evaluate(() =>
    new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()));
  await logLifts(page, [
    { athlete: "gators", day: today, lifts: [{ name: "Deadlift", kg: kg(225), sets: 3, reps: 5 }] },
  ]);
  await page.reload();
  await openLifts(page);
  const deadlift = page.getByRole("group", { name: "Gators deadlift" });
  // Five at 225 is a 225 lb 3RM, not the 239 lb a formula would carry it up to.
  await expect(deadlift.getByRole("definition")).toContainText(["225 lb", "225 lb × 5"]);
  // Three sets of five at 225 lb.
  await expect(deadlift.getByRole("img", { name: /^Gators deadlift weekly volume,.*3,375 lb$/ }))
    .toBeVisible();
  await expect(deadlift).not.toContainText("weeks shown");

  // Twelves are a 2RM of their own load, and their volume counts.
  await logLifts(page, [
    { athlete: "gators", day: today, lifts: [{ name: "Back squat", kg: kg(135), sets: 3, reps: 12 }] },
  ]);
  await page.reload();
  await openLifts(page);
  const squat = page.getByRole("group", { name: "Gators back squat" });
  await expect(squat.getByRole("definition")).toContainText(["135 lb", "135 lb × 12"]);
  await expect(squat.getByRole("img", { name: /^Gators back squat weekly volume,.*4,860 lb$/ }))
    .toBeVisible();
});

test("the hippo and the gator run their bars, with a bagel only through Wednesday", async ({ page }) => {
  // Wednesday and Thursday of a fixed week, so the bagel does not depend on
  // whichever day the suite happens to run.
  const wednesday = new Date(2026, 9, 28, 15, 0, 0);
  const thursday = new Date(2026, 9, 29, 15, 0, 0);
  await page.clock.install({ time: wednesday });
  const week = previousWeek("2026-10-28");
  const days = Array.from({ length: 7 }, (_, index) => addDays(week.start, index));
  await page.evaluate(async (days) => {
    const current = await fetch("/api/settings").then((response) => response.json());
    const saved = await fetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        revision: current.revision,
        settings: {
          ...current.settings,
          targets: {
            hippos: { calories: 2000, protein: 140, carbs: 200, fat: 70 },
            gators: { calories: 2200, protein: 160, carbs: 220, fat: 80 },
          },
          liftTargets: {
            ...current.settings.liftTargets,
            hippos: { ...current.settings.liftTargets.hippos, pushPress: 40 },
          },
        },
      }),
    });
    if (!saved.ok) throw new Error("settings");
    for (const day of days) {
      for (const meal of [
        { athlete: "hippos", protein: 40 },
        { athlete: "gators", protein: 160 },
      ]) {
        const response = await fetch("/api/records", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: crypto.randomUUID(), kind: "meal", athlete: meal.athlete, day,
            name: "Week protein", meal: "Lunch", source: "manual", assumptions: "",
            macros: { calories: 500, protein: meal.protein, carbs: 40, fat: 12 },
          }),
        });
        if (!response.ok) throw new Error(await response.text());
      }
    }
  }, days);

  await page.reload();
  await openLifts(page);

  const bagels = (name: "hippos" | "gators") =>
    page.locator(`[data-runner='${name}']`).evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("data-bagel")),
    );
  const hippos = await bagels("hippos");
  const gators = await bagels("gators");
  expect(hippos.length).toBeGreaterThan(0);
  expect(gators.length).toBeGreaterThan(0);
  expect(hippos.every((value) => value === "true")).toBe(true);
  expect(gators.every((value) => value === "false")).toBe(true);
  await expect(page.locator("[data-bagel='true'] [data-bagel-crown]")).not.toHaveCount(0);
  await expect(page.locator("[data-bagel='false'] [data-bagel-crown]")).toHaveCount(0);
  // The crown sits clear of the track's top edge, bounce included.
  const crownRoom = await page.locator("[data-bagel='true'] [data-bagel-crown]").first().evaluate((crown) => {
    const track = crown.closest("[data-runner]")!.getBoundingClientRect();
    return crown.getBoundingClientRect().top - track.top;
  });
  expect(crownRoom).toBeGreaterThan(4);

  const moving = page.locator("[data-runner='hippos']").first().locator(".athx-runner");
  await expect.poll(async () => moving.evaluate((element) => getComputedStyle(element).animationName)).toBe("athx-runner-slide");
  const start = await moving.boundingBox();
  await page.waitForTimeout(700);
  const later = await moving.boundingBox();
  expect(start).not.toBeNull();
  expect(later!.x).not.toBe(start!.x);
  // The trip is clipped to the line. A runner past the end must not widen the page.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

  await page.clock.setFixedTime(thursday);
  await page.reload();
  await openLifts(page);
  await expect(page.locator("[data-runner='hippos']")).not.toHaveCount(0);
  await expect(page.locator("[data-runner='gators']")).not.toHaveCount(0);
  await expect(page.locator("[data-bagel='true']")).toHaveCount(0);
});

test("a session that beats a lift's best says so when it is saved", async ({ page }) => {
  const yesterday = await page.evaluate(() => {
    const date = new Date();
    date.setDate(date.getDate() - 1);
    return new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  });
  await logLifts(page, [
    { athlete: "gators", day: yesterday, lifts: [{ name: "Back squat", kg: kg(185), sets: 3, reps: 5 }] },
  ]);
  await reopen(page);
  await page.getByRole("group", { name: "Logging for" }).getByRole("button", { name: "Gators" }).click();
  await page.getByRole("button", { name: "Session", exact: true }).click();
  await chooseType(page, "Strength");
  await page
    .locator("select")
    .filter({ has: page.locator('option[value="Back squat"]') })
    .first()
    .selectOption("Back squat");
  await page.getByRole("textbox", { name: "lb", exact: true }).fill("195");
  await page.getByRole("textbox", { name: "Sets", exact: true }).fill("3");
  await page.getByRole("textbox", { name: "Reps", exact: true }).fill("5");
  await page.getByRole("button", { name: "Save session" }).click();
  await expect(page.getByText("New best", { exact: true })).toBeVisible();
  await expect(page.getByText("Back squat 195 lb × 5, up from 185 lb × 5")).toBeVisible();
  // It was saved here, so this phone is not told of it again when it next opens.
  await reopen(page);
  await expect(page.getByText("Gators new PR", { exact: true })).toHaveCount(0);
  await expect(page.locator("[data-shooting-star]")).toHaveCount(0);
});

test("a best saved on the other phone flashes a star and a popup the next time this one opens", async ({ page }) => {
  const yesterday = await page.evaluate(() => {
    const date = new Date();
    date.setDate(date.getDate() - 1);
    return new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  });
  // A first log has nothing to beat, so it is no news.
  await logLifts(page, [
    { athlete: "hippos", day: yesterday, lifts: [{ name: "Deadlift", kg: kg(185), sets: 3, reps: 3 }] },
  ]);
  await reopen(page);
  await expect(page.getByText("Hippos new PR", { exact: true })).toHaveCount(0);
  // Sent as the other phone would, not through this phone's form.
  await logLifts(page, [
    { athlete: "hippos", day: yesterday, lifts: [{ name: "Deadlift", kg: kg(195), sets: 1, reps: 2 }] },
    { athlete: "hippos", day: yesterday, lifts: [{ name: "Deadlift", kg: kg(195), sets: 1, reps: 3 }] },
  ]);
  await reopen(page);
  await expect(page.getByText("Hippos new PR", { exact: true })).toBeVisible();
  // Beaten twice since this phone last looked, it is told once, at the better of the two.
  await expect(page.getByText("Deadlift, 195 lb × 3", { exact: true })).toBeVisible();
  await expect(page.getByText("Deadlift, 195 lb × 2", { exact: true })).toHaveCount(0);
  await expect(page.locator("[data-shooting-star]")).toHaveCount(1);
  // The star crosses once and is gone.
  await expect(page.locator("[data-shooting-star]")).toHaveCount(0, { timeout: 5_000 });
  // No close button in view, and a tap sends it away.
  const popup = page.locator("[data-sonner-toast]").filter({ hasText: "Hippos new PR" });
  await expect(popup.getByRole("button", { name: "Close toast" })).toBeHidden();
  await popup.click();
  await expect(popup).toHaveCount(0);
  // Told once.
  await reopen(page);
  await expect(page.getByText("Hippos new PR", { exact: true })).toHaveCount(0);
});
