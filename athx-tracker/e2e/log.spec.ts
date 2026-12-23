import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import Database from "better-sqlite3";
import { RECENT_LIMIT, type Meal, type RecordItem, type Workout } from "../lib/domain.ts";
import { PASSPHRASE } from "../playwright.config.ts";

test.use({ viewport: { width: 390, height: 844 } });

test("Log search filters entries and reaches workouts beyond the recent slice", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Passphrase").fill(PASSPHRASE);
  await page.getByRole("button", { name: "Open journal" }).click();
  const log = page.getByRole("navigation", { name: "Sections" }).getByRole("button", { name: "Log", exact: true });
  await expect(log).toBeVisible();

  const meal: Meal = {
    id: "", kind: "meal", athlete: "gators", day: "2026-10-28", name: "Açaí bowl",
    meal: "Breakfast", source: "manual", assumptions: "",
    macros: { calories: 250, protein: 10, carbs: 30, fat: 10 },
  };
  const workout: Workout = {
    id: randomUUID(), kind: "workout", athlete: "hippos", day: "2026-09-10",
    title: "September strength", category: "Strength", customCategory: "", seconds: 0,
    notes: "", segments: [], fatigue: 10, transition: 0, goal: null, context: "solo",
    lifts: [{ name: "Offset handle deadlift", kg: 100, sets: 3, reps: 5 }],
  };
  const entries: RecordItem[] = [
    workout,
    { ...meal, id: randomUUID() },
    ...Array.from({ length: RECENT_LIMIT }, () => ({
      ...meal, day: "2026-10-27", name: "Filler lunch", id: randomUUID(),
    })),
  ];

  // Seed enough entries to exercise the real recent-record limit.
  const db = new Database(".playwright/athx-e2e.db", { fileMustExist: true });
  const insert = db.prepare("INSERT INTO records (id, kind, athlete, day, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)");
  const remove = db.prepare("DELETE FROM records WHERE id = ?");
  try {
    db.transaction(() => {
      for (const entry of entries) {
        insert.run(entry.id, entry.kind, entry.athlete, entry.day, JSON.stringify(entry), new Date().toISOString());
      }
    })();
    await page.reload();
    await log.click();
    const search = page.getByRole("searchbox", { name: "Search log" });

    // The local search still works when the request for older records fails.
    await page.route("**/api/records", (route) => route.abort("internetdisconnected"));
    await search.fill("  ACAI  ");
    await expect(page.getByText("Açaí bowl", { exact: true })).toBeVisible();
    const older = page.getByRole("button", { name: "Search older entries" });
    await expect(page.getByText(/No connection/)).toBeVisible();
    await search.fill("hippos DEADLIFT offset handle");
    await expect(page.getByText("No matches in entries on this device.")).toBeVisible();

    await page.unroute("**/api/records");
    await older.click();
    await expect(page.getByText("September strength", { exact: true })).toBeVisible();
    const kind = page.getByLabel("Filter by entry type");
    await kind.selectOption("meal");
    await expect(page.getByText("No entries match your search.")).toBeVisible();
    await page.getByRole("button", { name: "Clear search" }).click();
    await expect(search).toBeEmpty();
    await expect(search).toBeFocused();
    await expect(kind).toHaveValue("meal");
    await expect(page.getByRole("main").getByRole("status")).toHaveText(/^\d+ entries$/);
  } finally {
    db.transaction(() => {
      for (const entry of entries) remove.run(entry.id);
    })();
    db.close();
  }
});
