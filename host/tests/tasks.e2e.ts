// The day of a rental fleet and a gallery, driven in the built host as a user does (program-docs
// ux/trip-fleet-and-rental.md): a vehicle and its papers, its damage sketch, a maintenance, the
// price list and a rise over it, a vehicle bought for sale, a list brought from a file and taken
// back, two cards of one person made one.
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import {
  answerDialogs,
  ask,
  button,
  choose,
  dialog,
  field,
  fillDialog,
  menu,
  more,
  openRow,
  row,
  settings,
  slow,
  stays,
  tab,
  seen,
} from "./drive";
import { launchHost, passFirstStart } from "./launch";

const dayFrom = (count: number): string =>
  new Date(Date.now() + count * 86_400_000).toISOString().slice(0, 10);
const shown = (day: string): string => day.split("-").reverse().join(".");

test("a fleet and a gallery from the first start on", async () => {
  test.setTimeout(240_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Marmara Oto", isSample: false });

  await test.step("the ready classes are added", async () => {
    await menu(page, "Araçlar");
    await tab(page, /^Araç sınıfları/);
    await button(page, "Hazır listeyi ekle").click();
    await expect(
      row(page, /Ekonomi/).getByRole("button", { name: "En az yaş 21" })
    ).toBeVisible();
  });

  await test.step("a vehicle is opened", async () => {
    await menu(page, "Araçlar");
    await tab(page, /^Tümü/);
    await button(page, "Yeni araç").first().click();
    const box = dialog(page);
    await choose(box, "Araç sınıfı", /Ekonomi/);
    await choose(box, "Kasa tipi", /Hatchback/);
    await box
      .getByLabel(/^Model(?! yılı)/)
      .first()
      .fill("Clio");
    await fillDialog(page, {
      Plaka: "34abc123",
      Marka: "Renault",
      Model: "Clio",
      "Model yılı": "2024",
      Km: "41200",
    });
    await expect(
      page.getByRole("heading", { name: "34 ABC 123" }).first()
    ).toBeVisible();
    await expect(seen(page, /41\.200 km/)).toBeVisible();
  });

  await test.step("a paper about to end is seen in the list and on Bugün", async () => {
    await button(page, "Tarihleri değiştir").click();
    await fillDialog(page, {
      "Muayene bitişi": dayFrom(10),
      "Kasko bitişi": dayFrom(300),
    });
    await expect(seen(page, shown(dayFrom(10)))).toBeVisible();
    await menu(page, "Araçlar");
    await tab(page, /^Evrakı yaklaşan/);
    await expect(row(page, /34 ABC 123/)).toContainText(shown(dayFrom(10)));
    await menu(page, "Bugün");
    await page.getByText("34 ABC 123 · Muayene").click();
    await expect(
      page.getByRole("heading", { name: "34 ABC 123" }).first()
    ).toBeVisible();
  });

  await test.step("a damage is drawn, and repaired", async () => {
    await tab(page, /^Hasar/);
    await button(page, "Krokiyi düzenle").click();
    await button(page, "Hasar ekle").first().click();
    const box = dialog(page);
    await choose(box, "Bölge", /Sol ön kapı/);
    await choose(box, "Hasar türü", /Çizik/);
    await button(box, "Kaydet").click();
    // Another page leaves it as it is in its tab.
    await menu(page, "Fiyatlar");
    await page
      .getByRole("navigation", { name: "Açık sekmeler" })
      .getByRole("button", { name: /^34 ABC 123/ })
      .first()
      .click();
    await expect(button(page, "Krokiyi kaydet")).toBeVisible();
    // Neither a tab of the record nor Vazgeç drops the drawing without a question.
    for (const leave of [
      () => tab(page, /^Özet/),
      () => button(page, "Vazgeç").first().click(),
    ]) {
      await leave();
      await stays(page);
    }
    await button(page, "Krokiyi kaydet").click();
    await expect(page.getByText("Hasar krokisi kaydedildi.")).toBeVisible();
    await expect(seen(page, /Sol ön kapı/)).toBeVisible();
    await button(page, /onarıldı$/i)
      .first()
      .click();
    await fillDialog(page, { "Ne yapıldı?": "Boyandı" }, "Onarıldı");
    await expect(seen(page, /Boyandı/)).toBeVisible();
  });

  await test.step("it goes to maintenance and comes back with its cost", async () => {
    await tab(page, /^Özet/);
    await more(page, "Bakıma al");
    await fillDialog(page, { Neden: "Periyodik bakım" }, "Bakıma al");
    await expect(seen(page, /^Bakımda$/)).toBeVisible();
    await tab(page, /^Bakım/);
    await button(page, "Plan ekle").click();
    await fillDialog(page, { "Kaç km'de bir": "10000" });
    await expect(row(page, /Periyodik bakım/)).toContainText("10.000 km");
    await button(page, "Bakımı kaydet").click();
    await fillDialog(
      page,
      { Km: "42000", "Tutar (KDV hariç)": "3500" },
      "Bakımı kaydet"
    );
    await expect(row(page, /Periyodik bakım/)).toContainText("52.000 km");
    await expect(seen(page, /^Müsait$/)).toBeVisible();
    await tab(page, /^Masraflar/);
    await expect(row(page, /Bakım/)).toContainText("4.200,00 TL");
  });

  await test.step("the price list is written, put in force and raised", async () => {
    await menu(page, "Fiyatlar");
    const grid = page.getByRole("grid", { name: "Fiyat listesi" });
    const cell = (line: RegExp, at: number) =>
      grid.getByRole("row", { name: line }).getByRole("gridcell").nth(at);
    await cell(/Ekonomi/, 1).click();
    for (const price of ["1450", "1300", "1200", "1100", "950"]) {
      await page.keyboard.type(price);
      await page.keyboard.press("Enter");
    }
    await expect(grid.getByRole("row", { name: /Ekonomi/ })).toContainText(
      "1.450,00 TL"
    );
    // Another page leaves what was typed as it is; another tab of this one asks.
    await menu(page, "Araçlar");
    await menu(page, "Fiyatlar");
    await expect(grid.getByRole("row", { name: /Ekonomi/ })).toContainText(
      "1.450,00 TL"
    );
    await tab(page, /^Kurallar/);
    await stays(page);
    await button(page, "Yürürlüğe koy").click();
    await expect(page.getByText("Yeni fiyatlar yürürlükte.")).toBeVisible();
    // Saved: nothing is asked any more.
    await menu(page, "Araçlar");
    await expect(page.getByRole("heading", { name: "Araçlar" })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await menu(page, "Fiyatlar");
    await button(page, "Toplu değiştir").click();
    const box = dialog(page);
    await field(box, "Oran").fill("10");
    await expect(box.getByRole("row", { name: /1–3 gün/ })).toContainText(
      "1.600,00 TL"
    );
    await button(box, "Taslağa yaz").click();
    await expect(seen(page, /Bu bir taslak/)).toBeVisible();
    await expect(grid.getByRole("row", { name: /Ekonomi/ })).toContainText(
      "1.600,00 TL"
    );
    await button(page, "Yürürlüğe koy").click();
    // Put right on the day it was put in force: at once, not the day after.
    await expect(seen(page, /Bu bir taslak/)).toHaveCount(0);
    await expect(seen(page, /Yeni fiyatlar yürürlükte/)).toBeVisible();
  });

  await test.step("a vehicle is bought for the stock and listed", async () => {
    await menu(page, "Stok araçlar");
    await button(page, "Araç al").first().click();
    await field(page, "Plaka").fill("06 GLR 401");
    await field(page, "Marka").fill("Volkswagen");
    await page
      .getByLabel(/^Model(?! yılı)/)
      .first()
      .fill("Passat");
    await field(page, "Alış fiyatı").fill("1180000");
    await field(page, "Liste fiyatı").fill("1365000");
    await button(page, "Stoğa al").click();
    await expect(
      page.getByRole("heading", { name: "06 GLR 401" }).first()
    ).toBeVisible();
    await tab(page, /^Özet ve kâr/);
    await expect(seen(page, "185.000,00 TL")).toBeVisible();
    await tab(page, /^İlan/);
    await expect(page.getByTestId("listing")).toContainText(
      "Volkswagen Passat"
    );
  });

  await test.step("who leaves before a save is answered stays where they went", async () => {
    await slow(app, "stock.vehicle:save", 1_500);
    // The second time the plate is in the stock already: the refusal has no field left to stand on.
    for (const said of [/06 GLR 402 stoğa girdi/, /Bu plaka zaten stokta/]) {
      await menu(page, "Stok araçlar");
      await button(page, "Araç al").first().click();
      await field(page, "Plaka").fill("06 GLR 402");
      await field(page, "Marka").fill("Volkswagen");
      await page
        .getByLabel(/^Model(?! yılı)/)
        .first()
        .fill("Golf");
      await field(page, "Alış fiyatı").fill("900000");
      await button(page, "Stoğa al").click();
      await menu(page, "Bugün");
      await expect(
        page
          .getByRole("status")
          .or(page.getByRole("alert"))
          .filter({ hasText: said })
          .first()
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Bugün" }).first()
      ).toBeVisible();
      await button(page, "Bildirimi kapat").first().click();
    }
  });

  await test.step("a list of customers is brought from a file and taken back", async () => {
    const file = join(tmpdir(), `musteriler-${String(Date.now())}.csv`);
    writeFileSync(
      file,
      "\uFEFFAd soyad;Telefon\r\nAyşe Yılmaz;0533 214 56 78\r\nVeli Demir;0532 610 44 18\r\n"
    );
    await answerDialogs(app, { open: file, save: file });
    await settings(page, "İçe ve dışa aktarma");
    await button(page, "İçe aktarmayı başlat").click();
    await button(page, "Dosya seç").click();
    await expect(seen(page, /· 2 satır/)).toBeVisible();
    await button(page, "İleri").click();
    await button(page, "İleri").click();
    await expect(seen(page, /2 yeni kayıt eklenecek/)).toBeVisible();
    await button(page, "İçe aktar").click();
    await button(page, "Geri al").waitFor();
    await menu(page, "Müşteriler");
    await expect(row(page, /Ayşe Yılmaz/)).toBeVisible();
    await button(page, "Geri al").first().click();
    await expect(row(page, /Ayşe Yılmaz/)).toHaveCount(0);
  });

  await test.step("two cards of one person become one", async () => {
    for (const [name, phone] of [
      ["Ece Kara", "0533 214 56 78"],
      ["Ece Kaya", "0212 214 56 78"],
    ] as const) {
      await menu(page, "Müşteriler");
      await button(page, "Yeni müşteri").first().click();
      await fillDialog(page, { Ad: name, Telefon: phone });
      await expect(page.getByRole("heading", { name }).first()).toBeVisible();
    }
    await more(page, "Aynı kişiyi birleştir");
    const box = dialog(page);
    await box.getByRole("combobox", { name: /Birleştirilecek kayıt/ }).click();
    await page.keyboard.type("Kara");
    await page
      .getByRole("option", { name: /Ece Kara/ })
      .first()
      .click();
    await button(box, "Birleştir").click();
    await expect(page.getByText("İki kayıt birleştirildi.")).toBeVisible();
    await menu(page, "Müşteriler");
    await expect(page.getByText("1 müşteri", { exact: true })).toBeVisible();
  });

  await test.step("a row opens its record", async () => {
    await menu(page, "Araçlar");
    await tab(page, /^Tümü/);
    await openRow(page, /34 ABC 123/);
    await expect(
      page.getByRole("heading", { name: "34 ABC 123" }).first()
    ).toBeVisible();
    await menu(page, "Bugün");
  });

  await test.step("the search finds a vehicle by its plate", async () => {
    await page.getByRole("combobox", { name: "Ara", exact: true }).click();
    await page.keyboard.type("34 abc");
    await page
      .getByRole("option", { name: /34 ABC 123/ })
      .first()
      .click();
    await expect(
      page.getByRole("heading", { name: "34 ABC 123" }).first()
    ).toBeVisible();
  });
  await app.close();
});

test("the known customer is chosen for merging; nothing is saved or merged by the press", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Kaya Rent", isSample: false });
  const names = ["Veli Kaya", "Veli Kaya Oto"];
  for (const name of names)
    await ask(page, "party.account:save", { name, phone: "0532 610 44 18" });
  const all = () =>
    ask<{ rows: { version: number; name: string }[] }>(
      page,
      "party.account:list",
      { limit: 10 }
    ).then(({ rows }) =>
      rows.map(({ name, version }) => `${name} ${String(version)}`).sort()
    );
  const before = await all();
  await menu(page, "Müşteriler");
  await openRow(page, /Veli Kaya Oto/);
  await more(page, "Aynı kişiyi birleştir");
  const box = dialog(page);
  await box
    .getByRole("button", { name: /kullan|seç/i })
    .first()
    .click();
  await expect(box).toBeVisible();
  await expect(field(box, "Birleştirilecek kayıt")).toHaveValue(/Veli Kaya/);
  expect(await all()).toEqual(before);
  await button(box, "Birleştir").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await all()).toHaveLength(1);
  await app.close();
});
