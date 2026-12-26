import {
  defineTripProgram,
  MODULE_LIST,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { describe, expect, it } from "vitest";

import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { openTrip, tl } from "../support/trip";
import type { Row, Trip } from "../support/trip";

const idsOf = (rows: readonly Row[]) => rows.map(({ id }) => id);
const kinds = (trip: Pick<Trip, "call">, text: string) =>
  trip
    .call<{ kind: string; subtitle: string }[]>("shell.search", { text })
    .map(({ kind, subtitle }) => [kind, subtitle]);

describe("the lists the pages open", () => {
  it("find a rental's papers and what is matched", () => {
    const rental = openRental();
    rental.prices([[rental.economy, [1_200, 1_000, 900, 800, 700]]]);
    const firm = rental.customer("Demir Ltd.", { kind: "company" });
    const man = rental.driver("Ali Demir");
    const { id, code } = rental.save({
      customer: firm.id,
      isConsumer: false,
      drivers: [{ customer: man.id }],
    });
    expect(kinds(rental, code)).toEqual([
      ["contract", `${String(rental.clio["plate"])} · Teslim bekliyor`],
    ]);
    rental.vehicle(rental.economy);
    const booking = rental.add("rental.reservation", {
      contact_name: "Veli Kaya",
      phone: "0532 111 22 33",
      vehicle_class: rental.economy.id,
      pickup_at: "2026-12-22T14:00",
      return_at: "2026-12-26T12:00",
      channel: "phone",
    });
    expect(kinds(rental, booking["code"] as string)).toEqual([
      ["reservation", expect.any(String)],
    ]);
    rental.out(id);
    rental.go("2026-12-24T12:00");
    for (const occurred_at of ["2026-12-23T09:00", "2026-12-01T09:00"])
      rental.add("charges.chargeback", {
        charge_kind: "toll",
        vehicle: rental.clio.id,
        occurred_at,
        amount: tl(100),
      });
    const matched = (value: boolean) =>
      rental.list("charges.chargeback", { filters: { matched: value } }).total;
    expect([matched(true), matched(false)]).toEqual([1, 1]);
  });

  it("find a sale by its buyer and its vehicle, and tell buyers from sellers", () => {
    const g = openGallery();
    const seller = g.customer("Satan Kişi");
    const buyer = g.customer("Alan Kişi", { id_no: "10000000146" });
    const egea = g.bought({ seller: seller.id });
    const deal = g.open(egea, buyer, 900_000);
    expect(kinds(g, deal["code"] as string)).toEqual([
      ["deal", `${String(egea["plate"])} · Kapora alındı`],
    ]);
    const ids = (channel: string, filters: Record<string, unknown>) =>
      idsOf(g.list(channel, { filters }).rows);
    expect(ids("deals.deal", { vehicle: [egea.id] })).toEqual([deal.id]);
    expect(ids("party.account", { buyer: true })).toEqual([buyer.id]);
    expect(ids("party.account", { seller: true })).toEqual([seller.id]);
  });
});

describe("a program of some modules", () => {
  const gallery = defineTripProgram({
    id: "galeri",
    name: "Galeri",
    glyph: "program-frame",
    modules: MODULE_LIST.filter(
      (module) => !["rates", "rental", "charges"].includes(module)
    ),
  });

  it("has the pages of its modules only", () => {
    expect(gallery.menu).toEqual([
      "today",
      "stock",
      "appraisals",
      "deals",
      "wanted",
      "customers",
      "till",
      "staff",
      "reports",
    ]);
  });

  it("of the fleet's papers leave out what is only for sale", () => {
    const trip = openTrip();
    const kind = trip.vehicleClass("Ekonomi");
    const own = trip.vehicle(kind, { inspection_on: "2026-12-23" });
    trip.stock({ inspection_on: "2026-12-23" });
    const due = trip.today().items.filter(({ group }) => group === "documents");
    // Each line opens the fleet's vehicle; the stock's has its own page.
    expect(due.map(({ title }) => title)).toEqual([
      `${String(own["plate"])} · Muayene`,
    ]);
  });

  it("of a gallery asks no fleet papers on Bugün", () => {
    const trip = openTrip({ program: gallery });
    trip.stock({ insurance_on: "2026-12-23" });
    expect(
      trip.today().items.filter(({ group }) => group === "documents")
    ).toEqual([]);
  });
});
