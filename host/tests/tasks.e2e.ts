// The day of a rental fleet and a gallery, driven in the built host as a user does (program-docs
// ux/trip-fleet-and-rental.md): a vehicle and its papers, its damage sketch, a maintenance, the
// price list and a rise over it, a vehicle bought for sale, a list brought from a file and taken
// back, two cards of one person made one.
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { answerDialogs, menu, openRow, settings } from "./drive";
import { launchHost, passFirstStart } from "./launch";

const button = (page: Page | Locator, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
const dialog = (page: Page) => page.getByRole("dialog").last();
const escaped = (text: string): string => text.replace(/[()?.]/g, "\\$&");
const field = (scope: Page | Locator, name: string) =>
  scope
    .getByLabel(name, { exact: true })
    .or(
      scope.getByLabel(
        new RegExp(`^${escaped(name)}\\s*\\*?\\s*(\\(zorunlu\\))?$`)
      )
    )
    .first();

/** Fills a dialog's text fields by label and submits it. */
const fillDialog = async (
  page: Page,
  fields: Readonly<Record<string, string>>,
  submit = "Kaydet"
): Promise<void> => {
  const box = dialog(page);
  for (const [label, value] of Object.entries(fields))
    await field(box, label).fill(value);
  await button(box, submit).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
};

/** Picks an option of a choice or a searched list. */
const choose = async (
  scope: Page | Locator,
  label: string,
  option: RegExp
): Promise<void> => {
  await field(scope, label).click();
  const page = "page" in scope ? scope.page() : scope;
  await page.getByRole("option", { name: option }).first().click();
};

const tab = (page: Page, name: RegExp) =>
  page.getByRole("tab", { name }).first().click();
const row = (page: Page, text: string | RegExp) =>
  page.getByRole("row", { name: text }).first();
const more = async (page: Page, name: string): Promise<void> => {
  await button(page, "Diğer işlemler").click();
  await page.getByRole("menuitem", { name, exact: true }).click();
};

const dayFrom = (count: number): string =>
  new Date(Date.now() + count * 86_400_000).toISOString().slice(0, 10);
const shown = (day: string): string => day.split("-").reverse().join(".");

test("a fleet and a gallery from the first start on", async () => {
  test.setTimeout(240_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Marmara Oto", isSample: false });

  await test.step("the ready classes are added", async () => {
    await settings(page, "Araç sınıfları");
    await button(page, "Hazır listeyi ekle").click();
    await expect(row(page, /Ekonomi/)).toContainText("21 yaş");
  });

  await test.step("a vehicle is opened", async () => {
    await menu(page, "Araçlar");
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
    await expect(page.getByText(/41\.200 km/).first()).toBeVisible();
  });

  await test.step("a paper about to end is seen in the list and on Bugün", async () => {
    await button(page, "Tarihleri değiştir").click();
    await fillDialog(page, {
      "Muayene bitişi": dayFrom(10),
      "Kasko bitişi": dayFrom(300),
    });
    await expect(page.getByText(shown(dayFrom(10))).first()).toBeVisible();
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
    await button(page, "Krokiyi kaydet").click();
    await expect(page.getByText("Hasar krokisi kaydedildi.")).toBeVisible();
    await expect(page.getByText(/Sol ön kapı/).first()).toBeVisible();
    await button(page, /onarıldı$/i)
      .first()
      .click();
    await fillDialog(page, { "Ne yapıldı?": "Boyandı" }, "Onarıldı");
    await expect(page.getByText(/Boyandı/).first()).toBeVisible();
  });

  await test.step("it goes to maintenance and comes back with its cost", async () => {
    await tab(page, /^Özet/);
    await button(page, "Bakıma al").click();
    await fillDialog(page, { Neden: "Periyodik bakım" }, "Bakıma al");
    await expect(
      page.getByText("Bakımda", { exact: true }).first()
    ).toBeVisible();
    await tab(page, /^Bakım/);
    await button(page, "Plan ekle").click();
    await fillDialog(page, { "Kaç km'de bir": "10000" });
    await expect(row(page, /Periyodik bakım/)).toContainText("10.000 km");
    await button(page, "Bakımı kaydet").click();
    await fillDialog(
      page,
      { Km: "42000", "Tutar (KDV hariç)": "3500", KDV: "700" },
      "Bakımı kaydet"
    );
    await expect(row(page, /Periyodik bakım/)).toContainText("52.000 km");
    await expect(
      page.getByText("Müsait", { exact: true }).first()
    ).toBeVisible();
    await tab(page, /^Masraflar/);
    await expect(row(page, /Bakım/)).toContainText("4.200,00 TL");
  });

  await test.step("the price list is written, put in force and raised", async () => {
    await settings(page, "Fiyatlar");
    await button(page, "Fiyat listesini aç").click();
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
    await button(page, "Yürürlüğe koy").click();
    await expect(page.getByText("Yeni fiyatlar yürürlükte.")).toBeVisible();
    await button(page, "Toplu değiştir").click();
    const box = dialog(page);
    await field(box, "Oran").fill("10");
    await expect(box.getByRole("row", { name: /1–3 gün/ })).toContainText(
      "1.600,00 TL"
    );
    await button(box, "Taslağa yaz").click();
    await expect(page.getByText(/Bu bir taslak/)).toBeVisible();
    await expect(grid.getByRole("row", { name: /Ekonomi/ })).toContainText(
      "1.600,00 TL"
    );
    await button(page, "Yürürlüğe koy").click();
    await expect(page.getByText(/Yeni fiyatlar .* günü başlar/)).toBeVisible();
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
    await button(page, "İleri").click();
    await button(page, "İleri").click();
    await field(page, "Alış fiyatı").fill("1180000");
    await field(page, "Liste fiyatı").fill("1365000");
    await button(page, "Stoğa al").click();
    await expect(
      page.getByRole("heading", { name: "06 GLR 401" }).first()
    ).toBeVisible();
    await tab(page, /^Özet ve kâr/);
    await expect(page.getByText("185.000,00 TL").first()).toBeVisible();
    await tab(page, /^İlan/);
    await expect(page.getByTestId("listing")).toContainText(
      "Volkswagen Passat"
    );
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
    await expect(page.getByText(/· 2 satır/)).toBeVisible();
    await button(page, "İleri").click();
    await button(page, "İleri").click();
    await expect(page.getByText(/2 yeni kayıt eklenecek/)).toBeVisible();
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
