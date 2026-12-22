// What the acceptance scenarios share: a started host, its moments and amounts, picking and saying.
import { expect, test as base } from "@playwright/test";
import type { Page } from "@playwright/test";

import { ask, button, field } from "./drive";
import { launchHost, passFirstStart } from "./launch";

export type Row = { readonly id: string; readonly version: number };

export const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);
/** A moment some hours from now, as the forms write it. */
export const at = (hours: number): string => {
  const date = new Date();
  date.setHours(date.getHours() + hours);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
};
export const day = (hours: number): string => at(hours).slice(0, 10);
export const kurus = (lira: number): number => lira * 100;

export const save = async (
  page: Page,
  record: string,
  values: object
): Promise<Row> => ask<Row>(page, `${record}:save`, values);

export const next = (page: Page) => button(page, "İleri").click();
export const fact = (page: Page, text: string | RegExp) =>
  expect(page.getByText(text).first()).toBeVisible();
/** Picks a card in a searched list. */
export const pickCard = async (
  page: Page,
  scope: ReturnType<Page["locator"]> | Page,
  label: string,
  name: string
): Promise<void> => {
  await field(scope, label).click();
  await page.keyboard.type(name);
  await page.getByRole("option", { name }).first().click();
  // A row pressed before the search is answered is taken with the answer.
  await expect(page.getByRole("option")).toHaveCount(0);
  await expect(field(scope, label)).toContainText(name);
};

export const closed = (page: Page) =>
  expect(page.getByRole("dialog")).toHaveCount(0);

let shown: Page | undefined;
export const show = (page: Page): void => {
  page.setDefaultTimeout(10_000);
  shown = page;
};
/** Playwright takes no picture of an Electron window by itself. */
export const test = base.extend<{ picture: undefined }>({
  picture: [
    async ({}, use, info) => {
      await use(undefined);
      if (info.status !== info.expectedStatus)
        await shown
          ?.screenshot({ path: info.outputPath("failed.png") })
          .catch(() => undefined);
    },
    { auto: true },
  ],
});

export const start = async (company: string) => {
  const host = await launchHost();
  show(host.page);
  await passFirstStart(host.page, { company, isSample: false });
  return host;
};
