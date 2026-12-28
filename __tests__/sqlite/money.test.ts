import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

import { money, unitPriceText } from "../../lib/sqlite/money";
import { openRental } from "../support/rental";
import { tl } from "../support/trip";

it("writes an amount with its kuruş, a whole one too", () => {
  expect([710_400, 125_050, 5, 0].map(money)).toEqual([
    "7.104,00 TL",
    "1.250,50 TL",
    "0,05 TL",
    "0,00 TL",
  ]);
});

it("writes a unit price with two to four decimals", () => {
  expect([20_000, 25_000, 12_345, 10_000_000].map(unitPriceText)).toEqual([
    "2,00 TL",
    "2,50 TL",
    "1,2345 TL",
    "1.000,00 TL",
  ]);
});

it("says a whole amount with its kuruş in a refusal", () => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const { id: customer } = rental.driver("Ali Demir");
  const { id } = rental.save({ customer, drivers: [{ customer }] });
  const said = rental.answer<{ ok: boolean; message: string }>(
    "billing.deposit.take",
    {
      source: rental.contractRef(id),
      kind: "card_hold",
      holdRef: "PRV 1",
      amount: tl(900_000),
    }
  );
  expect(said.ok).toBe(false);
  expect(said.message).toMatch(/en çok [\d.]+,00 TL olabilir/u);
});

it("is the only place of the data process that makes a money text", () => {
  const root = join(__dirname, "../../lib/sqlite");
  const own = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts") && file !== "money.ts")
    .filter((file) =>
      /minimumFractionDigits|maximumFractionDigits|\} TL\b/u.test(
        readFileSync(join(root, file), "utf8")
      )
    );
  expect(own).toEqual([]);
});
