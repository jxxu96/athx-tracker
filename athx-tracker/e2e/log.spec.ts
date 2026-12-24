import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Meal, Workout } from "../lib/domain.ts";
import { PASSPHRASE } from "../playwright.config.ts";

test.use({ viewport: { width: 390, height: 844 }, actionTimeout: 5000 });

test("Log search filters entries and reaches workouts beyond the recent slice", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Passphrase").fill(PASSPHRASE);
  await page.getByRole("button", { name: "Open journal" }).click();
  const log = page.getByRole("navigation", { name: "Sections" }).getByRole("button", { name: "Log", exact: true });
  await expect(log).toBeVisible();

  const meal: Meal = {
    id: randomUUID(), kind: "meal", athlete: "gators", day: "2026-10-28", name: "Açaí bowl",
    meal: "Breakfast", source: "manual", assumptions: "",
    macros: { calories: 250, protein: 10, carbs: 30, fat: 10 },
  };
  const workout: Workout = {
    id: randomUUID(), kind: "workout", athlete: "hippos", day: "2026-09-10",
    title: "September strength", category: "Strength", customCategory: "", seconds: 0,
    notes: "", segments: [], fatigue: 10, transition: 0, goal: null, context: "solo",
    lifts: [{ name: "Offset handle deadlift", kg: 100, sets: 3, reps: 5 }],
  };
  // Load a small recent slice without adding filler to the suite's shared journal.
  await page.route(/\/api\/records\?limit=\d+$/, (route) =>
    route.fulfill({ json: { records: [meal], total: 2 } }));
  let offline = true;
  await page.route("**/api/records", (route) => offline
    ? route.abort("internetdisconnected")
    : route.fulfill({ json: { records: [meal, workout], total: 2 } }));
  await page.getByRole("button", { name: "Refresh from the server" }).click();
  await log.click();
  await expect(page.getByText("Açaí bowl", { exact: true })).toBeVisible();
  await expect(page.getByText("September strength", { exact: true })).toHaveCount(0);

  const search = page.getByRole("searchbox", { name: "Search log" });
  await search.fill("  ACAI  ");
  await expect(page.getByText("Açaí bowl", { exact: true })).toBeVisible();
  // The notice covers the clear button at this width, and stays for as long as
  // the pointer rests on it, which a later click could leave it doing.
  const notice = page.getByText(/No connection/);
  await notice.click();
  await expect(notice).toHaveCount(0);
  await search.fill("hippos DEADLIFT offset handle");
  await expect(page.getByText("No matches in entries on this device.")).toBeVisible();

  offline = false;
  await page.getByRole("button", { name: "Search older entries" }).click();
  await expect(page.getByText("September strength", { exact: true })).toBeVisible();
  const kind = page.getByLabel("Filter by entry type");
  await kind.selectOption("meal");
  await expect(page.getByText("No entries match your search.")).toBeVisible();
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(search).toBeEmpty();
  await expect(search).toBeFocused();
  await expect(kind).toHaveValue("meal");
  await expect(page.getByRole("main").getByRole("status")).toHaveText("1 entry");
});
