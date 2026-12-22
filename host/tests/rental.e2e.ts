// The acceptance scenarios of the rental (program-docs engine document section 9) in the built host,
// driven as a user does; the cards a scenario starts from are written over the page's own bridge.
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import {
  answerDialogs,
  ask,
  button,
  choose,
  dialog,
  field,
  menu,
  more,
  openRow,
  row,
  tab,
} from "./drive";
import { launchHost, passFirstStart } from "./launch";

type Row = { readonly id: string; readonly version: number };

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);
/** A moment some hours from now, as the forms write it. */
const at = (hours: number): string => {
  const date = new Date();
  date.setHours(date.getHours() + hours);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
};
const day = (hours: number): string => at(hours).slice(0, 10);
const kurus = (lira: number): number => lira * 100;

const save = async (page: Page, record: string, values: object): Promise<Row> =>
  ask<Row>(page, `${record}:save`, values);

const next = (page: Page) => button(page, "İleri").click();
const fact = (page: Page, text: string | RegExp) =>
  expect(page.getByText(text).first()).toBeVisible();
/** Picks a card in a searched list. */
const pickCard = async (
  page: Page,
  scope: ReturnType<Page["locator"]> | Page,
  label: string,
  name: string
): Promise<void> => {
  await field(scope, label).click();
  await page.keyboard.type(name);
  await page.getByRole("option", { name }).first().click();
};

const closed = (page: Page) => expect(page.getByRole("dialog")).toHaveCount(0);

const DRIVER = {
  id_kind: "tckn",
  id_no: "10000000146",
  address: "Lale Sokak 5 Kadıköy",
  birth_date: "1990-05-01",
  licence_no: "123456",
  licence_class: "B",
  licence_issued_on: "2012-01-01",
};

/** A rental company ready to work: its papers' facts, a class with its prices, a vehicle. */
const openCompany = async (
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

// Playwright takes no picture of an Electron window by itself.
let shown: Page | undefined;
test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus)
    await shown
      ?.screenshot({ path: info.outputPath("failed.png") })
      .catch(() => undefined);
});

const start = async (company: string) => {
  const host = await launchHost();
  host.page.setDefaultTimeout(10_000);
  shown = host.page;
  await passFirstStart(host.page, { company, isSample: false });
  return host;
};

test("S01, S11: a rental from its reservation to its closing, without the internet", async () => {
  test.setTimeout(300_000);
  const { app, page } = await start("Kaya Rent");
  await page.context().setOffline(true);
  const { car, person } = await openCompany(
    page,
    [1_200, 1_000, 900, 800, 700],
    3_000
  );
  await car("34 KRL 501");
  await save(page, "rates.extra", {
    name: "Bebek koltuğu",
    sale_price: 500_000,
    per: "day",
  });
  await person("Veli Kaya", DRIVER);
  await person("Ayşe Kaya", { ...DRIVER, id_no: "20000000046" });
  // Five days that ended three hours ago.
  const [from, to] = [at(-123), at(-3)];

  await test.step("a class is reserved", async () => {
    await menu(page, "Kiralamalar");
    await more(page, "Rezervasyon yap");
    const box = dialog(page);
    await field(box, "Ad soyad").fill("Veli Kaya");
    await field(box, "Telefon").fill("0532 610 44 18");
    await choose(box, "Araç sınıfı", /Ekonomi/);
    await field(box, "Alış").fill(from);
    await field(box, "Dönüş").fill(to);
    await button(box, "Kaydet").click();
    await closed(page);
    await fact(page, "5.000,00 TL");
  });

  await test.step("the contract is made of it: two drivers, a baby seat", async () => {
    await button(page, "Sözleşmeye çevir").click();
    await next(page);
    await choose(page, "Araç", /34 KRL 501/);
    await page
      .getByRole("group", { name: "Bebek koltuğu adedi" })
      .getByRole("button")
      .last()
      .click();
    await next(page);
    await pickCard(page, page, "Kiracı", "Veli Kaya");
    const drivers = page.locator("fieldset.trip-driver");
    if ((await drivers.count()) === 0)
      await button(page, "Sürücü ekle").click();
    if (!(await drivers.first().innerText()).includes("Kimlik"))
      await pickCard(page, drivers.first(), "Ad soyad", "Veli Kaya");
    await button(page, "Ek sürücü ekle").click();
    await pickCard(page, drivers.nth(1), "Ad soyad", "Ayşe Kaya");
    await page.getByRole("radio", { name: /Kendisi için/ }).click();
    await next(page);
    await choose(page, "Araç güvencesi", /Kasko/);
    await fact(page, "5.250,00 TL");
    await button(page, "Sözleşmeyi kaydet").click();
    await expect(
      page.getByRole("heading", { name: /Veli Kaya/ }).first()
    ).toBeVisible();
  });

  await test.step("the deposit is a hold on the card", async () => {
    await button(page, "Teminat al").first().click();
    const box = dialog(page);
    await expect(box.getByRole("radio", { name: "Nakit" })).toHaveCount(0);
    await field(box, "Provizyon no").fill("P-1");
    await button(box, "Teminatı yaz").click();
    await closed(page);
  });

  await test.step("the vehicle is given: km, fuel, two marks, four photos, the signature", async () => {
    await button(page, "Teslim et").click();
    await field(page, "Teslim zamanı").fill(from);
    await field(page, "Km").fill("40000");
    await page.getByRole("radio", { name: "6/8" }).click();
    await next(page);
    await next(page);
    for (const [part, kind] of [
      [/Ön tampon/, /Çizik/],
      [/Motor kaputu/, /Ezik/],
    ] as const) {
      await button(page, "Hasar ekle").first().click();
      const box = dialog(page);
      await choose(box, "Bölge", part);
      await box.getByRole("radio", { name: kind }).click();
      await button(box, "Kaydet").click();
      await closed(page);
    }
    await page
      .locator('input[type="file"]')
      .first()
      .setInputFiles(
        ["on", "arka", "sol", "sag"].map((name) => ({
          name: `${name}.png`,
          mimeType: "image/png",
          buffer: Buffer.concat([PNG, Buffer.from(name)]),
        }))
      );
    await next(page);
    await page.getByRole("radio", { name: "Basılı" }).click();
    await button(page, "Teslim et").last().click();
    await fact(page, "34 KRL 501 teslim edildi.");
    await tab(page, /^Teslim ve iade/);
    await fact(page, /40\.000 km/);
    await expect(button(page, "İmzalat")).toHaveCount(0);
  });

  await test.step("it comes back three hours late, driven over its limit, with a new damage", async () => {
    await button(page, "İade al").first().click();
    await field(page, "Km").fill("41800");
    await page.getByRole("radio", { name: "4/8" }).click();
    await next(page);
    await next(page);
    await button(page, "Hasar ekle").first().click();
    const box = dialog(page);
    await choose(box, "Bölge", /Arka tampon/);
    await box.getByRole("radio", { name: /Ezik/ }).click();
    await button(box, "Kaydet").click();
    await closed(page);
    await next(page);
    await page.getByRole("radio", { name: "Basılı" }).click();
    await button(page, "İade al").last().click();
    // The card was opened today with 40.000 km: the wizard goes back to the km and asks.
    await page.getByRole("checkbox", { name: "Km doğru" }).check();
    for (let step = 0; step < 3; step += 1) await next(page);
    await button(page, "İade al").last().click();
    await fact(page, "34 KRL 501 iade alındı.");
  });
  await test.step("the differences are charged once the expert's report is there", async () => {
    await fact(page, /300 km aşım/);
    await fact(page, /2\/8 eksik/);
    await fact(page, /3 saat geç, 1 ek gün/);
    const item = (name: RegExp) =>
      page.locator("fieldset.trip-driver").filter({ hasText: name });
    await field(item(/2\/8 eksik/), "Kiracıdan istenecek").fill("500");
    const damage = item(/Ezik/);
    await field(damage, "Kiracıdan istenecek").fill("400");
    await choose(damage, "Güvence", /[Ss]ürücü/);
    await button(page, /^Farkları kapat/).click();
    await fact(page, /[Ee]ksper raporu/);
    const report = join(tmpdir(), `eksper-${String(Date.now())}.pdf`);
    writeFileSync(report, "%PDF-1.4\n%%EOF\n");
    await answerDialogs(app, { open: report, save: report });
    await button(page, "Dosya ekle").first().click();
    await fact(page, "1 belge eklendi.");
    await button(page, /^Farkları kapat/).click();
    await fact(page, /Farklar kapatıldı: 2\.500/);
  });

  await test.step("it is paid by card and by the hold, and closed", async () => {
    await tab(page, /^Hesap/);
    await fact(page, "7.750,00 TL");
    await more(page, "Tahsil et");
    const paid = dialog(page);
    // A consumer's rent is never taken in cash (md. 13/1).
    await expect(paid.getByRole("radio", { name: "Nakit" })).toHaveCount(0);
    await field(paid, "Tutar").fill("5250");
    await paid.getByRole("radio", { name: "Kart" }).click();
    await button(paid, "Tahsil et").click();
    await closed(page);
    await button(page, "Teminattan kes").click();
    const box = dialog(page);
    await expect(field(box, "Kesilecek tutar")).toHaveValue(/^2\.?500/);
    await field(box, "Neden").fill("İade farkları");
    await button(box, "Kes").click();
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await box.getByRole("checkbox", { name: /kiracıya bildirildi/ }).check();
    await button(box, "Kes").click();
    await closed(page);
    await button(page, "Teminatı serbest bırak").click();
    await button(dialog(page), "Serbest bırak").click();
    await closed(page);
    await button(page, "Kiralamayı kapat").click();
    await fact(page, "Kiralama kapandı.");
    await tab(page, /^Bildirim/);
    await expect(row(page, /Teslim bildirimi/)).toContainText("Bekliyor");
    await expect(row(page, /İade bildirimi/)).toContainText("Bekliyor");
  });
  await app.close();
});

/** A contract written over the bridge: these scenarios are about what comes after it. */
const contractOf = (
  page: Page,
  values: Readonly<Record<string, unknown>>
): Promise<{ id: string; code: string }> =>
  ask(page, "rental.contract.save", {
    isConsumer: true,
    coverKind: "kasko",
    kmLimitMode: "daily",
    kmLimit: 300,
    extraKmPrice: 20_000,
    ...values,
  });
const openRental = async (page: Page, code: string): Promise<void> => {
  await menu(page, "Kiralamalar");
  await tab(page, /^Tümü/);
  await openRow(page, new RegExp(code));
};
/** Gives the vehicle or takes it back in the wizard, signed on paper. */
const look = async (
  page: Page,
  verb: "İade al" | "Teslim et",
  { at: when = "", km, fuel }: { at?: string; km: number; fuel: string }
): Promise<void> => {
  await button(page, verb).first().click();
  if (when !== "")
    await field(
      page,
      verb === "İade al" ? "İade zamanı" : "Teslim zamanı"
    ).fill(when);
  await field(page, "Km").fill(String(km));
  await page.getByRole("radio", { name: fuel }).click();
  for (let step = 0; step < 3; step += 1) await next(page);
  await page.getByRole("radio", { name: "Basılı" }).click();
  await button(page, verb).last().click();
};

test("S14: a commercial renter's account, deposit and invoice", async () => {
  test.setTimeout(240_000);
  const { app, page } = await start("Kaya Rent");
  const { car, person } = await openCompany(
    page,
    [1_000, 1_000, 1_000, 1_000, 1_000]
  );
  const clio = await car("34 KRL 501", { km: null });
  const seat = await save(page, "rates.extra", {
    name: "Bebek koltuğu",
    sale_price: 500_000,
    per: "day",
  });
  const firm = await person("Demir Ltd.", {
    kind: "company",
    tax_number: "9876543217",
    opening_balance: kurus(500),
  });
  const man = await person("Ali Demir", DRIVER);
  const { code } = await contractOf(page, {
    customer: firm.id,
    isConsumer: false,
    coverDeductible: 0,
    vehicle: clio.id,
    startsAt: at(-96),
    endsAt: at(0),
    total: kurus(4_200),
    manualReason: "Anlaşma",
    drivers: [{ customer: man.id }],
    extras: [{ extra: seat.id, qty: 1 }],
  });
  const debt = async (text: string): Promise<void> => {
    await menu(page, "Müşteriler");
    await tab(page, /^Tümü/);
    await expect(row(page, /Demir Ltd\./)).toContainText(text);
    await openRental(page, code);
  };
  await openRental(page, code);
  await more(page, "Tahsil et");
  await field(dialog(page), "Tutar").fill("1000");
  await dialog(page).getByRole("radio", { name: "Nakit" }).click();
  await button(dialog(page), "Tahsil et").click();
  await closed(page);
  await more(page, "Teminat al");
  await dialog(page).getByRole("radio", { name: "Nakit" }).click();
  await field(dialog(page), "Tutar").fill("5000");
  await button(dialog(page), "Teminatı yaz").click();
  await closed(page);
  await look(page, "Teslim et", { at: at(-96), km: 40_000, fuel: "Dolu" });
  await fact(page, "34 KRL 501 teslim edildi.");
  await debt("3.700,00 TL borçlu");
  await look(page, "İade al", { km: 41_500, fuel: "Dolu" });
  await fact(page, "34 KRL 501 iade alındı.");
  await fact(page, /300 km aşım/);
  await button(page, /^Farkları kapat/).click();
  await fact(page, /Farklar kapatıldı: 600/);
  await debt("4.300,00 TL borçlu");
  await button(page, "Teminattan kes").click();
  await field(dialog(page), "Kesilecek tutar").fill("600");
  await field(dialog(page), "Neden").fill("Km aşımı");
  await button(dialog(page), "Kes").click();
  await closed(page);
  await debt("3.700,00 TL borçlu");
  await menu(page, "Müşteriler");
  await tab(page, /^Tümü/);
  await openRow(page, /Demir Ltd\./);
  await button(page, "Tahsil et").first().click();
  await expect(field(dialog(page), "Tutar")).toHaveValue(/^3\.?700/);
  await dialog(page).getByRole("radio", { name: "Nakit" }).click();
  await button(dialog(page), "Tahsil et").click();
  await closed(page);
  await openRental(page, code);
  await button(page, "Teminatı iade et").click();
  await fact(page, /4\.400,00/);
  await button(dialog(page), "İade et").click();
  await closed(page);
  await tab(page, /^Hesap/);
  await page.getByRole("button", { name: "Taslak" }).first().click();
  await fact(page, "4.800,00 TL");
  await button(page, "Faturayı kes").click();
  await fact(page, "Fatura kesildi.");
  await fact(page, /SFT/);
  await openRental(page, code);
  await button(page, "Kiralamayı kapat").click();
  await fact(page, "Kiralama kapandı.");
  await app.close();
});

test("S04: a month's tolls out of a file, and a fine", async () => {
  test.setTimeout(240_000);
  const { app, page } = await start("Kaya Rent");
  const { car, person } = await openCompany(
    page,
    [1_200, 1_000, 900, 800, 700]
  );
  const clio = await car("34 KRL 501", { km: null });
  const veli = await person("Veli Kaya", DRIVER);
  const { id } = await contractOf(page, {
    customer: veli.id,
    vehicle: clio.id,
    startsAt: at(-48),
    endsAt: at(24),
    drivers: [{ customer: veli.id }],
  });
  await ask(page, "rental.handover.out", {
    contract: id,
    at: at(-48),
    km: 40_000,
    fuel: 8,
  });
  const dots = (hours: number): string =>
    `${day(hours).split("-").reverse().join(".")} ${at(hours).slice(11)}:15`;
  const file = join(tmpdir(), `hgs-${String(Date.now())}.csv`);
  writeFileSync(
    file,
    `\uFEFFPlaka;Geçiş tarihi;Giriş;Çıkış;Tutar\r\n${Array.from(
      { length: 50 },
      (_, index) =>
        `34krl501;${dots(index < 47 ? index - 47 : index - 120)};Kurtköy;Gebze;12,50`
    ).join("\r\n")}\r\n`
  );
  await answerDialogs(app, { open: file, save: file });
  const load = async (): Promise<void> => {
    await menu(page, "Ceza ve geçişler");
    await button(page, "Dosya yükle").first().click();
    await button(page, "Dosya seç").click();
    // The file's columns are known: the wizard is at the matching by itself.
    await fact(page, /Eşleme hatırlanır/);
    await next(page);
  };
  await load();
  await fact(page, "Araç ofisteydi");
  await button(page, /50 kaydı al/).click();
  await menu(page, "Ceza ve geçişler");
  await expect(page.getByRole("tab", { name: /^Eşleşmeyen/ })).toContainText(
    "3"
  );
  await expect(
    page.getByRole("tab", { name: /^Kiracıya yansıtılacak/ })
  ).toContainText("47");
  await load();
  await fact(page, "Önce yazılmış");
  await next(page).catch(() => undefined);
  await menu(page, "Ceza ve geçişler");
  await tab(page, /^Kiracıya yansıtılacak/);
  await button(page, "Hepsini yansıt").click();
  await button(dialog(page), "Yansıt").click();
  await closed(page);
  await expect(page.getByRole("tab", { name: /^Tahsil/ })).toContainText("47");

  await more(page, "Tek kayıt ekle");
  const box = dialog(page);
  await choose(box, "Tür", /Trafik cezası/);
  await pickCard(page, box, "Plaka", "34 KRL 501");
  await field(box, "Ne zaman").fill(at(-5));
  await field(box, "Tutar").fill("2720");
  await button(box, "Kaydet").click();
  await closed(page);
  await tab(page, /^Kiracıya yansıtılacak/);
  await row(page, /Trafik cezası/)
    .getByText("Trafik cezası")
    .click();
  await button(dialog(page), "Bildirim yazısı bas").click();
  await field(dialog(page), "Yazının gideceği kurum").fill("Trafik Şubesi");
  await expect(button(dialog(page), "Yazdır")).toBeEnabled();
  await app.close();
});

test("S02, S03, S05: a taken vehicle, a young driver, a swap and an extension", async () => {
  test.setTimeout(240_000);
  const { app, page } = await start("Kaya Rent");
  const { car, person } = await openCompany(
    page,
    [1_200, 1_000, 900, 800, 700],
    3_000
  );
  const [clio, spare] = [
    await car("34 KRL 501", { km: null }),
    await car("34 KRL 502", { km: null }),
  ];
  const veli = await person("Veli Kaya", DRIVER);
  const young = new Date().getFullYear() - 20;
  await person("Genç Sürücü", {
    ...DRIVER,
    id_no: "20000000046",
    birth_date: `${String(young)}-01-01`,
    licence_issued_on: `${String(young + 18)}-06-01`,
  });
  const { code } = await contractOf(page, {
    customer: veli.id,
    vehicle: clio.id,
    startsAt: at(-24),
    endsAt: at(48),
    drivers: [{ customer: veli.id }],
  });
  await openRental(page, code);
  await button(page, "Teminat al").first().click();
  await field(dialog(page), "Provizyon no").fill("P-1");
  await button(dialog(page), "Teminatı yaz").click();
  await closed(page);
  await look(page, "Teslim et", { at: at(-24), km: 40_000, fuel: "Dolu" });
  await fact(page, "34 KRL 501 teslim edildi.");

  await test.step("the taken vehicle is not offered; a young driver needs a reason", async () => {
    await menu(page, "Kiralamalar");
    await button(page, "Yeni kiralama").click();
    await field(page, "Alış").fill(at(24));
    await field(page, "Dönüş").fill(at(72));
    await choose(page, "Araç sınıfı", /Ekonomi.*1/);
    await next(page);
    await field(page, "Araç").click();
    await expect(page.getByRole("option", { name: /34 KRL 501/ })).toHaveCount(
      0
    );
    await page.getByRole("option", { name: /34 KRL 502/ }).click();
    await next(page);
    await pickCard(page, page, "Kiracı", "Genç Sürücü");
    const drivers = page.locator("fieldset.trip-driver");
    if (!(await drivers.first().innerText()).includes("Kimlik"))
      await pickCard(page, drivers.first(), "Ad soyad", "Genç Sürücü");
    await page.getByRole("radio", { name: /Kendisi için/ }).click();
    await fact(page, /^Yaşı 21 yaş sınırının altında/);
    await next(page);
    await field(page, "Yine de eklemenin nedeni").fill("Babası da sürücü");
    await next(page);
    await choose(page, "Araç güvencesi", /Kasko/);
    await button(page, "Sözleşmeyi kaydet").click();
    await expect(
      page.getByRole("heading", { name: /Genç Sürücü/ }).first()
    ).toBeVisible();
    await tab(page, /^Sürücüler/);
    await fact(page, /Babası da sürücü/);
    await more(page, "Kiralamayı iptal et");
    await field(dialog(page), "Neden").fill("Vazgeçti");
    await button(dialog(page), /[İi]ptal et/).click();
    await closed(page);
  });

  await test.step("a broken vehicle is changed for another, then the rental is extended", async () => {
    await openRental(page, code);
    await more(page, "Araç değiştir");
    const box = dialog(page);
    await field(box, "Neden").fill("Arıza");
    await expect(box).toContainText("34 KRL 501");
    const kms = box.getByLabel("Km", { exact: false });
    await kms.first().fill("40200");
    await box.getByRole("radio", { name: "7/8" }).first().click();
    await choose(box, "Araç", /34 KRL 502/);
    await kms.last().fill("10000");
    await box.getByRole("radio", { name: "Dolu" }).last().click();
    await button(box, "Değiştir").click();
    await fact(page, "34 KRL 502 verildi.");
    await tab(page, /^Teslim ve iade/);
    await fact(page, "34 KRL 501: iade");
    await fact(page, "34 KRL 502: teslim");
    await tab(page, /^Geçmiş/);
    await fact(page, /Arıza/);
    await tab(page, /^Bildirim/);
    await expect(row(page, /Araç değişimi bildirimi/)).toContainText(
      "Bekliyor"
    );
    await more(page, "Uzat");
    await field(dialog(page), "Yeni dönüş").fill(at(48 + 72));
    // Three days at 1.200 became six at 1.000.
    await expect(field(dialog(page), "Yeni toplam")).toHaveValue(/6\.000/);
    await button(dialog(page), "Uzat").click();
    await closed(page);
    await tab(page, /^Hesap/);
    await fact(page, "6.000,00 TL");
  });
  void spare;
  await app.close();
});

test("S06: a long rental's months are charged once, however often the program opens", async () => {
  test.setTimeout(240_000);
  const { app, page, folder } = await start("Kaya Rent");
  const { car, person } = await openCompany(
    page,
    [1_200, 1_000, 900, 800, 700]
  );
  const clio = await car("34 KRL 501", { km: null });
  const firm = await person("Demir Ltd.", {
    kind: "company",
    tax_number: "9876543217",
  });
  const man = await person("Ali Demir", DRIVER);
  // Its third month began some days ago.
  const { id, code } = await contractOf(page, {
    kind: "long_term",
    customer: firm.id,
    isConsumer: false,
    coverDeductible: 0,
    vehicle: clio.id,
    startsAt: at(-24 * 66),
    endsAt: at(24 * 300),
    total: kurus(20_000),
    kmLimitMode: "unlimited",
    kmLimit: null,
    extraKmPrice: null,
    drivers: [{ customer: man.id }],
  });
  await ask(page, "rental.handover.out", {
    contract: id,
    at: at(-24 * 66),
    km: 40_000,
    fuel: 8,
  });
  const isRight = async (shownPage: Page): Promise<void> => {
    await openRental(shownPage, code);
    await tab(shownPage, /^Hesap/);
    await fact(shownPage, "60.000,00 TL");
    await expect(shownPage.getByRole("button", { name: "Taslak" })).toHaveCount(
      3
    );
  };
  await isRight(page);
  await app.close();
  for (let round = 0; round < 2; round += 1) {
    const again = await launchHost({ folder });
    shown = again.page;
    await again.page.getByRole("heading", { name: "Bugün" }).first().waitFor();
    await isRight(again.page);
    await again.app.close();
  }
});
