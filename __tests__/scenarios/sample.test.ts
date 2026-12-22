import {
  defineTripProgram,
  MODULE_LIST,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  GALLERY_SAMPLE,
  RENTAL_SAMPLE,
} from "@handijitcom/engine-trip-fleet-and-rental/sqlite";
import { describe, expect, it } from "vitest";

import { SAMPLE } from "../../host/sample";
import { openTrip } from "../support/trip";
import type { Trip } from "../support/trip";

const without = (...left: readonly string[]) =>
  defineTripProgram({
    id: "az",
    name: "Az",
    glyph: "program-frame",
    modules: MODULE_LIST.filter((module) => !left.includes(module)),
  });
const count = (trip: Trip, record: string, filters = {}): number =>
  trip.list(record, { filters }).total;
/** Every record the sample wrote is gone with it. */
const clears = (trip: Trip, records: readonly string[]): void => {
  trip.call("sample.clear");
  for (const record of records) expect(count(trip, record)).toBe(0);
};

describe(
  "the samples (engine document section 10)",
  { timeout: 60_000 },
  () => {
    it("fill a rental's screens, and go away without a trace", () => {
      const trip = openTrip({
        program: without("stock", "wanted", "deals"),
        sector: { sample: RENTAL_SAMPLE },
      });
      trip.call("sample.load");
      const contracts = (state: string) =>
        count(trip, "rental.contract", { state: [state] });
      expect(count(trip, "vehicles.vehicle")).toBe(20);
      expect(count(trip, "rental.contract")).toBe(40);
      expect(["closed", "open", "overdue", "draft"].map(contracts)).toEqual([
        28, 7, 2, 3,
      ]);
      expect(count(trip, "rental.reservation")).toBe(5);
      expect(count(trip, "charges.chargeback")).toBe(13);
      expect(count(trip, "charges.chargeback", { state: ["matched"] })).toBe(9);
      expect(
        new Set(trip.today().items.map(({ group }) => group)).size
      ).toBeGreaterThan(3);
      clears(trip, [
        "vehicles.vehicle",
        "rental.contract",
        "rental.reservation",
        "charges.chargeback",
        "party.account",
      ]);
    });

    it("give every renter what an e-invoice's file asks for", () => {
      const trip = openTrip({
        program: without("stock", "wanted", "deals"),
        sector: { sample: RENTAL_SAMPLE },
      });
      trip.call("sample.load");
      const { version } = trip.call<{ version: number }>("core.company.get");
      trip.call("core.company.save", {
        version,
        name: "Demir Rent",
        legal_name: "Demir Araç Kiralama Ltd. Şti.",
        tax_number: "1234567890",
        tax_office: "Kadıköy",
        address: "Moda Cad. 1",
        district: "Kadıköy",
        city: "İstanbul",
      });
      const drafts = trip.list("billing.invoice", { limit: 100 }).rows;
      const renters = new Map(drafts.map((row) => [row["customer"], row]));
      expect(renters.size).toBeGreaterThan(3);
      for (const { id, version: seen } of renters.values()) {
        trip.call("billing.invoice.issue", { invoice: id, version: seen });
        expect(
          trip.call("billing.invoice.eInvoice.check", { invoice: id })
        ).toMatchObject({ issues: [] });
      }
    });

    it("fill a gallery's screens, and go away without a trace", () => {
      const trip = openTrip({
        program: without("rates", "rental", "charges"),
        sector: { sample: GALLERY_SAMPLE },
      });
      trip.call("sample.load");
      const stock = (filters: object) => count(trip, "stock.vehicle", filters);
      expect(stock({ status: ["in_stock", "reserved"] })).toBe(25);
      expect(stock({ status: ["reserved"] })).toBe(3);
      expect(count(trip, "stock.appraisal")).toBe(10);
      expect(count(trip, "wanted.wanted")).toBe(8);
      expect(count(trip, "deals.deal")).toBe(12);
      expect(count(trip, "deals.deal", { stage: ["delivered"] })).toBe(8);
      clears(trip, [
        "stock.vehicle",
        "stock.appraisal",
        "wanted.wanted",
        "deals.deal",
        "party.account",
      ]);
    });

    it("stand side by side in the host's program", () => {
      const trip = openTrip({ sector: { sample: SAMPLE } });
      trip.call("sample.load");
      expect(count(trip, "vehicles.vehicle")).toBe(20);
      expect(count(trip, "deals.deal")).toBe(12);
    });
  }
);
