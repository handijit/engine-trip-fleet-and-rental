import {
  defineTripProgram,
  MODULE_LIST,
  VEHICLE,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { describe, expect, it } from "vitest";

import { DRIVER, openRental } from "../support/rental";
import { openTrip, price, tl } from "../support/trip";
import type { Values } from "../support/trip";

const nobody = crypto.randomUUID();
const RESERVATION = "rental.reservation";

/** A company that rents at 900 a day, with a man to drive. */
const ready = (classMore?: Values) => {
  const rental = openRental(classMore === undefined ? {} : { classMore });
  rental.prices([[rental.economy, [900, 900, 900, 900, 900]]]);
  const firm = rental.customer("Demir Ltd.", { kind: "company" });
  const man = rental.driver("Ali Demir");
  const contract = (values: Values = {}) =>
    rental.save({
      customer: firm.id,
      isConsumer: false,
      drivers: [{ customer: man.id }],
      ...values,
    }).id;
  const booking = (values: Values = {}) =>
    rental.add(RESERVATION, {
      contact_name: "Demir Ltd.",
      phone: "0532 111 22 33",
      customer: firm.id,
      vehicle_class: rental.economy.id,
      pickup_at: "2026-12-23T12:00",
      return_at: "2026-12-26T12:00",
      channel: "phone",
      ...values,
    });
  return { rental, firm, man, contract, booking };
};

describe("a contract's refusals", () => {
  it("name what is wrong before anything is written", () => {
    const { rental, firm, man, contract, booking } = ready();
    const refused = (values: Values): string | undefined => {
      try {
        contract(values);
        return undefined;
      } catch (error) {
        return (error as { code: string }).code;
      }
    };
    expect(
      rental.refusal(`${RESERVATION}:save`, {
        contact_name: "Can",
        phone: "0532 111 22 33",
        vehicle_class: rental.economy.id,
        pickup_at: "2026-12-23T12:00",
        return_at: "2026-12-22T12:00",
        channel: "phone",
      })
    ).toBe("INVALID");
    expect(refused({ customer: nobody })).toBe("NOT_FOUND");
    expect(refused({ vehicle: nobody })).toBe("NOT_FOUND");
    expect(refused({ reservation: nobody })).toBe("WRONG_STATUS");
    expect(refused({ drivers: [{ customer: firm.id }] })).toBe("INVALID");
    expect(refused({ extras: [{ extra: nobody, qty: 1 }] })).toBeDefined();
    expect(refused({ endsAt: "2026-12-21T12:00" })).toBe("INVALID");
    expect(refused({ kmLimit: null })).toBe("INVALID");
    expect(refused({ coverKind: "own_cover", coverDeductible: 1 })).toBe(
      "INVALID"
    );
    const id = contract();
    expect(
      rental.refusal("rental.contract:save", { id, version: 1 })
    ).toBeDefined();
    const draft = (channel: string, more: Values = {}) =>
      rental.refusal(channel, { contract: id, ...more });
    expect(draft("rental.extend", { endsAt: "2026-12-28T12:00" })).toBe(
      "WRONG_STATUS"
    );
    expect(
      draft("rental.swap", {
        vehicle: rental.clio.id,
        reason: "x",
        from: { km: 1, fuel: 1 },
        to: { km: 1, fuel: 1 },
      })
    ).toBe("WRONG_STATUS");
    expect(draft("rental.return.close")).toBe("WRONG_STATUS");
    rental.call("rental.handover.out", { contract: id, km: 40_000, fuel: 8 });
    expect(refused({ id, version: rental.detail(id).version })).toBe(
      "WRONG_STATUS"
    );
    // A vehicle at the workshop does not leave, though the day is free.
    const other = rental.vehicle(rental.economy);
    const next = contract({
      vehicle: other.id,
      drivers: [{ customer: man.id }],
    });
    rental
      .engine()
      .data.db.exec(
        `UPDATE trip_vehicle SET status = 'maintenance' WHERE id = '${other.id}'`
      );
    expect(
      rental.refusal("rental.handover.out", { contract: next, km: 1, fuel: 8 })
    ).toBe("CONFLICT");

    expect(
      rental.refusal("rental.contract.preview", {
        vehicleClass: rental.economy.id,
        startsAt: "2026-12-22T12:00",
        endsAt: "2026-12-26T12:00",
        extras: [{ extra: nobody, qty: 1 }],
      })
    ).toBe("NOT_FOUND");
    expect(
      rental.refusal("rental.eligibility.check", {
        vehicleClass: nobody,
        birthOn: null,
        licenceClass: "",
        licenceIssuedOn: null,
        pickupOn: "2026-12-22",
      })
    ).toBe("NOT_FOUND");
    const why = (values: Values): string =>
      rental.call<{ text: string }>("rental.eligibility.check", {
        vehicleClass: rental.economy.id,
        birthOn: "1990-01-01",
        licenceClass: "B",
        licenceIssuedOn: "2012-01-01",
        pickupOn: "2026-12-22",
        ...values,
      }).text;
    expect(why({ birthOn: null })).toContain("doğum tarihi yazılmamış");
    expect(why({ licenceClass: "" })).toContain("yazılmamış");
    expect(why({ licenceIssuedOn: "2026-10-01" })).toContain("yıldan yeni");
    expect(
      booking({ pickup_at: "2027-02-01T12:00", return_at: "2027-02-03T12:00" })
    ).toBeDefined();
    const range = { startsAt: "2027-02-01T12:00", endsAt: "2027-02-03T12:00" };
    expect(
      rental.call("rental.availability.check", {
        vehicleClass: rental.economy.id,
        ...range,
        except: rental.list(RESERVATION).rows[0]?.id,
      })
    ).toMatchObject({ classFree: 1 });
  });
});

describe("a company's reservation", () => {
  it("may be paid in cash; no law limits what is kept of it", () => {
    const { rental, firm, booking, contract } = ready();
    const first = booking();
    const source = { type: "trip.reservation", id: first.id };
    const pay = (amount: number) =>
      rental.refusal("billing.collect", {
        source,
        amount: tl(amount),
        method: "cash",
      });
    expect(pay(2_000)).toBeUndefined();
    expect(
      rental.today().items.filter(({ group }) => group === "reservations")
    ).toEqual([]);
    expect(
      rental.call("rental.reservation.ending", { reservation: first.id })
    ).toEqual({
      paid: tl(2_000),
      cancel: tl(2_000),
      noShow: tl(2_000),
      heldUntil: null,
    });
    expect(rental.refusal("billing.invoice.draft", { source })).toBe(
      "CONFLICT"
    );
    rental.go("2026-12-23T10:00");
    const said = (group: string) =>
      rental.today().items.filter((item) => item.group === group);
    expect(said("reservations")).toMatchObject([
      { text: "Bugün 12:00 alacak", tone: "info" },
    ]);
    rental.go("2026-12-23T14:00");
    expect(said("reservations")).toMatchObject([
      { text: "Alışı 23.12.2026 12:00 idi", tone: "warning" },
    ]);
    rental.call("rental.reservation.noShow", {
      reservation: first.id,
      reason: "Gelmedi",
      cut: tl(500),
    });
    expect(rental.balance(firm)).toBe(tl(-1_500));
    expect(said("refunds")).toMatchObject([
      { text: "Ödediği tutar en geç 30.12.2026 iade edilir", tone: "warning" },
    ]);
    // What was kept of it is paid as any debt.
    rental.days(8);
    expect(said("refunds")).toMatchObject([{ tone: "danger" }]);
    rental.call("billing.pay", {
      customer: firm.id,
      amount: tl(1_500),
      method: "cash",
    });
    expect(said("refunds")).toEqual([]);
    rental.call("billing.collect", { source, amount: tl(10), method: "cash" });
    expect(rental.balance(firm)).toBe(tl(-10));

    const second = booking({
      pickup_at: "2027-01-05T12:00",
      return_at: "2027-01-08T12:00",
    });
    contract({
      reservation: second.id,
      startsAt: "2027-01-05T12:00",
      endsAt: "2027-01-08T12:00",
    });
    expect(
      rental.refusal("billing.collect", {
        source: { type: "trip.reservation", id: second.id },
        amount: 1,
        method: "cash",
      })
    ).toBe("WRONG_STATUS");
  });

  it("of a class without a price is counted by its own days", () => {
    const { rental, booking } = ready();
    const suv = rental.vehicleClass("SUV");
    rental.vehicle(suv);
    const row = booking({
      vehicle_class: suv.id,
      customer: null,
      contact_name: "Can",
    });
    rental.call("billing.collect", {
      source: { type: "trip.reservation", id: row.id },
      amount: tl(100),
      method: "card",
    });
    expect(
      rental.call("rental.reservation.ending", { reservation: row.id })
    ).toMatchObject({
      paid: tl(100),
      noShow: 0,
      heldUntil: "2026-12-24T00:00",
    });
    // The same renter's card is found the next time.
    const again = booking({
      vehicle_class: suv.id,
      customer: null,
      contact_name: "Can",
      pickup_at: "2027-01-23T12:00",
      return_at: "2027-01-24T12:00",
    });
    rental.call("billing.collect", {
      source: { type: "trip.reservation", id: again.id },
      amount: tl(100),
      method: "card",
    });
    expect(rental.list("party.account", { search: "Can" }).total).toBe(1);
  });
});

describe("a rental's own terms", () => {
  it("limit the km of the whole, price the fuel and print every part", () => {
    const { rental, man, contract } = ready({
      daily_km_limit: null,
      extra_km_price: null,
    });
    rental.setting("rental.fuelPrice", tl(50));
    const second = rental.driver("Can Demir", { id_no: "20000000046" });
    const seat = rental.add("rates.extra", {
      name: "Bebek koltuğu",
      sale_price: price(100),
      per: "day",
    });
    const tag = rental.add("rates.extra", {
      name: "HGS etiketi",
      sale_price: 0,
      per: "rental",
    });
    const id = contract({
      drivers: [{ customer: man.id }, { customer: second.id }],
      kmLimitMode: "total",
      kmLimit: 1_000,
      extraKmPrice: null,
      extras: [
        { extra: seat.id, qty: 1 },
        { extra: tag.id, qty: 1 },
      ],
      total: tl(3_001) + 1,
      manualReason: "Pazarlık",
    });
    const paper = () => rental.text(rental.print("rental-contract", id).html);
    expect(paper()).toContain("Km sınırı: toplam 1.000 km");
    expect(paper()).toContain("HGS etiketi: bedelsiz");
    expect(paper()).toContain("4 gün × 1 × 100 TL = 400 TL");
    expect(paper()).toContain("kira 4 gün = 2.601,01 TL");
    const told = rental.text(rental.print("pre-information", id).html);
    expect(told).toContain("Can Demir");
    expect(told).toContain("HGS etiketi: bedelsiz");
    expect(told).toContain("Bebek koltuğu: 400 TL");
    rental.go("2026-12-22T11:30");
    expect(rental.today().items).toContainEqual(
      expect.objectContaining({
        group: "leaving",
        text: "Bugün 12:00 teslim edilecek",
        tone: "info",
      })
    );
    rental.go("2026-12-22T12:30");
    expect(rental.today().items).toContainEqual(
      expect.objectContaining({
        group: "leaving",
        text: "Teslimi 22.12.2026 12:00 idi",
        tone: "warning",
      })
    );
    const slip = rental.out(id, {
      checklist: [
        { name: "Ruhsat", isThere: true },
        { name: "Yedek anahtar", isThere: false },
      ],
    });
    expect(rental.text(rental.print("handover-slip", slip).html)).toContain(
      "Ruhsat: var · Yedek anahtar: yok"
    );
    rental.sign(slip);
    expect(
      rental.call<{ text: string }>("rental.notice.text", {
        notice: rental.detail(id).notices[0]?.id,
      }).text
    ).toContain("Ek sürücü: Can Demir");
    // Its extras go on with it.
    expect(
      rental.call("rental.extend.preview", {
        contract: id,
        endsAt: "2026-12-27T12:00",
      })
    ).toMatchObject({ days: 5, difference: tl(1_000) });
    rental.go("2026-12-26T12:00");
    rental.back(id, { km: 41_500, fuel: 6 });
    const { differences } = rental.call<{ differences: Values[] }>(
      "rental.return.compare",
      { contract: id }
    );
    expect(differences).toMatchObject([
      { kind: "extra_km", text: "500 km aşım", amount: null },
      { kind: "fuel", amount: expect.any(Number) as number },
    ]);
    const close = (items: Values[]) =>
      rental.answer<{ code: string; fields: { field: string }[] }>(
        "rental.return.close",
        { contract: id, items }
      );
    expect(close([{ kind: "fuel", amount: tl(100), line: nobody }]).code).toBe(
      "INVALID"
    );
    // A fault of the machine is said as it is.
    const { db } = rental.engine().data;
    db.exec(
      "CREATE TRIGGER broken BEFORE UPDATE ON trip_chargeback BEGIN SELECT RAISE(ABORT, 'disk'); END"
    );
    expect(() => close([{ kind: "fuel", amount: tl(100) }])).toThrow("disk");
    db.exec("DROP TRIGGER broken");
    expect(
      rental.answer<{ message: string }>("rental.contract.close", {
        contract: id,
      }).message
    ).toContain("iade farkları, 3.001,01 TL borç");
    // After it came back, a toll is nobody's.
    expect(
      rental.add("charges.chargeback", {
        charge_kind: "toll",
        vehicle: rental.clio.id,
        occurred_at: "2026-12-26T12:30",
        amount: tl(10),
      })
    ).toMatchObject({ state: "unmatched" });
  });

  it("of nothing to pay make no invoice, and a class of no limit takes the setting's", () => {
    const { rental, contract, booking } = ready({ daily_km_limit: null });
    const seat = rental.add("rates.extra", {
      name: "Koltuk",
      sale_price: price(100),
      per: "day",
    });
    const extrasOnly = contract({
      startsAt: "2027-02-01T12:00",
      endsAt: "2027-02-03T12:00",
      extras: [{ extra: seat.id, qty: 1 }],
      kmLimitMode: "unlimited",
      extraKmPrice: 25_000,
      total: tl(200),
      manualReason: "Yalnız koltuk",
    });
    expect(
      rental.text(rental.print("rental-contract", extrasOnly).html)
    ).toContain("2,50 TL");
    const { id: draft } = rental.call<{ id: string }>("billing.invoice.draft", {
      source: rental.contractRef(extrasOnly),
    });
    expect(
      rental.call("billing.invoice.detail", { invoice: draft })
    ).toMatchObject({
      document: { lines: [{ description: "Koltuk" }] },
    });
    const id = contract({ total: 0, manualReason: "Tanıtım" });
    expect(
      rental.refusal("billing.invoice.draft", {
        source: rental.contractRef(id),
      })
    ).toBe("CONFLICT");
    const row = booking({
      pickup_at: "2027-01-05T12:00",
      return_at: "2027-01-08T12:00",
    });
    expect(
      rental.text(rental.print("reservation-confirm", row.id).html)
    ).toContain("km sınırı günlük");
    // Given early it is away from then on, and takes nobody's place on the way.
    expect(
      rental.refusal("rental.handover.out", {
        contract: extrasOnly,
        km: 40_000,
        fuel: 8,
      })
    ).toBe("CONFLICT");
    rental.call("rental.contract.cancel", { contract: id, reason: "x" });
    rental.call("rental.reservation.cancel", {
      reservation: row.id,
      reason: "x",
    });
    rental.out(extrasOnly);
    expect(rental.detail(extrasOnly).lines).toMatchObject([
      { startsAt: "2026-12-22T12:00" },
    ]);
    rental.back(extrasOnly, { km: 40_900 });
    expect(
      rental.call("rental.return.compare", { contract: extrasOnly })
    ).toMatchObject({ driven: 900, differences: [] });
    expect(rental.print("rental-contract", id).html).toContain("İPTAL EDİLDİ");
  });

  it("of a consumer keep at most a day of a contract given up", () => {
    const { rental, man } = ready();
    const id = rental.save({
      customer: man.id,
      drivers: [{ customer: man.id }],
    }).id;
    rental.call("billing.collect", {
      source: rental.contractRef(id),
      amount: tl(3_600),
      method: "card",
    });
    const cancel = (cut: number) =>
      rental.answer<{ message?: string }>("rental.contract.cancel", {
        contract: id,
        reason: "Vazgeçti",
        cut: tl(cut),
      });
    expect(cut(cancel(901))).toContain("900 TL");
    cancel(900);
    expect(rental.balance(man)).toBe(tl(-2_700));
  });
});
const cut = ({ message }: { message?: string }): string | undefined => message;

describe("a long rental's months", () => {
  const long = () => {
    const all = ready();
    const id = all.contract({
      kind: "long_term",
      endsAt: "2027-12-22T12:00",
      total: tl(20_000),
    });
    all.rental.sign(all.rental.out(id));
    return { ...all, id };
  };

  it("stay as they were invoiced when the vehicle comes back early", () => {
    const { rental, id } = long();
    const [draft] = rental.detail(id).invoices;
    const { version } = rental.get("billing.invoice", draft?.id as string);
    rental.call("billing.invoice.issue", { invoice: draft?.id, version });
    rental.go("2027-01-05T12:00");
    rental.back(id);
    expect(rental.detail(id)).toMatchObject({
      months: [{ amount: tl(20_000), open: tl(20_000) }],
      invoices: [{ isFinal: true }],
    });
  });

  it("are paid and invoiced one by one", () => {
    const { rental, id, firm } = long();
    expect(rental.text(rental.print("pre-information", id).html)).toContain(
      "aylık kira 20.000 TL"
    );
    const [month] = rental.detail(id).months;
    const source = { type: "billingschedule.accrual", id: month?.id };
    rental.call("billing.collect", {
      source,
      amount: tl(5_000),
      method: "cash",
    });
    expect(rental.detail(id).months[0]?.open).toBe(tl(15_000));
    expect(rental.refusal("billing.invoice.draft", { source })).toBe(
      "CONFLICT"
    );
    const [draft] = rental.detail(id).invoices;
    rental
      .engine()
      .services.documents.removeDraft(
        draft?.id as string,
        rental.get("billing.invoice", draft?.id as string).version
      );
    const again = rental.call<{ id: string; version: number }>(
      "billing.invoice.draft",
      { source }
    );
    rental.call("billing.invoice.issue", {
      invoice: again.id,
      version: again.version,
    });
    rental.call("billing.collect", {
      customer: firm.id,
      amount: tl(1_000),
      method: "cash",
    });
    expect(rental.detail(id).months[0]?.open).toBe(tl(14_000));
    // Its invoice is cut: the month stays as it was invoiced.
    rental.go("2027-01-05T12:00");
    rental.back(id);
    expect(rental.detail(id).invoices).toMatchObject([{ isFinal: true }]);
  });
});

describe("a vehicle changed after the rental's end", () => {
  it("has the rest of its day", () => {
    const { rental, contract } = ready();
    const id = contract();
    rental.out(id);
    const other = rental.vehicle(rental.economy);
    rental.go("2026-12-27T10:00");
    rental.call("rental.swap", {
      contract: id,
      vehicle: other.id,
      reason: "Lastik",
      from: { km: 40_100, fuel: 8 },
      to: { km: 5, fuel: 8 },
    });
    expect(rental.detail(id).lines).toMatchObject([
      { status: "swapped" },
      { status: "out", endsAt: "2026-12-27T23:59" },
    ]);
    // Without a day written, the vehicle at the workshop is off to the plan's end.
    rental.call("upkeep.send", { vehicle: rental.clio.id, note: "Lastik" });
    expect(
      rental.call("rental.availability.grid", { from: "2026-12-27", days: 14 })
    ).toMatchObject({
      items: expect.arrayContaining([
        expect.objectContaining({ type: "off", endsAt: "2027-01-10T00:00" }),
      ]) as unknown,
    });
  });
});

describe("cash for an account", () => {
  it("is refused for a consumer's rent or fine alone", () => {
    const { rental, man, contract, firm } = ready();
    const id = rental.save({
      customer: man.id,
      drivers: [{ customer: man.id }],
    }).id;
    rental.sign(rental.out(id));
    const cash = (customer: string) =>
      rental.refusal("billing.collect", {
        customer,
        amount: tl(1),
        method: "cash",
      });
    expect(cash(man.id)).toBe("INVALID");
    rental.call("billing.collect", {
      customer: man.id,
      amount: tl(3_600),
      method: "card",
    });
    rental.go("2026-12-23T12:00");
    const fine = rental.add("charges.chargeback", {
      charge_kind: "traffic_fine",
      vehicle: rental.clio.id,
      occurred_at: "2026-12-22T13:00",
      amount: tl(100),
    });
    rental.call("charges.charge", { charges: [fine.id] });
    expect(cash(man.id)).toBe("INVALID");
    rental.call("charges.driverNotice", {
      charge: fine.id,
      office: "Trafik Şube",
    });
    expect(rental.print("driver-notice", fine.id).title).toContain(
      "22.12.2026 13:00"
    );
    const other = rental.vehicle(rental.economy);
    rental.out(contract({ vehicle: other.id, startsAt: "2026-12-23T12:00" }), {
      km: 5,
    });
    rental.stock({ seller: firm.id });
    expect(cash(firm.id)).toBeUndefined();
  });
});

describe("what a program without a part of it says", () => {
  it("names the company by its shop's name and asks for its facts", () => {
    const trip = openTrip();
    const veli = trip.customer("Veli Kaya", DRIVER);
    expect(
      trip.refusal("outputs.render", {
        output: "privacy-notice",
        record: nobody,
      })
    ).toBe("NOT_FOUND");
    trip.call("core.company.save", {
      version:
        trip.call<{ version: number | null }>("core.company.get")?.version ??
        null,
      name: "Kaya Oto",
      tax_number: "1234567890",
    });
    expect(trip.text(trip.print("privacy-notice", veli.id).html)).toContain(
      "Kaya Oto"
    );
  });

  it("gives a gallery's own privacy notice", () => {
    const trip = openTrip({
      program: defineTripProgram({
        id: "galeri",
        name: "Galeri",
        glyph: "program-frame",
        modules: MODULE_LIST.filter(
          (module) => !["rental", "charges", "rates"].includes(module)
        ),
      }),
    });
    const veli = trip.customer("Veli Kaya");
    expect(trip.text(trip.print("privacy-notice", veli.id).html)).not.toContain(
      "konum cihazından"
    );
  });
});

describe("the files", () => {
  it("find a vehicle by its plate, however it is written", () => {
    const trip = openTrip();
    const clio = trip.vehicle(trip.vehicleClass("Ekonomi"), {
      plate: "34 AB 100",
    });
    const { find } = trip.engine().record(VEHICLE.id);
    expect(find?.("plate", "34ab100")).toEqual([clio.id]);
    expect(find?.("plate", "34 YOK 1")).toEqual([]);
    expect(find?.("make", "Renault")).toBeUndefined();
  });

  it("take an expense's money back with it", () => {
    const trip = openTrip();
    const clio = trip.vehicle(trip.vehicleClass("Ekonomi"));
    const usta = trip.customer("Usta Oto");
    trip.call("billing.collect", {
      customer: usta.id,
      amount: tl(500),
      method: "cash",
    });
    const spent = trip.add("vehicles.expense", {
      vehicle: clio.id,
      expense_kind: "fuel",
      spent_on: "2026-12-22",
      amount: tl(100),
      paid_from: "cash",
      supplier: usta.id,
    });
    const paid = () =>
      trip.list("billing.payment", { filters: { kind: ["expense"] } }).rows;
    expect(paid()).toMatchObject([{ amount: tl(-100) }]);
    trip.call("vehicles.expense.reverse", { expense: spent.id });
    expect(paid()).toEqual([]);
    expect(
      trip.refusal(
        "billing.payment:get",
        "01a29c60-c4ab-72df-a30b-c0333d2ffc6a"
      )
    ).toBe("NOT_FOUND");
    // An invoice of nothing the engine knows prints without an account's line.
    const { documents } = trip.engine().services;
    const document = documents.createDraft({
      type: "sales_invoice",
      date: "2026-12-22",
      accountId: usta.id,
      pricesIncludeVat: true,
      lines: [
        {
          description: "Hizmet",
          quantity: 10_000,
          unitCode: "C62",
          unitPrice: 100_000,
          vatRate: 2_000,
        },
      ],
    } as never);
    expect(trip.text(trip.print("invoice", document.id).html)).toContain(
      "Hizmet"
    );
    expect(trip.get("billing.invoice", document.id)["reference"]).toBeNull();
  });
});
