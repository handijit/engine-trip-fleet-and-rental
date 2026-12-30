// What may be a slip of the hand is asked before the till writes it; the same input with the yes is
// written, and without it nothing is.
import { expect, it } from "vitest";

import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { DAY, tl } from "../support/trip";
import type { Trip, Values } from "../support/trip";

/** Sends an input that is asked about, checks that nothing was written, and says yes. */
const askedThenDone = (
  trip: Pick<Trip, "answer" | "list">,
  channel: string,
  input: Values,
  word: string
): void => {
  const before = trip.list("billing.payment").total;
  expect(trip.answer(channel, input)).toMatchObject({
    ok: false,
    details: { accept: word },
  });
  expect(trip.list("billing.payment").total).toBe(before);
  expect(trip.answer(channel, { ...input, accept: [word] })).toMatchObject({
    ok: true,
  });
  expect(trip.list("billing.payment").total).toBeGreaterThan(before);
};

it("asks before more is taken than is owed", () => {
  const rental = openRental();
  const ali = rental.customer("Ali Demir", { opening_balance: tl(500) });
  askedThenDone(
    rental,
    "billing.collect",
    { customer: ali.id, amount: tl(5_000), method: "wire_transfer" },
    "over_debt"
  );
  expect(rental.balance(ali)).toBe(tl(-4_500));
  // What we owe goes out though the till holds less.
  askedThenDone(
    rental,
    "billing.pay",
    { customer: ali.id, amount: tl(4_500), method: "cash" },
    "insufficient_balance"
  );
  expect(rental.balance(ali)).toBe(0);
});

it("asks before an expense and a purchase the till has no money for", () => {
  const g = openGallery();
  const stock = g.stock({ paid_from: null });
  askedThenDone(
    g,
    "vehicles.expense:save",
    {
      vehicle: stock["vehicle"],
      expense_kind: "repair",
      spent_on: DAY,
      amount: tl(2_000),
      vat_amount: tl(400),
      paid_from: "cash",
    },
    "insufficient_balance"
  );
  const seller = g.customer("Satan Kişi");
  askedThenDone(
    g,
    "stock.vehicle:save",
    {
      plate: "34 SRU 01",
      make: "Fiat",
      model: "Egea",
      acquired_on: DAY,
      purchase_price: tl(500_000),
      seller: seller.id,
      paid_from: "cash",
    },
    "insufficient_balance"
  );
  expect(g.balance(seller)).toBe(0);
});

it("asks before a sale's money goes back from a till that was emptied since", () => {
  const g = openGallery();
  const stock = g.bought({ list_price: tl(950_000) });
  const deal = g.open(stock, g.customer("Ece Kaya"), 900_000);
  g.call("billing.collect", {
    source: g.dealRef(deal),
    amount: tl(50_000),
    method: "cash",
  });
  // The house owes the one whose vehicle it bought.
  const owner = g.customer("Araç Sahibi");
  g.bought({ seller: owner.id });
  g.call("billing.pay", {
    customer: owner.id,
    amount: tl(50_000),
    method: "cash",
  });
  askedThenDone(
    g,
    "deals.cancel",
    { deal: deal.id, reason: "Vazgeçti", giveBack: true },
    "insufficient_balance"
  );
});

it("asks about a count that is a thousand lira off", () => {
  const rental = openRental();
  const { tills } = rental.call<{
    tills: [{ summary: { session: { id: string }; expected: number } }];
  }>("treasury.session.read");
  const { session, expected } = tills[0].summary;
  const count = (more: Values = {}) =>
    rental.answer("treasury.session.close", {
      counts: [
        {
          sessionId: session.id,
          counted: expected + tl(1_500),
          note: "Fazla çıktı",
          ...more,
        },
      ],
    });
  expect(count()).toMatchObject({
    ok: false,
    details: { accept: "large_difference" },
  });
  expect(count({ accept: ["large_difference"] })).toMatchObject({ ok: true });
});

it("asks before a deposit is given back out of a till that holds less", () => {
  const rental = openRental();
  const firm = rental.customer("Demir Ltd.", { kind: "company" });
  const { id } = rental.save({
    customer: firm.id,
    isConsumer: false,
    drivers: [{ customer: rental.driver("Ali Demir").id }],
    total: tl(4_000),
    manualReason: "Anlaşma",
  });
  const { deposit } = rental.call<{ deposit: string }>("billing.deposit.take", {
    source: rental.contractRef(id),
    amount: tl(1_000),
    kind: "cash",
  });
  // The deposit's money went to someone we owe.
  const seller = rental.customer("Usta");
  const stock = rental.trip.stock({ seller: seller.id });
  expect(stock.id).toBeDefined();
  rental.call("billing.pay", {
    customer: seller.id,
    amount: tl(1_000),
    method: "cash",
    accept: ["insufficient_balance"],
  });
  askedThenDone(
    rental,
    "billing.deposit.refund",
    { deposit, method: "cash" },
    "insufficient_balance"
  );
});
