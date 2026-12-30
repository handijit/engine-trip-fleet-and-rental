import { readdirSync } from "node:fs";
import { join } from "node:path";

import {
  defineTripProgram,
  MODULE_LIST,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  GALLERY_SAMPLE,
  RENTAL_SAMPLE,
} from "@handijitcom/engine-trip-fleet-and-rental/sample";
import { describe, expect, it } from "vitest";

import { SAMPLE } from "../../host/sample";
import { openTrip } from "../support/trip";
import type { Row, Trip } from "../support/trip";

const without = (...left: readonly string[]) =>
  defineTripProgram({
    id: "az",
    name: "Az",
    glyph: "program-frame",
    modules: MODULE_LIST.filter((module) => !left.includes(module)),
  });
const count = (trip: Trip, record: string, filters = {}): number =>
  trip.list(record, { filters }).total;
/** What the till's screen and the day's report say of today: something of each way of paying. */
const takesToday = (trip: Trip, cash: number): void => {
  const { tills } = trip.call<{
    tills: { summary: { expected: number }; comparisons: unknown[] }[];
  }>("treasury.session.read");
  // Every evening before was counted: only today's money is in it.
  expect(tills).toMatchObject([
    { summary: { expected: cash }, comparisons: [{}] },
  ]);
  const methods = trip
    .list("billing.payment", { limit: 500 })
    .rows.filter((row) => row["date"] === "2026-12-22")
    .map((row) => row["method"]);
  expect(methods.toSorted()).toEqual(["card", "cash", "wire_transfer"]);
};
/** Every day's end that left a till or a bank below nothing: an example owes no bank anything. */
const overdrawn = (trip: Trip): unknown[] =>
  trip
    .engine()
    .data.db.prepare(
      `SELECT * FROM (
       SELECT a.name, m.date,
         SUM(SUM(m.amount)) OVER (PARTITION BY a.id ORDER BY m.date) AS balance
       FROM treasury_movement m JOIN treasury_account a ON a.id = m.account_id
       WHERE a.kind IN ('cash', 'bank') GROUP BY a.id, m.date
     ) WHERE balance < 0 ORDER BY date`
    )
    .all();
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
      // Neither a renter nor a vehicle is in two rentals at a time, past ones included.
      const rentals = trip.list("rental.contract", { limit: 100 }).rows;
      const overlaps = rentals.flatMap((one) =>
        rentals
          .filter(
            (other) =>
              other.id !== one.id &&
              (other["customer"] === one["customer"] ||
                other["vehicle"] === one["vehicle"]) &&
              String(other["starts_at"]) < String(one["ends_at"]) &&
              String(one["starts_at"]) < String(other["ends_at"])
          )
          .map((other) => [one["plate"], other["plate"], one["party_name"]])
      );
      expect(overlaps).toEqual([]);
      // A deposit is of its rental's day, not of the day the sample was loaded.
      const days = trip
        .list("billing.deposit", { limit: 100 })
        .rows.map((row) => row["taken_on"]);
      expect(days).toHaveLength(38);
      expect(days).not.toContain("2026-12-22");
      const states = trip
        .list("billing.invoice", { limit: 100 })
        .rows.map((row) => row["number"] !== null);
      expect(states.filter(Boolean).length).toBeGreaterThan(20);
      expect(states.filter((isCut) => !isCut)).toHaveLength(3);
      takesToday(trip, 480_000);
      expect(overdrawn(trip)).toEqual([]);
      // Money taken after the sample stays when the sample goes, on the till it was taken in.
      const own = trip.customer("Kendi Müşterim", { opening_balance: 50_000 });
      trip.call("billing.collect", {
        customer: own.id,
        amount: 50_000,
        method: "cash",
      });
      // The company's second month is late, its first is paid.
      const [firm] = trip.list("party.account", { search: "demir loj" }).rows;
      expect(
        trip.call("party.account.state", { customer: firm?.id })
      ).toMatchObject({ balance: 4_200_000, overdue: 4_200_000 });
      expect(
        new Set(trip.today().items.map(({ group }) => group)).size
      ).toBeGreaterThan(3);
      // What a company sees first is a morning's work, not a list of old papers.
      expect(trip.today().items.length).toBeGreaterThanOrEqual(5);
      expect(trip.today().items.length).toBeLessThanOrEqual(8);
      expect(count(trip, "rental.contract", { "copy-missing": true })).toBe(0);
      clears(trip, [
        "vehicles.vehicle",
        "rental.contract",
        "rental.reservation",
        "charges.chargeback",
      ]);
      expect(trip.list("party.account").rows).toMatchObject([{ id: own.id }]);
      expect(
        trip.engine().services.treasury.accountFor({ method: "cash" })
      ).toMatchObject({ balance: 50_000 });
    });

    it("loads beside a till the company opened, and again after it went", () => {
      const trip = openTrip({
        program: without("stock", "wanted", "deals"),
        sector: { sample: RENTAL_SAMPLE },
      });
      // Loaded and cleared with nothing of its own: as if it had never been.
      for (let round = 0; round < 2; round += 1) {
        trip.call("sample.load");
        takesToday(trip, 480_000);
        clears(trip, ["rental.contract", "party.account", "billing.payment"]);
      }
      const own = trip.customer("Kendi Müşterim", { opening_balance: 50_000 });
      trip.call("billing.collect", {
        customer: own.id,
        amount: 50_000,
        method: "cash",
      });
      trip.call("sample.load");
      expect(count(trip, "rental.contract")).toBe(40);
      clears(trip, ["rental.contract"]);
      expect(trip.call("treasury.session.read")).toMatchObject({
        tills: [{ summary: { expected: 50_000 } }],
      });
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
      const invoices = trip.list("billing.invoice", { limit: 100 }).rows;
      const renters = new Map(invoices.map((row) => [row["customer"], row]));
      expect(renters.size).toBeGreaterThan(3);
      for (const { id, number, version: seen } of renters.values()) {
        if (number === null)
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
      // The days a vehicle's papers end are on a gallery's vehicles too.
      const [vehicle] = trip.list("stock.vehicle").rows as [Row];
      const change = { inspection_on: "2027-03-01", casco_on: "2027-04-01" };
      expect(trip.change("stock.vehicle", vehicle, change)).toMatchObject(
        change
      );
      expect(
        trip.call<{ rows: unknown[] }>("dashboard.report.page", {
          id: "vehicle-documents",
          request: { filters: {}, limit: 100 },
        }).rows.length
      ).toBeGreaterThan(40);
      expect(count(trip, "wanted.wanted")).toBe(8);
      expect(count(trip, "deals.deal")).toBe(12);
      const missing = trip
        .list("stock.vehicle", { limit: 100 })
        .rows.filter((row) => row["is_file_missing"]);
      expect(missing).toHaveLength(3);
      expect(
        trip
          .list("deals.deal", { limit: 100 })
          .rows.filter((row) => row["tradein"] !== null)
      ).toHaveLength(1);
      const files = readdirSync(join(trip.directory, "data", "attachments"));
      // Three papers a vehicle, one of the three whose file is not complete.
      expect(files).toHaveLength(33 * 3 - 3 * 2);
      expect(count(trip, "deals.deal", { stage: ["delivered"] })).toBe(8);
      takesToday(trip, 1_500_000);
      expect(overdrawn(trip)).toEqual([]);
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
      expect(overdrawn(trip)).toEqual([]);
    });
  }
);
