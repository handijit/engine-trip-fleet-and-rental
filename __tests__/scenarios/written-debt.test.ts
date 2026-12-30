import { describe, expect, it } from "vitest";

import { DAY, openTrip, tl } from "../support/trip";
import type { Values } from "../support/trip";

type Refused = {
  readonly code?: string;
  readonly message?: string;
  readonly details?: { readonly accept?: string };
};

const owing = () => {
  const trip = openTrip();
  const man = trip.customer("Ali Demir");
  const write = (values: Values = {}): string =>
    trip.call<{ charge: string }>("party.charge", {
      customer: man.id,
      amount: tl(1_000),
      date: "2026-12-01",
      description: "Eski defterden",
      ...values,
    }).charge;
  const change = (charge: string, values: Values) =>
    trip.answer<Refused>("party.charge.change", {
      charge,
      date: "2026-12-01",
      description: "",
      ...values,
    });
  const reverse = (charge: string, values: Values = {}) =>
    trip.answer<Refused>("party.charge.reverse", { charge, ...values });
  const collect = (lira: number) =>
    trip.call("billing.collect", {
      customer: man.id,
      amount: tl(lira),
      method: "cash",
    });
  return { trip, man, write, change, reverse, collect };
};

describe("Borç yaz", () => {
  it("is owed, asked for and collected as any other debt", () => {
    const { trip, man, write, collect } = owing();
    write();
    expect(trip.balance(man)).toBe(tl(1_000));
    expect(
      trip
        .call<{ rows: { customer: string }[] }>("party.account.debtors", {})
        .rows.map(({ customer }) => customer)
    ).toEqual([man.id]);
    collect(400);
    expect(trip.balance(man)).toBe(tl(600));
  });

  it("touches no invoice and no work", () => {
    const { trip, write } = owing();
    write();
    for (const channel of ["billing.invoice", "billing.payment"])
      expect(trip.list(channel).total, channel).toBe(0);
  });

  it("takes a day gone by, never one to come", () => {
    const { trip, man } = owing();
    const on = (date: string) =>
      trip.refusal("party.charge", { customer: man.id, amount: 100, date });
    expect(on("2026-12-23")).toBe("INVALID");
    expect(on(DAY)).toBeUndefined();
  });

  it("is corrected and taken out, each answering what stood before", () => {
    const { trip, man, write, change, reverse } = owing();
    const charge = write();
    expect(change(charge, { amount: tl(1_500) })).toMatchObject({
      value: {
        customer: man.id,
        amount: tl(1_000),
        date: "2026-12-01",
        description: "Eski defterden",
      },
    });
    expect(trip.balance(man)).toBe(tl(1_500));
    expect(reverse(charge)).toMatchObject({ value: { amount: tl(1_500) } });
    expect(trip.balance(man)).toBe(0);
    expect(reverse(charge).code).toBe("NOT_FOUND");
  });

  it("opens as it stands from every row of it, and not at all once it is deleted", () => {
    const { trip, man, write, change, reverse } = owing();
    const rows = () =>
      trip
        .call<{
          rows: { document: string; documentId: string; debit: number }[];
        }>("party.account.statement", { customer: man.id })
        .rows.map(({ document, documentId }) => [document, documentId]);
    const charge = write();
    trip.days(3);
    change(charge, { amount: tl(1_500), description: "İki eski borç" });
    // What it was stays on its day; the row that takes it back and the new one are of today.
    expect(rows().length).toBeGreaterThan(1);
    expect(rows()).toEqual(rows().map(() => ["charge", charge]));
    expect(trip.call("party.charge.get", { charge })).toEqual({
      customer: man.id,
      amount: tl(1_500),
      date: "2026-12-01",
      description: "İki eski borç",
    });
    reverse(charge);
    expect(rows()).toEqual(rows().map(() => ["deletedCharge", charge]));
    expect(trip.refusal("party.charge.get", { charge })).toBe("NOT_FOUND");

    // "Geri al" of the notice writes the same debt again, once.
    const again = {
      charge,
      customer: man.id,
      amount: tl(1_500),
      date: "2026-12-01",
      description: "İki eski borç",
    };
    trip.call("party.charge", again);
    expect(trip.balance(man)).toBe(tl(1_500));
    expect(rows()).toEqual(rows().map(() => ["charge", charge]));
    expect(trip.refusal("party.charge", again)).toBe("CONFLICT");
  });

  it("asks before what was collected for it stays as the customer's own", () => {
    const { trip, man, write, change, reverse, collect } = owing();
    const charge = write();
    collect(700);
    expect(change(charge, { amount: tl(800) }).code).toBeUndefined();
    expect(change(charge, { amount: tl(500) })).toMatchObject({
      code: "BLOCKED",
      details: { accept: "collected" },
    });
    expect(trip.balance(man)).toBe(tl(100));
    expect(reverse(charge)).toMatchObject({
      details: { accept: "collected" },
    });
    expect(reverse(charge, { accept: ["collected"] }).code).toBeUndefined();
    expect(trip.balance(man)).toBe(-tl(700));
  });
});
