import { describe, expect, it, vi } from "vitest";

import { openRental } from "../support/rental";
import { attach, tl } from "../support/trip";
import type { Row, Values } from "../support/trip";

/** A consumer's contract at 1.000 a day, ready to be given. */
const consumer = (more: Values = {}, classMore: Values = {}) => {
  const rental = openRental({ classMore });
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const veli = rental.driver("Veli Kaya");
  const ready = {
    customer: veli.id,
    drivers: [{ customer: veli.id }],
    ...more,
  };
  return { rental, veli, ready, save: () => rental.save(ready).id };
};
const refused = (
  rental: ReturnType<typeof openRental>,
  channel: string,
  input: unknown
): { code: string; message: string; fields: { field: string }[] } =>
  rental.answer<{ code: string; message: string; fields: { field: string }[] }>(
    channel,
    input
  );
const contractInput = (
  rental: ReturnType<typeof openRental>,
  values: Values
): Values => ({
  isConsumer: true,
  coverKind: "kasko",
  vehicle: rental.clio.id,
  startsAt: "2026-12-22T12:00",
  endsAt: "2026-12-26T12:00",
  kmLimitMode: "daily",
  kmLimit: 300,
  ...values,
});

describe("Kiralama Yönetmeliği, a consumer's short rental", () => {
  it("md. 10/3-a: no paper and no handover while the company's facts are missing", () => {
    const { rental, save } = consumer();
    const id = save();
    rental.setting("company.mersisNo", "");
    expect(rental.detail(id).companyMissing).toEqual(["MERSİS no"]);
    expect(
      refused(rental, "rental.handover.out", {
        contract: id,
        km: 40_000,
        fuel: 8,
      })
    ).toMatchObject({
      code: "BLOCKED",
      message: expect.stringContaining("MERSİS") as string,
    });
    expect(
      rental.refusal("outputs.render", {
        output: "rental-contract",
        record: id,
      })
    ).toBe("INVALID");
    // A tradesman is named with their own number; the certificate is asked for from 1 July 2027.
    const { version } = rental.call<{ version: number }>("core.company.get");
    rental.call("core.company.save", {
      version,
      tax_number: "10000000146",
      first_name: "Kemal",
      last_name: "Kaya",
    });
    expect(rental.detail(id).companyMissing).toEqual([]);
    expect(rental.text(rental.print("rental-contract", id).html)).toContain(
      "Kemal Kaya, kimlik no 10000000146"
    );
    rental.go("2027-07-02T12:00");
    expect(rental.detail(id).companyMissing).toEqual(["yetki belgesi no"]);
    rental.call("core.company.save", {
      version: rental.call<{ version: number }>("core.company.get").version,
      tax_number: null,
      address: null,
    });
    expect(rental.detail(id).companyMissing).toContain("vergi no");
  });

  it("md. 10/3-b: a driver is written with everything the contract must say", () => {
    const { rental } = consumer();
    const bare = rental.customer("Eksik Kişi");
    const answer = refused(
      rental,
      "rental.contract.save",
      contractInput(rental, {
        customer: bare.id,
        drivers: [{ customer: bare.id }],
      })
    );
    expect(answer.code).toBe("INVALID");
    expect(answer.fields[0]?.field).toBe("drivers.0.id_no");
    // What is written in the contract's form fills the card.
    rental.save({
      customer: bare.id,
      drivers: [
        {
          customer: bare.id,
          facts: {
            id_no: "10000000146",
            address: "Ev",
            birth_date: "1990-01-01",
            licence_no: "1",
            licence_class: "B",
            licence_issued_on: "2010-01-01",
          },
        },
      ],
    });
    expect(rental.get("party.account", bare.id)).toMatchObject({
      id_no: "10000000146",
      licence_class: "B",
    });
    const firm = rental.customer("Firma", { kind: "company" });
    expect(
      refused(
        rental,
        "rental.contract.save",
        contractInput(rental, {
          customer: firm.id,
          startsAt: "2027-01-05T12:00",
          endsAt: "2027-01-06T12:00",
          drivers: [{ customer: firm.id }],
        })
      ).message
    ).toContain("gerçek kişidir");
  });

  it("md. 16/10: no deductible is asked of a consumer, nor for their own damage", () => {
    const { rental, ready } = consumer();
    expect(
      refused(
        rental,
        "rental.contract.save",
        contractInput(rental, { ...ready, coverDeductible: tl(5_000) })
      )
    ).toMatchObject({
      code: "INVALID",
      fields: [{ field: "coverDeductible" }],
    });
    const { id } = rental.save(ready);
    rental.sign(rental.out(id));
    rental.go("2026-12-26T12:00");
    rental.back(id);
    attach(rental.trip, "trip.rental_contract", id, "expert_report");
    expect(
      refused(rental, "rental.return.close", {
        contract: id,
        items: [{ kind: "damage", amount: tl(100) }],
      })
    ).toMatchObject({
      code: "INVALID",
      fields: [{ field: "items.0.amount" }],
    });
  });

  it("md. 13/1: the rent is not taken in cash, from the page or from the account", () => {
    const { rental, veli, save } = consumer();
    const source = rental.contractRef(save());
    const cash = { amount: tl(100), method: "cash" };
    expect(rental.refusal("billing.collect", { source, ...cash })).toBe(
      "INVALID"
    );
    rental.sign(rental.out(source.id));
    expect(
      rental.refusal("billing.collect", { customer: veli.id, ...cash })
    ).toBe("INVALID");
    rental.call("billing.collect", {
      customer: veli.id,
      amount: tl(100),
      method: "card",
    });
    expect(rental.balance(veli)).toBe(tl(3_900));
  });

  it("md. 13/2: 150 km a day for up to 6 days, 100 for more", () => {
    const { rental, ready } = consumer();
    const km = (kmLimit: number, endsAt: string, kmLimitMode = "daily") =>
      rental.refusal(
        "rental.contract.save",
        contractInput(rental, { ...ready, kmLimit, endsAt, kmLimitMode })
      );
    expect(km(149, "2026-12-28T12:00")).toBe("INVALID");
    expect(km(599, "2026-12-26T12:00", "total")).toBe("INVALID");
    expect(km(99, "2026-12-29T12:00")).toBe("INVALID");
    expect(km(100, "2026-12-29T12:00")).toBeUndefined();
  });

  it("md. 13/6: the toll tag has no price", () => {
    const { rental, ready } = consumer();
    const tag = (sale_price: number): Row =>
      rental.add("rates.extra", {
        name: `HGS etiketi ${String(sale_price)}`,
        sale_price,
        per: "rental",
      });
    const withTag = (extra: Row): string | undefined =>
      rental.refusal(
        "rental.contract.save",
        contractInput(rental, {
          ...ready,
          extras: [{ extra: extra.id, qty: 1 }],
        })
      );
    expect(withTag(tag(100_000))).toBe("INVALID");
    expect(withTag(tag(0))).toBeUndefined();
  });

  it("md. 13/7: a cost has its paper, and no fee is added", () => {
    const { rental, save } = consumer();
    const id = save();
    rental.sign(rental.out(id));
    rental.go("2026-12-26T12:00");
    rental.back(id, { isClean: false });
    const close = (documentNo: string) => ({
      contract: id,
      items: [{ kind: "cleaning", amount: tl(300), documentNo }],
    });
    expect(refused(rental, "rental.return.close", close(""))).toMatchObject({
      code: "INVALID",
      fields: [{ field: "items.0.documentNo" }],
    });
    rental.call("rental.return.close", close("F-12"));
    expect(rental.detail(id).charges).toMatchObject([
      { kind: "cleaning", amount: tl(300), open: tl(300) },
    ]);
  });

  it("md. 13/8: an hour of grace at the least", () => {
    const { rental } = consumer();
    const { version } = Object.values(
      rental.call<Record<string, { version?: number }>>("core.settings.get", {
        keys: ["rental.graceMinutes"],
      })
    )[0] as { version?: number };
    expect(
      rental.refusal("core.settings.save", {
        key: "rental.graceMinutes",
        value: 59,
        ...(version ? { version } : {}),
      })
    ).toBe("INVALID");
  });

  it("md. 14: a deposit is a card's hold, of 3 or 7 days' rent, back in 7 days", () => {
    const { rental, save, ready } = consumer({}, { deposit_amount: tl(9_000) });
    const id = save();
    const take = (kind: string, amount: number, contract = id) => ({
      source: rental.contractRef(contract),
      kind,
      amount,
      holdRef: "P1",
    });
    expect(
      rental.refusal("billing.deposit.take", take("cash", tl(1_000)))
    ).toBe("INVALID");
    expect(
      rental.refusal("billing.deposit.take", take("card_hold", tl(3_001)))
    ).toBe("INVALID");
    const agreed = "Depozitodan 5. koşulda yazılı tutarların karşılanmasını";
    /** Both papers the renter takes name the deposit in the same words. */
    const both = (text: string, of = id): void => {
      for (const output of ["rental-contract", "pre-information"])
        expect(rental.text(rental.print(output, of).html)).toContain(
          `Depozito: ${text}`
        );
    };
    // The class asks for 9.000 TL; the regulation lets three days' rent be asked.
    expect(rental.detail(id).money.depositAsked).toBe(tl(3_000));
    both("3.000,00 TL, teslimde alınacak");
    const paper = () => rental.text(rental.print("rental-contract", id).html);
    expect(paper()).toContain(agreed);
    rental.call("billing.deposit.take", take("card_hold", tl(2_000)));
    both("2.000,00 TL (kart provizyonu)");
    expect(paper()).toContain(agreed);
    const free = consumer();
    const without = free.save();
    for (const output of ["rental-contract", "pre-information"]) {
      const text = free.rental.text(free.rental.print(output, without).html);
      expect(text).toContain("Depozito: yok");
      expect(text).not.toContain(agreed);
    }
    // What is held already counts.
    expect(
      rental.refusal("billing.deposit.take", take("card_hold", tl(1_001)))
    ).toBe("INVALID");
    rental.sign(rental.out(id));
    rental.go("2026-12-26T12:00");
    rental.back(id);
    rental.days(4);
    expect(
      rental
        .today()
        .items.map(({ text }) => text)
        .join()
    ).toContain("02.01.2027");
    rental.days(4);
    expect(rental.today().items).toContainEqual(
      expect.objectContaining({
        group: "deposits",
        text: "Teminatın iade süresi geçti (02.01.2027)",
        state: "late",
      })
    );
    const longer = rental.save({
      ...ready,
      startsAt: "2027-01-10T12:00",
      endsAt: "2027-01-17T12:00",
    }).id;
    expect(rental.detail(longer).money.depositMost).toBe(tl(7_000));
  });

  it("md. 15/3: a vehicle whose maintenance is late does not leave", () => {
    const { rental, save } = consumer();
    rental.call("upkeep.plan.set", {
      vehicle: rental.clio.id,
      name: "Periyodik bakım",
      everyMonths: 1,
      everyKm: null,
      startOn: "2026-10-01",
      startKm: null,
    });
    const id = save();
    expect(
      refused(rental, "rental.handover.out", {
        contract: id,
        km: 40_000,
        fuel: 8,
      })
    ).toMatchObject({
      code: "BLOCKED",
      message: expect.stringContaining("15/3") as string,
    });
  });

  it("md. 16/5, 16/6, 16/9: damage with both slips, an expert and, for the value, an agreement", () => {
    const { rental, save } = consumer();
    const id = save();
    const out = rental.out(id);
    rental.go("2026-12-26T12:00");
    rental.back(id);
    const close = (kind: string) => ({
      contract: id,
      items: [{ kind, amount: tl(1_000), outsideCover: "intent" }],
    });
    const why = (kind: string): string =>
      refused(rental, "rental.return.close", close(kind)).message;
    expect(why("damage")).toContain("16/6");
    rental.sign(out);
    expect(why("damage")).toContain("16/5");
    attach(rental.trip, "trip.rental_contract", id, "expert_report");
    expect(why("value_loss")).toContain("16/9");
    attach(rental.trip, "trip.rental_contract", id, "value_loss_agreement");
    rental.call("rental.return.close", close("value_loss"));
    expect(rental.detail(id).charges).toMatchObject([{ kind: "value_loss" }]);
  });

  it("md. 17/1: no licence for a car, or none on the day, keeps a driver out", () => {
    const { rental, ready, save, veli } = consumer();
    for (const more of [
      { licence_class: "A" },
      { licence_valid_until: "2026-12-01" },
    ]) {
      const other = rental.driver("Başka Kişi", more);
      expect(
        refused(
          rental,
          "rental.contract.save",
          contractInput(rental, {
            ...ready,
            drivers: [{ customer: other.id, overrideReason: "Tanıyoruz" }],
          })
        ).code
      ).toBe("BLOCKED");
    }
    rental.change("party.account", veli, { licence_valid_until: "2026-12-23" });
    const id = save();
    rental.go("2026-12-24T12:00");
    expect(
      rental.refusal("rental.handover.out", {
        contract: id,
        km: 40_000,
        fuel: 8,
      })
    ).toBe("BLOCKED");
  });

  it("md. 11/7: a cancellation costs nothing until a day before, then one day", () => {
    const { rental, veli } = consumer();
    const book = (pickup_at: string, return_at: string, paid: number): Row => {
      const row = rental.add("rental.reservation", {
        contact_name: "Veli Kaya",
        phone: veli["phone"],
        vehicle_class: rental.economy.id,
        pickup_at,
        return_at,
        channel: "web",
      });
      rental.call("billing.collect", {
        source: { type: "trip.reservation", id: row.id },
        amount: tl(paid),
        method: "card",
      });
      return row;
    };
    const cancel = (row: Row, cut: number) =>
      rental.refusal("rental.reservation.cancel", {
        reservation: row.id,
        reason: "Vazgeçti",
        cut: tl(cut),
      });
    const early = book("2026-12-24T12:00", "2026-12-27T12:00", 3_000);
    // Taking the money linked the card of the same name and phone.
    expect(rental.get("rental.reservation", early.id)["customer"]).toBe(
      veli.id
    );
    expect(cancel(early, 1)).toBe("INVALID");
    expect(cancel(early, 0)).toBeUndefined();
    expect(rental.balance(veli)).toBe(tl(-3_000));
    expect(rental.today().items).toContainEqual(
      expect.objectContaining({
        group: "refunds",
        text: "Ödediği tutar en geç 29.12.2026 iade edilir",
      })
    );
    rental.call("billing.pay", {
      customer: veli.id,
      amount: tl(3_000),
      method: "wire_transfer",
    });
    const late = book("2026-12-23T09:00", "2026-12-26T09:00", 3_000);
    expect(cancel(late, 1_001)).toBe("INVALID");
    expect(cancel(late, 1_000)).toBeUndefined();
    expect(rental.balance(veli)).toBe(tl(-2_000));
    expect(cancel(late, 0)).toBe("WRONG_STATUS");
  });

  it("md. 11/8, 11/9: nobody came: 12 hours or a day, then one day's rent or three", () => {
    const { rental, veli } = consumer();
    const book = (return_at: string): Row => {
      const row = rental.add("rental.reservation", {
        contact_name: "Veli Kaya",
        phone: veli["phone"],
        customer: veli.id,
        vehicle_class: rental.economy.id,
        pickup_at: "2026-12-22T13:00",
        return_at,
        channel: "web",
      });
      rental.call("billing.collect", {
        source: { type: "trip.reservation", id: row.id },
        amount: tl(5_000),
        method: "card",
      });
      return row;
    };
    const noShow = (row: Row, cut: number) =>
      rental.refusal("rental.reservation.noShow", {
        reservation: row.id,
        reason: "Gelmedi",
        cut: tl(cut),
      });
    const short = book("2026-12-28T13:00");
    rental.go("2026-12-22T18:00");
    expect(rental.today().items).toContainEqual(
      expect.objectContaining({ text: "Alışı 22.12.2026 13:00 idi" })
    );
    rental.go("2026-12-23T00:59");
    expect(noShow(short, 0)).toBe("BLOCKED");
    rental.go("2026-12-23T01:00");
    expect(rental.today().items).toContainEqual(
      expect.objectContaining({ text: "Gelmedi, bekleme süresi doldu" })
    );
    expect(
      rental.call("rental.reservation.ending", { reservation: short.id })
    ).toMatchObject({ paid: tl(5_000), noShow: tl(1_000) });
    expect(noShow(short, 1_001)).toBe("INVALID");
    expect(noShow(short, 1_000)).toBeUndefined();
    rental.go("2026-12-22T12:30");
    const long = book("2026-12-29T13:00");
    rental.go("2026-12-23T12:59");
    expect(noShow(long, 0)).toBe("BLOCKED");
    rental.go("2026-12-23T13:00");
    expect(noShow(long, 3_001)).toBe("INVALID");
    expect(noShow(long, 3_000)).toBeUndefined();
  });

  it("md. 2, 4: an extension over 29 days is a new contract", () => {
    const { rental, save } = consumer({ endsAt: "2027-01-15T12:00" });
    const id = save();
    rental.sign(rental.out(id));
    const extend = (endsAt: string) =>
      rental.refusal("rental.extend.preview", { contract: id, endsAt });
    expect(extend("2027-01-20T12:00")).toBeUndefined();
    expect(extend("2027-01-21T12:00")).toBe("BLOCKED");
  });
});

it("answers at once while a year is half typed: nothing is priced over the pricing's own limit", () => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_200, 1_000, 900, 800, 700]]]);
  const spy = vi.spyOn(rental.engine().services.pricing, "resolve");
  const ask = (startsAt: string) =>
    rental.call("rental.availability.ask", {
      startsAt,
      endsAt: "2026-12-26T12:00",
    });
  expect(ask("0002-12-22T12:00")).toMatchObject([{ total: null }]);
  expect(spy).not.toHaveBeenCalled();
  expect(ask("2026-12-22T12:00")).toMatchObject([{ days: 4 }]);
});

describe("the same of a commercial renter", () => {
  it("asks the deductible for a damage within the cover, and no more", () => {
    const { rental, ready } = consumer();
    const { id } = rental.save({
      ...ready,
      isConsumer: false,
      kmLimit: 50,
      coverDeductible: tl(5_000),
    });
    rental.out(id);
    rental.go("2026-12-26T12:00");
    rental.back(id);
    const close = (amount: number) => ({
      contract: id,
      items: [
        { kind: "damage", amount: tl(3_000) },
        { kind: "damage", amount: tl(amount) },
      ],
    });
    expect(refused(rental, "rental.return.close", close(2_001))).toMatchObject({
      code: "INVALID",
      fields: [{ field: "items.1.amount" }],
    });
    rental.call("rental.return.close", close(2_000));
    const paper = rental.text(rental.print("rental-contract", id).html);
    expect(paper).toContain("muafiyet: 5.000");
    expect(paper).toContain("bunu aşan tutar yalnız aşağıdaki hallerde");
    expect(paper).toContain("Uyuşmazlıkta genel hükümler uygulanır.");
    expect(paper).not.toContain("hakem heyetine");
  });
});

describe("the class of the vehicle given", () => {
  it("is the one the contract was written for", () => {
    const { rental, ready } = consumer();
    const dear = rental.vehicleClass("Lüks");
    const input = contractInput(rental, ready);
    expect(
      refused(rental, "rental.contract.save", {
        ...input,
        vehicleClass: dear.id,
      })
    ).toMatchObject({
      code: "CONFLICT",
      message: "Seçilen araç bu sınıfta değil; aracı yeniden seçin.",
      fields: [{ field: "vehicle" }],
    });
    expect(rental.list("rental.contract").total).toBe(0);
    rental.call("rental.contract.save", {
      ...input,
      vehicleClass: rental.economy.id,
    });
    expect(rental.list("rental.contract").total).toBe(1);
  });
});
