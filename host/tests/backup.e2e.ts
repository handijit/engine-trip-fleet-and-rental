// The files kept beside a vehicle and the backup, in the built host: closing the program takes a
// backup, and that backup brings the files back in a program of its own.
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { answerDialogs, menu, openRow, settings } from "./drive";
import { launchHost, passFirstStart } from "./launch";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

/** Every backup below a data folder. */
const backupsIn = (folder: string): string[] =>
  existsSync(folder)
    ? readdirSync(folder, { recursive: true, encoding: "utf8" })
        .filter((name) => name.endsWith("_otomatik.zip"))
        .map((name) => join(folder, name))
    : [];

/** A file's name as its card says it: without its ending. */
const titleOf = (name: string): string => name.replace(/\.[a-z]+$/, "");

const files = async (page: Page): Promise<void> => {
  await menu(page, "Araçlar");
  await page.getByRole("tab", { name: /^Tümü/ }).click();
  await openRow(page, /34 KRL 101/);
  await page.getByRole("tab", { name: "Belgeler" }).click();
};

test("closing takes a backup, and it brings the files back", async () => {
  test.setTimeout(180_000);
  const chosen = mkdtempSync(join(tmpdir(), "files-"));
  const papers: Record<string, Buffer | string> = {
    "ruhsat.pdf": "%PDF-1.4\n%%EOF\n",
    "ekspertiz.txt": "Sol ön kapı boyalı.\n",
    "hasar-kapi.png": PNG,
  };
  const { app, page, folder } = await launchHost();
  await passFirstStart(page, { company: "Marmara Oto", isSample: true });
  await files(page);
  for (const [name, content] of Object.entries(papers)) {
    const path = join(chosen, name);
    writeFileSync(path, content);
    await answerDialogs(app, { open: path, save: path });
    await page.getByRole("button", { name: "Dosya ekle" }).first().click();
    await expect(
      page.getByRole("button", { name: `“${titleOf(name)}” için işlemler` })
    ).toBeVisible();
  }
  const before = backupsIn(folder);
  await app.close();
  const taken = backupsIn(folder).filter((name) => !before.includes(name));
  expect(taken).toHaveLength(1);

  const other = await launchHost();
  await passFirstStart(other.page, { company: "Başka", isSample: false });
  await answerDialogs(other.app, { open: taken[0] as string, save: chosen });
  await settings(other.page, "Yedekleme");
  await other.page.getByRole("button", { name: /Dosyadan geri yükle/ }).click();
  await other.page.getByRole("button", { name: "Yedeği seç" }).click();
  await expect(other.page.getByText("Yedek geri yüklendi.")).toBeVisible({
    timeout: 30_000,
  });
  // Ayarlar, open while it was restored, shows the company the backup brought.
  const settled = other.page;
  await settled
    .getByRole("navigation", { name: "Ayar bölümleri" })
    .getByRole("button", { name: "Firma", exact: true })
    .click();
  await expect(
    settled.getByLabel("Firma adı", { exact: false }).first()
  ).toHaveValue("Marmara Oto");
  const sections = await settled
    .getByRole("navigation", { name: "Ayar bölümleri" })
    .getByRole("button")
    .allInnerTexts();
  expect(sections.length).toBeGreaterThan(5);
  for (const section of sections) {
    await settings(settled, section.trim());
    await expect(
      settled.getByRole("heading", { name: section.trim() }).first()
    ).toBeVisible();
    await expect(settled.getByText(/yüklenemedi|okunamadı/i)).toHaveCount(0);
  }
  await files(other.page);
  for (const name of Object.keys(papers))
    await expect(
      other.page.getByRole("button", {
        name: `“${titleOf(name)}” için işlemler`,
      })
    ).toBeVisible();
  await expect(other.page.getByText("Dosyası yok")).toHaveCount(0);
  await other.app.close();
});
