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
