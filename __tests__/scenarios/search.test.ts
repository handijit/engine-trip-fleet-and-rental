import { expect, it } from "vitest";

import { openRental } from "../support/rental";

it("finds a renter's rentals in the top bar, the newest first, by every word", () => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const ali = rental.driver("Ali Demir");
  const veli = rental.driver("Veli Demir");
  const take = (who: { id: string }, day: number) =>
    rental.save({
      customer: who.id,
      drivers: [{ customer: who.id }],
      startsAt: `2026-12-${String(day)}T12:00`,
      endsAt: `2026-12-${String(day + 1)}T12:00`,
    }).code;
  const codes = [22, 24, 26].map((day) => take(ali, day));
  const other = take(veli, 28);
  const found = (text: string): string[] =>
    rental
      .call<{ kind: string; title: string }[]>("shell.search", { text })
      .filter(({ kind }) => kind === "contract")
      .map(({ title }) => title.split(" · ")[0] as string);
  const newest = codes.toReversed();
  expect(found("ali demir")).toEqual(newest);
  expect(found("demir")).toEqual([other, ...newest]);
  // The words may stand in different places: the renter's name and the plate of the vehicle.
  const plate = rental.get("vehicles.vehicle", rental.clio.id)["plate"];
  expect(found(`ali ${String(plate)}`)).toEqual(newest);
  expect(found(codes[1] as string)).toEqual([codes[1]]);
  expect(found("ali yok")).toEqual([]);
  // What folds to no word at all asks for nothing in particular.
  expect(found("-")).toEqual([other, ...newest]);
  const listed = (search: string) =>
    rental.list("rental.contract", { search }).total;
  expect([
    listed("demir"),
    listed(`veli ${String(plate)}`),
    listed("yok"),
  ]).toEqual([4, 1, 0]);
  // A list's count stops where its screen asks; the rows still come.
  expect(
    rental.list("rental.contract", { search: "demir", limit: 1, countLimit: 2 })
  ).toMatchObject({ total: 2, isTotalCapped: true, rows: [{}] });
});

it("finds a renter's rentals by the phone, however it is typed", () => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const ali = rental.customer("Ali Demir", { phone: "0555 678 43 21" });
  const { code } = rental.save({
    customer: ali.id,
    drivers: [{ customer: rental.driver("Veli Demir").id }],
  });
  for (const search of [
    "0555 678 43 21",
    "05556784321",
    "+90 555 678 43 21",
    "555 678 43 21",
    "678 43 21",
    "4321",
    "ali 0555 678",
  ]) {
    expect(
      rental.list("rental.contract", { search }).rows,
      search
    ).toMatchObject([{ code }]);
    expect(
      rental.call<{ title: string }[]>("shell.search", { text: search }),
      search
    ).toContainEqual(
      expect.objectContaining({ title: expect.stringContaining(String(code)) })
    );
  }
  expect(rental.list("rental.contract", { search: "0555 111" }).total).toBe(0);
});

it("finds a swapped rental by the vehicle it left and the one it has, not by a dealer's of that name", () => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const other = rental.vehicle(rental.economy, {
    model: "Megane",
    km: 10_000,
  });
  const ali = rental.driver("Ali Demir");
  const { code, id } = rental.save({
    customer: ali.id,
    drivers: [{ customer: ali.id }],
  });
  rental.sign(rental.out(id));
  rental.go("2026-12-23T12:00");
  const found = (text: string): unknown[] => [
    rental
      .list("rental.contract", { search: text })
      .rows.map((row) => row["code"]),
    rental
      .call<{ kind: string; title: string }[]>("shell.search", { text })
      .filter(({ kind }) => kind === "contract")
      .map(({ title }) => title.split(" · ")[0]),
  ];
  expect(found("megane")).toEqual([[], []]);
  rental.call("rental.swap", {
    contract: id,
    vehicle: other.id,
    reason: "Motor arızası",
    from: { km: 40_100, fuel: 6, vehicleStatus: "damaged" },
    to: { km: 10_000, fuel: 8 },
  });
  for (const text of ["megane", "clio", "ali clio", String(other["plate"])])
    expect(found(text), text).toEqual([[code], [code]]);
});
