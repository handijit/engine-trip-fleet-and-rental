// The acceptance scenarios of the gallery (program-docs engine document section 9) in the built
// host, driven as a user does; customers and the firm's facts are written over the page's bridge.
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect } from "@playwright/test";
import type { ElectronApplication, Page } from "@playwright/test";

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
import {
  closed,
  fact,
  kurus,
  next,
  pickCard,
  PNG,
  save,
  start,
  test,
} from "./scenes";
import type { Row } from "./scenes";

/** A gallery ready to work: its papers' facts, its licence. */
const openGallery = async () => {
  const host = await start("Yıldız Oto");
  const { page } = host;
  const { version } = await ask<Row>(page, "core.company.get");
  await ask(page, "core.company.save", {
    version,
    name: "Yıldız Oto",
    legal_name: "Yıldız Otomotiv Ltd. Şti.",
    tax_number: "1234567890",
    tax_office: "Kadıköy",
    address: "Bağdat Cad. 1 Kadıköy",
    phone: "0216 123 45 67",
  });
  await ask(page, "core.settings.save", {
    key: "company.licenceNo",
    value: "34-1234",
  });
  const person = (name: string) =>
    save(page, "party.account", {
      name,
      phone: "0532 610 44 18",
      address: "Lale Sokak 5 Kadıköy",
    });
  const stock = (plate: string, values: object) =>
    save(page, "stock.vehicle", {
      plate,
      make: "Fiat",
      model: "Egea",
      model_year: new Date().getFullYear() - 4,
      km: 90_000,
      ownership: "own",
      acquired_on: new Date().toLocaleDateString("sv"),
      ...values,
    });
  return { ...host, person, stock };
};

const openStock = async (page: Page, plate: string): Promise<void> => {
  await menu(page, "Stok araçlar");
  await openRow(page, new RegExp(plate));
};
/** Adds each paper the page says is missing, with one press each. */
const addPapers = async (
  app: ElectronApplication,
  page: Page
): Promise<void> => {
  for (const paper of ["Ruhsat", "Ekspertiz raporu", "Fotoğraf"]) {
    const file = join(tmpdir(), `galeri-${String(Date.now())}.png`);
    writeFileSync(file, Buffer.concat([PNG, Buffer.from(file + paper)]));
    await answerDialogs(app, { open: file, save: file });
    await button(page, `${paper} ekle`).click();
    if (paper === "Ekspertiz raporu") {
      // Closed without its day, the page still asks for the day.
      await button(dialog(page), "Vazgeç").click();
      await button(page, "Ekspertiz raporunun tarihini yaz").click();
      await field(dialog(page), "Raporun günü").fill(
        new Date().toLocaleDateString("sv")
      );
      await field(dialog(page), "Rapor no").fill("EKS-7");
      await button(dialog(page), "Kaydet").click();
      await closed(page);
      await expect(
        button(page, "Ekspertiz raporunun tarihini yaz")
      ).toHaveCount(0);
    }
    await expect(button(page, `${paper} ekle`)).toHaveCount(0);
  }
};
const spend = async (page: Page, kind: RegExp, lira: number): Promise<void> => {
  await button(page, "Masraf ekle").first().click();
  const box = dialog(page);
  await choose(box, "Tür", kind);
  await field(box, "Tutar (KDV hariç)").fill(String(lira));
  await button(box, "Kaydet").click();
  await closed(page);
};
/** Opens a sale on the vehicle's page and leaves the down payment for later. */
const sell = async (
  page: Page,
  buyer: string,
  lira: number,
  more: (box: ReturnType<typeof dialog>) => Promise<void> = () =>
    Promise.resolve()
): Promise<void> => {
  await button(page, "Satış aç").first().click();
  const box = dialog(page);
  await pickCard(page, box, "Alıcı", buyer);
  await field(box, "Satış fiyatı").fill(String(lira));
  await more(box);
  await button(box, "Satışı aç").click();
  await expect(dialog(page)).toContainText("Kapora al");
};
const collect = async (page: Page, lira: number): Promise<void> => {
  const box = dialog(page);
  await field(box, "Tutar").fill(String(lira));
  await box.getByRole("radio", { name: "Havale" }).click();
  await button(box, /^(Kapora al|Tahsil et)$/).click();
  await closed(page);
};
const notary = async (page: Page): Promise<void> => {
  await button(page, "Noter günü").first().click();
  await button(dialog(page), "Kaydet").click();
  await closed(page);
};
const deliver = async (page: Page, plate: string): Promise<void> => {
  await button(page, "Teslim et").first().click();
  await button(dialog(page), "Teslim et").click();
  await fact(page, `${plate} teslim edildi.`);
};
const share = (page: Page, whose: string | RegExp) =>
  page
    .getByRole("table", { name: "Paylar" })
    .getByRole("row", { name: whose })
    .first();
const owes = async (page: Page, who: string, text: string): Promise<void> => {
  await menu(page, "Müşteriler");
  await tab(page, /^Tümü/);
  await expect(row(page, new RegExp(who))).toContainText(text);
};

test("S07: an appraised vehicle is bought, sold on credit and delivered", async () => {
  test.setTimeout(240_000);
  const { app, page, person } = await openGallery();
  await person("Satan Kişi");
  await person("Alan Kişi");

  await test.step("it is appraised and bought", async () => {
    await menu(page, "Alım ve takas");
    await button(page, "Araç değerlendir").first().click();
    await pickCard(page, page, "Aracın sahibi", "Satan Kişi");
    await field(page, "Plaka").fill("34 GLR 701");
    await field(page, "Marka").fill("Renault");
    await field(page, "Model").fill("Megane");
    await field(page, "Model yılı").fill(String(new Date().getFullYear() - 4));
    await field(page, "Km").fill("90000");
    await next(page);
    await next(page);
    await field(page, "İstenen fiyat").fill("850000");
    await field(page, "Verilen değer").fill("800000");
    await next(page);
    await page.getByRole("radio", { name: "Stoğa alınacak" }).click();
    await button(page, "Kaydet ve stoğa al").click();
    await expect(field(page, "Plaka")).toHaveValue("34 GLR 701");
    await next(page);
    await next(page);
    await expect(field(page, "Alış fiyatı")).toHaveValue(/^800\.?000/);
    await choose(page, "Alış belgesi", /Noter satışı/);
    await field(page, "Liste fiyatı").fill("900000");
    await button(page, "Stoğa al").click();
    await fact(page, "34 GLR 701 stoğa girdi.");
  });

  await test.step("three expenses make it cost 830.000", async () => {
    await tab(page, /^Masraflar/);
    await spend(page, /Boya|Kaporta/, 15_000);
    await spend(page, /Bakım/, 10_000);
    await spend(page, /Yıkama|Temizlik|Diğer/, 5_000);
    await tab(page, /^Özet ve kâr/);
    await fact(page, "830.000,00 TL");
  });

  await test.step("it is sold with a down payment, credit and a notary day", async () => {
    await sell(page, "Alan Kişi", 900_000, async (box) => {
      await choose(box, "Ödeme yolu", /^Kredi$/);
      await field(box, "Kredi veren banka").fill("Ziraat");
      await field(box, "Kredi tutarı").fill("500000");
    });
    await collect(page, 20_000);
    await button(page, "Kredi sonucu").first().click();
    const box = dialog(page);
    await box.getByRole("radio", { name: "Onaylandı" }).click();
    await button(box, "Kaydet").click();
    await closed(page);
    await notary(page);
  });

  await test.step("it is not delivered until its papers are there", async () => {
    await button(page, "Teslim et").first().click();
    await button(dialog(page), "Teslim et").click();
    await expect(dialog(page)).toContainText(/Ruhsat/);
    await button(dialog(page), "Vazgeç").click();
    await closed(page);
    await addPapers(app, page);
    await deliver(page, "34 GLR 701");
    await fact(page, "70.000,00 TL");
    await expect(share(page, /Bizim payımız/)).toContainText("70.000,00");
  });
  await owes(page, "Alan Kişi", "880.000,00 TL borçlu");
  await app.close();
});

test("S08: a partner's part, and a consigned vehicle's owner", async () => {
  test.setTimeout(240_000);
  const { app, page, person, stock } = await openGallery();
  const partner = await person("Ortak Kişi");
  const owner = await person("Araç Sahibi");
  await person("Alan Kişi");
  await stock("34 GLR 801", {
    ownership: "partnership",
    purchase_price: kurus(600_000),
    purchase_document: "notary",
    shares: [{ partner: partner.id, share: 4_000 }],
  });
  await stock("34 GLR 802", {
    ownership: "consignment",
    consignor: owner.id,
    consignor_price: kurus(500_000),
    commission: 300,
  });
  const through = async (plate: string, lira: number): Promise<void> => {
    await sell(page, "Alan Kişi", lira);
    await collect(page, 10_000);
    await notary(page);
    await addPapers(app, page);
    await deliver(page, plate);
  };
  await openStock(page, "34 GLR 801");
  await tab(page, /^Masraflar/);
  await spend(page, /Bakım/, 20_000);
  await tab(page, /^Özet ve kâr/);
  await through("34 GLR 801", 700_000);
  await expect(share(page, /Bizim payımız/)).toContainText("48.000,00");
  await expect(share(page, /Ortak Kişi/)).toContainText("32.000,00");
  await openStock(page, "34 GLR 802");
  await through("34 GLR 802", 550_000);
  await expect(share(page, /Araç Sahibi/)).toContainText("500.000,00");
  await expect(share(page, /Komisyonumuz/)).toContainText("16.500,00");
  await expect(share(page, /Bizim payımız/)).toContainText("33.500,00");
  await owes(page, "Ortak Kişi", "32.000,00 TL");
  await owes(page, "Araç Sahibi", "500.000,00 TL");
  await app.close();
});

test("S09: the buyer's own vehicle in part payment", async () => {
  test.setTimeout(240_000);
  const { app, page, person, stock } = await openGallery();
  const buyer = await person("Alan Kişi");
  await stock("34 GLR 901", {
    purchase_price: kurus(800_000),
    purchase_document: "notary",
  });
  await save(page, "stock.appraisal", {
    customer: buyer.id,
    purpose: "tradein",
    plate: "34 TKS 902",
    make: "Renault",
    model: "Clio",
    model_year: new Date().getFullYear() - 5,
    km: 110_000,
    offered_price: kurus(300_000),
    valid_until: new Date(Date.now() + 5 * 86_400_000).toLocaleDateString("sv"),
  });
  await openStock(page, "34 GLR 901");
  await sell(page, "Alan Kişi", 900_000, async (box) => {
    await field(box, "Takas aracı").click();
    await page.getByRole("option", { name: /34 TKS 902/ }).click();
    await field(box, "Takas değeri").fill("300000");
  });
  await collect(page, 600_000);
  await notary(page);
  await addPapers(app, page);
  await deliver(page, "34 GLR 901");
  await tab(page, /^Tahsilat/);
  await expect(page.getByTestId("deal-money")).toContainText("Kalan0,00 TL");
  await tab(page, /^Takas/);
  await button(page, "34 TKS 902").click();
  await fact(page, "300.000,00 TL");
  await menu(page, "Müşteriler");
  await tab(page, /^Tümü/);
  await expect(row(page, /Alan Kişi/)).not.toContainText(/borçlu|alacaklı/);
  await app.close();
});

test("S10: a customer who waits for a vehicle is told once", async () => {
  test.setTimeout(240_000);
  const { app, page, person, stock } = await openGallery();
  // The message's link is not opened on the machine the test runs on.
  await app.evaluate(({ shell }) => {
    shell.openExternal = () => Promise.resolve();
  });
  await person("Bekleyen Bir");
  await person("Bekleyen İki");
  const waits = async (name: string, budget: number): Promise<void> => {
    await menu(page, "Arayışlar");
    await button(page, "Yeni arayış").first().click();
    const box = dialog(page);
    await pickCard(page, box, "Müşteri", name);
    await field(box, "Marka").fill("Fiat");
    await field(box, "Bütçe").fill(String(budget));
    await button(box, "Kaydet").click();
    await closed(page);
  };
  await waits("Bekleyen Bir", 1_000_000);
  await waits("Bekleyen İki", 850_000);
  await stock("34 GLR 100", {
    purchase_price: kurus(800_000),
    list_price: kurus(900_000),
  });
  const toTell = async (count: number): Promise<void> => {
    await menu(page, "Bugün");
    await expect(
      page.getByRole("button", { name: /Haber verilecek arayış/ }).first()
    ).toContainText(String(count));
  };
  const tell = async (name: string): Promise<void> => {
    await menu(page, "Arayışlar");
    await row(page, new RegExp(name)).getByText(/Fiat/).first().click();
    await button(dialog(page), "Haber ver").click();
    await button(dialog(page), /WhatsApp/).click();
    // The message closes itself once WhatsApp is open; the wanted one stays under it.
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await button(dialog(page), "Kapat").first().click();
    await closed(page);
  };
  await toTell(1);
  await tell("Bekleyen Bir");
  await toTell(0);
  await openStock(page, "34 GLR 100");
  await more(page, "Fiyatı değiştir");
  await field(dialog(page), "Liste fiyatı").fill("840000");
  await button(dialog(page), "Kaydet").click();
  await closed(page);
  await toTell(2);
  await tell("Bekleyen İki");
  await toTell(1);
  await app.close();
});
