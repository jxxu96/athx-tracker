import { expect, type Page } from "@playwright/test";

/** The Session form's row of types. Solidcore and Tennis carry their minutes too. */
export const typeButton = (page: Page, name: string) =>
  page.getByRole("group", { name: "Type", exact: true }).getByRole("button", { name: new RegExp(`^${name}\\b`) });

export const chooseType = async (page: Page, name: string) => {
  await typeButton(page, name).click();
  await expectType(page, name);
};

export const expectType = (page: Page, name: string) =>
  expect(typeButton(page, name)).toHaveAttribute("aria-pressed", "true");

/** Opens the line holding the date, the time of day and the session's name. */
export const openDetails = async (page: Page) => {
  const line = page.locator("form").getByRole("button", { name: /\bEdit$/ });
  await line.click();
  await expect(page.getByRole("group", { name: "Date", exact: true })).toBeVisible();
};
