// Every table of both programs in the smallest window (1280 x 720): the last amount of a row stands
// whole in the box that is seen, and no long text beside it pushes it out.
import { electronHooks } from "@handijitcom/qa";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { ask, menu, openRow, tab } from "./drive";
import { launchHost, passFirstStart } from "./launch";

const LONG =
  "Geçen aydan kalan iki günlük kiranın farkı, müşteriyle telefonda konuşulup anlaşıldı";
const NAME = "Küçükosmanoğulları Yedek Parça Sanayi ve Ticaret Limited Şirketi";
/** The columns whose words have no end: whoever it is, whatever was sold or came in. */
const NAMED =
  "^(Ad|Ad soyad|Kim|Kimden|Kiracı|Müşteri|Alıcı|Araç|Son aracı|Marka ve model|Yer|Teslim yeri|Ortak|Kimin|Tedarikçi|Belge|Ne için|Not|Görev|Sınıf|Ek kalem|Aranan|Uyan araç|Durum notu|Bakım|Nereden|Sezon)$";
/** Seven digits before the comma. */
const AMOUNT = 123_456_789;

/**
 * Writes long words into those columns of the tables on view, and seven digits into their amounts.
 * An account's statement decides by its words which of them wrap: it is measured with saved ones.
 */
const fill = (page: Page): Promise<void> =>
  page.evaluate(
    ({ long, name, named }) => {
      const kept: [Node, string | null][] = [];
      Object.assign(globalThis, { kept });
      for (const table of document.querySelectorAll("table")) {
        if (
          !table.checkVisibility() ||
          table.getAttribute("aria-label") === "Hesap dökümü"
        )
          continue;
        const heads = [...table.querySelectorAll("thead tr:last-child > *")];
        for (const row of [
          ...table.querySelectorAll<HTMLTableRowElement>("tbody tr"),
        ].slice(0, 30)) {
          if (row.cells.length !== heads.length) continue;
          for (const [at, cell] of [...row.cells].entries()) {
            const text = document
              .createTreeWalker(cell, NodeFilter.SHOW_TEXT)
              .nextNode();
            const said = text?.nodeValue ?? "";
            if (text === null) continue;
            kept.push([text, said]);
            const label = heads[at]?.textContent.trim() ?? "";
            if (/^-?\d[\d.]*,\d\d\sTL/u.test(said))
              text.nodeValue = said.replace(/\d[\d.]*,\d\d/u, "1.234.567,89");
            // A count under such a heading ("3 çeşit") stays one.
            else if (/^\d/u.test(said)) continue;
            else if (label.startsWith("Açıklama")) text.nodeValue = long;
            else if (new RegExp(named, "u").test(label)) text.nodeValue = name;
          }
        }
      }
    },
    { long: LONG, name: NAME, named: NAMED }
  );

/** The rows say again what they said: the next step finds them by it. */
const putBack = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const { kept } = globalThis as unknown as { kept: [Node, string][] };
    for (const [text, said] of kept) text.nodeValue = said;
  });

/** The tables whose last amount ends outside what is seen of them, with how far. */
const cutAmounts = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const shown = (element: Element): boolean =>
      element.checkVisibility() && element.getBoundingClientRect().width > 0;
    return [...document.querySelectorAll("table")]
      .filter(shown)
      .flatMap((table) => {
        const last = [...table.querySelectorAll("tr")]
          .map((row) =>
            [...row.children]
              .filter((cell) =>
                /\d,\d\d TL/u.test((cell as HTMLElement).innerText)
              )
              .at(-1)
          )
          .filter((cell) => cell !== undefined)
          .toSorted(
            (one, other) =>
              other.getBoundingClientRect().right -
              one.getBoundingClientRect().right
          )[0];
        if (last === undefined) return [];
        let end = globalThis.innerWidth;
        for (
          let box = table.parentElement;
          box !== null;
          box = box.parentElement
        )
          if (getComputedStyle(box).overflowX !== "visible")
            end = Math.min(end, box.getBoundingClientRect().right);
        // The row's buttons, kept at the edge, stand over what is under them.
        for (const cell of last.parentElement?.children ?? [])
          if (
            cell !== last &&
            getComputedStyle(cell).position === "sticky" &&
            getComputedStyle(cell).right !== "auto"
          )
            end = Math.min(end, cell.getBoundingClientRect().left);
        const over = Math.round(last.getBoundingClientRect().right - end);
        const heading =
          table.querySelectorAll("thead th")[
            (last as HTMLTableCellElement).cellIndex
          ]?.textContent ?? "";
        return over > 1 ? [`${heading} +${String(over)}`] : [];
      });
  });

const PROGRAMS = {
  rental: {
    items: [
      "Bugün",
      "Takvim",
      "Kiralamalar",
      "Araçlar",
      "Ceza ve geçişler",
      "Müşteriler",
      "Kasa ve faturalar",
      "Fiyatlar",
    ],
    records: ["Kiralamalar", "Araçlar", "Müşteriler"],
  },
  gallery: {
    items: [
      "Bugün",
      "Stok araçlar",
      "Alım ve takas",
      "Satışlar",
      "Arayışlar",
      "Müşteriler",
      "Kasa ve faturalar",
      "Personel",
    ],
    records: ["Stok araçlar", "Alım ve takas", "Satışlar", "Müşteriler"],
  },
} as const;

for (const part of ["rental", "gallery"] as const)
  test(`the last amount of every table is seen whole: ${part}`, async () => {
    test.setTimeout(600_000);
    const { app, page } = await launchHost({ part });
    page.setDefaultTimeout(15_000);
    await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
    await electronHooks(app).setViewport(page, { width: 1280, height: 720 });
    const cut: string[] = [];
    let read = 0;
    const tabs = page.locator('[role="tab"]:visible');
    const look = async (name: string): Promise<void> => {
      await expect(page.locator('[aria-busy="true"]:visible')).toHaveCount(0);
      await page.waitForTimeout(400);
      read += await page.locator("table:visible").count();
      await fill(page);
      for (const one of await cutAmounts(page)) cut.push(`${name}: ${one}`);
      await putBack(page);
    };
    const everyTab = async (name: string): Promise<void> => {
      const names = await tabs.allTextContents();
      if (names.length === 0) await look(name);
      for (const [index, label] of names.entries()) {
        await tabs.nth(index).click();
        await look(`${name} › ${label}`);
      }
    };
    for (const item of PROGRAMS[part].items) {
      await menu(page, item);
      await look(item);
      await everyTab(item);
    }
    for (const item of PROGRAMS[part].records) {
      await menu(page, item);
      await page.waitForTimeout(400);
      await tabs.last().click();
      if (await tabs.filter({ hasText: /^Tümü/u }).count())
        await tabs.filter({ hasText: /^Tümü/u }).click();
      await page.waitForTimeout(400);
      await page
        .locator("tbody tr:visible")
        .first()
        .locator("td, th")
        .first()
        .click();
      await everyTab(`${item}, kayıt`);
    }
    // Each customer's account: how wide it is depends on what they bought, paid and owe.
    const { rows } = await ask<{ rows: { name: string }[] }>(
      page,
      "party.account:list",
      { limit: 100 }
    );
    expect(rows.length).toBeGreaterThan(10);
    for (const { name } of rows) {
      await menu(page, "Müşteriler");
      await tabs.filter({ hasText: /^Tümü/u }).click();
      await page
        .locator("tbody tr:visible")
        .filter({ hasText: name })
        .first()
        .locator("td, th")
        .first()
        .click();
      await tabs.filter({ hasText: /^Hesap/u }).click();
      await look(`${name} › Hesap`);
    }
    await menu(page, "Raporlar");
    const reports = page.locator(".hd-reports__item:visible");
    await expect(reports.first()).toBeVisible();
    const count = await reports.count();
    expect(count).toBeGreaterThan(3);
    for (let index = 0; index < count; index += 1) {
      await menu(page, "Raporlar");
      const report = reports.nth(index);
      const name = (await report.innerText()).split("\n")[0] ?? "";
      await report.click();
      await look(`Rapor ${name}`);
    }
    await app.close();
    expect(read).toBeGreaterThan(30);
    expect(cut).toEqual([]);
  });

test("saved long names leave the amounts of the customers, the till and a statement in sight", async () => {
  const { app, page } = await launchHost({ part: "rental" });
  page.setDefaultTimeout(10_000);
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  await electronHooks(app).setViewport(page, { width: 1280, height: 720 });
  const { id: customer } = await ask<{ id: string }>(
    page,
    "party.account:save",
    { id: null, version: null, name: NAME, phone: "0532 111 22 33" }
  );
  const date = new Date().toLocaleDateString("sv-SE", {
    timeZone: "Europe/Istanbul",
  });
  for (const description of [LONG, NAME])
    await ask(page, "party.charge", {
      customer,
      amount: AMOUNT,
      date,
      description,
    });
  await ask(page, "billing.collect", {
    customer,
    amount: AMOUNT,
    method: "cash",
  });
  const cut: string[] = [];
  const look = async (where: string, words: string): Promise<void> => {
    await expect(
      page
        .locator("tbody tr:visible")
        .filter({ hasText: words })
        .filter({ hasText: "1.234.567,89" })
        .first()
    ).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: test.info().outputPath(`${where}.png`) });
    for (const one of await cutAmounts(page)) cut.push(`${where}: ${one}`);
  };
  await menu(page, "Müşteriler");
  await tab(page, /^Tümü/u);
  await page
    .getByRole("searchbox")
    .filter({ visible: true })
    .first()
    .fill("Küçükosmanoğulları");
  await look("list", NAME);
  await openRow(page, new RegExp(NAME, "u"));
  await tab(page, /^Hesap/u);
  await look("statement", LONG);
  await menu(page, "Kasa ve faturalar");
  await look("till", NAME);
  await app.close();
  expect(cut).toEqual([]);
});
