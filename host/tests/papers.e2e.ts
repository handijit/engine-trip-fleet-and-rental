// A paper only looked at follows its record; printed or saved as a PDF it is kept as it was given
// (ORTAK section 15), in the built host.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { qaFolder } from "@handijitcom/qa";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import {
  answerDialogs,
  ask,
  button,
  dialog,
  menu,
  more,
  openRow,
} from "./drive";
import { launchHost, passFirstStart } from "./launch";

/** How many papers of an output the company's file keeps. */
const keptIn = (folder: string, output: string): number => {
  const name = readdirSync(folder, {
    recursive: true,
    encoding: "utf8",
  }).find((path) => path.endsWith("data.sqlite")) as string;
  const db = new DatabaseSync(join(folder, name), { readOnly: true });
  try {
    const { many } = db
      .prepare(
        "SELECT count(*) AS many FROM doctemplate_print WHERE output = ?"
      )
      .get(output) as { many: number };
    return many;
  } finally {
    db.close();
  }
};
/** Presses an action of the record's page, on its bar or in its menu; the page is open by then. */
const act = async (page: Page, name: string): Promise<void> => {
  if (await button(page, name).isVisible()) await button(page, name).click();
  else await more(page, name);
};

const PAPERS = [
  {
    output: "reservation-confirm",
    action: "Rezervasyon formunu yazdır",
    open: async (page: Page) => {
      // A consumer's paper names the company as the rules want it.
      const { version } = await ask<{ version: number }>(
        page,
        "core.company.get"
      );
      await ask(page, "core.company.save", {
        version,
        name: "Demir Ticaret",
        tax_number: "10000000146",
        first_name: "Kemal",
        last_name: "Demir",
        address: "Bağdat Cad. 1 Kadıköy",
        phone: "0216 123 45 67",
      });
      await menu(page, "Kiralamalar");
      const { rows } = await ask<{ rows: { id: string }[] }>(
        page,
        "rental.reservation:list",
        { search: "RZ-000001" }
      );
      await openRow(page, /RZ-000001/);
      await expect(page.getByTestId("reservation")).toContainText(/RZ-000001/);
      await ask(page, "rental.reservation.cancel", {
        reservation: rows[0]?.id,
        reason: "Vazgeçti",
      });
    },
  },
  {
    output: "sale-protocol",
    action: "Ön protokolü yazdır",
    open: async (page: Page) => {
      await menu(page, "Satışlar");
      await page.getByRole("tab", { name: /^Liste/ }).click();
      await openRow(page, /Teslim edildi/);
      // The list has a menu of its own: the record's page is waited for.
      await expect(page.getByTestId("deal")).toContainText(/Teslim edildi/);
    },
  },
];

for (const { output, action, open } of PAPERS)
  test(`a look keeps nothing of ${output}, its PDF does`, async () => {
    test.setTimeout(120_000);
    const { app, page, folder } = await launchHost();
    await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
    await open(page);
    const before = keptIn(folder, output);

    await act(page, action);
    await expect(button(dialog(page), /PDF/)).toBeEnabled();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(keptIn(folder, output)).toBe(before);

    const save = join(qaFolder("qa-papers-"), `${output}.pdf`);
    await answerDialogs(app, { open: save, save });
    await act(page, action);
    await button(dialog(page), /PDF/).click();
    await expect.poll(() => existsSync(save)).toBe(true);
    await expect.poll(() => keptIn(folder, output)).toBe(before + 1);
    await app.close();
  });
