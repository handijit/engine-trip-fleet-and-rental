// A merge taken back (ORTAK section 17): two customers with rows in every part of the engine.
import { describe, expect, it } from "vitest";

import { everyRow } from "../support/every-row";
import { openRental } from "../support/rental";
import { attach, DAY, tl } from "../support/trip";
import type { Row } from "../support/trip";

const CUSTOMER = "party.account";

const twoCustomers = () => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const { add, call, trip } = rental;
  const cards = ["Veli Can", "Veli Cann"].map((name, index) =>
    rental.driver(name, {
      risky: true,
      risk_reason: `Neden ${String(index)}`,
      opening_balance: tl(100 * (index + 1)),
    })
  ) as [Row, Row];
  const collect = (source: object, lira: number) =>
    call("billing.collect", {
      source,
      amount: tl(lira),
      method: "wire_transfer",
      accept: ["over_debt"],
    });

  /** Rented, fined, sold to and bought from: something of the card in every table. */
  const work = (card: Row): void => {
    const car = rental.vehicle(rental.economy, { km: 40_000 });
    add("rental.reservation", {
      customer: card.id,
      vehicle_class: rental.economy.id,
      contact_name: card["name"],
      phone: "0532 111 22 33",
      pickup_at: "2027-01-10T12:00",
      return_at: "2027-01-12T12:00",
    });
    const { id } = rental.save({
      vehicle: car.id,
      customer: card.id,
      isConsumer: false,
      // Both drive both: a merge makes one row of the two.
      drivers: cards.map((driver) => ({ customer: driver.id })),
    });
    const source = rental.contractRef(id);
    call("billing.deposit.take", { source, kind: "cash", amount: tl(1_000) });
    collect(source, 500);
    rental.sign(rental.out(id));
    call("billing.invoice.draft", { source });
    const fine = add("charges.chargeback", {
      charge_kind: "traffic_fine",
      vehicle: car.id,
      occurred_at: "2026-12-22T12:05",
      amount: tl(300),
    });
    call("charges.charge", { charges: [fine.id], fee: 0 });
    collect(source, 200);
    attach(trip, CUSTOMER, card.id, "Ehliyet");

    const stock = rental.stock({
      model_year: 2021,
      km: 90_000,
      seller: card.id,
      purchase_price: tl(800_000),
      purchase_document: "notary",
    });
    for (const paper of ["Ruhsat", "Fotoğraf"])
      attach(trip, "trip.stock_vehicle", stock.id, paper);
    attach(trip, "trip.stock_vehicle", stock.id, "Ekspertiz raporu", {
      issued_on: DAY,
      number: "EKS-7",
    });
    const deal = add("deals.deal", {
      vehicle: stock.id,
      buyer: card.id,
      price: tl(900_000),
      tradein: add("stock.appraisal", {
        customer: card.id,
        make: "Renault",
        model: "Clio",
        model_year: 2018,
        km: 120_000,
        plate: card === cards[0] ? "34 TKS 01" : "34 TKS 02",
        offered_price: tl(300_000),
        valid_until: "2026-12-29",
        purpose: "tradein",
      }).id,
      tradein_value: tl(300_000),
    });
    const sale = { type: "trip.deal", id: deal.id };
    collect(sale, 50_000);
    call("deals.deliver", { deal: deal.id, day: DAY, notaryOn: DAY });
    collect(sale, 100_000);
    add("wanted.wanted", {
      customer: card.id,
      make: "Fiat",
      model: "Egea",
      expires_on: "2027-03-01",
    });
    rental.stock({
      ownership: "consignment",
      purchase_price: null,
      consignor: card.id,
      consignor_price: tl(500_000),
    });
  };
  for (const card of cards) work(card);
  rental.stock({
    ownership: "partnership",
    shares: cards.map(({ id }) => ({
      partner: id,
      share: 2_000,
      invested: tl(10),
    })),
  });

  const [keep, going] = cards;
  const merge = (): void => {
    call("party.duplicates.merge", {
      keep: keep.id,
      merge: going.id,
      version: rental.get(CUSTOMER, going.id).version,
    });
  };
  const merged = () =>
    call<{ id: string; name: string } | null>("party.duplicates.merged", {
      customer: keep.id,
    });
  const rows = () => everyRow(rental.engine().data.db);
  return { ...rental, collect, going, keep, merge, merged, rows };
};

describe("a merge taken back", { timeout: 60_000 }, () => {
  it("leaves both customers as they were, in every table", () => {
    const world = twoCustomers();
    const { balance, call, going, keep, merge, merged, rows } = world;
    expect(merged()).toBeNull();
    const before = rows();
    const owed = [balance(keep), balance(going)];
    merge();
    const joined = rows();
    // What is compared is there to be moved.
    expect(
      Object.keys(before).filter(
        (table) => String(before[table]) !== String(joined[table])
      )
    ).toEqual(
      expect.arrayContaining([
        "commercialdocument_document",
        "movements",
        "party_account",
        "party_contact",
        "treasury_movement",
        "trip_appraisal",
        "trip_customer",
        "trip_deal",
        "trip_deposit",
        "trip_rental_contract",
        "trip_rental_driver",
        "trip_reservation",
        "trip_stock_share",
        "trip_stock_vehicle",
        "trip_wanted",
        "attachment_document",
      ])
    );
    const gone = merged() as { id: string; name: string };
    expect(gone.name).toBe("Veli Cann");
    expect(call("party.duplicates.unmerge", { merge: gone.id })).toEqual({
      name: "Veli Cann",
    });
    expect(rows()).toEqual(before);
    expect([balance(keep), balance(going)]).toEqual(owed);
    expect(merged()).toBeNull();
    // And once more: a merge taken back is as good as none.
    merge();
    call("party.duplicates.unmerge", {
      merge: (merged() as { id: string }).id,
    });
    expect(rows()).toEqual(before);
  });

  it("is not stopped by what the program tells of itself; each customer has their own again", () => {
    const { call, going, keep, list, merge, merged, stock, trip } =
      twoCustomers();
    merge();
    // A vehicle both looked for comes in: the program writes down that they are to be told.
    stock({ make: "Fiat", model: "Egea", list_price: tl(700_000) });
    const toTell = (): unknown[] =>
      list("wanted.wanted", { filters: { "to-tell": true } }).rows.map(
        ({ customer }) => customer
      );
    expect(toTell()).toEqual([keep.id, keep.id]);
    call("rental.longTerm.accrue");
    const { id } = merged() as { id: string };
    expect(trip.refusal("party.duplicates.unmerge", { merge: id })).toBe(
      undefined
    );
    expect(new Set(toTell())).toEqual(new Set([keep.id, going.id]));
  });

  it("is refused with its reason once the card that stayed was worked with", () => {
    const { answer, call, keep, merge, merged, rows } = twoCustomers();
    merge();
    const { id } = merged() as { id: string };
    call("billing.collect", {
      customer: keep.id,
      amount: tl(10),
      method: "cash",
      accept: ["over_debt"],
    });
    const after = rows();
    const refused = answer<{ ok: boolean; message: string }>(
      "party.duplicates.unmerge",
      { merge: id }
    );
    expect(refused.ok).toBe(false);
    expect(refused.message).toMatch(/22\.12\.2026/);
    expect(rows()).toEqual(after);
  });
});

/** Two customers, each with a waiting reservation, one of a hand-written contact, an ended one and an invoice's draft. */
const waitingCustomers = () => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const { call, get } = rental;
  const [keep, going] = [
    { name: "Veli Can", phone: "0532 111 22 33", address: "Lale Sokak 5" },
    { name: "Hakan Uslu", phone: "0533 444 55 66", address: "Gül Sokak 7" },
  ].map(({ name, ...more }) => rental.driver(name, more)) as [Row, Row];
  for (let index = 0; index < 8; index += 1) rental.vehicle(rental.economy);
  let month = 0;
  const book = (customer: Row, name: unknown, phone: unknown): string => {
    month += 1;
    return rental.add("rental.reservation", {
      customer: customer.id,
      vehicle_class: rental.economy.id,
      contact_name: name,
      phone,
      pickup_at: `2027-0${String(month)}-10T12:00`,
      return_at: `2027-0${String(month)}-12T12:00`,
    }).id;
  };
  const of = (card: Row) => {
    const own = book(card, card["name"], card["phone"]);
    // By hand: another person, and the other customer's very name.
    const byHand = book(card, "Şoför Ali", "0544 000 11 22");
    const ended = book(card, card["name"], card["phone"]);
    call("rental.reservation.cancel", { reservation: ended, reason: "Oldu" });
    const { id } = rental.save({
      vehicle: rental.vehicle(rental.economy).id,
      customer: card.id,
      isConsumer: false,
      drivers: [{ customer: card.id }],
    });
    rental.sign(rental.out(id));
    const { id: draft } = call<{ id: string }>("billing.invoice.draft", {
      source: rental.contractRef(id),
    });
    return { own, byHand, ended, draft };
  };
  const [kept, gone] = [of(keep), of(going)];
  const namesake = book(going, keep["name"], "0544 000 11 22");
  const said = (id: string): unknown[] => {
    const row = get("rental.reservation", id);
    return [row["contact_name"], row["phone"]];
  };
  const buyer = (invoice: string): unknown[] => {
    const { party } = call<{
      document: { party: { name: string; phone: string; address: string } };
    }>("billing.invoice.detail", { invoice }).document;
    return [party.name, party.phone, party.address];
  };
  const find = (channel: string, search: string): string[] =>
    rental
      .list(channel, { search, limit: 100 })
      .rows.map(({ id }) => id)
      .toSorted();
  const card = (row: Row): unknown[] => {
    const now = get(CUSTOMER, row.id);
    return [now["name"], now["phone"], now["address"]];
  };
  return {
    ...rental,
    keep,
    going,
    kept,
    gone,
    namesake,
    said,
    buyer,
    find,
    card,
    rename: (values: object) =>
      rental.change(CUSTOMER, get(CUSTOMER, keep.id), values as never),
    merge: () => {
      call("party.duplicates.merge", {
        keep: keep.id,
        merge: going.id,
        version: get(CUSTOMER, going.id).version,
      });
    },
    unmerge: () => {
      const { id } = call<{ id: string }>("party.duplicates.merged", {
        customer: keep.id,
      });
      call("party.duplicates.unmerge", { merge: id });
    },
    rows: () => everyRow(rental.engine().data.db),
  };
};

const HAND = ["Şoför Ali", "+905440001122"];
const RENAMED = {
  name: "Veli Yeni",
  phone: "0535 777 88 99",
  address: "Çınar Sokak 9",
};

describe("what waits with a customer merged into another", () => {
  it("takes the name, the phone and the buyer of the card that stays, and nothing written by hand", () => {
    const world = waitingCustomers();
    const { buyer, card, find, going, gone, keep, kept, namesake, said } =
      world;
    const old = card(going).slice(0, 2);
    world.merge();
    const now = card(keep);
    expect(said(gone.own)).toEqual(now.slice(0, 2));
    expect(buyer(gone.draft)).toEqual(now);
    expect([said(gone.byHand), said(kept.byHand)]).toEqual([HAND, HAND]);
    expect(said(gone.ended)).toEqual(old);
    for (const word of ["Hakan", "0533 444 55 66"])
      expect(find("rental.reservation", word), word).toEqual([gone.ended]);
    expect(find("billing.invoice", "Hakan")).toEqual([]);

    world.rename(RENAMED);
    const later = card(keep);
    expect(said(gone.own)).toEqual(later.slice(0, 2));
    expect(buyer(gone.draft)).toEqual(later);
    expect(said(namesake)).toEqual(["Veli Yeni", HAND[1]]);
  });

  it("is as it was once the merge is taken back, in every row", () => {
    const { merge, rows, unmerge } = waitingCustomers();
    const before = rows();
    merge();
    expect(rows()).not.toEqual(before);
    unmerge();
    expect(rows()).toEqual(before);
    merge();
    unmerge();
    expect(rows()).toEqual(before);
  });

  it.each([
    ["renamed", false],
    ["renamed, and renamed back by undoing it", true],
  ])(
    "is each customer's own again though the card that stayed was %s",
    (_, isUndone) => {
      const world = waitingCustomers();
      const { buyer, card, find, going, gone, keep, kept, namesake, said } =
        world;
      const before = [said(gone.own), buyer(gone.draft), said(namesake)];
      // Whole rows, the words they are found by among them.
      const whole = ({ own, byHand, ended, draft }: typeof gone): string[] => {
        const { commercialdocument_document: papers, trip_reservation: books } =
          world.rows();
        return [...(papers ?? []), ...(books ?? [])].filter((row) =>
          [own, byHand, ended, draft].includes(
            (JSON.parse(row) as { id: string }).id
          )
        );
      };
      const goneRows = whole(gone);
      expect(goneRows).toHaveLength(4);
      world.merge();
      world.rename(RENAMED);
      if (isUndone) world.engine().undo.undo();
      const keptRows = whole(kept);
      world.unmerge();
      expect(whole(gone)).toEqual(goneRows);
      expect(whole(kept)).toEqual(keptRows);
      expect([said(gone.own), buyer(gone.draft), said(namesake)]).toEqual(
        before
      );
      const stays = card(keep);
      expect(stays[0]).toBe(isUndone ? "Veli Can" : "Veli Yeni");
      expect([...said(kept.own), stays[2]]).toEqual(stays);
      expect(buyer(kept.draft)).toEqual(stays);
      // Found by their own words alone.
      expect(find(CUSTOMER, "Hakan")).toEqual([going.id]);
      expect(find(CUSTOMER, stays[0] as string)).toEqual([keep.id]);
      for (const word of ["Hakan", "0533 444 55 66"])
        expect(find("rental.reservation", word), word).toEqual(
          [gone.own, gone.ended].toSorted()
        );
      expect(find("rental.reservation", stays[1] as string)).toContain(
        kept.own
      );
      expect(find("billing.invoice", "Hakan")).toEqual([gone.draft]);
      expect(find("billing.invoice", stays[0] as string)).toEqual([kept.draft]);
    }
  );

  it("keeps what was written by hand between the two", () => {
    const world = waitingCustomers();
    const { change, get, gone, merge, said, unmerge } = world;
    const [, phone] = said(gone.own);
    merge();
    change("rental.reservation", get("rental.reservation", gone.own), {
      contact_name: "Ayşe Uslu",
    });
    // Written by hand as the card that stayed is called: no less by hand.
    change("rental.reservation", get("rental.reservation", gone.byHand), {
      contact_name: "Veli Can",
    });
    unmerge();
    expect(said(gone.own)).toEqual(["Ayşe Uslu", phone]);
    expect(said(gone.byHand)).toEqual(["Veli Can", HAND[1]]);
  });

  it("issues the draft to the customer that came back", () => {
    const world = waitingCustomers();
    const { buyer, call, card, get, going, gone, merge, rename, unmerge } =
      world;
    merge();
    rename(RENAMED);
    unmerge();
    const { version } = get("billing.invoice", gone.draft);
    call("billing.invoice.issue", { invoice: gone.draft, version });
    expect(buyer(gone.draft)).toEqual(card(going));
    expect(get("billing.invoice", gone.draft)["status"]).not.toBe("draft");
  });
});
