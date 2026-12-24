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

/** A picture of the page as it stands, into the folder `LOOK` names; none without it. */
export const look = async (page: Page, name: string): Promise<void> => {
  const to = process.env["LOOK"];
  if (to === undefined) return;
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${to}/${name}.png` });
};

export const start = async (company: string) => {
  const host = await launchHost();
  show(host.page);
  await passFirstStart(host.page, { company, isSample: false });
  return host;
};

export const DRIVER = {
  id_kind: "tckn",
  id_no: "10000000146",
  address: "Lale Sokak 5 Kadıköy",
  birth_date: "1990-05-01",
  licence_no: "123456",
  licence_class: "B",
  licence_issued_on: "2012-01-01",
};

/** A rental company ready to work: its papers' facts, a class with its prices, a vehicle. */
export const openCompany = async (
  page: Page,
  prices: readonly number[],
  deposit: number | null = null
) => {
  const { version } = await ask<Row>(page, "core.company.get");
  await ask(page, "core.company.save", {
    version,
    name: "Kaya Rent",
    legal_name: "Kaya Araç Kiralama Ltd. Şti.",
    tax_number: "1234567890",
    tax_office: "Kadıköy",
    address: "Moda Cad. 1 Kadıköy",
    phone: "0216 123 45 67",
  });
  await ask(page, "core.settings.save", {
    key: "company.mersisNo",
    value: "0123456789000015",
  });
  const economy = await save(page, "rates.vehicle-class", {
    code: "EKO",
    name: "Ekonomi",
    min_driver_age: 21,
    min_licence_years: 1,
    daily_km_limit: 300,
    extra_km_price: 20_000,
    deposit_amount: deposit === null ? null : kurus(deposit),
  });
  const draft = await ask<Row>(page, "rates.tariff.save", {
    effectiveFrom: day(-24 * 400),
    version: null,
    lines: [
      {
        classId: economy.id,
        season: null,
        prices: prices.map(kurus),
        weekend: null,
      },
    ],
  });
  await ask(page, "rates.tariff.publish", {
    revision: draft.id,
    version: draft.version,
  });
  const car = (plate: string, more: object = {}) =>
    save(page, "vehicles.vehicle", {
      plate,
      make: "Renault",
      model: "Clio",
      body: "hatchback",
      model_year: 2024,
      vehicle_class: economy.id,
      km: 40_000,
      ...more,
    });
  const person = (name: string, more: object = {}) =>
    save(page, "party.account", { name, phone: "0532 610 44 18", ...more });
  return { economy, car, person };
};
