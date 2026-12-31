// The money taken for a record pays no debt of another customer: while it stands, the record is of
// the one it was taken from, and says so where the customer is changed, not when the vehicle leaves.
import { expect, it } from "vitest";

import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { tl } from "../support/trip";
import type { Values } from "../support/trip";

type Answer = { code?: string; fields?: { field: string; message: string }[] };
const WHOSE = (field: string, name: string) => ({
  code: "INVALID",
  fields: [
    {
      field,
      message: `Bu kaydın parası ${name} adına alındı; müşterisi değişecekse önce o tahsilatı ya da teminatı geri alın.`,
    },
  ],
});
const DAYS = {
  startsAt: "2026-12-22T12:00",
  endsAt: "2026-12-26T12:00",
};

const open = () => {
  const r = openRental();
  r.prices([[r.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const ali = r.driver("Ali Demir");
  const can = r.driver("Can Kaya");
  const book = (more: Values = {}) =>
    r.add("rental.reservation", {
      contact_name: "Ali Demir",
      phone: "0532 111 22 33",
      vehicle_class: r.economy.id,
      pickup_at: DAYS.startsAt,
      return_at: DAYS.endsAt,
      channel: "phone",
      ...more,
    });
  const collect = (type: string, id: string) =>
    r.call<{ id: string }>("billing.collect", {
      source: { type, id },
      amount: tl(800),
      method: "wire_transfer",
    }).id;
  const write = (customer: string, more: Values = {}) =>
    r.answer<Answer>("rental.contract.save", {
      customer,
      isConsumer: false,
      coverKind: "kasko",
      vehicle: r.clio.id,
      ...DAYS,
      kmLimitMode: "daily",
      kmLimit: 300,
      drivers: [{ customer }],
      ...more,
    });
  return { r, ali, can, book, collect, write };
};

it("a reservation keeps its customer while their money is on it", () => {
  const { r, ali, can, book, collect, write } = open();
  const booked = book({ customer: ali.id });
  const change = (customer: string | null) => {
    const { version } = r.get("rental.reservation", booked.id);
    return r.answer<Answer>("rental.reservation:save", {
      id: booked.id,
      version,
      customer,
    });
  };
  expect(change(can.id).code).toBeUndefined();
  expect(change(ali.id).code).toBeUndefined();
  const movement = collect("trip.reservation", booked.id);
  for (const other of [can.id, null])
    expect(change(other)).toMatchObject(WHOSE("customer", "Ali Demir"));
  expect(write(can.id, { reservation: booked.id })).toMatchObject(
    WHOSE("customer", "Ali Demir")
  );
  r.call("billing.collect.reverse", { movement, reason: "Can ödeyecek" });
  expect(change(can.id).code).toBeUndefined();
  expect(write(can.id, { reservation: booked.id }).code).toBeUndefined();
});

it("a rental too, for its deposit as for its rent, and its vehicle leaves", () => {
  const { r, ali, can, collect, write } = open();
  const { id } = r.save({
    customer: ali.id,
    isConsumer: false,
    drivers: [{ customer: ali.id }],
  });
  const change = (customer: string) =>
    write(customer, { id, version: r.detail(id).version });
  const { deposit } = r.call<{ deposit: string }>("billing.deposit.take", {
    source: r.contractRef(id),
    amount: tl(1_000),
    kind: "cash",
  });
  expect(change(can.id)).toMatchObject(WHOSE("customer", "Ali Demir"));
  r.call("billing.deposit.reverse", { deposit, reason: "Yanlış" });
  expect(change(can.id).code).toBeUndefined();
  collect("trip.rental_contract", id);
  expect(change(ali.id)).toMatchObject(WHOSE("customer", "Can Kaya"));
  r.sign(r.out(id));
  expect(r.balance(can)).toBe(tl(3_200));
  expect(r.balance(ali)).toBe(0);
});

it("a sale keeps its buyer", () => {
  const g = openGallery();
  const [one, two] = [g.customer("Bir Alıcı"), g.customer("İki Alıcı")];
  const vehicle = g.bought();
  const deal = g.open(vehicle, one, 900_000);
  const change = (buyer: string) => {
    const { version } = g.get("deals.deal", deal.id);
    return g.answer<Answer>("deals.deal:save", { id: deal.id, version, buyer });
  };
  expect(change(two.id).code).toBeUndefined();
  g.call("billing.collect", {
    source: g.dealRef(deal),
    amount: tl(5_000),
    method: "card",
  });
  expect(change(one.id)).toMatchObject(WHOSE("buyer", "İki Alıcı"));
});

it("a file whose paid reservation lost its customer still opens Bugün, and is put right", () => {
  const { r, ali, book, collect } = open();
  const lost = book({ customer: ali.id });
  collect("trip.reservation", lost.id);
  r.call("rental.reservation.cancel", { reservation: lost.id });
  const refunds = () =>
    r.today().items.filter(({ group }) => group === "refunds");
  expect(refunds()).toHaveLength(1);
  // As an earlier version could leave it.
  r.engine()
    .data.db.prepare("UPDATE trip_reservation SET account_id = NULL")
    .run();
  expect(refunds()).toEqual([]);
  r.call("rental.reservation.reopen", { reservation: lost.id });
  const { version } = r.get("rental.reservation", lost.id);
  r.call("rental.reservation:save", {
    id: lost.id,
    version,
    customer: ali.id,
  });
  r.call("rental.reservation.cancel", {
    reservation: lost.id,
    giveBack: true,
  });
  expect(r.balance(ali)).toBe(0);
});
