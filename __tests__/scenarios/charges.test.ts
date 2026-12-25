import { describe, expect, it } from "vitest";

import { DRIVER, openRental } from "../support/rental";
import { attach, tl } from "../support/trip";
import type { Row, Values } from "../support/trip";

const CHARGE = "charges.chargeback";
const HGS = [
  "Plaka",
  "Geçiş Tarihi",
  "Giriş İstasyonu",
  "Çıkış İstasyonu",
  "Geçiş Ücreti",
];

/** A consumer's rental of 22–26 December, given and waiting. */
const given = () => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const veli = rental.driver("Veli Kaya");
  const { id, code } = rental.save({
    customer: veli.id,
    drivers: [{ customer: veli.id }],
  });
  rental.sign(rental.out(id));
  const plate = rental.get("vehicles.vehicle", rental.clio.id)[
    "plate"
  ] as string;
  return { rental, veli, id, code, plate };
};
type Preview = {
  mapping: Record<string, number | null>;
  missing: string[];
  counts: Record<string, number>;
  rows: {
    row: number;
    state: string;
    text: string;
    renter: string;
    at: string;
  }[];
};

describe("a month's tolls and fines (S04)", () => {
  it("are matched, charged with their invoice's draft, and never written twice", () => {
    const { rental, veli, plate } = given();
    const file = {
      file: "toll",
      headers: HGS,
      rows: Array.from({ length: 50 }, (_, index) => [
        plate.toLowerCase().replaceAll(" ", ""),
        // The last three were passed before the vehicle was given.
        `${index < 47 ? "23.12.2026" : "21.12.2026"} ${String(8 + (index % 12)).padStart(2, "0")}:${String(index).padStart(2, "0")}:15`,
        "Kurtköy",
        "Gebze",
        "12,50",
      ]),
    };
    const seen = rental.call<Preview>("charges.import.preview", file);
    expect(seen.counts).toEqual({
      matched: 47,
      office: 3,
      duplicate: 0,
      failed: 0,
    });
    expect(seen.rows[0]?.renter || seen.rows.at(-1)?.renter).toBe("Veli Kaya");
    const start = performance.now();
    expect(rental.call("charges.import", file)).toEqual({
      created: 50,
      matched: 47,
      skipped: 0,
    });
    expect(performance.now() - start).toBeLessThan(5_000);
    expect(rental.call("charges.import", file)).toEqual({
      created: 0,
      matched: 0,
      skipped: 50,
    });
    expect(rental.today().figures).toMatchObject({ unmatchedCharges: 3 });
    expect(
      rental.today().items.filter(({ group }) => group === "charges")
    ).toMatchObject([
      { title: "3 ceza ya da geçiş kiralamaya bağlanmadı" },
      { title: "47 ceza ya da geçiş kiracıya yansıtılacak" },
    ]);
    const matched = rental.list(CHARGE, {
      filters: { state: ["matched"] },
      limit: 100,
    }).rows;
    const owed = rental.balance(veli);
    expect(
      rental.call("charges.charge", {
        charges: matched.map(({ id }) => id),
        fee: tl(50),
      })
    ).toEqual({
      charged: 47,
      total: 47 * 1_250,
      withoutFee: 47,
      invoices: 1,
    });
    expect(rental.balance(veli)).toBe(owed + 47 * 1_250);
    expect(
      rental.refusal("charges.charge", { charges: [matched[0]?.id] })
    ).toBe("WRONG_STATUS");
    const [office] = rental.list(CHARGE, {
      filters: {
        state: ["unmatched"],
        vehicle: [rental.clio.id],
        kind: ["toll"],
      },
      sort: { field: "due_on", direction: "asc" },
      search: "gebze",
    }).rows as [Row];
    expect(rental.refusal("charges.charge", { charges: [office.id] })).toBe(
      "WRONG_STATUS"
    );
    expect(rental.call("charges.match", { charges: [office.id] })).toEqual({
      matched: 0,
      left: 1,
    });

    // Two fines of a list; one's driver is written to the police.
    const fines = {
      file: "fine",
      headers: [
        "Plaka",
        "Ceza Tarihi",
        "Saat",
        "Tutanak No",
        "Ceza Tutarı",
        "Tebliğ Tarihi",
        "Son Ödeme Tarihi",
        "Ceza Maddesi",
      ],
      rows: [
        [
          plate,
          "2026-12-23",
          "14:30",
          "MA 123",
          1_506,
          "24.12.2026",
          "23.01.2027",
          "51/2-a",
        ],
        [plate, "24.12.2026", "9.05", "MA 124", "1.506,00", "", "", ""],
      ],
    };
    expect(rental.call("charges.import", fines)).toMatchObject({ matched: 2 });
    const [fine] = rental.list(CHARGE, {
      filters: { kind: ["traffic_fine"] },
      search: "MA 123",
    }).rows as [Row];
    expect(fine).toMatchObject({
      occurred_at: "2026-12-23T14:30",
      amount: 150_600,
      due_on: "2027-01-23",
      notified_on: "2026-12-24",
      party_name: "Veli Kaya",
    });
    expect(
      rental.refusal("outputs.render", {
        output: "driver-notice",
        record: fine.id,
      })
    ).toBe("WRONG_STATUS");
    rental.call("charges.driverNotice", {
      charge: fine.id,
      office: "Kadıköy İlçe Emniyet Müdürlüğü",
    });
    const paper = rental.text(rental.print("driver-notice", fine.id).html);
    for (const text of [
      "Kadıköy İlçe Emniyet Müdürlüğü",
      "MA 123",
      plate,
      "Veli Kaya",
      DRIVER.id_no,
      DRIVER.address,
      DRIVER.licence_no,
    ])
      expect(paper).toContain(text);
    rental.call("charges.charge", { charges: [fine.id] });
    // The fine is no sale: it stands on the account and on no invoice.
    const invoices = rental.list("billing.invoice").rows;
    expect(invoices).toHaveLength(1);
  });

  it("stands on the draft an extension writes anew, for the charge's draft goes", () => {
    const { rental, plate, id } = given();
    rental.call("charges.import", {
      file: "toll",
      headers: HGS,
      rows: [[plate, "23.12.2026 10:10", "Kurtköy", "Gebze", "12,50"]],
    });
    const [toll] = rental.list(CHARGE).rows as [Row];
    rental.call("charges.charge", { charges: [toll.id] });
    // Twice: each draft let go of leaves its lines behind.
    for (const endsAt of ["2026-12-28T12:00", "2026-12-29T12:00"]) {
      rental.call("rental.extend", { contract: id, endsAt });
      const drafts = rental.detail(id).invoices as { id: string }[];
      expect(drafts).toHaveLength(1);
      const { document } = rental.call<{
        document: { lines: { origin: { id: string } | null }[] };
      }>("billing.invoice.detail", { invoice: drafts[0]?.id });
      expect(
        document.lines.filter(({ origin }) => origin?.id === toll.id)
      ).toHaveLength(1);
    }
  });

  it("is invoiced again once the invoice it stood on is returned whole", () => {
    const { rental, plate, id } = given();
    rental.call("charges.import", {
      file: "toll",
      headers: HGS,
      rows: [[plate, "23.12.2026 10:10", "Kurtköy", "Gebze", "12,50"]],
    });
    const [toll] = rental.list(CHARGE).rows as [Row];
    rental.call("charges.charge", { charges: [toll.id] });
    const issue = (invoice: string): void => {
      rental.call("billing.invoice.issue", {
        invoice,
        version: rental.get("billing.invoice", invoice).version,
      });
    };
    const drafted = rental.detail(id).invoices[0] as { id: string };
    const linesOf = (invoice: string) =>
      rental
        .call<{
          document: { lines: { description: string }[] };
        }>("billing.invoice.detail", { invoice })
        .document.lines.map(({ description }) => description);
    expect(linesOf(drafted.id).join()).toMatch(/HGS|geçiş/iu);
    issue(drafted.id);
    const source = rental.contractRef(id);
    expect(rental.refusal("billing.invoice.draft", { source })).toBe(
      "CONFLICT"
    );
    const returned = rental.call<{ id: string }>("billing.invoice.return", {
      invoice: drafted.id,
    });
    issue(returned.id);
    const again = rental.call<{ id: string }>("billing.invoice.draft", {
      source,
    });
    expect(linesOf(again.id)).toEqual(linesOf(drafted.id));
  });

  it("reads a file as it is written, and remembers its columns", () => {
    const { rental, plate } = given();
    const headers = ["A", "B", "C", "D"];
    const rows = [
      [plate, "23.12.2026 25:10", "10,00", ""],
      [plate, "31.02.2026 10:10", "10,00", ""],
      [plate, "dün", "10,00"],
      [plate, "23.12.2026 10:10", "yok", ""],
      ["34 YOK 34", "23.12.2026 10:10", "10,00", ""],
      ["", "23.12.2026 10:10", "10,00", ""],
      [null, "", null, " "],
      [plate, "23.12.2026 10:10", 10, "bilinmiyor"],
      [plate, "23.12.2026 10:10", 10, "01.01.2027"],
      [plate, "23.12.2026 10:10", 10, "01.01.2027"],
    ];
    const asked = { file: "fine", headers, rows };
    expect(rental.call<Preview>("charges.import.preview", asked)).toMatchObject(
      {
        missing: ["Plaka", "Ceza tarihi", "Tutanak no", "Tutar"],
        rows: [],
      }
    );
    expect(rental.answer("charges.import", asked)).toMatchObject({
      code: "INVALID",
      message: expect.stringContaining("Plaka, Ceza tarihi") as string,
    });
    const mapping = { plate: 0, at: 1, documentNo: 3, amount: 2, dueOn: 3 };
    const { rows: read, counts } = rental.call<Preview>(
      "charges.import.preview",
      { ...asked, mapping }
    );
    expect(counts).toEqual({ matched: 1, office: 0, duplicate: 1, failed: 7 });
    expect(read.map(({ text }) => text).filter(Boolean)).toEqual([
      "Tarih ya da saat okunamadı",
      "Tarih ya da saat okunamadı",
      "Tarih ya da saat okunamadı",
      "Tutar okunamadı",
      "Bu plakalı araç programda yok",
      "Plaka yazılmamış",
      "Tebliğ günü ya da son gün okunamadı",
      "Önce yazılmış",
    ]);
    rental.call("charges.import", { ...asked, mapping });
    expect(rental.call<Preview>("charges.import.preview", asked)).toMatchObject(
      {
        // A column is one field's: the day is chosen again.
        mapping: { ...mapping, dueOn: null },
        missing: [],
        counts: { duplicate: 2 },
      }
    );
    // The whole file goes back in one step.
    const { undo } = rental.engine();
    // Other columns for the next one, and back.
    rental.call("charges.import", {
      ...asked,
      mapping: { ...mapping, dueOn: null },
    });
    undo.undo();
    undo.undo();
    expect(rental.list(CHARGE).total).toBe(0);
  });

  it("finds a column the last file did not have; one left out stays out", () => {
    const { rental, plate } = given();
    const day = { file: "toll", headers: [...HGS, "Saat"] };
    const shown = (request: Values) =>
      rental.call<Preview>("charges.import.preview", request);
    rental.call("charges.import", {
      file: "toll",
      headers: HGS,
      rows: [[plate, "2026-12-23T10:10:00", "Kurtköy", "Gebze", 12.5]],
      mapping: { plate: 0, at: 1, time: null, from: null, place: 3, amount: 4 },
    });
    const next = {
      ...day,
      rows: [
        [plate, "2026-12-23", "Kurtköy", "Gebze", 12.5, "23:59:59"],
        [plate, "2026-12-23", "Kurtköy", "Gebze", 12.5, "00:00:00"],
      ],
    };
    const { mapping, counts, rows } = shown(next);
    expect(mapping).toMatchObject({ time: 5, from: null });
    expect(counts).toMatchObject({ matched: 2, failed: 0 });
    expect(rows.map(({ at }) => at).sort()).toEqual([
      "2026-12-23T00:00",
      "2026-12-23T23:59",
    ]);
  });

  it("is found by its renter, its plate and its rental, in one search or alone", () => {
    const { rental, plate, code } = given();
    rental.call("charges.import", {
      file: "toll",
      headers: HGS,
      rows: [
        [plate, "2026-12-23T10:10:00", "Kurtköy", "Gebze", 12.5],
        // Before the rental: nobody's.
        [plate, "2026-12-20T10:10:00", "Kurtköy", "Gebze", 12.5],
      ],
    });
    const found = (channel: string, search: string): number =>
      rental.list(channel, { search }).total;
    const [city = "", ...rest] = plate.split(" ");
    for (const [search, tolls, rentals] of [
      ["veli", 1, 1],
      [plate, 2, 1],
      [code, 1, 1],
      [`${code} KAYA ${rest.join(" ")}`, 1, 1],
      [`gebze veli ${city}`, 1, 0],
      ["gebze", 2, 0],
      ["veli yok", 0, 0],
      // Both words the renter's own, and one of them the gate's.
      ["kaya veli", 1, 1],
      ["veli/gebze", 1, 0],
      [" - ", 2, 1],
    ] as const) {
      expect([search, found(CHARGE, search)]).toEqual([search, tolls]);
      expect([search, found("rental.contract", search)]).toEqual([
        search,
        rentals,
      ]);
    }
  });
});

describe("a charge written by hand", () => {
  const ready = () => {
    const all = given();
    const charge = (values: Values = {}): Row =>
      all.rental.add(CHARGE, {
        charge_kind: "traffic_fine",
        vehicle: all.rental.clio.id,
        occurred_at: "2026-12-22T12:30",
        amount: tl(1_000),
        document_no: "MA 1",
        ...values,
      });
    all.rental.go("2026-12-23T12:00");
    return { ...all, charge };
  };

  it("is found again once its rental is written, and says its last day", () => {
    const { rental, id, charge } = ready();
    const early = charge({
      occurred_at: "2026-12-22T11:00",
      due_on: "2026-12-24",
    });
    expect(early).toMatchObject({ state: "unmatched", contract: null });
    expect(
      rental.refusal("charges.driverNotice", { charge: early.id, office: "x" })
    ).toBe("WRONG_STATUS");
    expect(rental.today().items).toContainEqual(
      expect.objectContaining({
        group: "charges",
        text: "Son günü 24.12.2026",
        tone: "warning",
      })
    );
    // The handover was in truth an hour earlier.
    const { data } = rental.engine();
    data.db.exec("UPDATE trip_handover SET at = '2026-12-22T10:30'");
    expect(rental.call("charges.match", {})).toEqual({ matched: 1, left: 0 });
    expect(rental.get(CHARGE, early.id)["contract"]).toBe(id);
    rental.days(3);
    expect(rental.get(CHARGE, early.id)["state"]).toBe("late");
    expect(rental.today().items).toContainEqual(
      expect.objectContaining({
        text: "Son günü 24.12.2026 geçti",
        tone: "danger",
      })
    );
    expect(
      rental.change(CHARGE, early, { due_on: null, amount: tl(900) })
    ).toMatchObject({
      state: "matched",
      amount: tl(900),
    });
    expect(rental.remove(CHARGE, early)).toBeUndefined();
  });

  it("is charged, objected to, given up; its debt goes with it", () => {
    const { rental, veli, id, charge } = ready();
    const owed = rental.balance(veli);
    const fine = charge();
    const dispute = (isOpen: boolean, note = "") =>
      rental.refusal("charges.dispute", { charge: fine.id, isOpen, note });
    expect(dispute(true)).toBe("WRONG_STATUS");
    rental.call("charges.charge", { charges: [fine.id] });
    expect(rental.get(CHARGE, fine.id)["state"]).toBe("charged");
    expect(dispute(false)).toBe("WRONG_STATUS");
    expect(dispute(true, "Hız sınırı yanlış")).toBeUndefined();
    expect(rental.get(CHARGE, fine.id)).toMatchObject({
      state: "disputed",
      note: "Hız sınırı yanlış",
    });
    expect(rental.remove(CHARGE, fine)).toBe("CONFLICT");
    expect(
      rental.refusal(`${CHARGE}:save`, {
        id: fine.id,
        version: rental.get(CHARGE, fine.id).version,
        note: "x",
      })
    ).toBe("WRONG_STATUS");
    // It is owed until it is answered.
    expect(rental.detail(id).money.open).toBe(tl(5_000));
    expect(dispute(false)).toBeUndefined();
    expect(rental.balance(veli)).toBe(owed + tl(1_000));
    const waive = () =>
      rental.refusal("charges.waive", {
        charges: [fine.id],
        reason: "Kurum iptal etti",
      });
    expect(waive()).toBeUndefined();
    expect(waive()).toBe("WRONG_STATUS");
    expect(rental.balance(veli)).toBe(owed);
    const unasked = charge({ document_no: "MA 2" });
    rental.call("charges.waive", {
      charges: [unasked.id],
      reason: "Küçük tutar",
    });
    expect(rental.remove(CHARGE, unasked)).toBeUndefined();
    expect(
      rental.refusal("charges.waive", {
        charges: [crypto.randomUUID()],
        reason: "x",
      })
    ).toBe("NOT_FOUND");

    // Its money is taken from its own row, by a card for a consumer.
    const other = charge({ document_no: "MA 3", charge_kind: "toll" });
    expect(
      rental.refusal("charges.driverNotice", { charge: other.id, office: "x" })
    ).toBe("WRONG_STATUS");
    rental.call("charges.charge", { charges: [other.id] });
    const source = { type: "trip.chargeback", id: other.id };
    const pay = (method: string) => ({ source, amount: tl(1_000), method });
    expect(rental.refusal("billing.collect", pay("cash"))).toBe("INVALID");
    rental.call("billing.collect", pay("card"));
    expect(rental.get(CHARGE, other.id)["state"]).toBe("collected");
    expect(
      rental.list(CHARGE, { filters: { state: ["collected", "waived"] } }).total
    ).toBe(2);
    expect(rental.refusal("billing.invoice.draft", { source })).toBe(
      "CONFLICT"
    );
    expect(
      rental.refusal("billing.deposit.take", {
        source,
        kind: "cash",
        amount: 1,
      })
    ).toBe("INVALID");
  });

  it("asks a company the fee of the work, and the driver's address for the letter", () => {
    const { rental } = ready();
    const firm = rental.customer("Demir Ltd.", { kind: "company" });
    const man = rental.driver("Ali Demir");
    const megane = rental.vehicle(rental.economy);
    const { id } = rental.save({
      customer: firm.id,
      isConsumer: false,
      drivers: [{ customer: man.id }],
      vehicle: megane.id,
      startsAt: "2026-12-23T12:00",
    });
    rental.sign(rental.out(id, { km: 100 }));
    const charge = rental.add(CHARGE, {
      charge_kind: "traffic_fine",
      vehicle: megane.id,
      occurred_at: "2026-12-23T13:00",
      amount: tl(500),
      document_no: "MA 9",
    });
    expect(
      rental.refusal("charges.driverNotice", { charge: charge.id, office: "x" })
    ).toBe("INVALID");
    rental.change("party.account", firm, { address: "Sanayi Cad. 5" });
    rental.call("charges.driverNotice", {
      charge: charge.id,
      office: "Trafik Şube",
    });
    expect(
      rental.text(rental.print("driver-notice", charge.id).html)
    ).toContain("Demir Ltd.");
    expect(
      rental.call("charges.charge", { charges: [charge.id], fee: tl(50) })
    ).toMatchObject({ total: tl(550), withoutFee: 0 });
    // With an unwritten toll, the statement's own kinds are told by their names.
    attach(rental.trip, "trip.rental_contract", id, "expert_report");
    expect(rental.detail(id).charges).toMatchObject([
      { amount: tl(550), open: tl(550) },
    ]);
    rental.call("charges.charge", {
      charges: [
        rental.add(CHARGE, {
          charge_kind: "toll",
          vehicle: megane.id,
          occurred_at: "2026-12-23T13:30",
          amount: tl(20),
        }).id,
      ],
      fee: tl(5),
    });
    const [draft] = rental.list("billing.invoice", { sort: undefined })
      .rows as [Row];
    expect(draft).toBeDefined();
  });
});
