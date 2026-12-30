// What a list's search box says it looks for ("Plaka, marka ya da müşteri") is found by it, as it
// is written on the screen, in small letters and, a plate, without its spaces.
import { expect, it } from "vitest";

import { SAMPLE } from "../../host/sample";
import { openTrip } from "../support/trip";
import type { Row } from "../support/trip";

const PROMISES: Readonly<Record<string, readonly string[]>> = {
  "party.account": ["name", "phone"],
  "vehicles.vehicle": ["plate", "make", "model", "hgs_tag_no"],
  "stock.vehicle": ["plate", "make", "model", "location"],
  "stock.appraisal": ["plate", "make", "customer_name"],
  "wanted.wanted": ["customer_name", "make", "model"],
  "deals.deal": ["code", "plate", "buyer_name"],
  "rental.reservation": ["contact_name", "phone", "code"],
  "rental.contract": ["code", "party_name", "plate"],
  "charges.chargeback": ["plate", "party_name", "place", "document_no"],
  "staff.employee": ["name", "title", "phone"],
  "billing.payment": ["number", "party_name"],
  "billing.deposit": ["party_name"],
  "billing.invoice": ["number", "party_name"],
};

it("finds a record by what its search box names", { timeout: 60_000 }, () => {
  const trip = openTrip({ sector: { sample: SAMPLE } });
  trip.call("sample.load");
  const rowsOf = (channel: string, input: object = {}): Row[] =>
    trip.call<{ rows: Row[] }>(`${channel}:list`, { limit: 200, ...input })
      .rows;

  const lost = Object.entries(PROMISES).flatMap(([channel, fields]) => {
    const rows = rowsOf(channel);
    return fields.flatMap((field) => {
      const row = rows.find((each) => (each[field] ?? "") !== "");
      if (row === undefined)
        return [`${channel} ${field}: the sample has none`];
      const written = String(row[field]);
      return [
        written,
        written.toLocaleLowerCase("tr"),
        ...(field === "plate" ? [written.replaceAll(" ", "")] : []),
      ]
        .filter(
          (search) =>
            !rowsOf(channel, { search }).some(({ id }) => id === row["id"])
        )
        .map((search) => `${channel} ${field}: ${search}`);
    });
  });
  expect(lost).toEqual([]);
});
