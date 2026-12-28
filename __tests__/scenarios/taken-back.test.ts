import { describe, expect, it } from "vitest";

import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { DAY, tl } from "../support/trip";
import type { Values } from "../support/trip";

/** A company's rental of four days at 1.000 TL a day, not given yet. */
const rented = (values: Values = {}) => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const firm = rental.customer("Demir Ltd.", {
    kind: "company",
    tax_number: "9876543217",
  });
  const { id } = rental.save({
    customer: firm.id,
    isConsumer: false,
    drivers: [{ customer: rental.driver("Ali Demir").id }],
    ...values,
  });
  const source = rental.contractRef(id);
  return {
    ...rental,
    firm,
    id,
    pay: (lira: number, how = "cash") =>
      rental.call("billing.collect", {
        source,
        amount: tl(lira),
        method: how,
      }),
    reverse: (kind: "in" | "out") =>
      rental.call("rental.handover.reverse", { contract: id, kind }),
    why: (kind: "in" | "out") =>
      rental.answer<{ message: string }>("rental.handover.reverse", {
        contract: id,
        kind,
      }).message,
    kmOf: () => rental.get("vehicles.vehicle", rental.clio.id)["km"] as number,
  };
};
const HOOD = {
  partCode: "hood",
  kind: "scratched",
  point: { view: "top", x: 500, y: 500 },
};

describe("a delivery taken back", () => {
  it("leaves the rental as it was before it, with the money it had", () => {
    const r = rented();
    r.pay(1_000);
    const slip = r.out(r.id, { km: 40_100, marks: [HOOD] });
    r.sign(slip);
    r.pay(500);
    expect(r.detail(r.id).money.own).toMatchObject({ left: tl(2_500) });
    r.reverse("out");
    const back = r.detail(r.id);
    expect(back).toMatchObject({
      status: "draft",
      lines: [{ status: "reserved", out: null }],
      notices: [],
    });
    expect(back.money).toMatchObject({
      advance: tl(1_500),
      own: { total: tl(4_000), paid: tl(1_500), left: tl(2_500) },
    });
    expect(r.balance(r.firm)).toBe(-tl(1_500));
    expect(r.kmOf()).toBe(40_000);
    expect(
      r.call("vehicles.damage.read", { vehicle: r.clio.id, withClosed: true })
    ).toMatchObject({ marks: [] });
    // Changed and given again: the money pays it once.
    const { version } = back;
    r.call("rental.contract.save", {
      id: r.id,
      version,
      customer: r.firm.id,
      isConsumer: false,
      coverKind: "kasko",
      vehicle: r.clio.id,
      startsAt: "2026-12-22T12:00",
      endsAt: "2026-12-25T12:00",
      kmLimitMode: "daily",
      kmLimit: 300,
      drivers: [{ customer: back.drivers[0]?.customer }],
    });
    r.sign(r.out(r.id));
    expect(r.detail(r.id).money.own).toMatchObject({
      total: tl(3_000),
      paid: tl(1_500),
      left: tl(1_500),
    });
    expect(r.balance(r.firm)).toBe(tl(1_500));
    expect(r.detail(r.id).notices).toMatchObject([
      { kind: "start", status: "pending" },
    ]);
  });

  it("keeps the figures of the days before, for a long rental too", () => {
    for (const more of [{}, { kind: "long_term", total: tl(20_000) }]) {
      const r = rented({
        ...more,
        ...("kind" in more ? { endsAt: "2027-12-22T12:00" } : {}),
      });
      const income = (day: string): number =>
        r.call<{ income: number }>("vehicles.profit", {
          vehicle: r.clio.id,
          from: day,
          to: day,
        }).income;
      r.sign(r.out(r.id));
      const before = income(DAY);
      expect(before).toBeGreaterThan(0);
      r.go("2026-12-23T12:00");
      r.reverse("out");
      expect(income(DAY)).toBe(before);
      expect(income("2026-12-23")).toBe(-before);
      expect(r.balance(r.firm)).toBe(0);
      // Nothing is charged while it waits.
      r.call("rental.longTerm.accrue");
      expect(r.balance(r.firm)).toBe(0);
      r.sign(r.out(r.id, { at: "2026-12-22T13:00" }));
      expect(income(DAY)).toBe(before);
      expect(income("2026-12-23")).toBe(0);
      expect(r.balance(r.firm)).toBe("kind" in more ? tl(20_000) : tl(4_000));
    }
  });

  it("is refused with its reason while something stands on it", () => {
    const r = rented();
    expect(r.why("out")).toBe("Bu kiralamanın aracı kirada değil.");
    r.sign(r.out(r.id));
    expect(r.why("in")).toBe("Bu kiralamanın aracı iade alınmamış.");
    const { id: invoice, version } = r.call<{
      id: string;
      version: number;
    }>("billing.invoice.draft", {
      source: r.contractRef(r.id),
    });
    r.call("billing.invoice.issue", { invoice, version });
    expect(r.why("out")).toBe("Faturası kesilmiş; önce faturayı iptal edin.");
  });
});

describe("a return taken back", () => {
  it("has the vehicle out again and asks for nothing of the return", () => {
    const r = rented();
    r.sign(r.out(r.id));
    r.pay(4_000);
    r.go("2026-12-24T12:00");
    r.sign(
      r.back(r.id, { km: 42_000, marks: [HOOD], vehicleStatus: "damaged" })
    );
    r.call("rental.return.close", {
      contract: r.id,
      items: [{ kind: "extra_km", amount: tl(1_600) }],
      rentCut: { amount: tl(1_000) },
    });
    expect(r.detail(r.id).total).toBe(tl(3_000));
    expect(r.balance(r.firm)).toBe(tl(600));
    r.reverse("in");
    const open = r.detail(r.id);
    expect(open).toMatchObject({
      status: "open",
      isSettled: false,
      total: tl(4_000),
      isPriceManual: false,
      lines: [{ status: "out", in: null }],
      money: { own: { total: tl(4_000), paid: tl(4_000), left: 0 } },
    });
    expect(open.charges).toMatchObject([{ status: "waived" }]);
    expect(open.notices.map(({ kind }) => kind)).toEqual(["start"]);
    expect(r.balance(r.firm)).toBe(0);
    expect(r.kmOf()).toBe(40_000);
    expect(r.get("vehicles.vehicle", r.clio.id)["status"]).toBe("available");
    // Taken again, with nothing wrong this time: it closes by itself.
    r.go("2026-12-26T12:00");
    r.sign(r.back(r.id, { km: 40_900 }));
    expect(r.detail(r.id).status).toBe("closed");
  });

  it("charges a long rental's last month whole again", () => {
    const r = rented({
      kind: "long_term",
      total: tl(20_000),
      endsAt: "2027-12-22T12:00",
    });
    r.sign(r.out(r.id));
    r.pay(20_000);
    r.go("2027-01-23T12:00");
    r.call("rental.longTerm.accrue");
    r.go("2027-01-27T12:00");
    r.sign(r.back(r.id));
    const short = r.balance(r.firm);
    expect(short).toBeLessThan(tl(20_000));
    r.reverse("in");
    expect(r.balance(r.firm)).toBe(tl(20_000));
    expect(r.detail(r.id).months).toHaveLength(2);
  });

  it("is refused once the vehicle is with another renter", () => {
    const r = rented();
    r.sign(r.out(r.id));
    r.go("2026-12-23T12:00");
    r.sign(r.back(r.id));
    const { id: other } = r.save({
      customer: r.firm.id,
      isConsumer: false,
      startsAt: "2026-12-23T12:00",
      drivers: [{ customer: r.detail(r.id).drivers[0]?.customer }],
    });
    r.sign(r.out(other, { km: 40_500 }));
    expect(r.why("in")).toBe(
      "Araç bu arada başka bir kiralamaya teslim edilmiş; önce onun teslimini geri alın."
    );
  });
});

describe("a wrong extension", () => {
  it("is taken back by the sooner end, with its rent", () => {
    const r = rented();
    r.sign(r.out(r.id));
    const extend = (endsAt: string) =>
      r.call("rental.extend", { contract: r.id, endsAt });
    extend("2027-01-05T12:00");
    expect(r.balance(r.firm)).toBe(tl(14_000));
    extend("2026-12-28T12:00");
    expect(r.balance(r.firm)).toBe(tl(6_000));
    extend("2026-12-26T12:00");
    expect(r.balance(r.firm)).toBe(tl(4_000));
    const paper = () => r.text(r.print("rental-contract", r.id).html);
    expect(paper()).not.toMatch(/uzatıldı|kısaltıldı/u);
    extend("2026-12-24T12:00");
    expect(r.balance(r.firm)).toBe(tl(2_000));
    expect(paper()).toContain("24.12.2026 12:00 gününe kısaltıldı");
  });
});

describe("a cancel", () => {
  it("of a rental asks for no reason, gives the money back and is taken back", () => {
    const r = rented();
    r.pay(3_000);
    r.call("rental.contract.cancel", {
      contract: r.id,
      cut: tl(500),
      giveBack: true,
    });
    expect(r.balance(r.firm)).toBe(0);
    r.call("rental.contract.reopen", { contract: r.id });
    expect(r.detail(r.id)).toMatchObject({
      status: "draft",
      money: { own: { paid: tl(500), left: tl(3_500) } },
    });
  });

  it("of a reservation is taken back with its place", () => {
    const r = rented();
    const booked = r.add("rental.reservation", {
      contact_name: "Demir Ltd.",
      phone: "0532 111 22 33",
      customer: r.firm.id,
      vehicle_class: r.economy.id,
      pickup_at: "2027-01-10T12:00",
      return_at: "2027-01-12T12:00",
      channel: "phone",
    });
    r.call("billing.collect", {
      source: { type: "trip.reservation", id: booked.id },
      amount: tl(800),
      method: "wire_transfer",
    });
    r.call("rental.reservation.cancel", {
      reservation: booked.id,
      cut: tl(100),
      giveBack: true,
    });
    expect(r.balance(r.firm)).toBe(0);
    r.call("rental.reservation.reopen", { reservation: booked.id });
    expect(r.get("rental.reservation", booked.id)).toMatchObject({
      status: "confirmed",
    });
    expect(r.balance(r.firm)).toBe(-tl(100));
  });

  it("of a sale gives back all that was taken and is taken back", () => {
    const g = openGallery();
    const buyer = g.customer("Alan Kişi");
    const vehicle = g.bought();
    const deal = g.open(vehicle, buyer, 900_000);
    for (const method of ["cash", "wire_transfer"])
      g.call("billing.collect", {
        source: g.dealRef(deal),
        amount: tl(20_000),
        method,
      });
    g.call("deals.cancel", { deal: deal.id, giveBack: true });
    expect(g.balance(buyer)).toBe(0);
    g.call("deals.reopen", { deal: deal.id });
    expect(g.get("deals.deal", deal.id)).toMatchObject({
      stage: "deposit",
      left: tl(900_000),
    });
    expect(g.get("stock.vehicle", vehicle.id)["status"]).toBe("reserved");
    g.call("deals.cancel", { deal: deal.id });
    g.open(vehicle, buyer, 800_000);
    expect(g.refusal("deals.reopen", { deal: deal.id })).toBe("CONFLICT");
  });
});
