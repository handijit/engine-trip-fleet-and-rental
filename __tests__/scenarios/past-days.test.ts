// A period that is over stays as it was: a vehicle bought or sold, a toll asked for and an expense
// written later are of their own days.
import { expect, it } from "vitest";

import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { tl } from "../support/trip";
import type { Trip, Values } from "../support/trip";

const rowsOf = (
  { call }: Pick<Trip, "call">,
  id: string,
  from: string,
  to: string,
  filters: Values = {}
): Values[] =>
  call<{ rows: { values: Values }[] }>("dashboard.report.page", {
    id,
    request: { filters: { period: { from, to }, ...filters } },
  }).rows.map(({ values }) => values);
const pick = (rows: readonly Values[], ...keys: string[]): unknown[][] =>
  rows.map((row) => keys.map((key) => row[key])).toSorted();

it("keeps a past period's occupancy when the fleet changes", () => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_200, 1_000, 900, 800, 700]]]);
  const { id } = rental.save({
    drivers: [{ customer: rental.driver("Ali Demir").id }],
    customer: rental.driver("Veli Can").id,
  });
  rental.out(id);
  rental.go("2026-12-26T12:00");
  rental.back(id, { km: 40_400 });
  rental.go("2026-12-27T12:00");
  const plate = rental.clio["plate"];
  const said = () =>
    ["vehicle", "class"].map((by) =>
      pick(
        rowsOf(rental, "occupancy", "2026-12-22", "2026-12-26", { by }),
        "plate",
        "vehicles",
        "rentals",
        "rented_days",
        "days",
        "occupancy"
      )
    );
  const was = said();
  expect(was).toEqual([
    [[plate, 1, 1, 4, 5, 8_000]],
    [["", 1, 1, 4, 5, 8_000]],
  ]);
  // Half past midnight in Istanbul is still the day before in the file's clock.
  rental.go("2026-12-28T00:30");
  const megane = rental.vehicle(rental.economy, { model: "Megane" });
  expect(said()).toEqual(was);
  const sell = (status: string): void => {
    rental.change("vehicles.vehicle", rental.clio, { status });
  };
  rental.go("2026-12-29T12:00");
  sell("sold");
  expect(said()).toEqual(was);
  rental.go("2026-12-31T12:00");
  // The one is the house's from its first day on, the other to the day it was sold.
  const after = () =>
    pick(
      rowsOf(rental, "occupancy", "2026-12-27", "2026-12-31"),
      "plate",
      "days"
    );
  expect(after()).toEqual(
    [
      [plate, 3],
      [megane["plate"], 4],
    ].toSorted()
  );
  expect(
    pick(rowsOf(rental, "occupancy", "2026-12-30", "2026-12-31"), "plate")
  ).toEqual([[megane["plate"]]]);
  // It comes back: the days it was away stay without it.
  sell("available");
  expect(after()).toEqual(
    [
      [plate, 4],
      [megane["plate"], 4],
    ].toSorted()
  );
  expect(said()).toEqual(was);
});

it("counts a vehicle fetched late from the hour it was fetched", () => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_200, 1_000, 900, 800, 700]]]);
  const { id } = rental.save({
    drivers: [{ customer: rental.driver("Ali Demir").id }],
    customer: rental.driver("Veli Can").id,
  });
  rental.go("2026-12-24T12:00");
  const said = () =>
    pick(
      rowsOf(rental, "occupancy", "2026-12-22", "2026-12-23"),
      "rentals",
      "rented_days"
    );
  expect(said()).toEqual([[0, 0]]);
  rental.out(id);
  expect(said()).toEqual([[0, 0]]);
  rental.go("2026-12-26T12:00");
  expect(
    pick(
      rowsOf(rental, "occupancy", "2026-12-22", "2026-12-26"),
      "rentals",
      "rented_days"
    )
  ).toEqual([[1, 3]]);
});

it("writes a toll's fee to the day it was asked for", () => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_200, 1_000, 900, 800, 700]]]);
  const { id } = rental.save({
    customer: rental.customer("Demir Ltd.", { kind: "company" }).id,
    isConsumer: false,
    drivers: [{ customer: rental.driver("Ali Demir").id }],
  });
  rental.out(id);
  rental.go("2026-12-26T12:00");
  rental.back(id, { km: 40_400 });
  const said = () =>
    ["rental-income", "vehicle-profit"].map((report) =>
      rowsOf(rental, report, "2026-12-22", "2026-12-26")
    );
  const was = said();
  rental.go("2026-12-29T12:00");
  const toll = rental.add("charges.chargeback", {
    charge_kind: "toll",
    vehicle: rental.clio.id,
    occurred_at: "2026-12-23T00:30",
    amount: tl(120),
  });
  rental.call("charges.charge", { charges: [toll.id], fee: tl(12) });
  expect(said()).toEqual(was);
  expect(
    pick(
      rowsOf(rental, "rental-income", "2026-12-29", "2026-12-29"),
      "item",
      "amount"
    )
  ).toEqual([["Yansıtma", tl(12)]]);
  expect(
    pick(rowsOf(rental, "vehicle-profit", "2026-12-29", "2026-12-29"), "income")
  ).toEqual([[tl(10)]]);
  // The list of the charges goes by the road's own day, as its paper does.
  expect(
    pick(rowsOf(rental, "charges", "2026-12-23", "2026-12-23"), "day")
  ).toEqual([["2026-12-23"]]);
});

it("counts a sale's profit from what the vehicle cost until it was sold", () => {
  const g = openGallery();
  const partner = g.customer("Ortak Kişi");
  const egea = g.bought({
    ownership: "partnership",
    shares: [{ partner: partner.id, share: 4_000, invested: tl(320_000) }],
    min_price: null,
  });
  g.spend(egea, 10_000);
  g.file(egea);
  const deal = g.open(
    egea,
    g.customer("Alan Kişi", { id_no: "10000000146" }),
    860_000
  );
  g.deliver(deal);
  const said = () => [
    rowsOf(g, "sales", "2026-12-01", "2026-12-31"),
    g.sharesOf(deal),
  ];
  const was = said();
  expect(was[0]).toMatchObject([
    { cost: tl(810_000), profit: tl(50_000), ours: tl(30_000) },
  ]);
  g.days(20);
  g.add("vehicles.expense", {
    vehicle: egea["vehicle"],
    expense_kind: "repair",
    spent_on: "2027-01-11",
    amount: tl(5_000),
  });
  expect(said()).toEqual(was);
  // What was spent after the sale is an expense of its own day.
  expect(
    pick(
      rowsOf(g, "vehicle-profit", "2027-01-01", "2027-01-31"),
      "income",
      "expense"
    )
  ).toEqual([[0, tl(5_000)]]);
});
