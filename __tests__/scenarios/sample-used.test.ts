// What the company did on the sample's records stays when the sample goes, whole; nothing refuses.
import { ALL_RECORDS } from "@handijitcom/engine-trip-fleet-and-rental";
import { describe, expect, it } from "vitest";

import { SAMPLE } from "../../host/sample";
import { openTrip } from "../support/trip";
import type { Row, Trip } from "../support/trip";

const TODAY = "2026-12-22";
/** Long enough for new months of the sample's long rental. */
const MONTHS = 50 * 86_400_000;
const PAPER = {
  hash: "a".repeat(64),
  storedName: `${"a".repeat(64)}.pdf`,
  size: 1,
  mime: "application/pdf",
  extension: "pdf",
  kind: "pdf",
  width: null,
  height: null,
  thumbnail: null,
} as const;
const open = (): Trip => {
  const trip = openTrip({ sector: { sample: SAMPLE } });
  trip.call("sample.load");
  return trip;
};
const pick = (trip: Trip, record: string, filters: object, at = 0): Row =>
  trip.list(record, { filters, limit: 100 }).rows[at] as Row;
const rental = (trip: Trip): Row =>
  pick(trip, "rental.contract", { state: ["open"] }, 2);
const inStock = (trip: Trip): Row =>
  pick(trip, "stock.vehicle", { status: ["in_stock"] }, 3);
/** What a company has before anything is written. */
const KEPT_ALWAYS = new Set(["treasury.account"]);
const source = ({ id }: Row) => ({ type: "trip.rental_contract", id });

/** What the company does on the sample, and the records that must still be there after. */
const DEEDS: Readonly<Record<string, (trip: Trip) => [string, string][]>> = {
  "sells a stock vehicle": (trip) => {
    const vehicle = inStock(trip);
    const deal = trip.add("deals.deal", {
      vehicle: vehicle.id,
      buyer: trip.customer("Kendi Müşterim").id,
      price: vehicle["list_price"],
    });
    trip.call("billing.collect", {
      source: { type: "trip.deal", id: deal.id },
      amount: 1_000_000,
      method: "cash",
    });
    return [
      ["deals.deal", deal.id],
      ["stock.vehicle", vehicle.id],
    ];
  },
  "spends on a vehicle": (trip) => {
    const vehicle = pick(trip, "vehicles.vehicle", {});
    const expense = trip.add("vehicles.expense", {
      vehicle: vehicle.id,
      expense_kind: "fuel",
      spent_on: TODAY,
      amount: 100_000,
      vat_amount: 0,
      paid_from: "cash",
    });
    return [
      ["vehicles.expense", expense.id],
      ["vehicles.vehicle", vehicle.id],
    ];
  },
  "books a class": (trip) => {
    const group = pick(trip, "rates.vehicle-class", {});
    const booked = trip.add("rental.reservation", {
      contact_name: "Kendi Müşterim",
      phone: "0532 111 22 33",
      vehicle_class: group.id,
      pickup_at: "2027-02-01T10:00",
      return_at: "2027-02-03T10:00",
      channel: "phone",
    });
    return [
      ["rental.reservation", booked.id],
      ["rates.vehicle-class", group.id],
    ];
  },
  "takes money for a rental": (trip) => {
    const contract = trip
      .list("rental.contract", { limit: 100 })
      .rows.find(({ open_amount }) => Number(open_amount) > 0) as Row;
    trip.call("billing.collect", {
      source: source(contract),
      amount: 1_000,
      method: "card",
    });
    return [
      ["rental.contract", contract.id],
      ["party.account", contract["customer"] as string],
    ];
  },
  "takes a vehicle back": (trip) => {
    const contract = rental(trip);
    const { km } = trip.get("vehicles.vehicle", contract["vehicle"] as string);
    trip.call("rental.handover.in", {
      contract: contract.id,
      km: Number(km) + 900,
      fuel: 8,
      kmConfirmed: true,
    });
    return [["rental.contract", contract.id]];
  },
  "takes a deposit": (trip) => {
    const contract = rental(trip);
    const { deposit } = trip.call<{ deposit: string }>("billing.deposit.take", {
      source: source(contract),
      kind: "card_hold",
      amount: 100_000,
      holdRef: "PRV 1",
      holdExpiresOn: "2026-12-28",
    });
    return [
      ["billing.deposit", deposit],
      ["rental.contract", contract.id],
    ];
  },
  "issues the invoice of a month that came": (trip) => {
    trip.clock.now += MONTHS;
    trip.call("rental.longTerm.accrue");
    const invoice = trip
      .list("billing.invoice", { limit: 100 })
      .rows.find(({ date }) => String(date) > "2027") as Row;
    trip.call("billing.invoice.issue", {
      invoice: invoice.id,
      version: invoice.version,
    });
    const contract = trip
      .list("rental.contract", { limit: 100 })
      .rows.find(({ contract_kind }) => contract_kind === "long_term") as Row;
    return [
      ["billing.invoice", invoice.id],
      ["rental.contract", contract.id],
    ];
  },
  "keeps a paper of a customer": (trip) => {
    const customer = pick(trip, "party.account", {}, 2);
    const { attachments } = trip.engine().services;
    attachments.putFile(PAPER);
    attachments.createDocument({
      entity: { type: "party.account", id: customer.id },
      category: "other",
      file: { hash: PAPER.hash, fileName: "kimlik.pdf" },
    });
    return [["party.account", customer.id]];
  },
  "looks for a customer's vehicle": (trip) => {
    const customer = pick(trip, "party.account", {}, 2);
    const wanted = trip.add("wanted.wanted", {
      customer: customer.id,
      make: "Fiat",
      model: "Egea",
      expires_on: "2027-03-01",
    });
    return [
      ["wanted.wanted", wanted.id],
      ["party.account", customer.id],
    ];
  },
};

describe("the sample goes", { timeout: 60_000 }, () => {
  it.each(Object.entries(DEEDS))("when the company %s", (_deed, work) => {
    const trip = open();
    const loaded = trip.list("vehicles.vehicle").total;
    const kept = work(trip);
    trip.call("sample.clear");
    const { db } = trip.engine().data;
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(db.prepare("SELECT 1 FROM data_sample").all()).toEqual([]);
    for (const [record, id] of kept)
      expect(trip.get(record, id)).toMatchObject({ id });
    // Only what was built on is left, and every page of it opens.
    expect(trip.list("vehicles.vehicle").total).toBeLessThan(loaded / 2);
    for (const { channel } of ALL_RECORDS as readonly { channel: string }[])
      for (const { id } of trip.list(channel, { limit: 100 }).rows)
        trip.get(channel, id);
    for (const { id } of trip.list("party.account", { limit: 100 }).rows)
      trip.call("party.account.state", { customer: id });
    for (const { id } of trip.list("rental.contract").rows) {
      const { lines } = trip.call<{ lines: unknown[] }>(
        "rental.contract.detail",
        { contract: id }
      );
      expect(lines).toHaveLength(1);
    }
    for (const { id } of trip.list("stock.vehicle").rows)
      trip.call("stock.summary", { vehicle: id });
    for (const { id } of trip.list("deals.deal").rows)
      trip.call("deals.detail", { deal: id });
    trip.today();
    // The accounts and the tills say what their movements say.
    expect(
      db
        .prepare(
          `SELECT a.id FROM treasury_account a LEFT JOIN treasury_balance b ON b.account_id = a.id
           WHERE COALESCE(b.balance, 0) <> (SELECT COALESCE(SUM(m.amount), 0) FROM treasury_movement m WHERE m.account_id = a.id)`
        )
        .all()
    ).toEqual([]);
  });

  it("with the months the daily job wrote on it", () => {
    const trip = open();
    trip.clock.now += MONTHS;
    expect(trip.call("rental.longTerm.accrue")).toEqual({ created: 2 });
    trip.call("sample.clear");
    for (const { channel } of ALL_RECORDS as readonly { channel: string }[])
      if (!KEPT_ALWAYS.has(channel))
        expect([channel, trip.list(channel).total]).toEqual([channel, 0]);
  });
});
