// A figure of the bottom bar is the number, or the sum, of the very list it opens.
import { expect, it } from "vitest";

import type { BarFigure } from "@handijitcom/engine-trip-fleet-and-rental";

import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { tl } from "../support/trip";
import type { Trip } from "../support/trip";

const barOf = ({ call }: Pick<Trip, "call">): Record<string, BarFigure> =>
  Object.fromEntries(
    call<BarFigure[]>("dashboard.bar").map((figure) => [figure.id, figure])
  );
const valuesOf = (trip: Pick<Trip, "call">): Record<string, number> =>
  Object.fromEntries(
    Object.values(barOf(trip)).map(({ id, value }) => [id, value])
  );
const owedIn = ({ call }: Pick<Trip, "call">): number =>
  call<{ rows: { balance: number }[] }>("party.account.debtors", {
    limit: 500,
  }).rows.reduce((sum, { balance }) => sum + balance, 0);

it("counts the vehicles and rentals of its lists, and the money of the accounts", () => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  rental.vehicle(rental.economy, { km: 10_000 });
  const before = valuesOf(rental);
  expect(before).toMatchObject({ rented: 0, available: 2, returning: 0 });

  const { id } = rental.save({
    customer: rental.driver("Ali Demir").id,
    drivers: [],
  });
  rental.sign(rental.out(id));
  rental.call("billing.collect", {
    source: rental.contractRef(id),
    amount: tl(1_000),
    method: "cash",
  });
  rental.call("billing.collect", {
    source: rental.contractRef(id),
    amount: tl(500),
    method: "wire_transfer",
  });
  const after = valuesOf(rental);
  expect(after).toMatchObject({
    rented: 1,
    available: 1,
    returning: 0,
    receivable: owedIn(rental),
    cash: (before["cash"] as number) + tl(1_000),
    bank: (before["bank"] as number) + tl(500),
  });
  expect(after["receivable"]).toBe(tl(2_500));
  // The day turns: the same rental comes back today.
  rental.go("2026-12-26T08:00");
  expect(valuesOf(rental)).toMatchObject({ rented: 1, returning: 1 });
});

it("counts a gallery's stock, and leaves out what its program has no list for", () => {
  const g = openGallery();
  g.bought();
  g.bought();
  const bar = barOf(g);
  expect(bar["inStock"]).toMatchObject({
    value: 2,
    kind: "count",
    route: { view: "stock", tab: "in_stock" },
  });
  expect(bar["receivable"]?.value).toBe(owedIn(g));
});
