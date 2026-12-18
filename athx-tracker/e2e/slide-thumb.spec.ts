import { expect, test, type Locator, type Page } from "@playwright/test";
import { PASSPHRASE } from "../playwright.config.ts";
import { openSetup } from "./theme.ts";

// The chosen one of a row of choices is marked by a box that slides to it:
// the switches on a grey track, and the bottom bar, where it is drawn around
// the tab's icon and name (components/slide-thumb.tsx).

test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Passphrase").fill(PASSPHRASE);
  await page.getByRole("button", { name: "Open journal" }).click();
  await expect(page.getByRole("button", { name: "Today", exact: true })).toBeVisible();
});

const sections = (page: Page) => page.getByRole("navigation", { name: "Sections" });
const loggingFor = (page: Page) => page.locator("header").getByRole("group", { name: "Logging for" });
const thumbOf = (row: Locator) => row.locator(":scope > .athx-slide-thumb");

/** Where the marker is, once it has stopped. */
async function settled(thumb: Locator) {
  await expect.poll(() => thumb.evaluate((el) => el.getAnimations().length)).toBe(0);
  return thumb.boundingBox();
}

/** The marker covers this, to within a pixel. */
async function expectOver(thumb: Locator, target: Locator) {
  const [at, want] = [await settled(thumb), await target.boundingBox()];
  expect(at && want).toBeTruthy();
  for (const key of ["x", "y", "width", "height"] as const) {
    expect(Math.abs(at![key] - want![key]), key).toBeLessThanOrEqual(1);
  }
}

/** Chooses it from a script and reports whether the marker set off on a slide. */
const slides = async (thumb: Locator, button: Locator) =>
  button.evaluate(async (el, thumbEl) => {
    (el as HTMLElement).click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    return (thumbEl as HTMLElement)
      .getAnimations()
      .some((animation) => (animation as CSSTransition).transitionProperty === "transform");
  }, await thumb.elementHandle());

test("the bottom bar's box slides around the current tab, and leaves while Setup is open", async ({ page }) => {
  const nav = sections(page);
  const thumb = thumbOf(nav);
  const hug = (name: string) => nav.getByRole("button", { name, exact: true }).locator("[data-slide-hug]");

  await expectOver(thumb, hug("Today"));
  expect(await slides(thumb, nav.getByRole("button", { name: "Meal", exact: true }))).toBe(true);
  await expect(nav.getByRole("button", { name: "Meal", exact: true })).toHaveAttribute("aria-current", "page");
  await expectOver(thumb, hug("Meal"));

  await openSetup(page);
  await expect(thumb).not.toHaveAttribute("data-shown");
  await nav.getByRole("button", { name: "Progress", exact: true }).click();
  await expect(thumb).toHaveAttribute("data-shown");
  await expectOver(thumb, hug("Progress"));
});

test("on a 320 px phone the longest tab name fits inside its box", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const progress = sections(page).getByRole("button", { name: "Progress", exact: true });
  await progress.click();
  const hug = progress.locator("[data-slide-hug]");
  const [inner, outer] = await hug.evaluate((el) => [el.scrollWidth, el.clientWidth]);
  expect(inner).toBeLessThanOrEqual(outer);
  const [box, cell] = [await hug.boundingBox(), await progress.boundingBox()];
  expect(box!.x).toBeGreaterThanOrEqual(cell!.x);
  expect(box!.x + box!.width).toBeLessThanOrEqual(cell!.x + cell!.width);
  await expectOver(thumbOf(sections(page)), hug);
});

test("the header's switches slide, and the ring goes with whoever is chosen", async ({ page }) => {
  const row = loggingFor(page);
  const thumb = thumbOf(row);
  const hippos = row.getByRole("button", { name: "Hippos" });
  const gators = row.getByRole("button", { name: "Gators" });
  await hippos.click();
  await expectOver(thumb, hippos);
  await expect(thumb).toHaveAttribute("data-athlete-outline", "hippos");

  expect(await slides(thumb, gators)).toBe(true);
  await expect(gators).toHaveAttribute("aria-pressed", "true");
  await expect(thumb).toHaveAttribute("data-athlete-outline", "gators");
  await expectOver(thumb, gators);
  // The marker is the only fill: the chosen button's own is taken away, and
  // its name keeps its colour.
  await expect(gators).toHaveCSS("background-image", "none");
  await expect(gators).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(gators).not.toHaveCSS("color", await hippos.evaluate((el) => getComputedStyle(el).color));
  await hippos.click();

  const units = page.getByRole("group", { name: "Weight unit" });
  const kg = units.getByRole("button", { name: "kg", exact: true });
  const lb = units.getByRole("button", { name: "lb", exact: true });
  const was = (await lb.getAttribute("aria-pressed")) === "true" ? lb : kg;
  const other = was === lb ? kg : lb;
  expect(await slides(thumbOf(units), other)).toBe(true);
  await expectOver(thumbOf(units), other);
  await was.click();
  await expectOver(thumbOf(units), was);
});

test("with nothing chosen the marker is gone, and it comes back where it belongs", async ({ page }) => {
  await page.getByRole("group", { name: "Fuel range" }).getByRole("button", { name: "Pick day for fuel" }).click();
  await page.getByRole("checkbox", { name: "Custom window" }).check();
  const presets = page.getByRole("group", { name: "Custom window presets" });
  const thumb = thumbOf(presets);
  const quarter = presets.getByRole("button", { name: "1Q" });
  await quarter.click();
  await expect(quarter).toHaveAttribute("aria-pressed", "true");
  await expectOver(thumb, quarter);
  // A date typed over a preset's no longer reads as that preset.
  await page.getByLabel("Start date", { exact: true }).fill("2020-01-01");
  await expect(presets.locator('[aria-pressed="true"]')).toHaveCount(0);
  await expect(thumb).not.toHaveAttribute("data-shown");
  await quarter.click();
  await expect(thumb).toHaveAttribute("data-shown");
  await expectOver(thumb, quarter);
});
