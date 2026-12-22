// The parts every program shares, driven in the built host as a user does.
import { expect, test } from "@playwright/test";

import { menu, openRow, settings } from "./drive";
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
  await greyed("Bakıma al");
  await greyed("Tarihleri değiştir");
  await greyedItems(["Düzenle", "Masraf ekle", "Km yaz", "Sil"]);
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
  await openRow(page, /06 GLR 401/);
  await greyed("Masraf ekle");
  await tab(/^İlan/);
  await greyed("Kendim yazayım");
  await expect(page.getByRole("button", { name: "Kopyala" })).toBeEnabled();
  await menu(page, "Müşteriler");
  await greyed("Yeni müşteri");
  await openRow(page, /Ayşe Yılmaz/);
  await greyed("Düzenle");
  await greyedItems(["Riskli işaretle", "Aynı kişiyi birleştir", "Sil"]);
  await settings(page, "Araç sınıfları");
  await greyed("Araç sınıfı ekle");
  await settings(page, "Fiyatlar");
  await page.getByRole("button", { name: "Fiyat listesini aç" }).click();
  await greyed("Toplu değiştir");
  await app.close();
});
