// Lists longer than a page: nothing is left out of a sum, a choice or the day's work in silence.
import { readAll } from "@handijitcom/app-kit/program-react";
import { randomUUID } from "node:crypto";

import { addDays } from "@handijitcom/date";
import { expect, it } from "vitest";

import { closedSessions } from "../../lib/sqlite/till-days";
import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { tl } from "../support/trip";
import type { Values } from "../support/trip";

/** Copies of a row, as many as are asked, each with what sets it apart. */
const copies = (
  db: {
    prepare: (sql: string) => {
      all: (...p: never[]) => unknown[];
      run: (...p: never[]) => unknown;
    };
  },
  table: string,
  id: string,
  many: number,
  change: (index: number) => Values
): void => {
  const [row] = db
    .prepare(`SELECT * FROM ${table} WHERE id = ?`)
    .all(id as never) as [Values];
  const names = Object.keys(row);
  const insert = db.prepare(
    `INSERT INTO ${table} (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`
  );
  for (let index = 0; index < many; index += 1) {
    const copy: Values = { ...row, id: randomUUID(), ...change(index) };
    insert.run(...(names.map((name) => copy[name]) as never[]));
  }
};
const sessionsOf = (many: number) => ({
  listSessions: ({ offset = 0, limit = 50 } = {}) => ({
    rows: Array.from(
      { length: Math.max(0, Math.min(limit, many - offset)) },
      (_, index) => ({
        id: String(offset + index),
        // The till of today is open; the others go back a day each.
        closingDate:
          offset + index === 0
            ? null
            : addDays("2026-12-22", -(offset + index)),
      })
    ) as never,
    total: many,
  }),
});

it("finds a counted day among more than a list draws", () => {
  const page = { offset: 0, limit: 200 };
  const tills = sessionsOf(1_201);
  const all = closedSessions(tills, "", page);
  expect([all.rows.length, all.total]).toEqual([200, 1_200]);
  const oldest = addDays("2026-12-22", -1_200);
  expect(
    closedSessions(tills, oldest.split("-").reverse().join("."), page).rows
  ).toMatchObject([{ closingDate: oldest }]);
  expect(closedSessions(sessionsOf(0), "", page).total).toBe(0);
});

it("tells of the refund due though a thousand reservations ended before it", () => {
  const rental = openRental();
  const firm = rental.customer("Demir Ltd.");
  const book = (pickup: string) =>
    rental.add("rental.reservation", {
      contact_name: "Demir Ltd.",
      phone: "0532 111 22 33",
      customer: firm.id,
      vehicle_class: rental.economy.id,
      pickup_at: `${pickup}T12:00`,
      return_at: "2027-02-12T12:00",
      channel: "phone",
    });
  const old = book("2026-12-23");
  rental.call("rental.reservation.cancel", {
    reservation: old.id,
    reason: "Vazgeçti",
    cut: 0,
  });
  copies(
    rental.engine().data.db,
    "trip_reservation",
    old.id,
    1_050,
    (index) => ({
      code: `ESKI-${String(index)}`,
      code_key: `eski ${String(index)}`,
    })
  );
  const paid = book("2027-02-10");
  rental.call("billing.collect", {
    source: { type: "trip.reservation", id: paid.id },
    amount: tl(500),
    method: "wire_transfer",
  });
  rental.call("rental.reservation.cancel", {
    reservation: paid.id,
    reason: "Vazgeçti",
    cut: 0,
  });
  expect(
    rental.today().items.filter(({ group }) => group === "refunds")
  ).toMatchObject([{ id: `refund:${paid.id}` }]);
});

it("warns of the appraisal that ends first, however many are open", () => {
  const g = openGallery();
  const far = g.appraise(g.customer("Araç Sahibi"), {
    valid_until: "2027-06-01",
  });
  copies(g.engine().data.db, "trip_appraisal", far.id, 150, (index) => ({
    code: `DEG-${String(index)}`,
    code_key: `deg ${String(index)}`,
  }));
  const soon = g.appraise(g.customer("Acele Eden"), {
    valid_until: "2026-12-23",
  });
  expect(
    g.today().items.filter(({ group }) => group === "appraisals")
  ).toMatchObject([{ id: soon.id }]);
});

it("adds up every expense of a vehicle", async () => {
  const g = openGallery();
  const stock = g.bought();
  const spent = g.spend(stock, 10);
  copies(
    g.engine().data.db,
    "trip_vehicle_expense",
    spent.id,
    1_100,
    () => ({})
  );
  const rows = await readAll<{ total: number }>(
    (channel, input) =>
      Promise.resolve(g.call(channel as never, input as never)),
    "vehicles.expense:list",
    { filters: { vehicle: [stock["vehicle"]] } }
  );
  expect(rows).toHaveLength(1_101);
  expect(rows.reduce((sum, { total }) => sum + total, 0)).toBe(tl(11_010));
});
