// A month of a large fleet's tolls through the screens: ten thousand rows read, matched and charged.
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect } from "@playwright/test";

import { answerDialogs, ask, button, dialog, menu } from "./drive";
import { at, closed, day, fact, next, save, start, test } from "./scenes";

const VEHICLES = 40;
const ROWS = 10_000;

test("ten thousand tolls are loaded, matched and charged", async () => {
  test.setTimeout(600_000);
  const { app, page } = await start("Kaya Rent");
  const renter = await save(page, "party.account", {
    name: "Veli Kaya",
    phone: "0532 610 44 18",
    id_kind: "tckn",
    id_no: "10000000146",
    address: "Lale Sokak 5 Kadıköy",
    birth_date: "1990-05-01",
    licence_no: "123456",
    licence_class: "B",
    licence_issued_on: "2012-01-01",
  });
  const plates = Array.from(
    { length: VEHICLES },
    (_, index) => `34 HGS ${String(100 + index)}`
  );
  for (const plate of plates) {
    const vehicle = await save(page, "vehicles.vehicle", {
      plate,
      make: "Renault",
      model: "Clio",
      body: "hatchback",
      model_year: 2024,
      km: null,
    });
    const contract = await ask<{ id: string }>(page, "rental.contract.save", {
      isConsumer: true,
      coverKind: "kasko",
      kmLimitMode: "daily",
      kmLimit: 300,
      extraKmPrice: 20_000,
      total: 1_000_000,
      manualReason: "Anlaşma",
      customer: renter.id,
      vehicle: vehicle.id,
      startsAt: at(-240),
      endsAt: at(24),
      drivers: [{ customer: renter.id }],
    });
    await ask(page, "rental.handover.out", {
      contract: contract.id,
      at: at(-240),
      km: 40_000,
      fuel: 8,
    });
  }
  const file = join(tmpdir(), `hgs-${String(Date.now())}.csv`);
  const two = (value: number): string => String(value).padStart(2, "0");
  writeFileSync(
    file,
    `\uFEFFPlaka;Geçiş tarihi;Giriş;Çıkış;Tutar\r\n${Array.from(
      { length: ROWS },
      (_, index) => {
        const hours = -2 - (index % 230);
        const date = day(hours).split("-").reverse().join(".");
        const hour = at(hours).slice(11, 13);
        const plate = plates[index % VEHICLES] as string;
        // Every row its own second of its own minute: none is the copy of another.
        const minute = Math.floor(index / 60) % 60;
        return `${plate};${date} ${hour}:${two(minute)}:${two(index % 60)};Kurtköy;Gebze;12,50`;
      }
    ).join("\r\n")}\r\n`
  );
  await answerDialogs(app, { open: file, save: file });
  const took = async (what: string, work: () => Promise<void>) => {
    const from = Date.now();
    await work();
    const spent = Date.now() - from;
    console.log(`${what}: ${String(spent)} ms`);
    expect(spent, what).toBeLessThan(30_000);
  };
  await menu(page, "Ceza ve geçişler");
  await button(page, "Dosya yükle").first().click();
  await took("read and matched", async () => {
    await button(page, "Dosya seç").click();
    await expect(page.getByText(/Eşleme hatırlanır/).first()).toBeVisible({
      timeout: 60_000,
    });
    await next(page);
    await expect(button(page, /10\.?000 kaydı al/)).toBeVisible({
      timeout: 60_000,
    });
  });
  await took("written", async () => {
    await button(page, /10\.?000 kaydı al/).click();
    await fact(page, /./);
    await expect(button(page, /kaydı al/)).toHaveCount(0, { timeout: 60_000 });
  });
  await menu(page, "Ceza ve geçişler");
  const waiting = page.getByRole("tab", { name: /^Kiracıya yansıtılacak/ });
  await expect(waiting).toContainText(/10\.?000|\d+\+/);
  await waiting.click();
  await took("charged", async () => {
    await button(page, "Hepsini yansıt").click();
    await expect(dialog(page)).toContainText(/10\.?000/, { timeout: 60_000 });
    await button(dialog(page), "Yansıt").click();
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 60_000 });
  });
  await closed(page);
  await expect(page.getByRole("tab", { name: /^Tahsil/ })).toContainText(
    /10\.?000|\d+\+/
  );
  await app.close();
});
