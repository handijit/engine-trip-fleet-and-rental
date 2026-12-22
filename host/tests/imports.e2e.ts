// Every kind the import takes, out of a CSV and an Excel file, to its row in the list and back.
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { writeXlsx } from "@handijitcom/data/sheet";
import { expect } from "@playwright/test";

import {
  excelRow,
  IMPORT_FILES,
  typedRow,
} from "../../__tests__/support/imports";
import { answerDialogs, ask, button, menu, settings, tab } from "./drive";
import { openCompany, start, test } from "./scenes";

const WAYS = ["csv", "xlsx"] as const;

test("a file of every kind is brought in and taken back, from CSV and Excel", async () => {
  test.setTimeout(300_000);
  const { app, page } = await start("Kaya Rent");
  const { car } = await openCompany(page, [1450, 1300, 1200, 1100, 950]);
  await car("34 ABC 123");
  for (const file of IMPORT_FILES)
    for (const way of WAYS)
      await test.step(`${file.label}, ${way}`, async () => {
        const path = join(tmpdir(), `aktar-${String(Date.now())}.${way}`);
        const row = way === "csv" ? typedRow(file) : excelRow(file);
        const columns = file.headers.map((header, index) => {
          const cell = file.row[index];
          return typeof cell === "object" && "at" in cell
            ? {
                header,
                kind: cell.text.includes(":")
                  ? ("datetime" as const)
                  : ("date" as const),
              }
            : { header };
        });
        writeFileSync(
          path,
          way === "csv"
            ? `\uFEFF${file.headers.join(";")}\r\n${row.join(";")}\r\n`
            : writeXlsx([{ name: "Liste", columns, rows: [row] }])
        );
        await answerDialogs(app, { open: path, save: path });
        const kept = () =>
          ask<{ rows: object[] }>(page, `${file.channel}:list`, {
            limit: 100,
          }).then(({ rows }) => rows);
        const before = (await kept()).length;

        await settings(page, "İçe ve dışa aktarma");
        await button(page, "İçe aktarmayı başlat").click();
        await page
          .getByRole("radio", { name: file.label, exact: true })
          .click();
        await button(page, "Dosya seç").click();
        await expect(page.getByText(/· 1 satır/)).toBeVisible();
        await button(page, "İleri").click();
        await button(page, "İleri").click();
        await expect(page.getByText(/1 yeni kayıt eklenecek/)).toBeVisible();
        await button(page, "İçe aktar").click();
        await button(page, "Geri al").first().waitFor();
        expect(await kept()).toContainEqual(expect.objectContaining(file.kept));
        await menu(page, file.menu);
        if (file.tab !== undefined) await tab(page, file.tab);
        // An expense is seen in its vehicle's card, not in a list of its own.
        const seen = page.getByText(file.seen).first();
        const isListed = file.channel !== "vehicles.expense";
        if (isListed) await expect(seen).toBeVisible();
        await button(page, "Geri al").first().click();
        await expect.poll(async () => (await kept()).length).toBe(before);
        // The open list has let it go as well.
        if (isListed) await expect(seen).toHaveCount(0);
      });
  await app.close();
});
