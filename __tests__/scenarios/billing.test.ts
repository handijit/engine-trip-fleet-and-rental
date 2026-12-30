import { describe, expect, it } from "vitest";

import { openRental } from "../support/rental";
import { tl } from "../support/trip";
import type { Row, Values } from "../support/trip";

const nobody = crypto.randomUUID();

/** A company's rental, given: 4 days at 1.000. */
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
  const collect = (amount: number, more: Values = {}) =>
    rental.call<{ id: string; number: string; output: string }>(
      "billing.collect",
      { source, amount: tl(amount), method: "cash", ...more }
    );
  const deposit = (values: Values) =>
    rental.call<{ deposit: string; paper: { id: string } | null }>(
      "billing.deposit.take",
      { source, amount: tl(1_000), kind: "cash", ...values }
    );
  const till = () =>
    rental.call<{
      tills: {
        summary: { session: { id: string }; expected: number };
        comparisons: { label: string; expected: number }[];
      }[];
    }>("treasury.session.read").tills[0]!;
  return { rental, firm, man, id, source, collect, deposit, till };
};

describe("money", () => {
  it("is taken before the vehicle as a down payment and after it for its own debt", () => {
    const { rental, firm, id, collect, source } = given();
    const kapora = collect(500);
    expect(kapora.output).toBe("down-payment");
    expect(rental.text(rental.print("down-payment", kapora.id).html)).toContain(
      "Cayma parası değildir"
    );
    expect(rental.balance(firm)).toBe(tl(-500));
    rental.sign(rental.out(id));
    expect(rental.balance(firm)).toBe(tl(3_500));
    const { id: movement, output, number } = collect(3_000, { method: "card" });
    expect(output).toBe("payment");
    expect(rental.detail(id).money.open).toBe(tl(500));
    // More than the record owes is the account's.
    collect(700, { accept: ["over_debt"] });
    expect(rental.balance(firm)).toBe(tl(-200));
    const detail = (of: string) =>
      rental.call("billing.payment.detail", { movement: of });
    expect(detail(movement)).toMatchObject({
      number,
      amount: tl(3_000),
      isTakenBack: false,
      undo: expect.anything() as unknown,
    });
    expect(rental.get("billing.payment", movement)).toMatchObject({
      party_name: "Demir Ltd.",
      movement_kind: "collection",
    });
    expect(
      rental.refusal("billing.payment:save", { id: movement, version: 1 })
    ).toBeDefined();
    expect(rental.refusal("billing.payment.detail", { movement: nobody })).toBe(
      "NOT_FOUND"
    );
    expect(
      rental.list("billing.payment", {
        filters: {
          kind: ["collection"],
          customer: [firm.id],
          date: { from: "2026-12-22", to: "2026-12-22" },
        },
      }).total
    ).toBe(2);
    rental.call("billing.collect.reverse", { movement, reason: "Yanlış kart" });
    expect(rental.balance(firm)).toBe(tl(2_800));
    expect(rental.list("billing.payment").total).toBe(2);

    // What we owe is paid, and no more than it.
    const pay = (customer: Row, amount: number, note?: string) =>
      rental.answer<{ message?: string; output?: string }>("billing.pay", {
        customer: customer.id,
        amount: tl(amount),
        method: "cash",
        ...(note === undefined ? {} : { note }),
      });
    expect(pay(firm, 100).message).toContain("borcunuz yok");
    collect(3_000, { accept: ["over_debt"] });
    expect(pay(firm, 201).message).toContain("aşıyor");
    expect(pay(firm, 150, "İade")).toMatchObject({
      value: { output: "payment" },
    });
    expect(pay(firm, 50)).toMatchObject({
      value: { output: "payment" },
    });
    expect(rental.balance(firm)).toBe(0);

    const wrong = (values: Values): string | undefined =>
      rental.refusal("billing.collect", {
        amount: tl(1),
        method: "cash",
        ...values,
      });
    expect(wrong({})).toBe("INVALID");
    expect(wrong({ customer: nobody })).toBe("NOT_FOUND");
    expect(wrong({ source: { ...source, type: "trip.unknown" } })).toBe(
      "INVALID"
    );
    expect(wrong({ source: { ...source, id: nobody } })).toBe("NOT_FOUND");
    expect(wrong({ source: { type: "trip.reservation", id: nobody } })).toBe(
      "NOT_FOUND"
    );
    for (const output of ["payment", "down-payment", "invoice", "cash-close"])
      expect(
        rental.refusal("outputs.render", { output, record: nobody })
      ).toBeDefined();
  });

  it("of a day that is closed goes back with a receipt of the next", () => {
    const { rental, firm, id, collect, till } = given();
    rental.sign(rental.out(id));
    const { id: movement } = collect(1_000);
    collect(1_000, { method: "card" });
    const { summary, comparisons } = till();
    expect(comparisons).toEqual([{ label: "Kart", expected: tl(1_000) }]);
    rental.call("treasury.session.close", {
      counts: [
        {
          sessionId: summary.session.id,
          counted: tl(1_010),
          note: "Bozukluk",
          comparisons: [
            { label: "Kart", expected: tl(1_000), reported: tl(1_000) },
          ],
        },
      ],
    });
    expect(
      rental.text(rental.print("cash-close", summary.session.id).html)
    ).toContain("1.010,00");
    expect(
      rental.call<{ total: number }>("treasury.session.list", {}).total
    ).toBe(1);
    const closedOn = (search: string): number =>
      rental.call<{ total: number }>("treasury.session.list", {
        closed: true,
        search,
      }).total;
    expect([closedOn(""), closedOn(".12.2026"), closedOn("2025")]).toEqual([
      1, 1, 0,
    ]);
    rental.days(1);
    const { movements } = rental.call<{ movements: string[] }>(
      "billing.collect.reverse",
      { movement, reason: "Müşteri vazgeçti" }
    );
    expect(movements).not.toEqual([movement]);
    expect(rental.balance(firm)).toBe(tl(3_000));
    expect(
      rental.call<{ isTakenBack: boolean }>("billing.payment.detail", {
        movement,
      }).isTakenBack
    ).toBe(true);
  });
});

describe("a deposit", () => {
  it("in cash stands off the account, is cut for its own debt and goes back", () => {
    const { rental, firm, id, deposit } = given();
    const { deposit: cash, paper } = deposit({});
    expect(paper).not.toBeNull();
    expect(rental.balance(firm)).toBe(0);
    const cut = (amount: number, of = cash, more: Values = {}) =>
      rental.answer<{ code?: string; message?: string; paper?: unknown }>(
        "billing.deposit.capture",
        { deposit: of, amount: tl(amount), reason: "Kira", ...more }
      );
    expect(cut(100).message).toContain("ödenmemiş borcunu aşıyor");
    rental.sign(rental.out(id));
    expect(cut(1_001).message).toContain("kalan teminatı aşıyor");
    expect(cut(400)).toMatchObject({ value: { paper: null } });
    expect(rental.balance(firm)).toBe(tl(3_600));
    const state = (filters: Values = {}) =>
      rental
        .list("billing.deposit", { filters })
        .rows.map((row) => row["state"]);
    expect(state({ customer: [firm.id] })).toEqual(["partly_captured"]);
    expect(rental.call("billing.deposit.detail", { deposit: cash })).toEqual({
      left: tl(600),
      owed: tl(3_600),
    });
    const wrong = (channel: string, more: Values = {}) =>
      rental.refusal(`billing.deposit.${channel}`, { deposit: cash, ...more });
    expect(wrong("release")).toBe("WRONG_STATUS");
    // Its money goes back only with the deposit.
    expect(
      rental.refusal("billing.collect.reverse", {
        movement: paper?.id,
        reason: "x",
      })
    ).toBe("WRONG_STATUS");
    expect(
      rental.call<{ undo: unknown }>("billing.payment.detail", {
        movement: paper?.id,
      }).undo
    ).toBeNull();
    rental.call("billing.deposit.refund", {
      deposit: cash,
      method: "wire_transfer",
    });
    expect(state()).toEqual(["refunded"]);
    expect(wrong("refund")).toBe("WRONG_STATUS");
    expect(
      rental.call("billing.deposit.detail", { deposit: cash })
    ).toMatchObject({ left: 0 });
    // Back step by step: the return, the cut, the taking.
    const back = () => {
      rental.call("billing.deposit.reverse", {
        deposit: cash,
        reason: "Yanlış",
      });
    };
    back();
    expect(state()).toEqual(["partly_captured"]);
    back();
    expect(state()).toEqual(["held"]);
    expect(rental.balance(firm)).toBe(tl(4_000));
    expect(cut(1_000)).toMatchObject({ value: { paper: null } });
    expect(state({ state: ["captured"] })).toEqual(["captured"]);
    back();
    back();
    expect(state()).toEqual([]);
    expect(wrong("refund")).toBe("NOT_FOUND");
    expect(
      rental.refusal("billing.deposit:save", { id: cash, version: 1 })
    ).toBeDefined();
  });

  it("taken back from a cut leaves the statement of the days before as it was", () => {
    const { rental, firm, id, deposit } = given();
    const { deposit: cash } = deposit({});
    rental.sign(rental.out(id));
    rental.call("billing.deposit.capture", {
      deposit: cash,
      amount: tl(400),
      reason: "Hasar",
      isTold: true,
    });
    rental.days(1);
    const until = "2026-12-23";
    const statement = (days: Values) =>
      rental.call<{ opening: number; closing: number }>(
        "party.account.statement",
        { customer: firm.id, ...days }
      );
    const before = statement({ to: until });
    rental.days(9);
    rental.call("billing.deposit.reverse", { deposit: cash, reason: "Yanlış" });
    expect(statement({ to: until })).toEqual(before);
    expect(statement({ from: "2026-12-24" }).opening).toBe(before.closing);
    expect(rental.balance(firm)).toBe(tl(4_000));
  });

  it("in cash written wrong goes back after its day was closed", () => {
    const { rental, deposit } = given();
    const { deposit: cash } = deposit({});
    const till = () =>
      rental.call<{
        tills: [{ summary: { session: { id: string }; expected: number } }];
      }>("treasury.session.read").tills[0].summary;
    const day = till();
    rental.clock.now += 1_000;
    rental.call("treasury.session.close", {
      counts: [{ sessionId: day.session.id, counted: day.expected }],
    });
    rental.days(1);
    const before = till().expected;
    rental.call("billing.deposit.reverse", {
      deposit: cash,
      reason: "Yanlış kişi",
    });
    expect(rental.list("billing.deposit").total).toBe(0);
    expect(before - till().expected).toBeGreaterThan(0);
  });

  it("on a card moves no money until it is cut", () => {
    const { rental, firm, id, deposit } = given();
    const wrong = (values: Values) =>
      rental.refusal("billing.deposit.take", {
        source: rental.contractRef(id),
        kind: "card_hold",
        amount: tl(500),
        ...values,
      });
    expect(wrong({})).toBe("INVALID");
    expect(wrong({ holdRef: "1", holdExpiresOn: "2026-12-21" })).toBe(
      "INVALID"
    );
    const hold = {
      kind: "card_hold",
      holdRef: "PRV 1",
      holdExpiresOn: "2026-12-30",
    };
    const { deposit: card, paper } = deposit(hold);
    expect(paper).toBeNull();
    rental.sign(rental.out(id));
    const states = () =>
      rental.list("billing.deposit").rows.map((row) => row["state"]);
    expect(states()).toEqual(["held"]);
    rental.days(6);
    expect(states()).toEqual(["expiring"]);
    const said = () =>
      rental.today().items.filter(({ group }) => group === "deposits");
    expect(said()).toMatchObject([
      { text: "Kart provizyonu 30.12.2026 bitiyor", state: "near" },
    ]);
    rental.days(2);
    expect(said()).toMatchObject([{ text: "Kart provizyonu bugün bitiyor" }]);
    rental.days(1);
    expect(said()).toMatchObject([{ state: "late" }]);
    expect(rental.refusal("billing.deposit.refund", { deposit: card })).toBe(
      "WRONG_STATUS"
    );
    expect(
      rental.call("billing.deposit.capture", {
        deposit: card,
        amount: tl(300),
        reason: "Kira",
      })
    ).toMatchObject({ paper: { output: "payment" } });
    expect(rental.balance(firm)).toBe(tl(3_700));
    const back = () => {
      rental.call("billing.deposit.reverse", {
        deposit: card,
        reason: "Yanlış",
      });
    };
    rental.call("billing.deposit.release", { deposit: card });
    expect(states()).toEqual(["released"]);
    back();
    expect(states()).toEqual(["expiring"]);
    back();
    expect(rental.balance(firm)).toBe(tl(4_000));
    back();
    expect(states()).toEqual([]);
  });
});

describe("an invoice", () => {
  it("is drafted of what is not invoiced, issued, filed and returned", () => {
    const { rental, id, source, collect } = given();
    rental.sign(rental.out(id));
    const draft = () =>
      rental.call<{ id: string; version: number }>("billing.invoice.draft", {
        source,
      });
    const first = draft();
    expect(rental.refusal("billing.invoice.draft", { source })).toBe(
      "CONFLICT"
    );
    const { document } = rental.call<{
      document: {
        lines: { description: string; quantity: number; unitCode: string }[];
        totals: { payable: number; taxExclusive: number };
      };
    }>("billing.invoice.detail", { invoice: first.id });
    expect(document.lines).toMatchObject([
      {
        description: expect.stringContaining("Araç kiralama") as string,
        unitCode: "DAY",
        quantity: 40_000,
      },
    ]);
    expect(document.totals.payable).toBe(tl(4_000));
    const issue = { invoice: first.id, version: first.version };
    expect(
      rental.refusal("billing.invoice.return", { invoice: first.id })
    ).toBe("WRONG_STATUS");
    const { number } = rental.call<{ number: string }>(
      "billing.invoice.issue",
      issue
    );
    const row = () => rental.get("billing.invoice", first.id);
    expect(row()).toMatchObject({
      open_amount: tl(4_000),
      lacks_e_document: true,
    });
    collect(1_000);
    expect(row()["open_amount"]).toBe(tl(3_000));
    const open = (value: boolean) =>
      rental.list("billing.invoice", { filters: { "no-e-document": value } })
        .total;
    expect(open(true)).toBe(1);
    const e = (what: string) =>
      rental.answer(`billing.invoice.${what}`, { invoice: first.id });
    expect(e("eInvoice.check")).toBeDefined();
    expect(e("eInvoice")).toBeDefined();
    expect(e("eArchive.portal")).toBeDefined();
    rental.call("billing.invoice.eDocument", {
      invoice: first.id,
      number: "ABC2026000000001",
      uuid: "",
    });
    expect(open(true)).toBe(0);
    const paper = rental.text(rental.print("invoice", first.id).html);
    expect(paper).toContain("ABC2026000000001");
    expect(paper).toContain(number);
    rental.call("billing.invoice.eDocument", {
      invoice: first.id,
      number: "",
      uuid: nobody,
    });

    // Two more days: the difference is the next invoice's only line.
    rental.call("rental.extend", { contract: id, endsAt: "2026-12-28T12:00" });
    const second = draft();
    expect(
      rental.call("billing.invoice.detail", { invoice: second.id })
    ).toMatchObject({
      document: { totals: { payable: tl(2_000) } },
      reference: rental.detail(id).code,
      open_amount: null,
    });
    const returned = rental.call<{ id: string; version: number }>(
      "billing.invoice.return",
      { invoice: first.id }
    );
    rental.call("billing.invoice.issue", {
      invoice: returned.id,
      version: returned.version,
    });
    const back = rental.print("invoice", returned.id);
    expect(back.title).toContain("İade faturası");
    expect(
      rental.get("billing.invoice", returned.id)["open_amount"]
    ).toBeNull();
    const lines = rental.call<{ document: { lines: { id: string }[] } }>(
      "billing.invoice.detail",
      { invoice: first.id }
    ).document.lines;
    expect(
      rental.refusal("billing.invoice.return", {
        invoice: first.id,
        lines: [{ line: lines[0]?.id, quantity: 10_000 }],
      })
    ).toBeDefined();
    expect(rental.refusal("billing.invoice.detail", { invoice: nobody })).toBe(
      "NOT_FOUND"
    );
  });
});

it("keeps a customer with movements, and sends to no card the screens do not have", () => {
  const { rental, firm, collect } = given();
  collect(500);
  const said = rental.answer("party.account:remove", {
    id: firm.id,
    version: rental.get("party.account", firm.id).version,
  });
  expect(JSON.stringify(said)).toContain(
    "Hesabında hareket olan müşteri silinmez."
  );
});
