// The day's end on the days a till finds hard: one left open overnight, one of refunds alone, one
// closed twice; and a record whose debt is wholly off, given back once more.
import { describe, expect, it } from "vitest";

import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { tl } from "../support/trip";
import type { Row, Trip, Values } from "../support/trip";

type Till = {
  summary: { session: { id: string }; expected: number };
  comparisons: { label: string; expected: number }[];
};

const dayEnd = (trip: Pick<Trip, "call" | "clock">) => {
  const till = (): Till =>
    trip.call<{ tills: [Till] }>("treasury.session.read").tills[0];
  /** Counts what is expected and reports what the devices did. */
  const close = (counted?: number): Till => {
    const read = till();
    trip.clock.now += 1_000;
    trip.call("treasury.session.close", {
      counts: [
        {
          sessionId: read.summary.session.id,
          counted: counted ?? Math.max(0, read.summary.expected),
          note: "Sayıldı",
          comparisons: read.comparisons.map((line) => ({
            ...line,
            reported: line.expected,
          })),
        },
      ],
    });
    trip.clock.now += 1_000;
    return read;
  };
  return { close, till };
};

/** A company's rental of 4.000, given. */
const given = () => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const firm = rental.customer("Demir Ltd.", {
    kind: "company",
    tax_number: "9876543217",
    tax_office: "Kadıköy",
    address: "Sanayi Cad. 5",
    city: "İstanbul",
    district: "Kadıköy",
  });
  const man = rental.driver("Ali Demir");
  const { id } = rental.save({
    customer: firm.id,
    isConsumer: false,
    drivers: [{ customer: man.id }],
  });
  const source = rental.contractRef(id);
  const collect = (lira: number, method: string): string =>
    rental.call<{ id: string }>("billing.collect", {
      source,
      amount: tl(lira),
      method,
      accept: ["over_debt"],
    }).id;
  const takeBack = (movement: string) =>
    rental.answer<{ ok: boolean }>("billing.collect.reverse", {
      movement,
      reason: "Yanlış",
    }).ok;
  return { ...dayEnd(rental), collect, firm, id, rental, source, takeBack };
};

const card = (lira: number) => [{ label: "Kart", expected: tl(lira) }];

describe("a till's day", () => {
  it("left open overnight is counted with the evening's cards", () => {
    const { rental, id, collect, close, till } = given();
    rental.sign(rental.out(id));
    collect(500, "cash");
    collect(1_000, "card");
    rental.days(1);
    collect(300, "card");
    collect(200, "cash");
    const { summary, comparisons } = close();
    expect(summary.expected).toBe(tl(700));
    expect(comparisons).toEqual(card(1_300));
    // Opened again the same day, what was counted is not counted again.
    expect(till().comparisons).toEqual([]);
    collect(100, "card");
    expect(close().comparisons).toEqual(card(100));
  });

  it("counts a card taken before anyone opened it", () => {
    const { rental, id, collect, close } = given();
    rental.sign(rental.out(id));
    close();
    rental.days(1);
    collect(1_000, "card");
    rental.days(1);
    expect(close().comparisons).toEqual(card(1_000));
  });

  it("of refunds alone is closed", () => {
    const { rental, id, collect, close, takeBack } = given();
    rental.sign(rental.out(id));
    const [cash, byCard] = [collect(500, "cash"), collect(1_000, "card")];
    close();
    rental.days(1);
    expect(takeBack(cash)).toBe(true);
    expect(takeBack(byCard)).toBe(true);
    const { summary, comparisons } = close();
    expect(summary.expected).toBe(0);
    expect(comparisons).toEqual(card(-1_000));
    expect(
      rental.text(rental.print("cash-close", summary.session.id).html)
    ).toContain("1.000,00");
  });

  it("of a deposit's return alone is closed", () => {
    const { rental, source, close } = given();
    const { deposit } = rental.call<{ deposit: string }>(
      "billing.deposit.take",
      { source, amount: tl(1_000), kind: "cash" }
    );
    close();
    rental.days(1);
    rental.call("billing.deposit.refund", { deposit, method: "cash" });
    expect(close().summary.expected).toBe(0);
  });
});

describe("a debt that is wholly off", () => {
  it("of a rental takes one more return", () => {
    const { rental, firm, id, collect, takeBack, source } = given();
    rental.sign(rental.out(id));
    const first = collect(1_000, "cash");
    rental.sign(rental.back(id));
    const cut = (lira: number): Values => ({
      contract: id,
      rentCut: { amount: tl(lira), reason: "Araç arızalıydı" },
    });
    rental.call("rental.return.close", cut(4_000));
    expect(rental.detail(id).money.open).toBe(0);
    expect(rental.balance(firm)).toBe(tl(-1_000));
    expect(rental.refusal("rental.return.close", cut(1))).toBe("WRONG_STATUS");
    expect(takeBack(first)).toBe(true);
    expect(rental.balance(firm)).toBe(0);
    expect(rental.detail(id).money.open).toBe(0);
    expect(rental.refusal("billing.invoice.draft", { source })).toBe(
      "CONFLICT"
    );
    // What is taken for it now is the account's.
    collect(50, "card");
    expect(rental.balance(firm)).toBe(tl(-50));
    rental.print("rental-contract", id);
  });

  it("of a sale taken back takes its money back and is sold again", () => {
    const gallery = openGallery();
    const { close } = dayEnd(gallery);
    const buyer: Row = gallery.customer("Derya Koç");
    const car = gallery.bought();
    gallery.file(car);
    const deal = gallery.open(car, buyer, 900_000);
    const take = (lira: number): string =>
      gallery.call<{ id: string }>("billing.collect", {
        source: gallery.dealRef(deal),
        amount: tl(lira),
        method: "wire_transfer",
      }).id;
    const deposit = take(50_000);
    gallery.deliver(deal);
    const rest = take(850_000);
    expect(gallery.balance(buyer)).toBe(0);
    gallery.call("deals.deliver.reverse", { deal: deal.id, reason: "Yanlış" });
    expect(
      gallery.refusal("deals.deliver.reverse", { deal: deal.id, reason: "x" })
    ).toBe("WRONG_STATUS");
    for (const movement of [rest, deposit])
      expect(
        gallery.answer<{ ok: boolean }>("billing.collect.reverse", {
          movement,
          reason: "Yanlış",
        }).ok
      ).toBe(true);
    expect(gallery.balance(buyer)).toBe(0);
    expect(gallery.detail(deal)).toBeDefined();
    gallery.call("deals.cancel", { deal: deal.id, reason: "Vazgeçti" });
    expect(gallery.balance(buyer)).toBe(0);
    close();
  });
});
