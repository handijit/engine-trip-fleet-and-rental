// What stands on a delivery or a return says itself what to do first, and nothing is half taken back.
import { describe, expect, it } from "vitest";

import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { DAY, tl } from "../support/trip";
import type { Values } from "../support/trip";

const HOOD = {
  partCode: "hood",
  kind: "scratched",
  point: { view: "top", x: 500, y: 500 },
};

/** A company's rental of 4.000 TL, four days, with its vehicle given unless told otherwise. */
const rented = (values: Values = {}) => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const firm = rental.customer("Demir Ltd.", { kind: "company" });
  const { id } = rental.save({
    customer: firm.id,
    isConsumer: false,
    drivers: [{ customer: rental.driver("Ali Demir").id }],
    ...values,
  });
  const source = rental.contractRef(id);
  const take = (kind: "in" | "out") =>
    rental.answer<{ message?: string }>("rental.handover.reverse", {
      contract: id,
      kind,
    })?.message;
  return { ...rental, firm, id, source, take };
};

describe("a delivery is not taken back", () => {
  it("while a repaired damage, a charge or a cut deposit stands on it", () => {
    const r = rented();
    const { deposit } = r.call<{ deposit: string }>("billing.deposit.take", {
      source: r.source,
      amount: tl(1_000),
      kind: "cash",
    });
    r.sign(r.out(r.id, { marks: [HOOD] }));
    const { marks } = r.call<{ marks: { id: string; version: number }[] }>(
      "vehicles.damage.read",
      { vehicle: r.clio.id }
    );
    const [{ id: mark, version } = { id: "", version: 0 }] = marks;
    r.call("vehicles.damage.repair", { mark, version });
    expect(r.take("out")).toBe(
      "Bu belgede yazılan hasar onarılmış; önce aracın sayfasından onarımı geri alın."
    );
    // Refused as it was being taken back: all of it stands.
    expect(r.detail(r.id)).toMatchObject({
      status: "open",
      money: { own: { total: tl(4_000) } },
    });
    expect(r.balance(r.firm)).toBe(tl(4_000));
    const [mended] = r.call<{ marks: { id: string; version: number }[] }>(
      "vehicles.damage.read",
      { vehicle: r.clio.id, withClosed: true }
    ).marks;
    r.call("vehicles.damage.reopen", { mark, version: mended?.version });

    r.call("billing.deposit.capture", {
      deposit,
      amount: tl(200),
      reason: "Ödenmeyen kira",
      isTold: true,
    });
    expect(r.take("out")).toMatch(/^Teminattan kesinti yapılmış/);
    r.call("billing.deposit.reverse", { deposit, reason: "Yanlış" });

    const toll = r.add("charges.chargeback", {
      charge_kind: "toll",
      vehicle: r.clio.id,
      occurred_at: "2026-12-22T12:30",
      amount: tl(90),
    });
    r.call("charges.charge", { charges: [toll.id] });
    expect(r.take("out")).toMatch(/^Bu kiralamaya ceza, geçiş ya da masraf/);
    r.call("charges.waive", { charges: [toll.id], reason: "Yanlış plaka" });
    expect(r.take("out")).toBeUndefined();
    expect(r.balance(r.firm)).toBe(0);
  });

  it("once the vehicle was changed on the way", () => {
    const r = rented();
    r.sign(r.out(r.id));
    const other = r.vehicle(r.economy, { km: 10_000 });
    r.go("2026-12-23T12:00");
    r.call("rental.swap", {
      contract: r.id,
      vehicle: other.id,
      reason: "Arıza",
      from: { km: 40_200, fuel: 8 },
      to: { km: 10_000, fuel: 8 },
    });
    expect(r.take("out")).toMatch(/^Yolda araç değiştirilmiş/);
    expect(r.detail(r.id).status).toBe("open");
  });
});

describe("a notice already given", () => {
  it("is asked for again when the vehicle leaves anew", () => {
    const r = rented();
    r.sign(r.out(r.id));
    const [notice] = r.detail(r.id).notices;
    r.call("rental.notice.markManual", {
      notices: [notice?.id],
      reference: "KBS-1",
    });
    r.take("out");
    // The police were told: that stays until there is something else to tell.
    expect(r.detail(r.id).notices).toMatchObject([{ status: "manual_done" }]);
    r.sign(r.out(r.id));
    expect(r.detail(r.id).notices).toMatchObject([
      { id: notice?.id, kind: "start", status: "pending" },
    ]);
  });
});

describe("a return is not taken back", () => {
  it("of a vehicle that left the fleet, nor once its differences are invoiced", () => {
    const r = rented();
    r.sign(r.out(r.id));
    r.go("2026-12-24T12:00");
    r.sign(r.back(r.id));
    r.call("rental.return.close", {
      contract: r.id,
      items: [{ kind: "extra_km", amount: tl(300) }],
    });
    r.change("vehicles.vehicle", r.clio, { status: "out_of_service" });
    expect(r.take("in")).toBe("Araç artık filoda değil; iade geri alınmaz.");
    r.change("vehicles.vehicle", r.clio, { status: "available" });
    const [{ id: invoice } = { id: "" }] = r.detail(r.id).invoices;
    const { version } = r.get("billing.invoice", invoice);
    r.call("billing.invoice.issue", { invoice, version });
    expect(r.take("in")).toBe(
      "İade farklarının faturası kesilmiş; önce faturayı iptal edin."
    );
    r.call("billing.invoice.cancel", { invoice });
    expect(r.take("in")).toBeUndefined();
    expect(r.balance(r.firm)).toBe(tl(4_000));
  });
});

describe("a return taken back", () => {
  it("of a late vehicle has it late again", () => {
    const r = rented();
    r.sign(r.out(r.id));
    r.go("2026-12-27T15:00");
    r.sign(r.back(r.id));
    expect(r.take("in")).toBeUndefined();
    expect(r.detail(r.id)).toMatchObject({
      status: "open",
      lines: [{ status: "out" }],
    });
    expect(
      r.today().items.filter(({ group }) => group === "overdue")
    ).toHaveLength(1);
  });

  it("gives a price written by hand its own reason back, on the same day too", () => {
    for (const returned of [`${DAY}T18:00`, "2026-12-24T12:00"]) {
      const r = rented({ total: tl(3_500), manualReason: "Eski müşteri" });
      r.sign(r.out(r.id));
      r.go(returned);
      r.sign(r.back(r.id));
      r.call("rental.return.close", {
        contract: r.id,
        rentCut: { amount: tl(500), reason: "Erken döndü" },
      });
      expect(r.detail(r.id)).toMatchObject({
        total: tl(3_000),
        manualReason: "Erken döndü",
      });
      expect(r.take("in")).toBeUndefined();
      expect(r.detail(r.id)).toMatchObject({
        total: tl(3_500),
        isPriceManual: true,
        manualReason: "Eski müşteri",
      });
      expect(r.balance(r.firm)).toBe(tl(3_500));
    }
  });

  it("of a rental an earlier version closed knows whether the price was by hand", () => {
    const closed = (values: Values) => {
      const r = rented(values);
      r.sign(r.out(r.id));
      r.sign(r.back(r.id));
      r.call("rental.return.close", {
        contract: r.id,
        rentCut: { amount: tl(500), reason: "Erken döndü" },
      });
      // It did not write what the price was before the return took off it.
      r.engine()
        .data.db.prepare(
          "UPDATE trip_rental_contract SET price_json = json_remove(price_json, '$.beforeCut')"
        )
        .run();
      r.take("in");
      return r.detail(r.id);
    };
    expect(
      closed({ total: tl(3_500), manualReason: "Eski müşteri" })
    ).toMatchObject({ total: tl(3_500), isPriceManual: true });
    expect(closed({})).toMatchObject({
      total: tl(4_000),
      isPriceManual: false,
      manualReason: "",
    });
  });
});

describe("only what is cancelled is opened again", () => {
  it("whatever the record", () => {
    const r = rented();
    expect(r.refusal("rental.contract.reopen", { contract: r.id })).toBe(
      "WRONG_STATUS"
    );
    const booked = r.add("rental.reservation", {
      contact_name: "Ayşe Kaya",
      phone: "0532 610 44 18",
      vehicle_class: r.economy.id,
      pickup_at: "2027-01-10T12:00",
      return_at: "2027-01-12T12:00",
      channel: "phone",
    });
    expect(
      r.refusal("rental.reservation.reopen", { reservation: booked.id })
    ).toBe("WRONG_STATUS");
    const g = openGallery();
    const deal = g.open(g.bought(), g.customer("Alan Kişi"), 900_000);
    expect(g.refusal("deals.reopen", { deal: deal.id })).toBe("WRONG_STATUS");
  });
});

describe("a sale opened again", () => {
  it("is where it was: at the bank, or waiting for the notary", () => {
    const stageOf = (more: Values): unknown => {
      const g = openGallery();
      const deal = g.open(g.bought(), g.customer("Alan Kişi"), 900_000, more);
      g.call("deals.cancel", { deal: deal.id });
      g.call("deals.reopen", { deal: deal.id });
      return g.get("deals.deal", deal.id)["stage"];
    };
    const credit = {
      payment_way: "credit",
      credit_bank: "Banka",
      credit_amount: tl(400_000),
    };
    expect(stageOf({ ...credit, credit_status: "applied" })).toBe(
      "credit_pending"
    );
    expect(stageOf({ notary_on: "2026-12-24" })).toBe("notary");
  });

  it("is refused once the vehicle given for it is in another sale", () => {
    const g = openGallery();
    const buyer = g.customer("Alan Kişi");
    const offer = g.appraise(buyer);
    const swap = { tradein: offer.id, tradein_value: tl(300_000) };
    const first = g.open(g.bought(), buyer, 900_000, swap);
    g.call("deals.cancel", { deal: first.id });
    g.open(g.bought(), buyer, 850_000, swap);
    expect(g.answer("deals.reopen", { deal: first.id })).toMatchObject({
      code: "CONFLICT",
      message:
        "Takas aracının değerlendirmesi sonuçlanmış ya da başka bir satışta; yeni satış açın.",
    });
  });

  it("changes nothing of a cancelled one meanwhile", () => {
    const g = openGallery();
    const deal = g.open(g.bought(), g.customer("Alan Kişi"), 900_000);
    g.call("deals.cancel", { deal: deal.id });
    expect(
      g.answer("deals.discount", { deal: deal.id, discount: { rate: 500 } })
    ).toMatchObject({ message: "İptal edilen satışın iskontosu değişmez." });
    expect(
      g.answer("deals.installments", { deal: deal.id, installments: [] })
    ).toMatchObject({ message: "İptal edilen satışa taksit yazılmaz." });
  });
});

it("a sale's delivery taken back without a reason says no more than that", () => {
  const g = openGallery();
  const vehicle = g.bought();
  g.file(vehicle);
  const deal = g.open(vehicle, g.customer("Alan Kişi"), 900_000);
  const back = (reason: string): unknown => {
    g.deliver(deal);
    g.call("deals.deliver.reverse", { deal: deal.id, reason });
    return g.get("deals.deal", deal.id)["note"];
  };
  expect(back("")).toBe("Teslim geri alındı");
  expect(back("Yanlış araç")).toBe(
    "Teslim geri alındı\nTeslim geri alındı: Yanlış araç"
  );
});

it("a long rental whose delivery was taken back keeps its renter and its kind", () => {
  const long = {
    kind: "long_term",
    total: tl(20_000),
    endsAt: "2027-12-22T12:00",
  };
  const r = rented(long);
  r.sign(r.out(r.id));
  r.take("out");
  const { version, drivers } = r.detail(r.id);
  const save = (more: Values) =>
    r.answer<{ code?: string; fields?: { field: string }[] }>(
      "rental.contract.save",
      {
        id: r.id,
        version,
        customer: r.firm.id,
        isConsumer: false,
        coverKind: "kasko",
        vehicle: r.clio.id,
        startsAt: "2026-12-22T12:00",
        kmLimitMode: "daily",
        kmLimit: 300,
        drivers: [{ customer: drivers[0]?.customer }],
        ...long,
        ...more,
      }
    );
  const other = r.customer("Kaya Ltd.", { kind: "company" });
  expect(save({ customer: other.id })).toMatchObject({
    code: "INVALID",
    fields: [{ field: "customer" }],
  });
  expect(
    save({ kind: "short", endsAt: "2026-12-26T12:00", total: tl(4_000) })
  ).toMatchObject({ code: "INVALID", fields: [{ field: "kind" }] });
  expect(save({}).code).toBeUndefined();
});
