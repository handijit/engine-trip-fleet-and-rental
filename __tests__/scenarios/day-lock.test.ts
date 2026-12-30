import { createStore } from "@handijitcom/data/sqlite";
import { TREASURY_TABLES } from "@handijitcom/domain-treasury/sqlite";
import { expect, it } from "vitest";

import { openTrip, tl } from "../support/trip";

const rowsOf = (trip: ReturnType<typeof openTrip>, table: string) =>
  trip.engine().data.db.prepare(`SELECT * FROM ${table} ORDER BY id`).all();

it("keeps a closed day as it was counted: neither an undo nor a write changes it", () => {
  const trip = openTrip();
  const kind = trip.vehicleClass("Ekonomi");
  const clio = trip.vehicle(kind);
  const seller = trip.customer("Usta");
  const { tills } = trip.call<{
    tills: { summary: { session: { id: string } } }[];
  }>("treasury.session.read");
  // Money of the till that the last undoable step wrote.
  trip.call("billing.collect", {
    customer: seller.id,
    amount: tl(150),
    method: "cash",
    accept: ["over_debt"],
  });
  trip.add("vehicles.expense", {
    vehicle: clio.id,
    expense_kind: "fuel",
    spent_on: trip.today().day,
    amount: tl(50),
    paid_from: "cash",
  });
  const sessionId = tills[0]?.summary.session.id;
  const [closed] = trip.call<{ id: string; difference: number }[]>(
    "treasury.session.close",
    { counts: [{ sessionId, counted: tl(200), note: "Bozukluk" }] }
  );
  expect(closed).toEqual({ id: sessionId, difference: tl(100) });
  const seen = () =>
    ["treasury_session", "treasury_movement", "trip_vehicle"].map((table) =>
      rowsOf(trip, table)
    );
  const before = seen();

  const { data, undo } = trip.engine();
  expect(undo.peek()?.label).toBe("Masraf kaydedildi");
  expect(() => undo.undo()).toThrow();
  expect(undo.steps()).toEqual([]);
  expect(seen()).toEqual(before);

  const sessions = createStore(data, TREASURY_TABLES.session);
  const [row] = sessions.list();
  for (const write of [
    () => sessions.remove(row?.["id"] as string, row?.["version"] as number),
    () =>
      sessions.update(row?.["id"] as string, row?.["version"] as number, {
        note: "x",
      }),
  ])
    expect(write).toThrow(/kasası kapandı/u);
  expect(seen()).toEqual(before);
  expect(
    trip.refusal("treasury.session.close", {
      counts: [{ sessionId, counted: 0 }],
    })
  ).toBeDefined();
  // The next day's money goes on.
  trip.days(1);
  trip.call("treasury.session.read");
  expect(trip.balance(seller)).toBe(tl(-150));
});
