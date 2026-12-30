// The toll account's file as Excel writes it: moments in date cells, each passage to the renter who
// had the vehicle at that minute, whichever way the same list is written.
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  extractZip,
  listZip,
  writeCsv,
  writeXlsx,
  writeZip,
} from "@handijitcom/data/sheet";
import { expect } from "@playwright/test";
import type { ElectronApplication, Page } from "@playwright/test";

import { answerDialogs, ask, button, menu, tab } from "./drive";
import { day, DRIVER, openCompany, start, test } from "./scenes";

const PLATE = "34 KRL 501";
/** Yesterday, a day both rentals fit in. */
const DAY = day(-24);
/** The passages of the day and who had the vehicle; null is nobody. */
const PASSAGES: readonly (readonly [string, string | null])[] = [
  ["00:00:00", null],
  ["08:00:00", "Veli Kaya"],
  ["11:59:40", "Veli Kaya"],
  ["12:30:00", null],
  ["13:05:20", "Ayşe Demir"],
  ["17:45:10", "Ayşe Demir"],
  ["23:59:59", null],
];

const fileOf = (bytes: Uint8Array, kind: "csv" | "xlsx"): string => {
  const file = join(tmpdir(), `hgs-${String(Date.now())}.${kind}`);
  writeFileSync(file, bytes);
  return file;
};
/**
 * The workbook with its 1 January 2000 (serial 36526) taken off: a time alone, as Excel keeps one, a
 * part of a day. The writer itself gives no serial below one.
 */
const timesAlone = (workbook: Uint8Array): Uint8Array =>
  writeZip(
    [...listZip(workbook)].map(([name, entry]) => {
      const data = extractZip(workbook, entry);
      return name.includes("worksheets/")
        ? {
            name,
            data: Buffer.from(
              data.toString("utf8").replaceAll("<v>36526", "<v>0")
            ),
          }
        : { name, data };
    })
  );
const counts = (page: Page) => page.getByTestId("import-counts");
/** Loads a file in the wizard up to its preview. */
const load = async (
  app: ElectronApplication,
  page: Page,
  file: string
): Promise<void> => {
  await answerDialogs(app, { open: file, save: file });
  await menu(page, "Ceza ve geçişler");
  // The tab stands where it was left; the file is loaded from its first list.
  await tab(page, /^Eşleşmeyen/);
  await button(page, "Dosya yükle").first().click();
  await button(page, "Dosya seç").click();
  await expect(counts(page)).toBeVisible();
};

test("a toll file of Excel gives each passage to the renter of its minute", async () => {
  test.setTimeout(240_000);
  const { app, page } = await start("Kaya Rent");
  const { car, person } = await openCompany(
    page,
    [1_200, 1_000, 900, 800, 700]
  );
  const vehicle = await car(PLATE, { km: null });
  const rentals = [
    ["Veli Kaya", "08:00", "12:00", 40_000],
    ["Ayşe Demir", "13:00", "18:00", 40_100],
  ] as const;
  for (const [name, from, to, km] of rentals) {
    const { id: customer } = await person(name, {
      ...DRIVER,
      ...(name === "Veli Kaya" ? {} : { id_no: "20000000046" }),
    });
    const { id: contract } = await ask<{ id: string }>(
      page,
      "rental.contract.save",
      {
        isConsumer: true,
        coverKind: "kasko",
        kmLimitMode: "daily",
        kmLimit: 300,
        extraKmPrice: 20_000,
        total: 100_000,
        manualReason: "Anlaşma",
        customer,
        vehicle: vehicle.id,
        startsAt: `${DAY}T${from}`,
        endsAt: `${DAY}T${to}`,
        drivers: [{ customer }],
      }
    );
    const look = { contract, fuel: 8 };
    await ask(page, "rental.handover.out", {
      ...look,
      at: `${DAY}T${from}`,
      km,
    });
    await ask(page, "rental.handover.in", {
      ...look,
      at: `${DAY}T${to}`,
      km: km + 50,
    });
  }
  const headers = ["Plaka", "Geçiş tarihi", "Giriş", "Çıkış", "Tutar"];
  const columns = headers.map((header) => ({ header }));
  const moment = (time: string): Date => new Date(`${DAY}T${time}Z`);

  await test.step("moments in date cells", async () => {
    const sheet = writeXlsx([
      {
        name: "HGS",
        columns: columns.map((column, index) =>
          index === 1 ? { ...column, kind: "datetime" } : column
        ),
        rows: PASSAGES.map(([time]) => [
          PLATE,
          moment(time),
          "Kurtköy",
          "Gebze",
          12.5,
        ]),
      },
    ]);
    await load(app, page, fileOf(sheet, "xlsx"));
    await expect(counts(page)).toContainText(/: 4.*: 3.*: 0.*: 0/);
    for (const [time, renter] of PASSAGES)
      if (renter !== null)
        await expect(
          page.getByRole("row").filter({ hasText: time.slice(0, 5) })
        ).toContainText(renter);
    await button(page, /7 kaydı al/).click();
    await expect(page.getByText(/4 kaydın kiracısı bulundu/)).toBeVisible();
  });

  await test.step("the same list as text, and with its time in a column of its own", async () => {
    const text = writeCsv(
      columns,
      PASSAGES.map(([time]) => [
        PLATE,
        `${DAY.split("-").reverse().join(".")} ${time}`,
        "Kurtköy",
        "Gebze",
        "12,50",
      ])
    );
    await load(app, page, fileOf(text, "csv"));
    await expect(counts(page)).toContainText(/: 0.*: 0.*: 7.*: 0/);
    await button(page, "Vazgeç").first().click();
    await button(page, /Kaydetmeden|Vazgeç|Çık/)
      .last()
      .click({ timeout: 2_000 })
      .catch(() => undefined);
    const apart = writeXlsx([
      {
        name: "HGS",
        columns: [
          { header: "Plaka" },
          { header: "Geçiş tarihi", kind: "date" },
          { header: "Geçiş saati", kind: "datetime" },
          { header: "Giriş" },
          { header: "Çıkış" },
          { header: "Tutar" },
        ],
        rows: PASSAGES.map(([time]) => [
          PLATE,
          moment("00:00:00"),
          new Date(`2000-01-01T${time}Z`),
          "Kurtköy",
          "Gebze",
          12.5,
        ]),
      },
    ]);
    await load(app, page, fileOf(timesAlone(apart), "xlsx"));
    await expect(counts(page)).toContainText(/: 0.*: 0.*: 7.*: 0/);
  });
  await app.close();
});
