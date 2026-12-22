import { expect, test, type Page } from "@playwright/test";
import { PASSPHRASE } from "../playwright.config.ts";
import { openDetails } from "./session-form.ts";

const meal = {
  name: "Background rice bowl", calories: 600, protein: 40, carbs: 65, fat: 20,
  assumptions: "One bowl of chicken and rice.", confidence: "medium",
};
const workout = {
  title: "Background deadlifts", category: "Strength", customCategory: "", notes: "", assumptions: "",
  elapsed: { hippos: 1200, gators: null }, stations: [],
  lifts: [{ name: "Deadlift", hippos: { kg: 60, sets: 3, reps: 5 },
    gators: { kg: null, sets: null, reps: null } }],
};
// Setup is the gear in the header; the rest are the bottom bar's tabs.
const section = (page: Page, name: string) =>
  (name === "Setup" ? page.locator("header") : page.getByRole("navigation", { name: "Sections" }))
    .getByRole("button", { name, exact: true });
const notice = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text });
const records = (page: Page) => page.evaluate(async () => (await fetch("/api/records").then(r => r.json())).records);
function gate() {
  let release = () => {};
  const waiting = new Promise<void>(resolve => { release = resolve; });
  return { waiting, release };
}

test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Passphrase").fill(PASSPHRASE);
  await page.getByRole("button", { name: "Open journal" }).click();
  await expect(section(page, "Today")).toHaveAttribute("aria-current", "page");
});

test("meal and session run concurrently across tabs and each popup opens its retained result", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const before = await records(page);
  const mealGate = gate();
  const sessionGate = gate();
  let mealCalls = 0;
  let sessionCalls = 0;
  await page.route("**/api/estimate", async route => {
    mealCalls++;
    await mealGate.waiting;
    await route.fulfill({ json: { estimate: meal, provider: "codex" } });
  });
  await page.route("**/api/workout-draft", async route => {
    sessionCalls++;
    await sessionGate.waiting;
    await route.fulfill({ json: { draft: workout } });
  });
  await section(page, "Session").click();
  await openDetails(page);
  await page.getByRole("group", { name: "Date" }).getByRole("button", { name: "Yesterday", exact: true }).click();
  await page.getByLabel("Workout description").fill("Deadlift 3 x 5 at 60 kg");
  await page.getByRole("button", { name: "Fill workout with AI", exact: true }).click();
  await expect.poll(() => sessionCalls).toBe(1);
  await section(page, "Meal").click();
  await page.getByLabel("Meal description").fill("Chicken and rice bowl");
  await page.getByRole("button", { name: "Estimate macros", exact: true }).click();
  await expect.poll(() => mealCalls).toBe(1);
  await section(page, "Log").click();
  await section(page, "Session").click();
  await expect(page.getByRole("button", { name: "Filling workout…", exact: true })).toBeDisabled();
  await section(page, "Meal").click();
  await expect(page.getByRole("button", { name: "Estimating…", exact: true })).toBeDisabled();
  await section(page, "Progress").click();
  mealGate.release();
  sessionGate.release();
  await expect(notice(page, "Meal estimate ready")).toBeVisible();
  await expect(notice(page, "Session estimate ready")).toBeVisible();
  await expect(section(page, "Progress")).toHaveAttribute("aria-current", "page");
  await expect(notice(page, "Meal estimate ready")).toHaveAttribute("data-mounted", "true");
  await expect(notice(page, "Session estimate ready")).toHaveAttribute("data-mounted", "true");
  await page.screenshot({ path: "test-results/background-estimates-mobile.png", animations: "disabled" });
  expect(await records(page)).toEqual(before);
  await notice(page, "Meal estimate ready").getByRole("button", { name: "View meal" }).click();
  await expect(page.getByLabel("Calories (kcal)")).toHaveValue("600");
  await expect(page.getByLabel("Meal description")).toHaveValue("Chicken and rice bowl");
  await expect(page.getByLabel("Assumptions")).toHaveValue(meal.assumptions);
  await notice(page, "Session estimate ready").getByRole("button", { name: "View session" }).click();
  await expect(page.getByLabel("Session", { exact: true })).toHaveValue(workout.title);
  await expect(page.getByLabel("Workout description")).toHaveValue("Deadlift 3 x 5 at 60 kg");
  await expect(page.getByLabel("Hippos elapsed time")).toHaveValue("20:00");
  await page.getByRole("button", { name: "Save session", exact: true }).click();
  await expect(section(page, "Today")).toHaveAttribute("aria-current", "page");
  await section(page, "Meal").click();
  await expect(page.getByLabel("Calories (kcal)")).toHaveValue("600");
  await section(page, "Session").click();
  await openDetails(page);
  await expect(page.getByRole("group", { name: "Date" }).getByRole("button", { name: "Today", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Workout description")).toHaveValue("");
  expect(mealCalls).toBe(1);
  expect(sessionCalls).toBe(1);
});

test("a workout fill reconnects after reload and stays with the draft when starting another session", async ({ page }) => {
  const before = await records(page);
  const jobIds = new Set<string>();
  let done = false;
  let statusChecks = 0;
  await page.route("**/api/workout-draft", route => {
    jobIds.add(route.request().postDataJSON().jobId);
    return route.fulfill(done ? { json: { draft: workout } } : { status: 202, json: { pending: true } });
  });
  await page.route("**/api/workout-draft?id=*", route => {
    expect(jobIds.has(new URL(route.request().url()).searchParams.get("id") ?? "")).toBe(true);
    if (++statusChecks === 1) return route.fulfill({ status: 503 });
    return route.fulfill({ json: done ? { draft: workout } : { pending: true } });
  });

  const description = page.getByLabel("Workout description");
  const title = page.getByLabel("Session", { exact: true });
  await section(page, "Session").click();
  await description.fill("Deadlift 3 x 5 at 60 kg");
  const accepted = page.waitForResponse(response =>
    response.url().endsWith("/api/workout-draft") && response.status() === 202);
  await page.getByRole("button", { name: "Fill workout with AI", exact: true }).click();
  await accepted;
  await expect.poll(() => statusChecks).toBeGreaterThanOrEqual(2);

  await page.reload();
  await section(page, "Session").click();
  await expect(page.getByRole("button", { name: "Filling workout…" })).toBeDisabled();
  await expect(description).toHaveValue("Deadlift 3 x 5 at 60 kg");

  await page.getByRole("button", { name: "New session", exact: true }).click();
  await description.fill("An unrelated session");
  done = true;
  await page.getByRole("button", { name: "Open draft: Untitled session" }).click();
  await expect(title).toHaveValue(workout.title);
  await expect(description).toHaveValue("Deadlift 3 x 5 at 60 kg");
  expect(jobIds.size).toBe(1);
  expect(await records(page)).toEqual(before);

  await page.reload();
  await section(page, "Session").click();
  await expect(title).toHaveValue(workout.title);
  await expect(page.getByRole("button", { name: "Fill workout with AI", exact: true })).toBeEnabled();
});

test("the workout fill API retains the result of a repeated job ID", async ({ page, request }) => {
  const id = await page.evaluate(() => crypto.randomUUID());
  expect((await request.get(`/api/workout-draft?id=${id}`)).status()).toBe(401);
  const result = await page.evaluate(async jobId => {
    const submit = () => fetch("/api/workout-draft", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId, description: "Deadlift 3 x 5 at 60 kg", athletes: ["hippos"], weightUnit: "kg" }),
    });
    const first = await submit();
    const lookup = () => fetch(`/api/workout-draft?id=${jobId}`).then(r => r.json());
    let result = await lookup();
    for (let i = 0; i < 40 && result.pending; i++) {
      await new Promise(resolve => setTimeout(resolve, 100));
      result = await lookup();
    }
    // The test gateway is unreachable. The failure is saved like a filled draft
    // and resubmitting this ID gets the stored answer.
    return { status: first.status, result, repeated: await submit().then(r => r.json()) };
  }, id);
  expect(result.status).toBe(202);
  expect(result.result.error).toContain("The estimator did not answer");
  expect(result.repeated).toEqual(result.result);
});

test("leaving Session stops dictation while keeping its words", async ({ page }) => {
  await page.addInitScript(() => {
    class Recognition {
      onresult?: (event: unknown) => void;
      onend?: () => void;
      start() { this.onresult?.({ results: [[{ transcript: "deadlift three sets of five" }]] }); }
      stop() { this.onend?.(); }
      abort() {}
    }
    Object.assign(window, { SpeechRecognition: Recognition });
  });
  await page.reload();
  await section(page, "Session").click();
  await page.getByRole("button", { name: "Dictate workout", exact: true }).click();
  await expect(page.getByRole("button", { name: "Stop dictation", exact: true })).toBeVisible();
  await section(page, "Meal").click();
  await section(page, "Session").click();
  await expect(page.getByRole("button", { name: "Dictate workout", exact: true })).toBeVisible();
  await expect(page.getByLabel("Workout description")).toHaveValue("deadlift three sets of five");
  await expect(page.getByLabel("Workout description")).toBeEnabled();
});

for (const kind of ["Meal", "Session"] as const) {
  const isMeal = kind === "Meal";
  const endpoint = isMeal ? "**/api/estimate" : "**/api/workout-draft";
  const description = isMeal ? "Meal description" : "Workout description";
  const fill = isMeal ? "Estimate macros" : "Fill workout with AI";

  test(`${kind} returning before completion keeps the request and suppresses the background popup`, async ({ page }) => {
    const pending = gate();
    let calls = 0;
    await page.route(endpoint, async route => {
      calls++;
      await pending.waiting;
      await route.fulfill({ json: isMeal ? { estimate: meal } : { draft: workout } });
    });
    await section(page, kind).click();
    await page.getByLabel(description).fill("A detailed description to estimate");
    await page.getByRole("button", { name: fill, exact: true }).click();
    await expect.poll(() => calls).toBe(1);
    await section(page, "Today").click();
    await section(page, kind).click();
    pending.release();
    await expect(page.getByLabel(isMeal ? "Meal" : "Session", { exact: true })).toHaveValue(isMeal ? meal.name : workout.title);
    await expect(notice(page, `${kind} estimate ready`)).toHaveCount(0);
    await section(page, "Setup").click();
    await section(page, kind).click();
    await expect(page.getByLabel(isMeal ? "Meal" : "Session", { exact: true })).toHaveValue(isMeal ? meal.name : workout.title);
    expect(calls).toBe(1);
  });

  test(`${kind} background failure offers a return action and preserves the description for retry`, async ({ page }) => {
    const pending = gate();
    await page.route(endpoint, async route => {
      await pending.waiting;
      await route.fulfill({ status: isMeal ? 503 : 200, json: { error: "Estimator unavailable" } });
    });
    await section(page, kind).click();
    await page.getByLabel(description).fill("Keep this description for retry");
    const requested = page.waitForRequest(endpoint);
    await page.getByRole("button", { name: fill, exact: true }).click();
    await requested;
    await section(page, "Today").click();
    pending.release();
    const popup = notice(page, `${kind} estimate failed`);
    await expect(popup).toContainText("Estimator unavailable");
    await popup.getByRole("button", { name: `View ${kind.toLowerCase()}` }).click();
    await expect(page.getByLabel(description)).toHaveValue("Keep this description for retry");
    await expect(page.locator("form").getByRole("alert")).toHaveText("Estimator unavailable");
    await page.route(endpoint, route => route.fulfill({ json: isMeal ? { estimate: meal } : { draft: workout } }));
    await page.getByRole("button", { name: fill, exact: true }).click();
    await expect(page.getByLabel(isMeal ? "Meal" : "Session", { exact: true })).toHaveValue(isMeal ? meal.name : workout.title);
  });
}

test("editing and saving a session keeps the pending meal estimate alive", async ({ page }) => {
  await page.evaluate(async () => {
    await fetch("/api/records", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      id: crypto.randomUUID(), kind: "workout", athlete: "hippos", day: "2026-10-20", title: "Edit while estimating",
      category: "Tennis", seconds: 3600, notes: "", segments: [], fatigue: 10, transition: 0, goal: null, context: "solo", lifts: [],
    }) });
  });
  await page.reload();
  const pending = gate();
  await page.route("**/api/estimate", async route => {
    await pending.waiting;
    await route.fulfill({ json: { estimate: meal } });
  });
  await section(page, "Meal").click();
  await page.getByLabel("Meal description").fill("Chicken and rice bowl");
  const requested = page.waitForRequest("**/api/estimate");
  await page.getByRole("button", { name: "Estimate macros", exact: true }).click();
  await requested;
  await section(page, "Log").click();
  await page.getByRole("listitem").filter({ hasText: "Edit while estimating" }).getByLabel("Edit entry").click();
  await page.getByRole("button", { name: "Update session", exact: true }).click();
  await expect(section(page, "Today")).toHaveAttribute("aria-current", "page");
  pending.release();
  await notice(page, "Meal estimate ready").getByRole("button", { name: "View meal" }).click();
  await expect(page.getByLabel("Calories (kcal)")).toHaveValue("600");
});

test("a meal refinement continues after closing the conversation and changing tabs", async ({ page }) => {
  const pending = gate();
  let calls = 0;
  await page.route("**/api/estimate", async route => {
    if (++calls === 2) await pending.waiting;
    await route.fulfill({ json: { estimate: { ...meal, calories: calls === 1 ? 600 : 450 } } });
  });
  await section(page, "Meal").click();
  await page.getByLabel("Meal description").fill("Chicken and rice bowl");
  await page.getByRole("button", { name: "Estimate macros", exact: true }).click();
  await page.getByRole("button", { name: "Reply to estimate" }).click();
  await page.getByLabel("Your reply").fill("Half the rice");
  await page.getByRole("button", { name: "Send & re-estimate" }).click();
  await expect.poll(() => calls).toBe(2);
  await page.getByRole("button", { name: "Back to meal" }).click();
  await section(page, "Log").click();
  pending.release();
  await notice(page, "Meal estimate ready").getByRole("button", { name: "View meal" }).click();
  await expect(page.getByLabel("Calories (kcal)")).toHaveValue("450");
  await page.getByRole("button", { name: "Reply to estimate" }).click();
  await expect(page.getByRole("log").getByText("Half the rice", { exact: true })).toBeVisible();
});

test("a tap on a popup sends just that one away, and a drag that is not a swipe leaves it", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const mealGate = gate();
  const sessionGate = gate();
  await page.route("**/api/estimate", async route => {
    await mealGate.waiting;
    await route.fulfill({ json: { estimate: meal, provider: "codex" } });
  });
  await page.route("**/api/workout-draft", async route => {
    await sessionGate.waiting;
    await route.fulfill({ json: { draft: workout } });
  });
  await section(page, "Session").click();
  await page.getByLabel("Workout description").fill("Deadlift 3 x 5 at 60 kg");
  await page.getByRole("button", { name: "Fill workout with AI", exact: true }).click();
  await section(page, "Meal").click();
  await page.getByLabel("Meal description").fill("Chicken and rice bowl");
  await page.getByRole("button", { name: "Estimate macros", exact: true }).click();
  await section(page, "Progress").click();
  mealGate.release();
  sessionGate.release();
  const mealNotice = notice(page, "Meal estimate ready");
  const sessionNotice = notice(page, "Session estimate ready");
  await expect(mealNotice).toHaveAttribute("data-mounted", "true");
  await expect(sessionNotice).toHaveAttribute("data-mounted", "true");
  // These two asked for their close button, so it stays in view.
  await expect(mealNotice.getByRole("button", { name: "Close toast" })).toBeVisible();

  // Sideways is no swipe for a popup at the top, and no tap either.
  const mealTitle = mealNotice.getByText("Meal estimate ready", { exact: true });
  // Hovered first, so the press lands once the popups have settled.
  await mealTitle.hover();
  const box = (await mealTitle.boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect(mealNotice).toHaveAttribute("data-swiping", "false");
  await expect(mealNotice).toHaveAttribute("data-removed", "false");

  await mealTitle.click();
  await expect(mealNotice).toHaveCount(0);
  await expect(section(page, "Progress")).toHaveAttribute("aria-current", "page");
  await expect(sessionNotice).toBeVisible();
  // Its own button still opens what it says.
  await sessionNotice.getByRole("button", { name: "View session" }).click();
  await expect(sessionNotice).toHaveCount(0);
  await expect(page.getByLabel("Session", { exact: true })).toHaveValue(workout.title);
  // Sent away, the meal's answer is still on its draft.
  await section(page, "Meal").click();
  await expect(page.getByLabel("Calories (kcal)")).toHaveValue("600");
});
