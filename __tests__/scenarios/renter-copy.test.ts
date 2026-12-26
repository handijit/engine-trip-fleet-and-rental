// The renter's copy of a slip: printed, saved as a PDF or marked by hand it was given, and what
// still waits for one is one line on Bugün.
import { describe, expect, it } from "vitest";

import { openRental } from "../support/rental";
import { tl } from "../support/trip";

type World = ReturnType<typeof openRental>;
type Slip = { givenAs: string; isSigned: boolean };

const SIGNATURE = "data:image/png;base64,iVBORw0KGgo=";
const start = (): World => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  return rental;
};
/** A rental whose vehicle was given now, its copy not. */
const give = (rental: World, name = "Veli Kaya", vehicle?: string) => {
  const renter = rental.driver(name);
  const { id, code } = rental.save({
    customer: renter.id,
    drivers: [{ customer: renter.id }],
    ...(vehicle === undefined ? {} : { vehicle }),
  });
  return { id, code, slip: rental.out(id) };
};
const keep = (rental: World, record: string, by?: "pdf" | "print"): void => {
  rental.call("outputs.keep", {
    items: [{ output: "handover-slip", record }],
    ...(by === undefined ? {} : { by }),
  });
};
const slipOf = (rental: World, contract: string): Slip =>
  rental.detail(contract).lines[0]?.out as unknown as Slip;
const papers = (rental: World) =>
  rental.today().items.filter(({ group }) => group === "papers");
const waiting = (rental: World): string[] =>
  rental
    .list("rental.contract", { filters: { "copy-missing": true } })
    .rows.map(({ id }) => id);

describe("the renter's copy", () => {
  it.each([
    ["print", "paper"],
    ["pdf", "electronic"],
    [undefined, "paper"],
  ] as const)("is given once the slip came out by %s", (by, givenAs) => {
    const rental = start();
    const { id, slip } = give(rental);
    rental.print("handover-slip", slip);
    expect(slipOf(rental, id).givenAs).toBe("");
    keep(rental, slip, by);
    expect(slipOf(rental, id)).toMatchObject({ givenAs, isSigned: false });
    // Printed once more it stays as it was first given.
    keep(rental, slip, "pdf");
    keep(rental, slip, "print");
    expect(slipOf(rental, id).givenAs).toBe(givenAs);
    expect(papers(rental)).toEqual([]);
  });

  it("is not given with the contract, or with another paper", () => {
    const rental = start();
    const { id } = give(rental);
    rental.call("outputs.keep", {
      items: [{ output: "rental-contract", record: id }],
      by: "print",
    });
    expect(slipOf(rental, id).givenAs).toBe("");
  });

  it("is given though the company lacks what its contract asks for; that is kept once it prints", () => {
    const rental = start();
    const { id, slip } = give(rental);
    const kept = (): unknown[] =>
      rental
        .engine()
        .db.raw.prepare("SELECT output FROM doctemplate_print ORDER BY output")
        .all();
    rental.setting("company.mersisNo", "");
    keep(rental, slip);
    expect(slipOf(rental, id).givenAs).toBe("paper");
    expect(kept()).toEqual([{ output: "handover-slip" }]);
    rental.setting("company.mersisNo", "0123456789000015");
    rental.call("outputs.keep", {
      items: [{ output: "rental-contract", record: id }],
    });
    expect(kept()).toEqual([
      { output: "handover-slip" },
      { output: "rental-contract" },
    ]);
  });

  it("is taken back, and the next one given says what the record says then", () => {
    const rental = start();
    const { id, slip } = give(rental);
    const names = (output: string, record: string): boolean =>
      rental.text(rental.print(output, record).html).includes("Moda Cad. 9");
    const both = () => [
      names("handover-slip", slip),
      names("rental-contract", id),
    ];
    keep(rental, slip);
    const { version } = rental.call<{ version: number }>("core.company.get");
    rental.call("core.company.save", {
      version,
      name: "Kaya Rent",
      legal_name: "Kaya Araç Kiralama Ltd. Şti.",
      address: "Moda Cad. 9 Kadıköy",
    });
    const before = both();
    expect(before).not.toContain(true);
    rental.call("rental.handover.ungive", { handover: slip });
    expect(slipOf(rental, id).givenAs).toBe("");
    expect(waiting(rental)).toEqual([id]);
    const after = both();
    expect(after).toContain(true);
    keep(rental, slip);
    expect(both()).toEqual(after);
    rental.call("rental.handover.ungive", { handover: slip });
    expect(rental.refusal("rental.handover.ungive", { handover: slip })).toBe(
      "WRONG_STATUS"
    );
    expect(
      rental.refusal("rental.handover.ungive", {
        handover: crypto.randomUUID(),
      })
    ).toBe("NOT_FOUND");
  });

  it("stays given once it was signed on the screen", () => {
    const rental = start();
    const { id, slip } = give(rental);
    expect(
      rental.answer("rental.handover.sign", { handover: slip })
    ).toMatchObject({ code: "INVALID", fields: [{ field: "givenAs" }] });
    // Signed with no word of the copy: final, but still to be given.
    rental.call("rental.handover.sign", {
      handover: slip,
      signature: SIGNATURE,
    });
    expect(slipOf(rental, id)).toEqual(
      expect.objectContaining({ givenAs: "", isSigned: true })
    );
    expect(waiting(rental)).toEqual([id]);
    expect(
      rental.refusal("rental.handover.sign", {
        handover: slip,
        signature: SIGNATURE,
        givenAs: "paper",
      })
    ).toBe("WRONG_STATUS");
    keep(rental, slip);
    expect(slipOf(rental, id).givenAs).toBe("paper");
    expect(
      rental.answer("rental.handover.ungive", { handover: slip })
    ).toMatchObject({ code: "BLOCKED", details: { reason: "signed" } });
  });

  it("stays given while a damage charged to the renter rests on it", () => {
    const rental = start();
    const firm = rental.customer("Demir Ltd.", { kind: "company" });
    const { id } = rental.save({
      customer: firm.id,
      isConsumer: false,
      drivers: [{ customer: rental.driver("Can Demir").id }],
    });
    const slip = rental.out(id);
    keep(rental, slip);
    rental.go("2026-12-26T12:00");
    keep(rental, rental.back(id));
    rental.call("rental.return.close", {
      contract: id,
      items: [{ kind: "damage", amount: tl(400), outsideCover: "driver" }],
    });
    const [charge] = rental.detail(id).charges;
    const ungive = () =>
      rental.answer("rental.handover.ungive", { handover: slip });
    expect(ungive()).toMatchObject({
      code: "BLOCKED",
      details: { reason: "damageCharged" },
    });
    rental.call("charges.waive", {
      charges: [charge?.id],
      reason: "Anlaşıldı",
    });
    ungive();
    expect(slipOf(rental, id).givenAs).toBe("");
  });
});

describe("the copies Bugün waits for", () => {
  it("are one line, never late, and only of rentals not closed yet", () => {
    const rental = start();
    const first = give(rental);
    expect(papers(rental)).toEqual([
      {
        group: "papers",
        id: `papers:${first.id}`,
        record: first.id,
        title: first.code,
        text: "Teslim belgesi kiracıya verilmedi",
        due: null,
        isList: true,
        state: "waiting",
      },
    ]);
    const other = rental.vehicle(rental.economy, {
      plate: "34 KRL 77",
      km: 40_000,
    });
    const second = give(rental, "Ece Demir", other.id);
    expect(papers(rental)).toEqual([
      {
        group: "papers",
        id: "papers:all",
        record: "all",
        title: "2 kiralamada belge verilmedi",
        text: "",
        due: null,
        isList: true,
        state: "waiting",
      },
    ]);
    expect(new Set(waiting(rental))).toEqual(new Set([first.id, second.id]));
    keep(rental, first.slip);
    keep(rental, second.slip);
    rental.go("2026-12-26T12:00");
    const slip = rental.back(first.id);
    expect(papers(rental)).toMatchObject([
      { text: "İade belgesi kiracıya verilmedi" },
    ]);
    rental.call("billing.collect", {
      source: rental.contractRef(first.id),
      amount: rental.detail(first.id).money.open,
      method: "card",
    });
    if (rental.detail(first.id).status !== "closed")
      rental.call("rental.return.close", { contract: first.id });
    expect(rental.detail(first.id).status).toBe("closed");
    // Its own page still says so.
    expect(papers(rental)).toEqual([]);
    expect(waiting(rental)).toEqual([]);
    expect(
      rental.list("rental.contract", { filters: { "copy-missing": false } })
        .total
    ).toBe(2);
    expect(rental.detail(first.id).lines[0]?.in).toMatchObject({
      id: slip,
      givenAs: "",
    });
  });
});
