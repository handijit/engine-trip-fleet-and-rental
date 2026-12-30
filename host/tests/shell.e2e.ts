// The parts every program shares, driven in the built host as a user does.
import { expect, test } from "@playwright/test";

import { button, dialog, menu, openRow, settings } from "./drive";
import { launchHost, launchReadOnlyHost, passFirstStart } from "./launch";

test("the shared parts work in the built host", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: false });

  await test.step("the company typed at the first start is in Ayarlar and is changed there", async () => {
    await settings(page, "Firma");
    await expect(page.getByRole("textbox", { name: /Firma adı/ })).toHaveValue(
      "Demir Ticaret"
    );
    await page
      .getByRole("textbox", { name: "İl", exact: true })
      .fill("Kocaeli");
    await page.getByRole("button", { name: "Kaydet" }).first().click();
    await expect(page.getByText("Firma bilgileri kaydedildi.")).toBeVisible();
  });

  await test.step("every menu item opens", async () => {
    await menu(page, "Raporlar");
    await expect(
      page.getByRole("heading", { name: "Raporlar" }).first()
    ).toBeVisible();
    await menu(page, "Bugün");
    await expect(
      page.getByRole("heading", { name: "Bugün" }).first()
    ).toBeVisible();
  });
  await app.close();
});

// ORTAK section 11: without a valid license every write is greyed and says why; reading, printing,
// exports and backups stay open. The engine adds its own writes here: a write without `isWrite`
// on a page's action, or a dialog that is not `WriteFormDialog`, stays open and fails.
test("the program is read-only while its license is not valid", async () => {
  const { app, page } = await launchReadOnlyHost("Demir Ticaret");
  await settings(page, "Firma");
  const save = page.getByRole("button", { name: "Kaydet" }).first();
  await expect(save).toBeDisabled();
  await save.locator('xpath=ancestor::*[@tabindex="0"][1]').focus();
  await expect(page.getByRole("tooltip")).toBeVisible();
  await settings(page, "Yedekleme");
  await expect(
    page.getByRole("button", { name: "Şimdi yedek al" })
  ).toBeEnabled();
  // The engine's own writes. By its words: a greyed button may draw its reason beside them.
  const greyed = (name: string) =>
    expect(
      page.getByRole("button").filter({ hasText: name }).first()
    ).toBeDisabled();
  const greyedItems = async (names: readonly string[]): Promise<void> => {
    await page.getByRole("button", { name: "Diğer işlemler" }).click();
    for (const name of names)
      await expect(
        page.getByRole("menuitem").filter({ hasText: name }).first()
      ).toBeDisabled();
    await page.keyboard.press("Escape");
  };
  const tab = (name: RegExp) => page.getByRole("tab", { name }).click();
  await menu(page, "Araçlar");
  await greyed("Yeni araç");
  await tab(/^Tümü/);
  await openRow(page, /34 KRL 101/);
  await greyed("Kirala");
  await greyed("Tarihleri değiştir");
  await greyedItems(["Bakıma al", "Düzenle", "Masraf ekle", "Km yaz", "Sil"]);
  await expect(
    page.getByRole("button", { name: "Araç kartını yazdır" })
  ).toBeEnabled();
  await tab(/^Masraflar/);
  await greyed("Geri al");
  await tab(/^Hasar/);
  await greyed("Krokiyi düzenle");
  await greyed("Onarıldı");
  await tab(/^Bakım/);
  await greyed("Plan ekle");
  await greyed("Bakımı kaydet");
  await tab(/^Belgeler/);
  await greyed("Dosya ekle");
  await menu(page, "Stok araçlar");
  await greyed("Araç al");
  await openRow(page, /06 GLR 406/);
  await greyed("Satış aç");
  await tab(/^Masraflar/);
  await greyed("Masraf ekle");
  await tab(/^İlan/);
  await greyed("Kendim yazayım");
  await expect(page.getByRole("button", { name: "Kopyala" })).toBeEnabled();
  await menu(page, "Müşteriler");
  await greyed("Yeni müşteri");
  await openRow(page, /Ayşe Yılmaz/);
  await greyed("Tahsil et");
  await greyedItems([
    "Düzenle",
    "Ödeme yap",
    "Riskli işaretle",
    "Aynı kişiyi birleştir",
    "Sil",
  ]);
  await menu(page, "Kiralamalar");
  await greyed("Yeni kiralama");
  await greyedItems(["Rezervasyon yap"]);
  await openRow(page, /RZ-000001/);
  await greyed("Sözleşmeye çevir");
  await greyedItems(["Kesinleştir", "Ön ödeme al", "Gelmedi", "İptal et"]);
  await menu(page, "Kiralamalar");
  await tab(/^Kirada/);
  await openRow(page, /KS-000035/);
  await greyed("İade al");
  await greyed("Uzat");
  await greyedItems([
    "Tahsil et",
    "Araç değiştir",
    "Teminat al",
    "Fatura hazırla",
  ]);
  await expect(
    page.getByRole("button", { name: "Sözleşmeyi yazdır" })
  ).toBeEnabled();
  // One whose slip was given to its renter.
  await menu(page, "Kiralamalar");
  await tab(/^Kirada/);
  await openRow(page, /KS-000037/);
  await tab(/^Teslim ve iade/);
  await greyed("Verilmedi say");
  await menu(page, "Ceza ve geçişler");
  await greyed("Dosya yükle");
  await tab(/^Kiracıya yansıtılacak/);
  await greyed("Hepsini yansıt");
  await menu(page, "Alım ve takas");
  await greyed("Araç değerlendir");
  await openRow(page, /DG-000010/);
  await greyed("Stoğa al");
  await greyedItems(["Düzenle", "Reddet", "Sil"]);
  await menu(page, "Satışlar");
  await greyed("Satış aç");
  await menu(page, "Arayışlar");
  await greyed("Yeni arayış");
  await menu(page, "Kasa ve faturalar");
  await greyed("Tahsil et");
  await tab(/^Kasa/);
  // The day end opens the ones closed before; no new one is made.
  await page
    .getByRole("button", { name: "Gün sonu", exact: true })
    .filter({ visible: true })
    .click();
  await greyed("Gün sonu yap");
  await menu(page, "Personel");
  await greyed("Yeni personel");
  await menu(page, "Araçlar");
  await tab(/^Araç sınıfları/);
  await greyed("Yeni araç sınıfı");
  await tab(/^Kurallar/);
  await greyed("Kaydet");
  await menu(page, "Fiyatlar");
  await greyed("Toplu değiştir");
  await greyed("Yürürlüğe koy");
  await app.close();
});

// Not every record has a ready text that fits; the message is then the user's own.
test("a customer no ready text fits is written to in the user's own words", async () => {
  const { app, page } = await launchHost();
  const broken: string[] = [];
  page.on("pageerror", ({ message }) => broken.push(message));
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  await menu(page, "Müşteriler");
  await openRow(page, /05\d\d/);
  await page.getByRole("button", { name: "Mesaj yaz" }).first().click();
  const message = dialog(page).getByRole("textbox", { name: "Mesaj" });
  await expect(message).toHaveValue("");
  await message.fill("Aracınız hazır.");
  await expect(button(dialog(page), "WhatsApp'ı aç")).toBeEnabled();
  expect(broken).toEqual([]);
  await app.close();
});

test("Ayarlar has the choices of the documents, the size of the text and the wipe of all data", async () => {
  test.setTimeout(120_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });

  await test.step("a choice of the documents is kept", async () => {
    await settings(page, "Belge seçenekleri");
    const phone = page.getByRole("switch", { name: "Telefon" });
    await expect(phone).toBeChecked();
    await phone.press("Space");
    await page
      .locator(".hd-settings-page__card")
      .filter({ has: phone })
      .getByRole("button", { name: "Kaydet" })
      .click();
    await menu(page, "Bugün");
    await settings(page, "Belge seçenekleri");
    await expect(phone).not.toBeChecked();
    await expect(
      page.getByRole("switch", { name: "İmza alanı" })
    ).toBeChecked();
  });

  await test.step("the text grows with the whole window", async () => {
    const width = () => page.evaluate("window.innerWidth");
    const before = Number(await width());
    await settings(page, "Görünüm");
    await page.getByText("Çok büyük", { exact: true }).click();
    await expect.poll(async () => Number(await width())).toBeLessThan(before);
    await page.getByText("Normal", { exact: true }).click();
    await expect.poll(width).toBe(before);
  });

  await test.step("everything goes, and the program starts anew", async () => {
    await menu(page, "Müşteriler");
    await expect(page.getByRole("row").nth(1)).toBeVisible();
    await settings(page, "Yedekleme");
    await page.getByRole("button", { name: "Tüm verileri sil" }).click();
    await page.getByRole("button", { name: "Devam et" }).click();
    await page.getByRole("textbox", { name: /SİL yazın/ }).fill("SİL");
    await page.getByRole("button", { name: "Hepsini sil" }).click();
    await passFirstStart(page, { company: "Yeni Ticaret", isSample: false });
    await menu(page, "Müşteriler");
    await expect(page.getByRole("row").nth(1)).toBeHidden();
    await settings(page, "Belge seçenekleri");
    await expect(page.getByRole("switch", { name: "Telefon" })).toBeChecked();
  });
  await app.close();
});
