import { expect, test, type Page } from "@playwright/test";
import { DEFAULT_SETTINGS, METCON, formatTime, projectWorkout, type Workout } from "../lib/domain.ts";
import { STATIONS } from "../lib/exercises.ts";
import { PASSPHRASE } from "../playwright.config.ts";
import { chooseType, expectType, openDetails } from "./session-form.ts";
import { openSetup } from "./theme.ts";

// These cover the paths that have actually broken. Every bug that reached the
// user in this app was wiring or rendering, which the unit tests cannot see:
// a panel asking for something it gave no way to provide, a preset writing
// over what had been typed, a control showing one theme while the page showed
// another.

const CATEGORIES = ["MetCon", "Strength", "Endurance", "Mixed", "Solidcore", "Tennis", "Other"];

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Passphrase").fill(PASSPHRASE);
  await page.getByRole("button", { name: "Open journal" }).click();
  await expect(page.getByRole("button", { name: "Session", exact: true })).toBeVisible();
}

const openSession = async (page: Page) => {
  await page.getByRole("button", { name: "Session", exact: true }).click();
  await expect(page.getByRole("group", { name: "Type", exact: true })).toBeVisible();
};

/**
 * Today repeats the last session's athlete, type and date, so a locator that
 * finds an entry does not prove the Log is showing. This waits for something
 * only the Log has, which matters most for assertions that something is
 * absent: those pass or fail on whichever page happens to be up.
 */
const openLog = async (page: Page) => {
  await page.getByRole("button", { name: "Log", exact: true }).click();
  await expect(
    page.locator("select").filter({ has: page.locator('option[value="workout"]') }),
  ).toHaveCount(1);
};

const elapsed = (page: Page) => page.getByLabel(/elapsed time$/);

// The title field is labelled "Session" and the lift load by its unit.
const title = (page: Page) => page.getByLabel("Session", { exact: true });

const formatButton = (page: Page, name: "Hippos" | "Gators" | "Both") =>
  page.getByRole("group", { name: "Athlete" }).getByRole("button", { name });

const athlete = (page: Page, name: string) =>
  page.getByRole("group", { name: "Logging for" }).getByRole("button", { name });

const sessions = (page: Page) =>
  page.evaluate(async () => {
    const data = await fetch("/api/records").then((r) => r.json());
    return (data.records as { athlete: string; context: string; day: string }[])
      .map((record) => `${record.athlete}:${record.context}:${record.day}`)
      .sort();
  });

test.beforeEach(async ({ page }) => {
  await signIn(page);
  // Each spec starts with an empty journal. Sharing one meant a spec looking
  // for "a Tennis session" found the one another spec had saved, and failed
  // over the suite rather than over the app.
  await page.evaluate(async () => {
    const data = await fetch("/api/records").then((r) => r.json());
    for (const record of data.records as { id: string }[]) {
      await fetch("/api/records", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: record.id }),
      });
    }
  });
  // And with the settings as they come. Clearing only the journal left the
  // bodyweight another spec file had set, and these files run in name order,
  // so whether a spec saw one depended on which letter its file started with.
  await page.evaluate(async (settings) => {
    const { revision } = await fetch("/api/settings").then((r) => r.json());
    await fetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings, revision }),
    });
  }, DEFAULT_SETTINGS);
  await page.reload();
});

test("no category asks for a station it gives you no way to add", async ({ page }) => {
  await openSession(page);
  for (const category of CATEGORIES) {
    await chooseType(page, category);
    const emptyPanel = page.getByText("No stations yet");
    if (await emptyPanel.isVisible()) {
      await expect(
        page.getByRole("button", { name: "Station", exact: true }),
        `${category} shows an empty station panel with no way to fill it`,
      ).toBeVisible();
    }
  }
});

test("a preset fills in the session in one tap", async ({ page }) => {
  await openSession(page);
  await page.getByRole("button", { name: "Solidcore 50m" }).click();
  await expectType(page, "Solidcore");
  await expect(elapsed(page).first()).toHaveValue("50:00");
  await expect(title(page)).toHaveValue("Solidcore");

  await page.getByRole("button", { name: "Tennis 60m" }).click();
  await expectType(page, "Tennis");
  await expect(elapsed(page).first()).toHaveValue("60:00");
  await expect(title(page)).toHaveValue("Tennis");
});

test("a second preset corrects the first rather than leaving it behind", async ({ page }) => {
  await openSession(page);
  await page.getByRole("button", { name: "Solidcore 50m" }).click();
  await expect(title(page)).toHaveValue("Solidcore");
  await page.getByRole("button", { name: "Tennis 60m" }).click();
  // The bug: this saved a tennis session called Solidcore.
  await expect(title(page)).toHaveValue("Tennis");
  await expect(elapsed(page).first()).toHaveValue("60:00");
});

test("a preset does not write over what you typed", async ({ page }) => {
  await openSession(page);
  await openDetails(page);
  await title(page).fill("Doubles with Sam");
  await elapsed(page).first().fill("38:00");
  await page.getByRole("button", { name: "Solidcore 50m" }).click();
  await expect(title(page)).toHaveValue("Doubles with Sam");
  await expect(elapsed(page).first()).toHaveValue("38:00");
});

test("leaving a preset takes back what its tap filled in, and nothing else", async ({ page }) => {
  await athlete(page, "Gators").click();
  await openSession(page);
  await page.getByRole("button", { name: "Tennis 60m" }).click();
  await expect(elapsed(page)).toHaveValue("60:00");
  // Otherwise a strength session reached by way of Tennis is an hour called Tennis.
  await chooseType(page, "Strength");
  await expect(elapsed(page)).toHaveValue("");
  await expect(title(page)).toHaveValue("");

  // An hour you typed is yours, whichever types you pass through.
  await elapsed(page).fill("60:00");
  await page.getByRole("button", { name: "Tennis 60m" }).click();
  await chooseType(page, "Strength");
  await expect(elapsed(page)).toHaveValue("60:00");
  await expect(title(page)).toHaveValue("");
});

test("a tap on the wrong type does not cost the stations you filled", async ({ page }) => {
  await athlete(page, "Gators").click();
  await openSession(page);
  await chooseType(page, "MetCon");
  await page.getByLabel("Done (cal)").first().fill("40");
  await chooseType(page, "Tennis");
  await expect(page.getByLabel("Done (cal)")).toHaveCount(0);
  await chooseType(page, "MetCon");
  await expect(page.getByLabel("Done (cal)").first()).toHaveValue("40");
  // Tapping the type already chosen changes nothing.
  await chooseType(page, "MetCon");
  await expect(page.getByLabel("Done (cal)").first()).toHaveValue("40");
});

test("stations set aside come back in the unit chosen meanwhile", async ({ page }) => {
  await athlete(page, "Gators").click();
  await openSession(page);
  const unitSwitch = page.getByRole("group", { name: "Weight unit" });
  await unitSwitch.getByRole("button", { name: "lb" }).click();
  await chooseType(page, "MetCon");
  await page.getByLabel("Done (cal)").first().fill("40");
  await page.getByLabel("Gators DB bench press load").fill("45");
  // Left at the standard, which each unit's rack rounds in its own way.
  const standard = page.getByLabel("Gators DB ground to overhead load");
  await expect(standard).toHaveValue("35");
  await chooseType(page, "Strength");
  await unitSwitch.getByRole("button", { name: "kg" }).click();
  await chooseType(page, "MetCon");
  await expect(page.getByLabel("Done (cal)").first()).toHaveValue("40");
  await expect(page.getByLabel("Gators DB bench press load")).toHaveValue("20.4");
  await expect(standard).toHaveValue("15");
});

test("the details line says when and what, and a note is a tap away", async ({ page }) => {
  await athlete(page, "Gators").click();
  await openSession(page);
  await expect(page.getByRole("group", { name: "Date" })).toHaveCount(0);
  await openDetails(page);
  await page.getByRole("button", { name: "Yesterday", exact: true }).click();
  await page.getByLabel("Time of day").fill("07:45");
  await title(page).fill("Easy hour");
  await page.locator("form").getByRole("button", { name: /\bDone$/ }).click();
  await expect(page.getByRole("button", { name: /^Yesterday, 07:45 · Easy hour/ })).toBeVisible();

  await expect(page.getByLabel("Notes", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(page.getByLabel("Notes", { exact: true })).toBeFocused();
  await page.keyboard.type("Windy");
  await page.getByRole("button", { name: "Tennis 60m" }).click();
  await expect(page.getByLabel("Notes", { exact: true })).toHaveValue("Windy");
  await page.getByRole("button", { name: "Save session" }).click();
  await expect(page.getByText("Session saved", { exact: true })).toBeVisible();
  const [saved]: Workout[] = await page.evaluate(async () =>
    (await fetch("/api/records").then((r) => r.json())).records);
  expect(saved).toMatchObject({ title: "Easy hour", time: "07:45", notes: "Windy", category: "Tennis" });
});

test("a session with nothing timed can still be saved", async ({ page }) => {
  await page.getByRole("button", { name: "Gators", exact: true }).first().click();
  await openSession(page);
  await chooseType(page, "Strength");
  await page
    .locator("select")
    .filter({ has: page.locator('option[value="Deadlift"]') })
    .first()
    .selectOption("Deadlift");
  await page.getByLabel("lb", { exact: true }).first().fill("140");
  await page.getByRole("button", { name: "Save session" }).click();
  await openLog(page);
  // Not recorded, which is not a time of zero.
  await expect(page.getByText(/Strength · —/)).toBeVisible();
});

test.describe("a first visit", () => {
  test.use({ colorScheme: "light" });

  test("is dark even when the device is light", async ({ page, context }) => {
    await context.clearCookies();
    await page.evaluate(() => localStorage.removeItem("athx-theme"));
    await page.goto("/login");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(10, 10, 10)");
    await page.getByLabel("Passphrase").fill(PASSPHRASE);
    await page.getByRole("button", { name: "Open journal" }).click();
    await openSetup(page);
    await expect(page.getByRole("button", { name: "Dark" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(10, 10, 10)");
  });

  test("has no control that follows the device", async ({ page }) => {
    await openSetup(page);
    await expect(page.getByRole("button", { name: "Device" })).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Theme" }).getByRole("button")).toHaveCount(2);
    await page.evaluate(() => localStorage.setItem("athx-theme", "system"));
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(10, 10, 10)");
    await openSetup(page);
    await expect(page.getByRole("button", { name: "Dark" })).toHaveAttribute("aria-pressed", "true");
  });
});

test("the theme buttons change the page, not just themselves", async ({ page }) => {
  const body = page.locator("body");
  await openSetup(page);
  await page.getByRole("button", { name: "Light" }).click();
  await expect(body).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await page.getByRole("button", { name: "Dark" }).click();
  await expect(body).toHaveCSS("background-color", "rgb(10, 10, 10)");
  // The choice has to survive a reload, with no flash of the other theme.
  await page.reload();
  await expect(body).toHaveCSS("background-color", "rgb(10, 10, 10)");
});

test("a theme chosen in one tab follows into the other", async ({ page, context }) => {
  // The bug: the second tab's control moved to Dark while its page stayed
  // white, because only the tab doing the choosing applied it. The second tab
  // never opens Setup, where the buttons are: the whole app follows.
  await openSetup(page);
  await page.getByRole("button", { name: "Light" }).click();
  const second = await context.newPage();
  await second.goto("/");
  await expect(second.locator("body")).toHaveCSS(
    "background-color",
    "rgb(255, 255, 255)",
  );

  await page.getByRole("button", { name: "Dark" }).click();
  await expect(second.locator("body")).toHaveCSS(
    "background-color",
    "rgb(10, 10, 10)",
  );
  await second.close();
});

test("the session boxes take the colour of who is training", async ({ page }) => {
  await openSession(page);
  const colors = await page.evaluate(() => {
    const read = (name: string) => {
      const probe = document.createElement("span");
      probe.style.color = `var(${name})`;
      document.body.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    };
    return { hippos: read("--athlete-hippos-ink"), gators: read("--athlete-gators-ink") };
  });
  const card = page.locator("form section").first();
  const ring = () => card.evaluate((el) => getComputedStyle(el).backgroundImage);

  await expect(athlete(page, "Hippos")).toHaveAttribute("data-athlete-outline", "hippos");
  await expect(card).toHaveAttribute("data-athlete-outline", "hippos");
  await expect(athlete(page, "Both")).not.toHaveAttribute("data-athlete-outline");
  const pink = await ring();
  expect(pink).toContain(colors.hippos);
  expect(pink).not.toContain(colors.gators);

  await athlete(page, "Both").click();
  await expect(athlete(page, "Both")).toHaveAttribute("data-athlete-outline", "both");
  await expect(card).toHaveAttribute("data-athlete-outline", "both");
  const split = await ring();
  expect(split).toContain(colors.hippos);
  expect(split).toContain(colors.gators);

  await athlete(page, "Gators").click();
  await expect(athlete(page, "Gators")).toHaveAttribute("data-athlete-outline", "gators");
  await expect(athlete(page, "Both")).not.toHaveAttribute("data-athlete-outline");
  await expect(card).toHaveAttribute("data-athlete-outline", "gators");
  const green = await ring();
  expect(green).toContain(colors.gators);
  expect(green).not.toContain(colors.hippos);
});

test("the header's switch is who a new session is for, and an edit has its own", async ({ page }) => {
  // The journal opens on Hippos.
  await expect(athlete(page, "Hippos")).toHaveAttribute("aria-pressed", "true");
  await athlete(page, "Both").click();
  await openSession(page);
  await expect(elapsed(page)).toHaveCount(2);
  await athlete(page, "Gators").click();
  await expect(elapsed(page)).toHaveCount(1);
  await expect(page.getByLabel("Gators elapsed time")).toBeVisible();

  // The form had the same choice a second time. An edit keeps it: one saved
  // record is one athlete's, whoever the switch is on.
  await openDetails(page);
  await expect(page.getByRole("group", { name: "Athlete" })).toHaveCount(0);
  await page.getByRole("button", { name: "Tennis 60m" }).click();
  await page.getByRole("button", { name: "Save session" }).click();
  await openLog(page);
  await page.getByLabel("Edit entry").click();
  await openDetails(page);
  await expect(formatButton(page, "Gators")).toHaveAttribute("aria-pressed", "true");
});

test("pairs writes both people and one person writes a solo session", async ({ page }) => {
  await athlete(page, "Both").click();
  await openSession(page);
  await page.getByRole("button", { name: "Tennis 60m" }).click();
  await page.getByRole("button", { name: "Save session" }).click();
  await expect(page.getByText("Sessions saved")).toBeVisible();

  const today = await page.evaluate(() =>
    new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date()),
  );
  await expect.poll(() => sessions(page)).toEqual([
    `gators:pairs:${today}`,
    `hippos:pairs:${today}`,
  ]);

  await openSession(page);
  await athlete(page, "Hippos").click();
  await page.getByRole("button", { name: "Tennis 60m" }).click();
  await page.getByRole("button", { name: "Save session" }).click();
  await expect(page.getByText("Session saved")).toBeVisible();
  await expect.poll(() => sessions(page)).toEqual([
    `gators:pairs:${today}`,
    `hippos:pairs:${today}`,
    `hippos:solo:${today}`,
  ]);
});

test("the date is today, yesterday, or a day from the calendar", async ({ page }) => {
  await athlete(page, "Gators").click();
  await openSession(page);
  await openDetails(page);
  const dates = page.getByRole("group", { name: "Date" });
  await expect(dates.getByRole("button", { name: "Today", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await dates.getByRole("button", { name: "Yesterday", exact: true }).click();
  await expect(dates.getByRole("button", { name: "Yesterday", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // The calendar opens on the chosen day's month, which is yesterday's here,
  // and its outside days only fill out the first and last weeks. A day in
  // another month is paged to; without that the spec failed whenever tomorrow
  // or three days ago was off the grid.
  const { picked, tomorrow } = await page.evaluate(() => {
    const opens = new Date();
    opens.setDate(opens.getDate() - 1);
    const shifted = (days: number) => {
      const date = new Date();
      date.setDate(date.getDate() + days);
      return {
        day: new Intl.DateTimeFormat("en-CA", {
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(date),
        dataDay: date.toLocaleDateString(),
        months:
          (date.getFullYear() - opens.getFullYear()) * 12 + date.getMonth() - opens.getMonth(),
      };
    };
    return { picked: shifted(-3), tomorrow: shifted(1) };
  });
  const turn = async (months: number) => {
    const to = months > 0 ? "Next" : "Previous";
    for (let step = 0; step < Math.abs(months); step++) {
      await page.getByRole("button", { name: `Go to the ${to} Month`, exact: true }).click();
    }
  };
  await dates.getByRole("button", { name: "Calendar", exact: true }).click();
  await turn(tomorrow.months);
  await expect(page.locator(`[data-day="${tomorrow.dataDay}"]`)).toBeDisabled();
  await turn(picked.months - tomorrow.months);
  await page.locator(`[data-day="${picked.dataDay}"]`).click();
  await expect(dates.getByRole("button", { name: /^Calendar/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await page.getByRole("button", { name: "Tennis 60m" }).click();
  await page.getByRole("button", { name: "Save session" }).click();
  await expect.poll(() => sessions(page)).toEqual([`gators:solo:${picked.day}`]);
});

test("pairs on an open edit stays one record", async ({ page }) => {
  await athlete(page, "Gators").click();
  await openSession(page);
  await page.getByRole("button", { name: "Tennis 60m" }).click();
  await page.getByRole("button", { name: "Save session" }).click();
  await openLog(page);
  await page.getByLabel("Edit entry").click();
  await openDetails(page);
  await expect(formatButton(page, "Gators")).toHaveAttribute("aria-pressed", "true");
  await formatButton(page, "Both").click();
  await expect(formatButton(page, "Both")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel(/elapsed time$/)).toHaveCount(1);
  await page.getByRole("button", { name: "Update session" }).click();
  await expect.poll(async () =>
    (await sessions(page)).map((row) => row.split(":").slice(0, 2).join(":")),
  ).toEqual(["gators:pairs"]);
});

test("an Other session is logged under the name you give it", async ({ page }) => {
  await athlete(page, "Gators").click();
  await openSession(page);
  await chooseType(page, "Other");
  await page.getByLabel("What was it?").fill("Hiking");
  await elapsed(page).first().fill("90:00");
  await page.getByRole("button", { name: "Save session" }).click();

  await openLog(page);
  await expect(page.getByText(/· Hiking ·/)).toBeVisible();
  await expect(page.getByText(/· Other ·/)).toHaveCount(0);
});

test("the name field belongs to Other alone", async ({ page }) => {
  await athlete(page, "Gators").click();
  await openSession(page);
  await chooseType(page, "Other");
  await expect(page.getByLabel("What was it?")).toBeVisible();
  await page.getByLabel("What was it?").fill("Hiking");

  await chooseType(page, "Tennis");
  await expect(page.getByLabel("What was it?")).toHaveCount(0);

  // And it is not quietly carried along either: a name typed and then
  // abandoned must not ride into the record of a session it does not describe.
  await elapsed(page).first().fill("60:00");
  await page.getByRole("button", { name: "Save session" }).click();
  await expect
    .poll(async () =>
      page.evaluate(async () => {
        const data = await fetch("/api/records").then((r) => r.json());
        return data.records.map(
          (r: { category: string; customCategory: string }) =>
            `${r.category}:${r.customCategory}`,
        );
      }),
    )
    .toContain("Tennis:");
});

test("a typed burn is the session's, with or without a bodyweight, on any category", async ({ page }) => {
  await athlete(page, "Gators").click();
  await openSession(page);
  await chooseType(page, "Other");
  await page.getByLabel("What was it?").fill("Hiking");
  await elapsed(page).first().fill("90:00");
  await page.getByLabel("Gators calories burned").fill("412");
  await page.getByRole("button", { name: "Save session" }).click();

  // No bodyweight is set, so this is the typed figure and not an estimate.
  await openLog(page);
  await expect(page.getByText(/· Hiking · 90:00 · ~412 kcal/)).toBeVisible();

  await page.getByLabel("Edit entry").click();
  await expect(page.getByLabel("Gators calories burned")).toHaveValue("412");

  // A measured burn is what the session burned, whatever it is called.
  await chooseType(page, "Tennis");
  await expect(page.getByLabel("Gators calories burned")).toHaveValue("412");
  await page.getByRole("button", { name: "Update session" }).click();
  await expect
    .poll(async () =>
      page.evaluate(async () => {
        const data = await fetch("/api/records").then((r) => r.json());
        return data.records.map((r: { category: string; kcal?: number }) => `${r.category}:${r.kcal ?? ""}`);
      }),
    )
    .toEqual(["Tennis:412"]);
});

test("a time box opens the number pad and puts the colon in", async ({ page }) => {
  await openSession(page);
  await chooseType(page, "Other");
  await page.getByRole("button", { name: "Station", exact: true }).click();
  // A number pad has no colon, so every box written mm:ss puts it in: the
  // last two digits are the seconds.
  for (const box of [
    page.getByLabel("Goal time"),
    elapsed(page).first(),
    page.getByLabel("Time", { exact: true }).first(),
  ]) {
    await expect(box).toHaveAttribute("inputmode", "numeric");
    await box.pressSequentially("1230");
    await expect(box).toHaveValue("12:30");
  }
});

test("a MetCon asks for no goal time and saves none", async ({ page }) => {
  await openSession(page);
  await chooseType(page, "Endurance");
  await expect(page.getByLabel("Goal time")).toBeVisible();
  // Typed under another type, then out of sight: it must not ride along.
  await page.getByLabel("Goal time").fill("12:00");
  await chooseType(page, "MetCon");
  await expect(page.getByLabel("Goal time")).toHaveCount(0);
  await page.getByLabel("Done (reps)").first().fill("30");
  await page.getByRole("button", { name: "Save session" }).click();

  const read = () =>
    page.evaluate(async () => (await fetch("/api/records").then((r) => r.json())).records);
  await expect.poll(async () => (await read()).length).toBe(1);
  const [saved] = await read();
  expect(saved.category).toBe("MetCon");
  expect(saved.goal).toBeNull();
});

test("a circuit station starts its loads in the boxes, and shows no target", async ({ page }) => {
  await openSession(page);
  await chooseType(page, "MetCon");
  const station = page.locator("li").filter({ hasText: "DB ground to overhead" });
  await expect(station.getByLabel("Hippos DB ground to overhead load")).toHaveValue("15");
  await expect(station.getByText(/Target/)).toHaveCount(0);
});

test("a lift can be added from the bottom of the list", async ({ page }) => {
  await openSession(page);
  await chooseType(page, "Strength");
  const lifts = page.getByLabel("Lift", { exact: true });
  await expect(lifts).toHaveCount(1);
  const add = page.getByRole("button", { name: "Lift", exact: true });
  await expect(add).toHaveCount(1);
  await add.click();
  await expect(lifts).toHaveCount(2);
  // The new lift lands just above the button that added it.
  const [lift, button] = await Promise.all([lifts.last().boundingBox(), add.boundingBox()]);
  expect(lift!.y).toBeLessThan(button!.y);
});

test("a partial session shows its finish on the log, and an untimed one does not", async ({ page }) => {
  await athlete(page, "Gators").click();
  await openSession(page);
  // Only the circuit's stations have a target, so one of them half done is
  // the part-finished session.
  const [row] = METCON;
  await chooseType(page, "Mixed");
  await openDetails(page);
  await title(page).fill("Half a row");
  await page.getByRole("button", { name: "Complete ATHX circuit" }).click();
  for (let station = METCON.length; station > 1; station--)
    await page.getByRole("button", { name: `Remove station ${station}` }).click();
  await page.getByLabel(`Done (${row.unit})`).fill(String(row.target / 2));
  await page.getByLabel("Time", { exact: true }).fill("2:00");
  await elapsed(page).fill("5:00");
  await page.getByRole("button", { name: "Save session" }).click();

  // Same estimate the log is built from: observed 5:00 kept, the unfinished
  // half of the station extended at the pace just held, with the stored
  // fatigue allowance. Not a second copy of that arithmetic.
  const projected = projectWorkout(
    [{ name: row.name, unit: row.unit, completed: row.target / 2, target: row.target, seconds: 120 }],
    300,
    10,
    0,
  );
  const finish = `At this pace, the whole session is about ${formatTime(projected!.estimate)}.`;

  await page.getByRole("navigation", { name: "Sections" }).getByRole("button", { name: "Today", exact: true }).click();
  await page.getByRole("button", { name: "Expand Sessions" }).click();
  await expect(page.getByText(finish)).toBeVisible();

  await openLog(page);
  const partial = page.getByRole("listitem").filter({ hasText: "Half a row" });
  await expect(partial.getByText(finish)).toBeVisible();

  await openSession(page);
  await chooseType(page, "Strength");
  await page
    .locator("select")
    .filter({ has: page.locator('option[value="Deadlift"]') })
    .first()
    .selectOption("Deadlift");
  await page.getByLabel("lb", { exact: true }).first().fill("140");
  await page.getByRole("button", { name: "Save session" }).click();
  await openLog(page);
  const untimed = page.getByRole("listitem").filter({ hasText: "Strength" });
  await expect(untimed.getByText(/· —/)).toBeVisible();
  await expect(untimed.getByText(/whole session/)).toHaveCount(0);
  await expect(page.getByText(finish)).toBeVisible();
});

test("the full-workout scenario is no longer in the form", async ({ page }) => {
  await openSession(page);
  for (const category of CATEGORIES) {
    await chooseType(page, category);
    await expect(page.getByText("Full-workout scenario")).toHaveCount(0);
    await expect(page.getByText("Fatigue allowance on unperformed work")).toHaveCount(0);
  }
});

test("a session reports what it burned, once it can", async ({ page }) => {
  await athlete(page, "Gators").click();
  await openSession(page);
  await page.getByRole("button", { name: "Tennis 60m" }).click();
  await page.getByRole("button", { name: "Save session" }).click();

  // Without a bodyweight there is nothing to compute from, and a figure is
  // withheld rather than invented.
  await openLog(page);
  const row = page.getByRole("listitem").filter({ hasText: "Tennis" });
  await expect(row).toBeVisible();
  await expect(row.getByText(/kcal/)).toHaveCount(0);

  await page.getByRole("button", { name: "Setup", exact: true }).click();
  await page.getByLabel(/^Bodyweight/).nth(1).fill("185");
  await page.getByRole("button", { name: "Save settings" }).click();

  // 7 MET for tennis, 185 lb, an hour: about 620 kcal, to the nearest ten.
  await openLog(page);
  await expect(page.getByText(/· Tennis · 60:00 · ~620 kcal/)).toBeVisible();

  // And in the week's sessions, which is where Today shows the latest one.
  await page.getByRole("navigation", { name: "Sections" }).getByRole("button", { name: "Today", exact: true }).click();
  const sessions = page.locator("section").filter({ has: page.getByRole("heading", { name: "Sessions" }) });
  await sessions.getByRole("button", { name: "Expand Sessions" }).click();
  await expect(sessions.getByText("60:00", { exact: true })).toBeVisible();
  await expect(sessions.getByText(/~620 kcal/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Last session" })).toHaveCount(0);
});

test("squats with no clock still show a burn", async ({ page }) => {
  await athlete(page, "Gators").click();
  await page.getByRole("button", { name: "Setup", exact: true }).click();
  await page.getByLabel(/^Bodyweight/).nth(1).fill("185");
  await page.getByRole("button", { name: "Save settings" }).click();

  await openSession(page);
  await chooseType(page, "Strength");
  await page
    .locator("select")
    .filter({ has: page.locator('option[value="Back squat"]') })
    .first()
    .selectOption("Back squat");
  await page.getByRole("textbox", { name: "lb", exact: true }).fill("135");
  await page.getByRole("textbox", { name: "Sets", exact: true }).fill("3");
  await page.getByRole("textbox", { name: "Reps", exact: true }).fill("5");
  await page.getByRole("button", { name: "Save session" }).click();

  // 3x5 with no clock, 185 lb. Six minutes at 6 MET rounds to 50.
  await openLog(page);
  await expect(page.getByText(/Strength · — · ~50 kcal/)).toBeVisible();
});

test("advanced sets keep their own weight and reps", async ({ page }) => {
  // The set rows are the widest thing added to a column, so this is a phone.
  await page.setViewportSize({ width: 390, height: 844 });
  await athlete(page, "Gators").click();
  await openSession(page);
  await chooseType(page, "Strength");
  await page
    .locator("select")
    .filter({ has: page.locator('option[value="Back squat"]') })
    .first()
    .selectOption("Back squat");
  await page.getByRole("textbox", { name: "lb", exact: true }).fill("135");
  await page.getByRole("textbox", { name: "Sets", exact: true }).fill("3");
  // Not the default five: typed sets and reps open a row each, defaults open one.
  await page.getByRole("textbox", { name: "Reps", exact: true }).fill("6");
  await page.getByRole("button", { name: "Gators advanced sets" }).click();

  const weight = (n: number) => page.getByLabel(`Gators set ${n} weight`);
  const reps = (n: number) => page.getByLabel(`Gators set ${n} reps`);
  await expect(weight(1)).toHaveValue("135");
  await expect(weight(3)).toHaveValue("135");
  await expect(reps(3)).toHaveValue("6");
  await weight(1).fill("0");
  await weight(2).fill("185");
  await reps(2).fill("3");
  await weight(3).fill("225");
  await reps(3).fill("1");
  await page.getByRole("checkbox", { name: "Gators set 3 failed the final rep" }).check();
  await page.getByRole("button", { name: "Gators add set" }).click();
  await expect(weight(4)).toHaveValue("225");
  await expect(reps(4)).toHaveValue("1");
  await expect(page.getByRole("checkbox", { name: "Gators set 4 failed the final rep" })).not.toBeChecked();
  await page.getByRole("button", { name: "Gators remove set 4" }).click();
  await expect(weight(4)).toHaveCount(0);
  await expect(page.getByText("Heaviest 225 lb 1×1 · last rep failed on set 3")).toBeVisible();
  await page.getByRole("button", { name: "Save session" }).click();

  const read = () =>
    page.evaluate(async () => (await fetch("/api/records").then((r) => r.json())).records);
  await expect.poll(async () => (await read()).length).toBe(1);
  const [saved] = await read();
  expect(saved.lifts[0].name).toBe("Back squat");
  expect(saved.lifts[0].sets).toBe(1);
  expect(saved.lifts[0].reps).toBe(1);
  expect(saved.lifts[0].kg).toBeCloseTo(225 / 2.20462262, 1);
  expect(saved.lifts[0].detail[0].kg).toBe(0);
  expect(saved.lifts[0].detail.map((set: { reps: number; failed?: boolean }) => ({
    reps: set.reps,
    failed: set.failed ?? false,
  }))).toEqual([
    { reps: 6, failed: false },
    { reps: 3, failed: false },
    { reps: 1, failed: true },
  ]);

  await openLog(page);
  const entry = page.getByRole("listitem").filter({ hasText: "Back squat" });
  // An unweighted set is its reps on the log, and opens blank: a 0 is a box left empty.
  await expect(entry.getByText("Back squat 6 reps, 185 lb×3, 225 lb×1 (last rep failed)")).toBeVisible();

  await entry.getByLabel("Edit entry").click();
  await expect(weight(1)).toHaveValue("");
  await expect(weight(2)).toHaveValue("185");
  await expect(reps(3)).toHaveValue("1");
  await expect(page.getByRole("checkbox", { name: "Gators set 3 failed the final rep" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Gators set 1 failed the final rep" })).not.toBeChecked();
  const unitSwitch = page.getByRole("group", { name: "Weight unit" });
  await unitSwitch.getByRole("button", { name: "kg" }).click();
  await expect(weight(1)).toHaveValue("");
  await expect(weight(3)).toHaveValue("102.1");
  await unitSwitch.getByRole("button", { name: "lb" }).click();
  await expect(weight(1)).toHaveValue("");
  await expect(weight(3)).toHaveValue("225");
  await page.getByRole("button", { name: "Update session" }).click();
  await expect.poll(async () => (await read())[0].lifts[0].kg).toBe(saved.lifts[0].kg);
  expect((await read())[0].lifts[0].detail[2].failed).toBe(true);
});

test("advanced opens one set over the form's defaults, not three copies of them", async ({ page }) => {
  await athlete(page, "Gators").click();
  await openSession(page);
  await chooseType(page, "Strength");
  await page
    .locator("select")
    .filter({ has: page.locator('option[value="Back squat"]') })
    .first()
    .selectOption("Back squat");
  await expect(page.getByRole("textbox", { name: "Sets", exact: true })).toHaveValue("3");
  await expect(page.getByRole("textbox", { name: "Reps", exact: true })).toHaveValue("5");
  await page.getByRole("textbox", { name: "lb", exact: true }).fill("135");
  const toggle = page.getByRole("button", { name: "Gators advanced sets" });
  await toggle.click();

  const weight = (n: number) => page.getByLabel(`Gators set ${n} weight`);
  const reps = (n: number) => page.getByLabel(`Gators set ${n} reps`);
  await expect(weight(1)).toHaveValue("135");
  await expect(reps(1)).toHaveValue("");
  await expect(weight(2)).toHaveCount(0);

  // Closing it untouched gives the defaults back rather than one set of one.
  await toggle.click();
  await expect(page.getByRole("textbox", { name: "Sets", exact: true })).toHaveValue("3");
  await expect(page.getByRole("textbox", { name: "Reps", exact: true })).toHaveValue("5");

  // An empty rep box saves as none recorded, not as one rep, and a set left
  // wholly blank is not one you did.
  await toggle.click();
  await page.getByRole("button", { name: "Gators add set" }).click();
  await weight(2).fill("155");
  await reps(2).fill("3");
  await page.getByRole("button", { name: "Gators add set" }).click();
  await weight(3).fill("");
  await reps(3).fill("");
  await page.getByRole("button", { name: "Save session" }).click();

  const read = () =>
    page.evaluate(async () => (await fetch("/api/records").then((r) => r.json())).records);
  await expect.poll(async () => (await read()).length).toBe(1);
  const [saved] = await read();
  expect(saved.lifts[0].detail.map((set: { reps: number }) => set.reps)).toEqual([0, 3]);
});

test("one session holds lifts, a part-finished MetCon with loads, and a run", async ({ page }) => {
  await athlete(page, "Gators").click();
  await openSession(page);
  await expectType(page, "Mixed");

  // The header's switch is remembered, and the form's boxes read in the new unit.
  await page.getByRole("group", { name: "Weight unit" }).getByRole("button", { name: "kg" }).click();

  await page
    .locator("select")
    .filter({ has: page.locator('option[value="Deadlift"]') })
    .first()
    .selectOption("Deadlift");
  await page.getByLabel("kg", { exact: true }).fill("100");

  await page.getByRole("button", { name: "Complete ATHX circuit" }).click();
  await page.getByLabel("Done (cal)").first().fill("40");
  await page.getByLabel("Done (reps)").first().fill("20");
  await page.getByLabel("Gators DB ground to overhead load").fill("12.5");
  await page.getByLabel(/stopped at the time cap/).check();

  await page.getByRole("button", { name: "Add endurance" }).click();
  await page.getByLabel("Covered (m)").fill("1000");
  await elapsed(page).fill("30:00");
  await page.getByRole("button", { name: "Save session" }).click();

  const saved = await page.evaluate(async () => {
    const data = await fetch("/api/records").then((r) => r.json());
    const settings = await fetch("/api/settings").then((r) => r.json());
    return { record: data.records[0], unit: settings.settings.weightUnit };
  });
  expect(saved.unit).toBe("kg");
  expect(saved.record.category).toBe("Mixed");
  expect(saved.record.capHit).toBe(true);
  expect(saved.record.lifts[0].kg).toBe(100);
  const g2oh = saved.record.segments.find((s: { name: string }) => s.name === "DB ground to overhead");
  expect(g2oh.kg).toBe(12.5);
  expect(g2oh.completed).toBe(20);
  const run = saved.record.segments.find((s: { block?: string }) => s.block === "endurance");
  expect(run).toMatchObject({ name: "Run", completed: 1000, target: 1000 });

  await openLog(page);
  const entry = page.getByRole("listitem").filter({ hasText: "Strength + MetCon + Endurance" });
  await expect(entry).toBeVisible();
  await expect(entry.getByText(/time cap hit/)).toBeVisible();
  await expect(entry.getByText(/DB ground to overhead 12\.5 kg/)).toBeVisible();
});

test("a row starts in calories and saves each athlete's completed work, including on edit", async ({ page }) => {
  await athlete(page, "Both").click();
  await openSession(page);
  await page.getByRole("button", { name: "Station", exact: true }).click();
  await page.getByLabel("Station", { exact: true }).selectOption("Row");
  await expect(page.getByLabel("Unit", { exact: true })).toHaveValue("cal");
  await expect(page.getByLabel("Target", { exact: true })).toHaveCount(0);
  await page.getByLabel("Done (cal)").first().fill("40");
  await page.getByLabel("Done (cal)").last().fill("30");
  await page.getByLabel("Time", { exact: true }).first().fill("2:00");
  await page.getByLabel("Time", { exact: true }).last().fill("1:30");
  await page.getByRole("button", { name: "Save session" }).click();
  await expect(page.getByText("Sessions saved", { exact: true })).toBeVisible();

  const read = (): Promise<Workout[]> => page.evaluate(async () =>
    (await fetch("/api/records").then((r) => r.json())).records);
  const saved = await read();
  expect(saved).toHaveLength(2);
  expect(saved.find((record) => record.athlete === "hippos")?.segments[0])
    .toMatchObject({ name: "Row", unit: "cal", completed: 40, target: 40, seconds: 120 });
  expect(saved.find((record) => record.athlete === "gators")?.segments[0])
    .toMatchObject({ name: "Row", unit: "cal", completed: 30, target: 30, seconds: 90 });

  await openLog(page);
  await page.getByLabel("Edit entry").first().click();
  await expect(page.getByLabel("Unit", { exact: true })).toHaveValue("cal");
  await expect(page.getByLabel("Target", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Update session" }).click();
  await expect(page.getByText("Entry updated", { exact: true })).toBeVisible();
  expect(await read()).toEqual(saved);
});

test("a station is picked from the ATHX stations alone, and starts at its own unit", async ({ page }) => {
  await openSession(page);
  await chooseType(page, "Mixed");
  await expect(page.getByRole("button", { name: "Complete ATHX circuit", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Station", exact: true }).click();
  const station = page.getByLabel("Station", { exact: true });
  // The lifts are not stations. Other is still there for anything unlisted.
  const offered = await station.locator("option").evaluateAll((options) =>
    options.map((option) => (option as HTMLOptionElement).value));
  expect(offered).toEqual(["", ...STATIONS.flatMap((group) => group.items), "Other"]);
  for (const [name, unit] of [
    ["Opening row", "cal"], ["Sandbag carry", "m"], ["DB bench press", "reps"], ["Closing row", "cal"],
  ]) {
    await station.selectOption(name);
    await expect(page.getByLabel("Unit", { exact: true })).toHaveValue(unit);
  }
  // Endurance work is a distance, and the button that added it says it is that.
  await page.getByRole("button", { name: "Add endurance" }).click();
  await expect(page.getByLabel("Station", { exact: true }).last()).toHaveValue("Run");
  await expect(page.getByRole("group", { name: "Distance unit" })).toHaveCount(1);
  await expect(page.getByLabel("Part", { exact: true })).toHaveCount(0);
});

test("a station only one of you did is saved for that one alone", async ({ page }) => {
  await athlete(page, "Both").click();
  await openSession(page);
  await page.getByRole("group", { name: "Weight unit" }).getByRole("button", { name: "kg" }).click();
  await chooseType(page, "Mixed");
  await page.getByRole("button", { name: "Station", exact: true }).click();
  await page.getByLabel("Station", { exact: true }).selectOption("DB bench press");
  await page.getByLabel("Done (reps)").first().fill("30");
  await page.getByLabel("Hippos DB bench press load").fill("20");
  await elapsed(page).last().fill("10:00");
  // A time with no work is still asked about.
  await page.getByLabel("Time", { exact: true }).last().fill("1:00");
  await page.getByRole("button", { name: "Save session" }).click();
  await expect(page.locator("form").getByRole("alert")).toHaveText("Gators · DB bench press: add the work completed.");
  await page.getByLabel("Time", { exact: true }).last().fill("");
  await page.getByRole("button", { name: "Save session" }).click();
  await expect(page.getByText("Sessions saved", { exact: true })).toBeVisible();

  const saved: Workout[] = await page.evaluate(async () =>
    (await fetch("/api/records").then((r) => r.json())).records);
  expect(saved).toHaveLength(2);
  expect(saved.find((record) => record.athlete === "hippos")?.segments)
    .toEqual([{ name: "DB bench press", unit: "reps", completed: 30, target: 30, seconds: 0, block: "metcon", kg: 20, standalone: true }]);
  expect(saved.find((record) => record.athlete === "gators")?.segments).toEqual([]);
});

test("a run can be logged in metres, kilometres, or miles", async ({ page }) => {
  await athlete(page, "Gators").click();
  await openSession(page);
  await chooseType(page, "Endurance");
  const units = page.getByRole("group", { name: "Distance unit" });
  const distanceUnit = (name: "meters" | "kilometers" | "miles") =>
    units.getByRole("button", { name, exact: true });
  await expect(distanceUnit("meters")).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Distance (m)").fill("5000");
  await distanceUnit("kilometers").click();
  await expect(page.getByLabel("Distance (km)")).toHaveValue("5");
  await distanceUnit("miles").click();
  await expect(page.getByLabel("Distance (mi)")).toHaveValue("3.11");
  await page.getByLabel("Distance (mi)").fill("3");
  await page.getByLabel("Time", { exact: true }).fill("24:00");
  await page.getByRole("button", { name: "Save session" }).click();
  await expect(page.getByText("Session saved", { exact: true })).toBeVisible();

  const saved = await page.evaluate(async () => {
    const data = await fetch("/api/records").then((r) => r.json());
    return data.records[0];
  });
  expect(saved.segments[0]).toMatchObject({ name: "Run", unit: "mi", completed: 3, target: 3 });

  await openLog(page);
  const entry = page.getByRole("listitem").filter({ hasText: "Run 3 mi" });
  await expect(entry).toBeVisible();
  await entry.getByLabel("Edit entry").click();
  await expect(
    page.getByRole("group", { name: "Distance unit" }).getByRole("button", { name: "miles", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Distance (mi)")).toHaveValue("3");
});

test("circuit loads start at the standard weight, and reopening keeps it", async ({ page }) => {
  // Logging for both: the column nobody touched must not become a session
  // just because the form filled its weights in.
  await athlete(page, "Both").click();
  await openSession(page);
  await chooseType(page, "MetCon");
  // Settings outlive each spec, so say which unit this one is in.
  const unitSwitch = page.getByRole("group", { name: "Weight unit" });
  await unitSwitch.getByRole("button", { name: "lb" }).click();
  const g2oh = page.getByLabel("Gators DB ground to overhead load");
  const hippos = page.getByLabel("Hippos DB ground to overhead load");
  await expect(g2oh).toHaveValue("35"); // 15 kg is 33.1 lb, on the 5 lb rack
  await expect(hippos).toHaveValue("15"); // 7.5 kg is 16.5 lb
  // Switching offers the other rack's standard, not a conversion of this one.
  await unitSwitch.getByRole("button", { name: "kg" }).click();
  await expect(g2oh).toHaveValue("15");
  await expect(hippos).toHaveValue("7.5");
  await unitSwitch.getByRole("button", { name: "lb" }).click();
  await expect(g2oh).toHaveValue("35");

  const gators = page.locator("li").filter({ hasText: "DB ground to overhead" }).getByRole("group", { name: "Gators" });
  await gators.getByLabel("Done (reps)").fill("30");
  await page.getByRole("button", { name: "Save session" }).click();

  const read = () =>
    page.evaluate(async () => (await fetch("/api/records").then((r) => r.json())).records);
  await expect.poll(async () => (await read()).length).toBe(1);
  const [saved] = await read();
  expect(saved.athlete).toBe("gators");
  const station = (record: { segments: { name: string; kg?: number }[] }, name: string) =>
    record.segments.find((s) => s.name === name)!;
  const kg = station(saved, "DB ground to overhead").kg;
  expect(kg).toBeCloseTo(35 / 2.20462262, 2);
  // Never reached, so the standard weight in its box was not carried.
  expect(station(saved, "Sandbag squats").kg).toBeUndefined();

  // Reopen and save untouched: the same 35 lb, and not a gram of drift.
  await openLog(page);
  await page.getByLabel("Edit entry").first().click();
  await expect(g2oh).toHaveValue("35");
  await expect(page.getByLabel("Gators Sandbag squats load")).toHaveValue("");
  await page.getByRole("button", { name: "Update session" }).click();
  await expect.poll(async () => station((await read())[0], "DB ground to overhead").kg).toBe(kg);
});

test("an older entry with no loads is not given any when edited", async ({ page }) => {
  await page.evaluate(async () => {
    await fetch("/api/records", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "3f1a5f2e-9c4b-4d7a-8e21-6b0c9d5a1299", kind: "workout", athlete: "gators",
        day: "2026-10-20", title: "Old circuit", category: "MetCon", seconds: 600, notes: "",
        segments: [{ name: "DB ground to overhead", unit: "reps", completed: 30, target: 30, seconds: 120 }],
        fatigue: 10, transition: 0, goal: null, context: "solo", lifts: [],
      }),
    });
  });
  await page.reload();
  await openLog(page);
  await page.getByLabel("Edit entry").first().click();
  await expect(page.getByLabel("Gators DB ground to overhead load")).toHaveValue("");
  await page.getByRole("button", { name: "Update session" }).click();
  const record = await page.evaluate(async () =>
    (await fetch("/api/records").then((r) => r.json())).records[0],
  );
  expect(record.segments[0].kg).toBeUndefined();
});

test("an older MetCon keeps the goal it was saved with when edited", async ({ page }) => {
  await page.evaluate(async () => {
    await fetch("/api/records", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "7b2e4c1d-5a3f-4e8b-9c6d-2f1a0e9b8c77", kind: "workout", athlete: "gators",
        day: "2026-10-20", title: "Old circuit", category: "MetCon", seconds: 600, notes: "",
        segments: [{ name: "DB ground to overhead", unit: "reps", completed: 30, target: 30, seconds: 120 }],
        fatigue: 10, transition: 0, goal: 900, context: "solo", lifts: [],
      }),
    });
  });
  await page.reload();
  await openLog(page);
  await page.getByLabel("Edit entry").first().click();
  await expect(page.getByLabel("Goal time")).toHaveCount(0);
  await openDetails(page);
  await title(page).fill("Renamed circuit");
  await page.getByRole("button", { name: "Update session" }).click();
  const read = () =>
    page.evaluate(async () => (await fetch("/api/records").then((r) => r.json())).records[0]);
  await expect.poll(async () => (await read()).title).toBe("Renamed circuit");
  expect((await read()).goal).toBe(900);
});

test("the unit switches without a connection, and is sent when the server answers", async ({ page }) => {
  const savedUnit = () =>
    page.evaluate(async () => (await fetch("/api/settings").then((r) => r.json())).settings.weightUnit);
  const unitSwitch = page.getByRole("group", { name: "Weight unit" });
  await unitSwitch.getByRole("button", { name: "lb" }).click();
  await expect.poll(savedUnit).toBe("lb");

  await openSession(page);
  await page
    .locator("select")
    .filter({ has: page.locator('option[value="Deadlift"]') })
    .first()
    .selectOption("Deadlift");
  await page.getByLabel("lb", { exact: true }).fill("225");

  // A gym with no signal: the switch still turns the boxes, and says it waits.
  await page.route("**/api/settings", (route) =>
    route.request().method() === "PUT" ? route.abort() : route.continue(),
  );
  await unitSwitch.getByRole("button", { name: "kg" }).click();
  await expect(unitSwitch.getByRole("button", { name: "kg" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("kg", { exact: true })).toHaveValue("102.1");
  await expect(page.getByText("Weights in kg on this phone")).toBeVisible();
  expect(await savedUnit()).toBe("lb");

  // The next answer from the server takes it, and nothing on screen moves back.
  await page.unroute("**/api/settings");
  await page.getByRole("button", { name: "Refresh from the server" }).click();
  await expect.poll(savedUnit).toBe("kg");
  await expect(page.getByLabel("kg", { exact: true })).toHaveValue("102.1");

  // Settings outlive each spec: leave it in pounds.
  await unitSwitch.getByRole("button", { name: "lb" }).click();
  await expect.poll(savedUnit).toBe("lb");
  // A typed load converts at a tenth each way, so it comes back as 225.1.
  await expect(page.getByLabel("lb", { exact: true })).toHaveValue(/^225/);
});
