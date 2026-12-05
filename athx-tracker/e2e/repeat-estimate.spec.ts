import { expect, test, type Page } from "@playwright/test";
import { PASSPHRASE } from "../playwright.config.ts";
import { repeatKey } from "../lib/repeat-estimate.ts";

/*
 * The gateway points at nothing in these runs, so an estimate that reaches
 * the server unmocked can only succeed by reusing a past meal's figures.
 */

async function openMeal(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Passphrase").fill(PASSPHRASE);
  await page.getByRole("button", { name: "Open journal" }).click();
  await page.getByRole("button", { name: "Meal", exact: true }).click();
}

/** The key the server makes, with whatever food notes another spec left in Setup. */
async function keyOf(page: Page, words: string) {
  const notes = await page.evaluate(async () => {
    const body = await fetch("/api/settings").then((response) => response.json());
    return String(body.settings?.foodNotes ?? "");
  });
  return repeatKey(words, notes);
}

const savedMeal = (page: Page) =>
  page.waitForRequest((request) => request.url().endsWith("/api/records") && request.method() === "POST");

test("a meal described exactly as one already estimated reuses its figures, until a fresh estimate is asked for", async ({ page }) => {
  await openMeal(page);
  const words = "Repeat spec: 2 eggs, toast";
  const key = await keyOf(page, words);
  await page.evaluate(async (estimatedFrom) => {
    const response = await fetch("/api/records", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: crypto.randomUUID(), kind: "meal", athlete: "hippos", day: "2019-06-01", time: "08:00",
        name: "Eggs on toast", meal: "Breakfast",
        macros: { calories: 333, protein: 19, carbs: 27, fat: 16, fiber: 2, alcohol: 0 },
        source: "grok", assumptions: "2 large eggs [143 kcal, 13P, 1C, 10F]\n\nToast [190 kcal, 6P, 26C, 6F, 2 fiber]",
        estimator: "average", estimatedFrom,
      }),
    });
    if (!response.ok) throw new Error(await response.text());
  }, { key, confidence: "medium" });

  const asked: Record<string, unknown>[] = [];
  await page.route("**/api/estimate", async (route) => {
    const body = route.request().postDataJSON();
    asked.push(body);
    if (!body.fresh) return route.fallback();
    await route.fulfill({
      json: {
        estimate: {
          name: "Eggs and toast", calories: 360, protein: 20, carbs: 30, fat: 17, fiber: 2, alcohol: 0,
          assumptions: "2 large eggs [150 kcal, 13P, 1C, 10F]\n\nToast [210 kcal, 7P, 29C, 7F, 2 fiber]",
          confidence: "high",
        },
        provider: "codex",
      },
      headers: { "X-Athx-Repeat-Key": key },
    });
  });

  // Case, spacing and a closing full stop are not the food.
  await page.getByLabel("Meal description").fill("Repeat spec: 2 Eggs,   toast.");
  await page.getByRole("button", { name: "Estimate macros", exact: true }).click();
  await expect(page.getByLabel("Calories (kcal)")).toHaveValue("333");
  await expect(page.getByText("Described exactly as Eggs on toast, logged Sat 1 Jun: its figures are used, and no estimator was asked.")).toBeVisible();
  await expect(page.getByLabel("Assumptions")).toHaveValue(/Toast \[190 kcal/);

  await page.getByRole("button", { name: "Estimate fresh" }).click();
  await expect(page.getByLabel("Calories (kcal)")).toHaveValue("360");
  await expect(page.getByText(/^Described exactly as/)).toHaveCount(0);
  expect(asked.map((body) => body.fresh ?? false)).toEqual([false, true]);

  const saved = savedMeal(page);
  await page.getByRole("button", { name: "Save meal", exact: true }).click();
  const record = (await saved).postDataJSON();
  expect(record.source).toBe("grok");
  expect(record.estimatedFrom).toEqual({ key, confidence: "high" });
});

test("a reply is saved with the meal, and its words are then estimated again rather than reused", async ({ page }) => {
  await openMeal(page);
  const words = "Repeat spec: oats with whey";
  const key = await keyOf(page, words);
  const answer = (calories: number) => ({
    name: "Oats with whey", calories, protein: 35, carbs: 60, fat: 9, fiber: 8, alcohol: 0,
    assumptions: `Oats and a scoop of whey [${calories} kcal, 35P, 60C, 9F, 8 fiber]`, confidence: "medium",
  });
  let answers = 0;
  await page.route("**/api/estimate", async (route) => {
    answers += 1;
    await route.fulfill({ json: { estimate: answer(answers === 1 ? 470 : 520) }, headers: { "X-Athx-Repeat-Key": key } });
  });
  await page.getByLabel("Meal description").fill(words);
  await page.getByRole("button", { name: "Estimate macros", exact: true }).click();
  await expect(page.getByLabel("Calories (kcal)")).toHaveValue("470");
  await page.getByRole("button", { name: "Reply to estimate" }).click();
  await page.getByLabel("Your reply").fill("It was a heaped scoop.");
  await page.getByRole("dialog").getByRole("button", { name: "Send & re-estimate" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Done, back to meal" }).click();
  await expect(page.getByLabel("Calories (kcal)")).toHaveValue("520");

  const saved = savedMeal(page);
  await page.getByRole("button", { name: "Save meal", exact: true }).click();
  expect((await saved).postDataJSON().estimatedFrom).toEqual({ key, confidence: "medium", replied: true });
  await expect(page.getByText(/^Meals? saved/)).toBeVisible();

  // The latest meal of these words was changed by a reply, so the server
  // asks the estimator, which is not there.
  await page.unroute("**/api/estimate");
  await page.getByRole("button", { name: "Meal", exact: true }).click();
  await page.getByLabel("Meal description").fill(words);
  await page.getByRole("button", { name: "Estimate macros", exact: true }).click();
  await expect(page.getByText("The estimator did not answer. Check it is running, or enter the macros by hand.").first()).toBeVisible();
  await expect(page.getByLabel("Calories (kcal)")).toHaveValue("");
});
