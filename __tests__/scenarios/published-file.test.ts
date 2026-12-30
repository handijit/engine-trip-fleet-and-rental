import { describe, expect, it } from "vitest";

import { openPublished } from "../support/published";
import { openTrip, tl } from "../support/trip";
import type { Row } from "../support/trip";

type Detail = {
  total: number;
  gross: number;
  discount: unknown;
  cutAmount: number;
  money: { open: number };
};

const opened = () => {
  const trip = openTrip();
  const said = openPublished(trip);
  trip.clock.now = Date.parse("2026-12-24T12:00:00Z");
  const detail = (contract: string) =>
    trip.call<Detail>("rental.contract.detail", { contract });
  const rows = (channel: string): Row[] =>
    trip.list(channel, { limit: 200 }).rows;
  return { trip, said, detail, rows };
};

describe("a file of a published version", () => {
  it("says every amount to the kuruş as it said it before", () => {
    const { trip, said, detail, rows } = opened();
    for (const { id, code, total, open } of said.contracts) {
      expect(detail(id), code).toMatchObject({ total, money: { open } });
      expect(detail(id).discount).toBeNull();
    }
    for (const { id, quoted_total } of said.reservations)
      expect(trip.get("rental.reservation", id)).toMatchObject({
        quoted_total,
        discount_amount: 0,
      });
    for (const { id, price, paid, left } of said.deals)
      expect(trip.get("deals.deal", id)).toMatchObject({
        price,
        net: price,
        paid,
        left,
        discount_amount: 0,
      });
    const amounts = (channel: string, field: string) =>
      Object.fromEntries(rows(channel).map((row) => [row.id, row[field]]));
    expect(amounts("billing.invoice", "payable")).toEqual(
      Object.fromEntries(said.invoices.map((row) => [row.id, row.payable]))
    );
    expect(amounts("party.account", "balance")).toEqual(
      Object.fromEntries(said.customers.map((row) => [row.id, row.balance]))
    );
    expect(
      trip.call("deals.distribution.preview", { deal: said.ids.sold })
    ).toEqual(said.shares);
  });

  it("knows what a return took off the rent before the column was there", () => {
    const { trip, said, detail } = opened();
    const { cut } = said.ids;
    expect(detail(cut)).toMatchObject({
      total: tl(3_022.23),
      gross: tl(3_800),
    });
    // Its discount comes off the whole price, beside what the return took off.
    const { invoices } = trip.call<{ invoices: { id: string }[] }>(
      "rental.contract.detail",
      { contract: cut }
    );
    expect(invoices).toHaveLength(1);
    trip.call("rental.contract.discount", {
      contract: cut,
      discount: { rate: 1_000 },
    });
    expect(detail(cut)).toMatchObject({
      total: tl(3_022.23 - 380),
      gross: tl(3_800),
      cutAmount: tl(777.77),
    });
  });

  it("goes on with its old records: a discount on each of them, and undone", () => {
    const { trip, said, detail } = opened();
    trip.call("rental.contract.discount", {
      contract: said.ids.drafted,
      discount: { amount: tl(300) },
    });
    expect(detail(said.ids.drafted).total).toBe(tl(3_500));
    trip.call("deals.discount", {
      deal: said.ids.open,
      discount: { amount: tl(10_000) },
    });
    expect(trip.get("deals.deal", said.ids.open)).toMatchObject({
      price: tl(900_000),
      net: tl(890_000),
      left: tl(840_000),
    });
    expect(
      trip.refusal("deals.discount", {
        deal: said.ids.sold,
        discount: { rate: 100 },
      })
    ).toBe("BLOCKED");
  });
});
