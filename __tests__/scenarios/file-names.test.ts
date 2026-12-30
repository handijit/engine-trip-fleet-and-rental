// A file sent to a customer or kept in a folder says whose it is and what it is: no output of the
// engine is saved as "fatura.pdf".
import { OUTPUT_NAMES } from "@handijitcom/engine-trip-fleet-and-rental";
import { expect, it } from "vitest";

import { SAMPLE } from "../../host/sample";
import { openTrip } from "../support/trip";
import type { Row } from "../support/trip";

type Named = {
  readonly fileName?: { of?: string; document: string; detail?: string };
};

/** The list whose records an output prints. */
const LISTS: Readonly<Record<string, string>> = {
  "account-statement": "party.account",
  "privacy-notice": "party.account",
  payment: "billing.payment",
  "down-payment": "billing.payment",
  invoice: "billing.invoice",
  "rental-contract": "rental.contract",
  "pre-information": "rental.contract",
  "reservation-confirm": "rental.reservation",
  "driver-notice": "charges.chargeback",
  "vehicle-card": "vehicles.vehicle",
  "plate-label": "vehicles.vehicle",
  "price-card": "stock.vehicle",
  "consignment-slip": "stock.vehicle",
  "appraisal-form": "stock.appraisal",
  "sale-protocol": "deals.deal",
  "delivery-slip": "deals.deal",
  "profit-statement": "deals.deal",
};
/** What is of the whole business or a card's own has no number and no day. */
const WITHOUT_DETAIL = [
  "privacy-notice",
  "vehicle-card",
  "plate-label",
  "price-card",
  "consignment-slip",
];

it("names every output by whose it is, what it is and its number or days", () => {
  const trip = openTrip({ sector: { sample: SAMPLE } });
  trip.call("sample.load");
  // What a contract and a confirmation are not printed without, and a fine's letter written.
  const { version } = trip.call<{ version: number }>("core.company.get");
  trip.call("core.company.save", {
    version,
    name: "Kaya Rent",
    legal_name: "Kaya Araç Kiralama Ltd. Şti.",
    tax_number: "1234567890",
    tax_office: "Kadıköy",
    address: "Moda Cad. 1 Kadıköy",
    phone: "0216 123 45 67",
  });
  trip.setting("company.mersisNo", "0123456789000015");
  const letters = trip.list("charges.chargeback", { limit: 200 }).rows.filter(
    ({ id }) =>
      trip.answer<{ ok: boolean }>("charges.driverNotice", {
        charge: id,
        office: "Kadıköy İlçe Emniyet Müdürlüğü",
      }).ok
  );
  expect(letters.length).toBeGreaterThan(0);
  const { db } = trip.engine().data;
  const own: Readonly<Record<string, string>> = {
    "handover-slip": "trip_handover",
    "cash-close": "treasury_session",
  };
  const recordsOf = (output: string): string[] =>
    own[output] === undefined
      ? trip
          .call<{ rows: Row[] }>(`${LISTS[output] as string}:list`, {
            limit: 200,
          })
          .rows.map(({ id }) => id)
      : (
          db.prepare(`SELECT id FROM ${own[output]}`).all() as { id: string }[]
        ).map(({ id }) => id);
  const names = Object.keys(OUTPUT_NAMES).map((output) => {
    for (const record of recordsOf(output)) {
      try {
        const { fileName } = trip.call<Named>("outputs.render", {
          output,
          record,
        });
        return [output, fileName] as const;
      } catch {
        // This record has no such paper (not delivered yet, not consigned); the next may.
      }
    }
    return [output, "the sample prints none"] as const;
  });
  const nameless = names.filter(
    ([output, name]) =>
      typeof name !== "object" ||
      !name.of ||
      !name.document ||
      (!name.detail && !WITHOUT_DETAIL.includes(output))
  );
  expect(nameless).toEqual([]);
});
