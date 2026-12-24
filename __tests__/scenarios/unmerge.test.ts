// A merge taken back (ORTAK section 17): two customers with rows in every part of the engine.
import { describe, expect, it } from "vitest";

import { everyRow } from "../support/every-row";
import { openRental } from "../support/rental";
import { attach, DAY, tl } from "../support/trip";
import type { Row } from "../support/trip";

const CUSTOMER = "party.account";

const twoCustomers = () => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const { add, call, trip } = rental;
  const cards = ["Veli Can", "Veli Cann"].map((name, index) =>
    rental.driver(name, {
      risky: true,
      risk_reason: `Neden ${String(index)}`,
      opening_balance: tl(100 * (index + 1)),
    })
  ) as [Row, Row];
  const collect = (source: object, lira: number) =>
    call("billing.collect", {
      source,
      amount: tl(lira),
      method: "wire_transfer",
    });

  /** Rented, fined, sold to and bought from: something of the card in every table. */
  const work = (card: Row): void => {
    const car = rental.vehicle(rental.economy, { km: 40_000 });
    add("rental.reservation", {
      customer: card.id,
      vehicle_class: rental.economy.id,
      contact_name: card["name"],
      phone: "0532 111 22 33",
      pickup_at: "2027-01-10T12:00",
      return_at: "2027-01-12T12:00",
    });
    const { id } = rental.save({
      vehicle: car.id,
      customer: card.id,
      isConsumer: false,
      // Both drive both: a merge makes one row of the two.
      drivers: cards.map((driver) => ({ customer: driver.id })),
    });
    const source = rental.contractRef(id);
    call("billing.deposit.take", { source, kind: "cash", amount: tl(1_000) });
    collect(source, 500);
    rental.sign(rental.out(id));
    call("billing.invoice.draft", { source });
    const fine = add("charges.chargeback", {
      charge_kind: "traffic_fine",
      vehicle: car.id,
      occurred_at: "2026-12-22T12:05",
      amount: tl(300),
    });
    call("charges.charge", { charges: [fine.id], fee: 0 });
    collect(source, 200);
    attach(trip, CUSTOMER, card.id, "Ehliyet");

    const stock = rental.stock({
      model_year: 2021,
      km: 90_000,
      seller: card.id,
      purchase_price: tl(800_000),
      purchase_document: "notary",
    });
    for (const paper of ["Ruhsat", "Fotoğraf"])
      attach(trip, "trip.stock_vehicle", stock.id, paper);
    attach(trip, "trip.stock_vehicle", stock.id, "Ekspertiz raporu", {
      issued_on: DAY,
      number: "EKS-7",
    });
    const deal = add("deals.deal", {
      vehicle: stock.id,
      buyer: card.id,
      price: tl(900_000),
      tradein: add("stock.appraisal", {
        customer: card.id,
        make: "Renault",
        model: "Clio",
        model_year: 2018,
        km: 120_000,
        plate: card === cards[0] ? "34 TKS 01" : "34 TKS 02",
        offered_price: tl(300_000),
        valid_until: "2026-12-29",
        purpose: "tradein",
      }).id,
      tradein_value: tl(300_000),
    });
    const sale = { type: "trip.deal", id: deal.id };
    collect(sale, 50_000);
    call("deals.deliver", { deal: deal.id, day: DAY, notaryOn: DAY });
    collect(sale, 100_000);
    add("wanted.wanted", {
      customer: card.id,
      make: "Fiat",
      model: "Egea",
      expires_on: "2027-03-01",
    });
    rental.stock({
      ownership: "consignment",
      purchase_price: null,
      consignor: card.id,
      consignor_price: tl(500_000),
    });
  };
  for (const card of cards) work(card);
  rental.stock({
    ownership: "partnership",
    shares: cards.map(({ id }) => ({
      partner: id,
      share: 2_000,
      invested: tl(10),
    })),
  });

  const [keep, going] = cards;
  const merge = (): void => {
    call("party.duplicates.merge", {
      keep: keep.id,
      merge: going.id,
      version: rental.get(CUSTOMER, going.id).version,
    });
  };
  const merged = () =>
    call<{ id: string; name: string } | null>("party.duplicates.merged", {
      customer: keep.id,
    });
  const rows = () => everyRow(rental.engine().data.db);
  return { ...rental, collect, going, keep, merge, merged, rows };
};

describe("a merge taken back", { timeout: 60_000 }, () => {
  it("leaves both customers as they were, in every table", () => {
    const world = twoCustomers();
    const { balance, call, going, keep, merge, merged, rows } = world;
    expect(merged()).toBeNull();
    const before = rows();
    const owed = [balance(keep), balance(going)];
    merge();
    const joined = rows();
    // What is compared is there to be moved.
    expect(
      Object.keys(before).filter(
        (table) => String(before[table]) !== String(joined[table])
      )
    ).toEqual(
      expect.arrayContaining([
        "commercialdocument_document",
        "movements",
        "party_account",
        "party_contact",
        "treasury_movement",
        "trip_appraisal",
        "trip_customer",
        "trip_deal",
        "trip_deposit",
        "trip_rental_contract",
        "trip_rental_driver",
        "trip_reservation",
        "trip_stock_share",
        "trip_stock_vehicle",
        "trip_wanted",
        "attachment_document",
      ])
    );
    const gone = merged() as { id: string; name: string };
    expect(gone.name).toBe("Veli Cann");
    expect(call("party.duplicates.unmerge", { merge: gone.id })).toEqual({
      name: "Veli Cann",
    });
    expect(rows()).toEqual(before);
    expect([balance(keep), balance(going)]).toEqual(owed);
    expect(merged()).toBeNull();
    // And once more: a merge taken back is as good as none.
    merge();
    call("party.duplicates.unmerge", {
      merge: (merged() as { id: string }).id,
    });
    expect(rows()).toEqual(before);
  });

  it("is not stopped by what the program tells of itself; each customer has their own again", () => {
    const { call, going, keep, list, merge, merged, stock, trip } =
      twoCustomers();
    merge();
    // A vehicle both looked for comes in: the program writes down that they are to be told.
    stock({ make: "Fiat", model: "Egea", list_price: tl(700_000) });
    const toTell = (): unknown[] =>
      list("wanted.wanted", { filters: { "to-tell": true } }).rows.map(
        ({ customer }) => customer
      );
    expect(toTell()).toEqual([keep.id, keep.id]);
    call("rental.longTerm.accrue");
    const { id } = merged() as { id: string };
    expect(trip.refusal("party.duplicates.unmerge", { merge: id })).toBe(
      undefined
    );
    expect(new Set(toTell())).toEqual(new Set([keep.id, going.id]));
  });

  it("is refused with its reason once the card that stayed was worked with", () => {
    const { answer, call, keep, merge, merged, rows } = twoCustomers();
    merge();
    const { id } = merged() as { id: string };
    call("billing.collect", {
      customer: keep.id,
      amount: tl(10),
      method: "cash",
    });
    const after = rows();
    const refused = answer<{ ok: boolean; message: string }>(
      "party.duplicates.unmerge",
      { merge: id }
    );
    expect(refused.ok).toBe(false);
    expect(refused.message).toMatch(/22\.12\.2026/);
    expect(rows()).toEqual(after);
  });
});
