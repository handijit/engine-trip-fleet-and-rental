// A sample's sales read as real ones do: what one leaves is what was shared out of it.
import { expect, it } from "vitest";

import { SAMPLE } from "../../host/sample";
import { openTrip } from "../support/trip";

it("shares out of every delivered sale of the sample what the sale leaves", () => {
  const trip = openTrip({ sector: { sample: SAMPLE } });
  trip.call("sample.load");
  const { rows } = trip.list("deals.deal", {
    filters: { stage: ["delivered"] },
    limit: 100,
  });
  expect(rows.length).toBeGreaterThan(0);
  for (const { id, code } of rows) {
    const {
      price,
      cost,
      rows: shares,
    } = trip.call<{
      price: number;
      cost: number;
      rows: { amount: number; role: string }[];
    }>("deals.distribution.preview", { deal: id });
    // A consigned vehicle's rest is a commission of the price: its expenses are not shared.
    if (shares.some(({ role }) => role === "consignor")) continue;
    expect([code, price - cost]).toEqual([
      code,
      shares.reduce((sum, { amount }) => sum + amount, 0),
    ]);
  }
});
