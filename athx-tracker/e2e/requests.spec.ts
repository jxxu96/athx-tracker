import { expect, test, type Browser, type Page } from "@playwright/test";
import { PASSPHRASE } from "../playwright.config.ts";

const log = (page: Page) =>
  page.locator("section").filter({ has: page.getByRole("heading", { name: "Requests" }) });
/** The box opens folded to its line. */
const open = (page: Page) => log(page).getByRole("button", { name: "Expand Requests" }).click();

/** Signs in and opens the Requests box, which opens folded. */
async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Passphrase").fill(PASSPHRASE);
  await page.getByRole("button", { name: "Open journal" }).click();
  await expect(page.getByRole("button", { name: "Today", exact: true })).toBeVisible();
  await open(page);
}

/** The other phone: its own browser, signed in on its own. */
async function otherPhone(browser: Browser, baseURL: string | undefined) {
  const context = await browser.newContext({ baseURL, serviceWorkers: "block" });
  const page = await context.newPage();
  await signIn(page);
  return { page, close: () => context.close() };
}

async function add(page: Page, text: string) {
  await log(page).getByRole("textbox", { name: "Request", exact: true }).fill(text);
  await log(page).getByRole("button", { name: "Add request" }).click();
  await expect(log(page).getByText(text, { exact: true })).toBeVisible();
}

test("ideas are logged at the bottom of Today and kept out of the Log", async ({ page }) => {
  await signIn(page);
  const requests = log(page);
  await expect(page.getByRole("heading", { name: "Last session" })).toHaveCount(0);
  await expect(page.locator("main h2").last()).toHaveText("Requests");
  await expect(requests.getByText("Nothing asked for yet.")).toBeVisible();
  await expect(requests.getByRole("button", { name: "Add request" })).toBeDisabled();

  const idea = requests.getByRole("textbox", { name: "Request" });
  await idea.fill("  Show keybinds in Setup  ");
  await requests.getByRole("button", { name: "Add request" }).click();
  await expect(requests.getByText("Show keybinds in Setup", { exact: true })).toBeVisible();
  await expect(idea).toHaveValue("");

  await page.getByRole("navigation", { name: "Sections" }).getByRole("button", { name: "Log", exact: true }).click();
  await expect(page.getByText("Show keybinds in Setup")).toHaveCount(0);

  await page.getByRole("navigation", { name: "Sections" }).getByRole("button", { name: "Today", exact: true }).click();
  await page.reload();
  await open(page);
  await expect(log(page).getByText("Show keybinds in Setup")).toBeVisible();

  await log(page).getByRole("button", { name: "Mark done: Show keybinds in Setup" }).click();
  await expect(log(page).getByRole("heading", { name: "Done" })).toBeVisible();
  await expect(log(page).getByRole("button", { name: "Reopen: Show keybinds in Setup" })).toBeVisible();

  await log(page).getByRole("button", { name: "Delete: Show keybinds in Setup" }).click();
  await log(page).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(log(page).getByText("Nothing asked for yet.")).toBeVisible();
  await expect(log(page).getByText("Show keybinds in Setup")).toHaveCount(0);
});

test("a request is edited where it stands, keeping its place and whether it is done", async ({ page }) => {
  await signIn(page);
  const requests = log(page);
  await requests.getByRole("textbox", { name: "Request" }).fill("Dark mode toggel");
  await requests.getByRole("button", { name: "Add request" }).click();
  await expect(requests.getByText("Dark mode toggel", { exact: true })).toBeVisible();
  await requests.getByRole("button", { name: "Mark done: Dark mode toggel" }).click();
  await expect(requests.getByRole("heading", { name: "Done" })).toBeVisible();

  // Escape leaves it as it was.
  await requests.getByRole("button", { name: "Edit: Dark mode toggel" }).click();
  const wording = requests.getByRole("textbox", { name: "Edit request" });
  await expect(wording).toBeFocused();
  await expect(wording).toHaveValue("Dark mode toggel");
  await wording.fill("Something else");
  await wording.press("Escape");
  await expect(wording).toHaveCount(0);
  await expect(requests.getByText("Dark mode toggel", { exact: true })).toBeVisible();

  // An empty wording cannot be saved.
  await requests.getByRole("button", { name: "Edit: Dark mode toggel" }).click();
  await wording.fill("   ");
  await expect(requests.getByRole("button", { name: "Save request" })).toBeDisabled();

  await wording.fill("  Dark mode toggle  ");
  await requests.getByRole("button", { name: "Save request" }).click();
  await expect(wording).toHaveCount(0);
  await expect(requests.getByText("Dark mode toggle", { exact: true })).toBeVisible();
  await expect(requests.getByText("Dark mode toggel")).toHaveCount(0);
  await expect(requests.getByRole("button", { name: "Reopen: Dark mode toggle" })).toBeVisible();

  await page.reload();
  await open(page);

  await expect(log(page).getByText("Dark mode toggle", { exact: true })).toBeVisible();
  await expect(log(page).getByText("Dark mode toggel")).toHaveCount(0);
  await expect(log(page).getByRole("button", { name: "Reopen: Dark mode toggle" })).toBeVisible();
  await expect(log(page).getByRole("textbox", { name: "Request", exact: true })).toHaveValue("");

  await log(page).getByRole("button", { name: "Delete: Dark mode toggle" }).click();
  await log(page).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(log(page).getByText("Nothing asked for yet.")).toBeVisible();
});

test("wording saved on one phone keeps a Done marked on the other meanwhile, and a request deleted there stays deleted", async ({ page, browser, baseURL }) => {
  await signIn(page);
  await add(page, "Weekly email digest");
  const other = await otherPhone(browser, baseURL);
  try {
    await expect(log(other.page).getByText("Weekly email digest", { exact: true })).toBeVisible();

    // This phone starts editing; the other marks it done before the save.
    await log(page).getByRole("button", { name: "Edit: Weekly email digest" }).click();
    await log(page).getByRole("textbox", { name: "Edit request" }).fill("Weekly digest by email");
    await log(other.page).getByRole("button", { name: "Mark done: Weekly email digest" }).click();
    await expect(log(other.page).getByRole("button", { name: "Reopen: Weekly email digest" })).toBeVisible();
    await log(page).getByRole("button", { name: "Save request" }).click();

    // Both stand: the new wording, still done, here and on the other phone.
    await expect(log(page).getByRole("button", { name: "Reopen: Weekly digest by email" })).toBeVisible();
    await other.page.reload();
    await open(other.page);
    await expect(log(other.page).getByRole("button", { name: "Reopen: Weekly digest by email" })).toBeVisible();

    // Done on one phone does not undo wording changed on the other, either.
    await log(other.page).getByRole("button", { name: "Edit: Weekly digest by email" }).click();
    await log(other.page).getByRole("textbox", { name: "Edit request" }).fill("Weekly digest, by email");
    await log(other.page).getByRole("button", { name: "Save request" }).click();
    await expect(log(other.page).getByText("Weekly digest, by email", { exact: true })).toBeVisible();
    await log(page).getByRole("button", { name: "Reopen: Weekly digest by email" }).click();
    await expect(log(page).getByRole("button", { name: "Mark done: Weekly digest, by email" })).toBeVisible();

    // Deleted on the other phone while this one edits: the save does not bring it back.
    await log(page).getByRole("button", { name: "Edit: Weekly digest, by email" }).click();
    await log(page).getByRole("textbox", { name: "Edit request" }).fill("Brought back?");
    await log(other.page).getByRole("button", { name: "Delete: Weekly digest, by email" }).click();
    await log(other.page).getByRole("button", { name: "Delete", exact: true }).click();
    await expect(log(other.page).getByText("Nothing asked for yet.")).toBeVisible();
    await log(page).getByRole("button", { name: "Save request" }).click();
    await expect(page.getByText("That request has been deleted.")).toBeVisible();
    await expect(log(page).getByText("Nothing asked for yet.")).toBeVisible();
    await page.reload();
    await open(page);
    await expect(log(page).getByText("Nothing asked for yet.")).toBeVisible();
    await expect(log(page).getByText("Brought back?")).toHaveCount(0);
  } finally {
    await other.close();
  }
});

test("a change made without a connection waits as only what changed, and joins the other phone's when sent", async ({ page, browser, baseURL }) => {
  await signIn(page);
  await add(page, "Rest timer");
  const other = await otherPhone(browser, baseURL);
  try {
    await page.route("**/api/records", (route) =>
      route.request().method() === "PATCH" ? route.abort("internetdisconnected") : route.continue());
    await log(page).getByRole("button", { name: "Mark done: Rest timer" }).click();
    await expect(page.getByText("Saved on this phone")).toBeVisible();
    await expect(log(page).getByRole("button", { name: "Reopen: Rest timer" })).toBeVisible();
    const waiting = page.getByRole("button", { name: "1 waiting to send. Send now" });
    await expect(waiting).toBeVisible();

    // Meanwhile the other phone rewords it.
    await expect(log(other.page).getByText("Rest timer", { exact: true })).toBeVisible();
    await log(other.page).getByRole("button", { name: "Edit: Rest timer" }).click();
    await log(other.page).getByRole("textbox", { name: "Edit request" }).fill("Rest timer between rounds");
    await log(other.page).getByRole("button", { name: "Save request" }).click();
    await expect(log(other.page).getByText("Rest timer between rounds", { exact: true })).toBeVisible();

    await page.unroute("**/api/records");
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page.getByText("A waiting entry was sent")).toBeVisible();
    await expect(waiting).toHaveCount(0);
    await expect(log(page).getByRole("button", { name: "Reopen: Rest timer between rounds" })).toBeVisible();
    await other.page.reload();
    await open(other.page);
    await expect(log(other.page).getByRole("button", { name: "Reopen: Rest timer between rounds" })).toBeVisible();

    await log(page).getByRole("button", { name: "Delete: Rest timer between rounds" }).click();
    await log(page).getByRole("button", { name: "Delete", exact: true }).click();
    await expect(log(page).getByText("Nothing asked for yet.")).toBeVisible();
  } finally {
    await other.close();
  }
});
