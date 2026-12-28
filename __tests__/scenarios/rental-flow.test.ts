import { describe, expect, it } from "vitest";

import { openRental } from "../support/rental";
import { DAY, price, tl } from "../support/trip";
import type { Values } from "../support/trip";

const PRICES = [1_200, 1_000, 900, 800, 700] as const;
const ready = () => {
  const rental = openRental();
  rental.prices([[rental.economy, PRICES]]);
  const firm = rental.customer("Demir Ltd.", { kind: "company" });
  const man = rental.driver("Ali Demir");
  /** A commercial renter's contract, so that nothing but the rental's own rules hold. */
  const contract = (values: Values = {}) =>
    rental.save({
      customer: firm.id,
      isConsumer: false,
      drivers: [{ customer: man.id }],
      ...values,
    });
  const booking = (values: Values = {}): Values => ({
    contact_name: "Veli Kaya",
    phone: "0532 111 22 33",
    vehicle_class: rental.economy.id,
    pickup_at: "2026-12-22T12:00",
    return_at: "2026-12-26T12:00",
    channel: "phone",
    ...values,
  });
  return { rental, firm, man, contract, booking };
};
const RESERVATION = "rental.reservation";

describe("the plan (S02)", () => {
  it("gives no vehicle and no class twice, and writes nothing of it", () => {
    const { rental, contract, booking, man, firm } = ready();
    const { clio, economy } = rental;
    contract();
    const input = (values: Values): Values => ({
      customer: firm.id,
      isConsumer: false,
      coverKind: "kasko",
      vehicle: clio.id,
      startsAt: "2026-12-25T12:00",
      endsAt: "2026-12-28T12:00",
      kmLimitMode: "unlimited",
      drivers: [{ customer: man.id }],
      ...values,
    });
    expect(rental.refusal("rental.contract.save", input({}))).toBe("CONFLICT");
    // The hour a vehicle is made ready in is not free either.
    expect(
      rental.refusal(
        "rental.contract.save",
        input({ startsAt: "2026-12-26T12:30" })
      )
    ).toBe("CONFLICT");
    expect(rental.refusal(`${RESERVATION}:save`, booking())).toBe("BLOCKED");
    const megane = rental.vehicle(economy, { model: "Megane" });
    const first = rental.add(RESERVATION, booking());
    const full = rental.answer<{ code: string; details: { reason: string } }>(
      `${RESERVATION}:save`,
      booking()
    );
    expect([full.code, full.details.reason]).toEqual(["BLOCKED", "classFull"]);
    // The last vehicle of the class is promised: no contract takes it by its plate.
    expect(
      rental.answer<{ details: { reason: string } }>(
        "rental.contract.save",
        input({ vehicle: megane.id })
      ).details.reason
    ).toBe("classFull");
    rental.call("rental.reservation.cancel", {
      reservation: first.id,
      reason: "Vazgeçti",
    });
    rental.call("upkeep.send", { vehicle: megane.id, note: "Fren" });
    expect(
      rental.refusal(
        "rental.contract.save",
        input({ vehicle: megane.id, startsAt: "2026-12-23T12:00" })
      )
    ).toBe("CONFLICT");
    expect(rental.list("rental.contract").total).toBe(1);
  });

  it("shows who has which vehicle, and answers a caller", () => {
    const { rental, contract, booking } = ready();
    const { clio, economy } = rental;
    const { id } = contract();
    const megane = rental.vehicle(economy, { model: "Megane" });
    const suv = rental.vehicleClass("SUV");
    const duster = rental.vehicle(suv, { model: "Duster" });
    rental.call("upkeep.send", {
      vehicle: duster.id,
      note: "Fren",
      until: "2026-12-24T12:00",
    });
    const held = rental.add(RESERVATION, booking({ vehicle: megane.id }));
    const grid = (vehicleClass: string | null, from = DAY) =>
      rental.call<{
        vehicles: { id: string }[];
        items: {
          type: string;
          vehicle: string;
          endsAt: string;
          isLate: boolean;
        }[];
      }>("rental.availability.grid", { from, days: 14, vehicleClass });
    expect(grid(null).vehicles).toHaveLength(3);
    expect(
      grid(null).items.map(({ type, vehicle }) => [type, vehicle])
    ).toEqual([
      ["contract", clio.id],
      ["reservation", megane.id],
      ["off", duster.id],
    ]);
    expect(grid(suv.id).items).toHaveLength(1);
    const asked = { startsAt: "2026-12-24T09:00", endsAt: "2026-12-25T09:00" };
    expect(rental.call("rental.availability.ask", asked)).toMatchObject([
      { name: "Ekonomi", vehicleCount: 2, free: 0, total: tl(1_200) },
      { name: "SUV", vehicleCount: 1, free: 0, days: null, total: null },
    ]);
    // The one made a contract of does not stand in its own way.
    expect(
      rental.call("rental.availability.ask", { ...asked, except: held.id })
    ).toMatchObject([{ name: "Ekonomi", free: 1 }, { name: "SUV" }]);
    const check = (values: Values) =>
      rental.call<{ classFree: number; vehicles: unknown[] }>(
        "rental.availability.check",
        { vehicleClass: economy.id, ...asked, ...values }
      );
    expect(check({})).toMatchObject({ classFree: 0, vehicles: [] });
    expect(
      check({ startsAt: "2027-01-01T09:00", endsAt: "2027-01-02T09:00" })
        .vehicles
    ).toHaveLength(2);
    // A vehicle that did not come back keeps its place until now.
    rental.out(id);
    rental.go("2026-12-27T12:00");
    expect(grid(economy.id).items[0]).toMatchObject({
      isLate: true,
      endsAt: "2026-12-27T12:00",
    });
    expect(rental.today().figures).toMatchObject({
      overdue: 1,
      returningToday: 0,
    });
  });

  it("changes a reservation while it is open, by its class's own vehicles", () => {
    const { rental, booking } = ready();
    const { clio, economy } = rental;
    const row = rental.add(RESERVATION, booking());
    const suv = rental.vehicleClass("SUV");
    expect(
      rental.refusal(
        `${RESERVATION}:save`,
        booking({ vehicle_class: suv.id, vehicle: clio.id })
      )
    ).toBe("INVALID");
    rental.vehicle(economy);
    expect(
      rental.refusal(
        `${RESERVATION}:save`,
        booking({ customer: crypto.randomUUID() })
      )
    ).toBe("INVALID");
    expect(
      rental.change(RESERVATION, row, {
        vehicle: clio.id,
        return_at: "2026-12-25T12:00",
      })
    ).toMatchObject({ quoted_total: tl(3_600), is_plate_missing: false });
    const list = (filters: Values) =>
      rental.list(RESERVATION, { filters }).total;
    expect([
      list({ open: true }),
      list({ open: false }),
      list({ "plate-missing": true }),
      list({ "plate-missing": false }),
      list({ status: ["pending"], "vehicle-class": [economy.id] }),
    ]).toEqual([1, 0, 0, 1, 1]);
    rental.call("rental.reservation.confirm", { reservation: row.id });
    expect(
      rental.refusal("rental.reservation.confirm", { reservation: row.id })
    ).toBe("WRONG_STATUS");
    expect(
      rental.refusal("rental.reservation.confirm", {
        reservation: crypto.randomUUID(),
      })
    ).toBe("NOT_FOUND");
    expect(rental.remove(RESERVATION, row)).toBeUndefined();
    const paid = rental.add(RESERVATION, booking());
    rental.call("billing.collect", {
      source: { type: "trip.reservation", id: paid.id },
      amount: tl(500),
      method: "card",
    });
    // Money without a card opens the renter's card.
    expect(rental.list("party.account", { search: "Veli Kaya" }).total).toBe(1);
    expect(rental.remove(RESERVATION, paid)).toBe("CONFLICT");
    rental.call("rental.reservation.cancel", {
      reservation: paid.id,
      reason: "Vazgeçti",
    });
    expect(
      rental.refusal(`${RESERVATION}:save`, {
        id: paid.id,
        version: rental.get(RESERVATION, paid.id).version,
        note: "x",
      })
    ).toBe("WRONG_STATUS");
  });
});

describe("a driver who may not take the class (S03)", () => {
  it("is refused with the classes that suit, and written with a reason", () => {
    const { rental, contract } = ready();
    const small = rental.vehicleClass("Mini", { min_driver_age: 18 });
    const young = rental.driver("Genç Sürücü", {
      birth_date: "2006-06-01",
      licence_issued_on: "2025-01-01",
    });
    const save = (overrideReason: string) => ({
      drivers: [{ customer: young.id, overrideReason }],
    });
    expect(() => contract(save(""))).toThrow(
      `yaşı 21 yaş sınırının altında. Yine de eklemek için nedenini yazın.`
    );
    expect(() => contract(save(""))).toThrow('"suitable":["Mini"]');
    expect(
      rental.call("rental.eligibility.check", {
        vehicleClass: rental.economy.id,
        birthOn: "2006-06-01",
        licenceClass: "B",
        licenceIssuedOn: "2025-01-01",
        pickupOn: DAY,
      })
    ).toMatchObject({ isEligible: false, suitable: ["Mini"] });
    expect(
      rental.call("rental.eligibility.check", {
        vehicleClass: small.id,
        birthOn: "2006-06-01",
        licenceClass: "B",
        licenceIssuedOn: "2025-01-01",
        pickupOn: DAY,
      })
    ).toMatchObject({ isEligible: true, suitable: [], text: "" });
    const { id } = contract(save("Babası kefil"));
    expect(rental.detail(id).drivers).toMatchObject([
      { eligible: 0, override_reason: "Babası kefil" },
    ]);
  });
});

describe("a rental that changes on its way (S05)", () => {
  it("extended by hand, then by the list, adds only the list's difference", () => {
    const rental = openRental();
    rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
    const man = rental.driver("Ali Demir");
    const { id } = rental.save({
      customer: man.id,
      drivers: [{ customer: man.id }],
      endsAt: "2026-12-25T12:00",
    });
    expect(rental.detail(id).total).toBe(tl(3_000));
    rental.sign(rental.out(id));
    rental.call("rental.extend", {
      contract: id,
      endsAt: "2026-12-27T12:00",
      total: tl(4_500),
      manualReason: "Anlaşma",
    });
    expect(rental.detail(id)).toMatchObject({
      total: tl(4_500),
      price: { days: 5, rental: tl(5_000) },
    });
    rental.call("rental.extend", { contract: id, endsAt: "2026-12-28T12:00" });
    expect(rental.detail(id).total).toBe(tl(5_500));
    expect(rental.balance(man)).toBe(tl(5_500));
  });

  it("changes its vehicle, is extended by the new step and keeps its first paper", () => {
    const { rental, contract, firm } = ready();
    const megane = rental.vehicle(rental.economy, {
      model: "Megane",
      km: 10_000,
    });
    const { id } = contract({ endsAt: "2026-12-25T12:00" });
    expect(rental.detail(id).total).toBe(tl(3_600));
    rental.sign(rental.out(id));
    rental.go("2026-12-23T12:00");
    const swap = (values: Values = {}): Values => ({
      contract: id,
      vehicle: megane.id,
      reason: "Motor arızası",
      from: { km: 40_100, fuel: 6, vehicleStatus: "damaged" },
      to: { km: 10_000, fuel: 8 },
      ...values,
    });
    expect(
      rental.refusal("rental.swap", swap({ vehicle: rental.clio.id }))
    ).toBe("INVALID");
    expect(
      rental.refusal("rental.swap", swap({ from: { km: 39_999, fuel: 6 } }))
    ).toBe("INVALID");
    const { from, to } = rental.call<{ from: string; to: string }>(
      "rental.swap",
      swap()
    );
    expect(rental.detail(id).lines).toMatchObject([
      { status: "swapped", in: { id: from } },
      { status: "out", out: { id: to, km: 10_000 } },
    ]);
    expect(rental.detail(id).notices.map(({ kind }) => kind)).toEqual([
      "start",
      "change",
    ]);
    expect(rental.get("vehicles.vehicle", rental.clio.id)).toMatchObject({
      state: "damaged",
      status_note: "Motor arızası",
    });
    const extend = { contract: id, endsAt: "2026-12-28T12:00" };
    expect(rental.call("rental.extend.preview", extend)).toEqual({
      days: 6,
      graceMinutes: 120,
      tier: "4–6 gün",
      total: tl(6_000),
      difference: tl(2_400),
    });
    expect(
      rental.refusal("rental.extend", {
        contract: id,
        endsAt: "2026-12-24T12:00",
      })
    ).toBe("INVALID");
    rental.call("rental.extend", extend);
    expect(rental.balance(firm)).toBe(tl(6_000));
    const paper = rental.text(rental.print("rental-contract", id).html);
    expect(paper).toContain("22.12.2026 12:00 – 25.12.2026 12:00");
    expect(paper).toContain(
      "28.12.2026 12:00 gününe uzatıldı. Yeni toplam: 6.000,00 TL"
    );
    // A price of the user's own needs its reason.
    const own = { contract: id, endsAt: "2026-12-30T12:00", total: tl(7_000) };
    expect(rental.refusal("rental.extend", own)).toBe("INVALID");
    rental.call("rental.extend", { ...own, manualReason: "Anlaşma" });
    expect(rental.detail(id)).toMatchObject({
      total: tl(7_000),
      isPriceManual: true,
      manualReason: "Anlaşma",
    });
    // The one who has the next days of the vehicle keeps them.
    rental.add(RESERVATION, {
      contact_name: "Can",
      phone: "0532 000 11 22",
      vehicle_class: rental.economy.id,
      vehicle: megane.id,
      pickup_at: "2027-01-02T12:00",
      return_at: "2027-01-04T12:00",
      channel: "phone",
    });
    expect(
      rental.refusal("rental.extend", {
        contract: id,
        endsAt: "2027-01-03T12:00",
      })
    ).toBe("CONFLICT");
    rental.go("2026-12-30T12:00");
    expect(
      rental.list("rental.contract", { filters: { "returns-today": true } })
        .total
    ).toBe(1);
    rental.back(id, { km: 10_900 });
    // 100 and 900 km of 1.200 for its days: nothing over; a quarter tank short on the first.
    expect(
      rental.call<{ driven: number; differences: unknown[] }>(
        "rental.return.compare",
        { contract: id }
      )
    ).toMatchObject({ driven: 1_000, differences: [{ kind: "fuel" }] });
  });
});

describe("a consumer's deposit", () => {
  it("pays what the law lets it, and the cleaning stays to be collected", () => {
    const rental = openRental();
    rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
    const man = rental.driver("Ali Demir");
    const { id } = rental.save({
      customer: man.id,
      drivers: [{ customer: man.id }],
    });
    const source = rental.contractRef(id);
    rental.call("billing.collect", {
      source,
      amount: tl(4_000),
      method: "card",
    });
    const { deposit } = rental.call<{ deposit: string }>(
      "billing.deposit.take",
      {
        source,
        kind: "card_hold",
        amount: tl(1_000),
        holdRef: "123456",
        holdExpiresOn: "2027-01-20",
      }
    );
    rental.sign(rental.out(id));
    rental.go("2026-12-26T12:00");
    rental.sign(rental.back(id, { km: 41_500 }));
    rental.call("rental.return.close", {
      contract: id,
      items: [
        { kind: "extra_km", amount: tl(600) },
        {
          kind: "cleaning",
          amount: tl(300),
          note: "Koltuk yıkama",
          documentNo: "TF-1",
        },
      ],
    });
    const capture = (amount: number) => ({
      deposit,
      amount,
      reason: "Km aşımı",
      isTold: true,
    });
    expect(
      rental.refusal("billing.deposit.capture", capture(tl(900)))
    ).toBeDefined();
    rental.call("billing.deposit.capture", capture(tl(600)));
    expect(
      rental.detail(id).charges.map(({ kind, open }) => [kind, open])
    ).toEqual([
      ["extra_km", 0],
      ["cleaning", tl(300)],
    ]);
  });
});

describe("a long rental (S06)", () => {
  it("charges each month once with its invoice's draft, and ends on its return", () => {
    const { rental, contract, firm } = ready();
    expect(() => contract({ kind: "long_term", total: tl(20_000) })).toThrow(
      "en az 30 gün"
    );
    const year = {
      kind: "long_term",
      endsAt: "2027-12-22T12:00",
    };
    expect(() => contract(year)).toThrow("Aylık bedeli yazın");
    const { id } = contract({ ...year, total: tl(20_000) });
    rental.sign(rental.out(id));
    expect(rental.balance(firm)).toBe(tl(20_000));
    rental.go("2027-02-22T12:00");
    rental.trip.restart();
    rental.call("rental.longTerm.accrue");
    rental.trip.restart();
    rental.call("rental.longTerm.accrue");
    expect(rental.balance(firm)).toBe(tl(60_000));
    // Each month is due the day it starts: two of the three are late.
    expect(
      rental.call("party.account.state", { customer: firm.id })
    ).toMatchObject({ overdue: tl(40_000), isCashTaken: true });
    const { months, invoices, money } = rental.detail(id);
    expect(months).toHaveLength(3);
    expect(invoices).toHaveLength(3);
    expect(money.open).toBe(tl(60_000));
    rental.call("billing.collect", {
      customer: firm.id,
      amount: tl(40_000),
      method: "wire_transfer",
    });
    expect(
      rental.refusal("rental.extend", {
        contract: id,
        endsAt: "2028-01-22T12:00",
        total: tl(25_000),
        manualReason: "Zam",
      })
    ).toBe("INVALID");
    rental.call("rental.extend", { contract: id, endsAt: "2028-01-22T12:00" });
    // It comes back after ten days of the third month: that month is counted by its days.
    rental.go("2027-03-04T12:00");
    rental.sign(rental.back(id, { km: 41_000 }));
    expect(rental.detail(id).months.map(({ amount }) => amount)).toEqual([
      tl(20_000),
      tl(20_000),
      expect.closeTo(tl(7_142), -5) as number,
    ]);
    expect(
      rental.refusal("rental.return.close", {
        contract: id,
        rentCut: { amount: tl(100), reason: "x" },
      })
    ).toBe("INVALID");
    rental.call("rental.return.close", { contract: id });
    expect(rental.detail(id).invoices).toHaveLength(3);
    const paper = rental.text(rental.print("rental-contract", id).html);
    expect(paper).toContain("aylık kira 20.000,00 TL");
  });
});

describe("a contract before its handover", () => {
  it("takes a price of the user's own with its reason, and is written again", () => {
    const { rental, contract, firm, man } = ready();
    expect(() => contract({ total: tl(3_000) })).toThrow(
      "neden değiştirdiğinizi"
    );
    const { id, code } = contract({
      total: tl(3_000),
      manualReason: "Eski müşteri",
    });
    expect(rental.detail(id)).toMatchObject({
      total: tl(3_000),
      isPriceManual: true,
    });
    const seat = rental.add("rates.extra", {
      name: "Navigasyon",
      sale_price: price(10),
      per: "rental",
    });
    const again = contract({
      id,
      version: rental.detail(id).version,
      drivers: [{ customer: man.id }],
      extras: [{ extra: seat.id, qty: 2 }],
      coverKind: "own_cover",
      personalAccident: true,
      fuelPolicy: "prepaid",
      specialTerms: "Araç yalnız il içinde kullanılır.",
      kmLimitMode: "unlimited",
      extraKmPrice: null,
    });
    expect(again).toEqual({ id, code });
    const paper = rental.text(rental.print("rental-contract", id).html);
    for (const text of [
      "teslim km teslimde yazılır",
      "Navigasyon: 2 × 10,00 TL = 20,00 TL",
      "Araç yalnız il içinde kullanılır.",
      "ferdi kaza sigortası: var",
      "Km sınırı: sınırsız · Aşan her km: bedel istenmez",
      "Demir Ltd.",
    ])
      expect(paper).toContain(text);
    expect(rental.text(rental.print("pre-information", id).html)).toContain(
      "ÖN BİLGİLENDİRME FORMU"
    );
    rental.call("billing.collect", {
      source: rental.contractRef(id),
      amount: tl(1_000),
      method: "cash",
    });
    const cancel = (cut: number) => ({
      contract: id,
      reason: "Kiracı vazgeçti",
      cut: tl(cut),
    });
    expect(rental.refusal("rental.contract.cancel", cancel(1_001))).toBe(
      "INVALID"
    );
    const { deposit } = rental.call<{ deposit: string }>(
      "billing.deposit.take",
      { source: rental.contractRef(id), kind: "transfer", amount: tl(100) }
    );
    expect(rental.refusal("rental.contract.cancel", cancel(400))).toBe(
      "BLOCKED"
    );
    rental.call("billing.deposit.refund", { deposit });
    rental.call("rental.contract.cancel", cancel(400));
    expect(rental.balance(firm)).toBe(tl(-600));
    expect(rental.detail(id).lines).toMatchObject([{ status: "cancelled" }]);
    expect(rental.refusal("rental.contract.cancel", cancel(0))).toBe(
      "WRONG_STATUS"
    );
    expect(
      rental.refusal("billing.deposit.take", {
        source: rental.contractRef(id),
        kind: "cash",
        amount: 1,
      })
    ).toBe("WRONG_STATUS");
    expect(
      rental.list("rental.contract", {
        filters: {
          state: ["cancelled"],
          customer: [firm.id],
          vehicle: [rental.clio.id],
          "returns-today": false,
        },
      }).total
    ).toBe(1);
  });

  it("extended without a price list, the total typed is the extras' and the rent's", () => {
    const rental = openRental();
    const seat = rental.add("rates.extra", {
      name: "Çocuk koltuğu",
      sale_price: price(100),
      per: "day",
    });
    const man = rental.driver("Ali Demir");
    const { id } = rental.save({
      customer: man.id,
      drivers: [{ customer: man.id }],
      extras: [{ extra: seat.id, qty: 1 }],
      total: tl(4_400),
      manualReason: "Liste yok",
    });
    rental.sign(rental.out(id));
    rental.call("rental.extend", {
      contract: id,
      endsAt: "2026-12-28T12:00",
      total: tl(6_600),
      manualReason: "Anlaşma",
    });
    expect(rental.detail(id)).toMatchObject({
      total: tl(6_600),
      price: { days: 6, rental: tl(6_000) },
    });
  });

  it("without a price list asks for the price, and by another class's for a free upgrade", () => {
    const rental = openRental();
    const man = rental.driver("Ali Demir");
    const values = {
      customer: man.id,
      isConsumer: false,
      drivers: [{ customer: man.id }],
    };
    expect(() => rental.save(values)).toThrow("fiyat");
    const { id } = rental.save({
      ...values,
      total: tl(4_000),
      manualReason: "Liste yok",
    });
    expect(rental.detail(id).price).toMatchObject({ days: 4, tier: "" });
    rental.out(id);
    // Its days are told all the same; without a total it is not extended.
    const longer = { contract: id, endsAt: "2026-12-28T12:00" };
    expect(rental.call("rental.extend.preview", longer)).toEqual({
      days: 6,
      graceMinutes: 120,
      tier: null,
      total: null,
      difference: null,
    });
    expect(rental.refusal("rental.extend", longer)).toBe("INVALID");
    expect(rental.detail(id).total).toBe(tl(4_000));
    const suv = rental.vehicleClass("SUV");
    const duster = rental.vehicle(suv);
    rental.prices([[rental.economy, PRICES]]);
    const upgraded = rental.save({
      ...values,
      vehicle: duster.id,
      priceClass: rental.economy.id,
    });
    expect(rental.detail(upgraded.id).total).toBe(tl(4_000));
    expect(
      rental.call("rental.contract.preview", {
        vehicleClass: rental.economy.id,
        startsAt: "2026-12-22T12:00",
        endsAt: "2026-12-26T12:00",
      })
    ).toMatchObject({
      days: 4,
      isRegulated: true,
      kmLimit: 300,
      depositMost: tl(3_000),
      quote: { total: tl(4_000) },
    });
    expect(
      rental.call("rental.contract.preview", {
        vehicleClass: suv.id,
        startsAt: "2026-12-22T12:00",
        endsAt: "2026-12-26T12:00",
        isConsumer: false,
      })
    ).toMatchObject({ quote: null, kmLimit: 300, depositMost: null });
  });
});

describe("a handover", () => {
  it("is of its time, of a km that goes on and of a vehicle that is here", () => {
    const { rental, contract } = ready();
    const { id } = contract();
    const out = (values: Values) =>
      rental.refusal("rental.handover.out", {
        contract: id,
        km: 40_000,
        fuel: 8,
        ...values,
      });
    expect(out({ at: "2026-12-22T13:00" })).toBe("INVALID");
    expect(out({ km: 39_000 })).toBe("INVALID");
    rental.go("2026-12-22T13:00");
    expect(out({ km: 42_000 })).toBe("INVALID");
    expect(
      out({ km: 42_000, isKmSure: true, at: "2026-12-22T12:30" })
    ).toBeUndefined();
    expect(out({})).toBe("WRONG_STATUS");
    const back = (values: Values) =>
      rental.refusal("rental.handover.in", {
        contract: id,
        km: 42_100,
        fuel: 8,
        ...values,
      });
    rental.go("2026-12-26T18:00");
    expect(back({ km: 41_000 })).toBe("INVALID");
    expect(back({ at: "2026-12-22T12:00" })).toBe("INVALID");
    expect(back({ leftAt: "2026-12-26T19:00" })).toBe("INVALID");
    expect(rental.refusal("rental.return.compare", { contract: id })).toBe(
      "WRONG_STATUS"
    );
    expect(rental.refusal("rental.return.close", { contract: id })).toBe(
      "WRONG_STATUS"
    );
    // Left at the yard at noon, it is in time though it was taken in the evening.
    const slip = rental.back(id, {
      km: 42_100,
      leftAt: "2026-12-26T12:00",
      vehicleStatus: "maintenance",
      note: "Bakıma",
    });
    expect(back({})).toBe("WRONG_STATUS");
    expect(
      rental.call<{ differences: unknown[] }>("rental.return.compare", {
        contract: id,
      }).differences
    ).toEqual([]);
    const paper = rental.text(rental.print("handover-slip", slip).html);
    expect(paper).toContain(
      "Araç 26.12.2026 12:00 anında kiraya verenin adresi yerine bırakılmış"
    );
    expect(paper).toContain("Araçta görünen hasar ya da arıza yoktur.");
    expect(paper).toContain("Farklar: yok.");
    expect(rental.get("vehicles.vehicle", rental.clio.id)["state"]).toBe(
      "maintenance"
    );
    expect(rental.today().items).toContainEqual(
      expect.objectContaining({
        group: "papers",
        text: "Teslim ve iade belgesi kiracıya verilmedi",
      })
    );
    rental.call("rental.handover.sign", {
      handover: slip,
      givenAs: "electronic",
      signature: "data:image/png;base64,iVBORw0KGgo=",
    });
    expect(
      rental.refusal("rental.handover.sign", {
        handover: slip,
        givenAs: "paper",
      })
    ).toBe("WRONG_STATUS");
    expect(
      rental.refusal("rental.handover.sign", {
        handover: crypto.randomUUID(),
        givenAs: "paper",
      })
    ).toBe("NOT_FOUND");
    // An early return takes off what the days that were not used would have cost.
    const cut = (amount: number) => ({
      contract: id,
      rentCut: { amount: tl(amount), reason: "Erken iade" },
    });
    expect(rental.refusal("rental.return.close", cut(4_001))).toBe("INVALID");
    rental.call("rental.return.close", cut(1_000));
    expect(rental.detail(id)).toMatchObject({
      total: tl(3_000),
      money: { open: tl(3_000) },
    });
    expect(rental.refusal("rental.return.close", cut(0))).toBe("INVALID");
    expect(rental.refusal("rental.return.close", { contract: id })).toBe(
      "WRONG_STATUS"
    );
  });

  it("tells the police: a text to copy and a mark that it was typed there", () => {
    const { rental, contract } = ready();
    const { id } = contract();
    expect(rental.today().figures).toMatchObject({
      leavingToday: 1,
      pendingNotices: 0,
    });
    rental.out(id);
    const [notice] = rental.detail(id).notices;
    const text = () =>
      rental.call<{ text: string }>("rental.notice.text", {
        notice: notice?.id,
      }).text;
    expect(text()).toContain("Planlanan dönüş: 26.12.2026 12:00");
    expect(text()).toContain("Sürücü: Ali Demir, kimlik no 10000000146");
    expect(rental.today().figures).toMatchObject({ pendingNotices: 1 });
    const write = { notice: notice?.id, reference: "KB-17" };
    expect(rental.refusal("rental.notice.reference", write)).toBe(
      "WRONG_STATUS"
    );
    rental.call("rental.notice.markManual", { notices: [notice?.id] });
    rental.call("rental.notice.markManual", { notices: [notice?.id] });
    rental.call("rental.notice.reference", write);
    expect(rental.detail(id).notices[0]).toMatchObject({ reference: "KB-17" });
    expect(rental.detail(id).notices[0]?.status).toBe("manual_done");
    rental.go("2026-12-26T12:00");
    rental.back(id);
    expect(text()).toContain("Dönüş: 26.12.2026 12:00");
    for (const channel of [
      "rental.notice.text",
      "rental.notice.markManual",
      "rental.notice.reference",
    ])
      expect(
        rental.refusal(channel, {
          notice: crypto.randomUUID(),
          notices: [crypto.randomUUID()],
          reference: "",
        })
      ).toBe("NOT_FOUND");
  });
});

describe("what is told before a contract", () => {
  it("prints the reservation's form with its terms, a company's without the consumer's", () => {
    const { rental, booking, firm } = ready();
    const row = rental.add(RESERVATION, booking({ vehicle: rental.clio.id }));
    const form = (id: string): string =>
      rental.text(rental.print("reservation-confirm", id).html);
    expect(form(row.id)).toContain("REZERVASYON FORMU");
    expect(form(row.id)).toContain(
      "Rezervasyonu neden göstermeden değiştirebilir"
    );
    expect(form(row.id)).not.toContain("ön ödeme yapma yükümlülüğü");
    rental.call("billing.collect", {
      source: { type: "trip.reservation", id: row.id },
      amount: tl(1_000),
      method: "card",
    });
    expect(form(row.id)).toContain("1.000,00 TL ön ödeme yapma yükümlülüğü");
    rental.vehicle(rental.economy);
    const company = rental.add(RESERVATION, booking({ customer: firm.id }));
    expect(form(company.id)).not.toContain("Rezervasyonu neden göstermeden");
    const suv = rental.vehicleClass("SUV");
    rental.vehicle(suv);
    const unpriced = rental.add(
      RESERVATION,
      booking({ vehicle_class: suv.id })
    );
    const refusal = (output: string, record: string) =>
      rental.refusal("outputs.render", { output, record });
    expect(refusal("reservation-confirm", unpriced.id)).toBe("INVALID");
    const nobody = crypto.randomUUID();
    for (const output of [
      "reservation-confirm",
      "rental-contract",
      "handover-slip",
      "privacy-notice",
    ])
      expect(refusal(output, nobody)).toBe("NOT_FOUND");
    const notice = rental.text(rental.print("privacy-notice", firm.id).html);
    expect(notice).toContain("KİŞİSEL VERİLERİNİZ HAKKINDA BİLGİLENDİRME");
    expect(notice).toContain("araçtaki konum cihazından otomatik yolla");
  });
});
