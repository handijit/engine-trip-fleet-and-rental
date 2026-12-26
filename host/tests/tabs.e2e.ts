// A list's tabs at the size most screens have: all of them stand on the row, "Kurallar" too, and the
// rentals whose papers were not given have theirs only while Bugün's line has them open.
import { electronHooks } from "@handijitcom/qa";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { ask, menu } from "./drive";
import { launchHost, passFirstStart } from "./launch";

const LISTS = [
  "Kiralamalar",
  "Araçlar",
  "Ceza ve geçişler",
  "Stok araçlar",
  "Alım ve takas",
  "Satışlar",
  "Arayışlar",
  "Müşteriler",
  "Kasa ve faturalar",
  "Fiyatlar",
  "Personel",
];

/** The tabs cut off by the window or by their own row, each with how far. */
const cutTabs = (page: Page): Promise<string[]> =>
  page
    .getByRole("tablist")
    .first()
    .evaluate((list) => {
      const edges: DOMRect[] = [];
      for (
        let box: Element | null = list;
        box !== null;
        box = box.parentElement
      )
        edges.push(box.getBoundingClientRect());
      // An element that draws no box of its own (`display: contents`) measures nothing.
      const boxes = edges.filter(({ width }) => width > 0);
      const end = Math.min(window.innerWidth, ...boxes.map((box) => box.right));
      return [...list.querySelectorAll('[role="tab"]')]
        .map((tab) => ({
          name: tab.textContent,
          over: Math.round(tab.getBoundingClientRect().right - end),
        }))
        .filter(({ over }) => over > 0)
        .map(({ name, over }) => `${name} +${String(over)}`);
    });

test("a list's tabs fit a window of 1440, the papers' tab only while it is open", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  await electronHooks(app).setViewport(page, { width: 1440, height: 900 });
  for (const name of LISTS) {
    await menu(page, name);
    await expect(page.getByRole("heading", { name }).first()).toBeVisible();
    // The numbers on the tabs widen them.
    await page.waitForTimeout(500);
    expect(await cutTabs(page), name).toEqual([]);
  }

  // Two rentals' copies are taken back: Bugün waits for them in one line.
  const { rows } = await ask<{ rows: { id: string }[] }>(
    page,
    "rental.contract:list",
    { filters: { state: ["open"] }, limit: 2 }
  );
  expect(rows).toHaveLength(2);
  for (const { id } of rows) {
    const { lines } = await ask<{ lines: { out: { id: string } }[] }>(
      page,
      "rental.contract.detail",
      { contract: id }
    );
    await ask(page, "rental.handover.ungive", {
      handover: lines.at(-1)?.out.id,
    });
  }
  await menu(page, "Takvim");
  await menu(page, "Bugün");
  const lines = page
    .getByRole("region", { name: "Bekleyenler" })
    .getByRole("listitem");
  await expect(lines).toHaveCount(10);
  await page.getByRole("button", { name: /^Daha fazla/ }).click();
  await expect(lines).toHaveCount(15);
  const line = lines.filter({ hasText: "2 kiralamada belge verilmedi" });
  await expect(line).toContainText("Bekliyor");
  await line.getByRole("button").first().click();
  const papers = page.getByRole("tab", { name: /^Belgesi verilmeyen/ });
  await expect(papers).toHaveAttribute("aria-selected", "true");
  await expect(papers).toContainText("2");
  await page.getByRole("tab", { name: /^Kirada/ }).click();
  await expect(papers).toHaveCount(0);
  expect(await cutTabs(page)).toEqual([]);
  await app.close();
});
