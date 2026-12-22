import {
  auditPartyMerge,
  findPartyReferences,
} from "@handijitcom/domain-party/testing";
import { describe, expect, it } from "vitest";

import { contract, DAY, insert, openTrip, tl } from "../support/trip";
import type { Row, Trip } from "../support/trip";

const CUSTOMER = "party.account";

const merge = (trip: Trip, keep: Row, going: Row): Row =>
  trip.call<Row>("party.duplicates.merge", {
    keep: keep.id,
    merge: going.id,
    version: trip.get(CUSTOMER, going.id).version,
  });

describe("a customer", () => {
  it("keeps the identity, the licence and the risk beside the card", () => {
    const trip = openTrip();
    const veli = trip.customer("Veli Can", {
      id_kind: "tckn",
      id_no: "10000000146",
      licence_no: "123456",
      licence_class: "B",
      licence_issued_on: "2015-04-01",
      licence_valid_until: "2030-04-01",
      opening_balance: tl(500),
    });
    expect(veli).toMatchObject({
      name: "Veli Can",
      kind: "person",
      id_no: "10000000146",
      licence_class: "B",
      risky: false,
      balance: tl(500),
    });
    expect(
      trip.change(CUSTOMER, veli, { licence_class: null, risky: false })
    ).toMatchObject({ licence_class: null, licence_no: "123456" });
    for (const [field, bad] of [
      ["risk_reason", { risky: true }],
      ["passport_country", { id_kind: "passport", id_no: "U1" }],
      ["id_no", { id_kind: "tckn", id_no: "11111111111" }],
      [
        "licence_valid_until",
        { licence_issued_on: DAY, licence_valid_until: DAY },
      ],
    ] as const) {
      const answer = trip.answer<{ fields: { field: string }[] }>(
        `${CUSTOMER}:save`,
        { name: "Ali", phone: "0532 111 22 33", ...bad }
      );
      expect(answer.fields.map((one) => one.field)).toEqual([field]);
    }
  });

  it("stays the kind it was saved as, and turns into another", () => {
    const trip = openTrip();
    const kinds = ["person", "company", "supplier", "partner", "owner"];
    for (const kind of kinds) {
      const card = trip.customer(`Kart ${kind}`, { kind });
      expect(trip.get(CUSTOMER, card.id)["kind"]).toBe(kind);
      expect(
        trip.list(CUSTOMER, { filters: { kind: [kind] } }).rows
      ).toHaveLength(1);
    }
    const card = trip.customer("Dönen", { kind: "person" });
    for (const kind of [...kinds.toReversed(), ...kinds]) {
      trip.change(CUSTOMER, card, { kind });
      expect(trip.get(CUSTOMER, card.id)["kind"]).toBe(kind);
    }
  });

  it("is marked risky with a reason, and found by it", () => {
    const trip = openTrip();
    const veli = trip.customer("Veli Can");
    trip.customer("Ali Demir");
    const flag = (risky: boolean, reason?: string) =>
      trip.refusal("party.risk.flag", { customer: veli.id, risky, reason });
    expect(flag(true)).toBe("INVALID");
    expect(flag(true, "Aracı geç getirdi")).toBeUndefined();
    const risky = (value: boolean) =>
      trip
        .list(CUSTOMER, { filters: { risky: value } })
        .rows.map((row) => row["name"]);
    expect(risky(true)).toEqual(["Veli Can"]);
    expect(risky(false)).toEqual(["Ali Demir"]);
    flag(false, "boş");
    expect(trip.get(CUSTOMER, veli.id)).toMatchObject({
      risky: false,
      risk_reason: null,
    });
    expect(
      trip.refusal("party.risk.flag", { customer: "yok", risky: false })
    ).toBe("NOT_FOUND");
  });

  it("goes and comes back with its own row", () => {
    const trip = openTrip();
    const veli = trip.customer("Veli Can", { licence_no: "9" });
    const { version } = trip.get(CUSTOMER, veli.id);
    expect(trip.remove(CUSTOMER, veli)).toBeUndefined();
    expect(trip.list(CUSTOMER).total).toBe(0);
    const back = trip.call<Row>(`${CUSTOMER}:restore`, {
      id: veli.id,
      version,
    });
    expect(back).toMatchObject({ name: "Veli Can", licence_no: "9" });
  });

  it("shows what is owed, what is late and the statement of both", () => {
    const trip = openTrip();
    const veli = trip.customer("Veli Can", { opening_balance: tl(1_000) });
    const { services } = trip.engine();
    const { ledger } = services.party;
    const { id } = ledger.post({
      accountId: veli.id as never,
      date: "2026-11-01",
      dueDate: "2026-11-15",
      kind: "charge",
      side: "debit",
      amount: tl(250) as never,
      sourceType: "trip.test",
      sourceId: veli.id,
      reference: "Kiralama",
    });
    ledger.setDue({ movementId: id, dueOn: "2026-11-15" });
    const state = trip.call<{
      balance: number;
      overdue: number;
      debts: { label: string; isOverdue: boolean }[];
    }>("party.account.state", { customer: veli.id });
    expect(state).toMatchObject({ balance: tl(1_250), overdue: tl(250) });
    expect(
      state.debts.map(({ label, isOverdue }) => [label, isOverdue]).sort()
    ).toEqual([
      ["Devir", false],
      ["Kiralama", true],
    ]);
    const statement = trip.call<{ closing: number; rows: Row[] }>(
      "party.account.statement",
      { customer: veli.id, from: "2026-01-01", to: "2026-12-31" }
    );
    expect(statement.closing).toBe(tl(1_250));
    const debtors = (input: object) =>
      trip.call<{ total: number; rows: Row[] }>("party.account.debtors", input);
    expect(debtors({}).rows[0]).toMatchObject({
      customer: veli.id,
      phone: veli["phone"],
    });
    expect(debtors({ overdue: true, search: "veli" }).total).toBe(1);
    expect(debtors({ search: "ali" }).total).toBe(0);
  });
});

/** Columns that by their name could be a card and never are (ORTAK section 17). */
const DOCUMENT = "the record the money or the paper came from, never a card";
const EXEMPT = {
  "access_scope_assignment.value_id": "no program has users or their scopes",
  "billingschedule_accrual.source_id": DOCUMENT,
  "billingschedule_charge.base_id": DOCUMENT,
  "billingschedule_due_override.source_id": DOCUMENT,
  "billingschedule_plan.source_id": DOCUMENT,
  "billingschedule_schedule.source_id": DOCUMENT,
  "commercialdocument_document.origin_id": DOCUMENT,
  "commercialdocument_line.origin_id": DOCUMENT,
  "print_job.source_id": DOCUMENT,
  "treasury_account.owner_id": "a staff member's own till",
  "treasury_deposit.source_id": DOCUMENT,
  "treasury_expected_receipt.source_id": DOCUMENT,
  "treasury_movement.source_id": DOCUMENT,
  "trip_deposit.source_id": "the contract, the reservation or the deal",
  "vehicle_damage_mark.source_id": "the card or the handover it was marked on",
} as const;

describe("two cards of one customer (ORTAK section 17)", () => {
  it("are found by their name and phone", () => {
    const trip = openTrip();
    const veli = trip.customer("Veli Can", { opening_balance: tl(10) });
    // A card that is no customer (the gallery's own share) is never offered.
    trip.engine().services.party.contacts.save({
      kind: "other",
      name: "Veli Can",
    });
    const find = (input: object) =>
      trip.call<Row[]>("party.duplicates.find", input);
    expect(find({ name: "Veli Can" })).toEqual([
      expect.objectContaining({ id: veli.id, balance: tl(10) }),
    ]);
    expect(find({ phone: veli["phone"], exclude: veli.id })).toEqual([]);
  });

  // Every table of the chain, a later module's too: a package without its face in
  // `services.ts` `moveCard`, or a new column that names a customer, fails here.
  it("moves every column that names a customer", () => {
    const trip = openTrip();
    const { data, services } = trip.engine();
    const { checked, problems } = auditPartyMerge({
      data,
      party: services.party,
      newCard: () => {
        const customer = trip.customer("Veli Can");
        const account = services.party.accounts.get(customer.id as never);
        return {
          "party.contact": (account as { contactId: string }).contactId,
          "party.account": customer.id,
        };
      },
      exempt: EXEMPT,
    });
    expect(problems).toEqual([]);
    expect(checked).toEqual(
      expect.arrayContaining([
        "trip_rental_contract.account_id (party.account)",
        "trip_rental_driver.contact_id (party.contact)",
        "trip_stock_share.account_id (party.account)",
      ])
    );
  }, 30_000);

  it("become one with both risks, the licence the other had and one row of each", () => {
    const trip = openTrip();
    const keep = trip.customer("Veli Can", {
      risky: true,
      risk_reason: "Geç getirdi",
      id_kind: "tckn",
      id_no: "10000000146",
    });
    const going = trip.customer("Veli C.", {
      risky: true,
      risk_reason: "Hasar",
      id_kind: "passport",
      id_no: "U99",
      passport_country: "Almanya",
      licence_no: "777",
      licence_class: "B",
      opening_balance: tl(100),
    });
    const third = trip.customer("Can Ortak", { kind: "partner" });
    const car = trip.stock({
      ownership: "partnership",
      shares: [
        { partner: keep.id, share: 2_000, invested: tl(10) },
        { partner: going.id, share: 3_000, invested: tl(20) },
      ],
    });
    const other = trip.stock({
      ownership: "partnership",
      shares: [{ partner: going.id, share: 1_000 }],
    });
    const rental = contract(
      trip,
      going,
      trip.vehicle(trip.vehicleClass("Ekonomi"))
    );
    const contactOf = (row: Row): string =>
      (
        trip.engine().services.party.accounts.get(row.id as never) as {
          contactId: string;
        }
      ).contactId;
    const gone = contactOf(going);
    for (const who of [keep, going])
      insert(trip, "trip_rental_driver", {
        contract_id: rental,
        contact_id: contactOf(who),
        role: who === going ? "renter" : "additional",
        id_kind: "tckn",
        id_no: "10000000146",
        address: "Pendik",
        birth_on: "1980-01-01",
        licence_no: "1",
        licence_class: "B",
        licence_issued_on: "2010-01-01",
        eligible: 1,
      });

    expect(
      trip.refusal("party.duplicates.merge", {
        keep: keep.id,
        merge: keep.id,
        version: 1,
      })
    ).toBe("INVALID");
    expect(
      trip.refusal("party.duplicates.merge", {
        keep: keep.id,
        merge: going.id,
        version: 99,
      })
    ).toBe("CONFLICT");
    expect(merge(trip, keep, going)).toMatchObject({
      name: "Veli Can",
      risk_reason: "Geç getirdi · Hasar",
      id_kind: "tckn",
      id_no: "10000000146",
      passport_country: null,
      licence_no: "777",
      balance: tl(100),
    });
    expect(trip.list(CUSTOMER).total).toBe(2);
    expect(trip.get("stock.vehicle", car.id)["shares"]).toEqual([
      { partner: keep.id, share: 5_000, invested: tl(30) },
    ]);
    expect(trip.get("stock.vehicle", other.id)["shares"]).toEqual([
      { partner: keep.id, share: 1_000, invested: 0 },
    ]);
    expect(
      trip.read(
        "SELECT account_id AS id FROM trip_rental_contract WHERE id = ?",
        rental
      )
    ).toEqual([{ id: keep.id }]);
    expect(
      trip.read(
        "SELECT contact_id AS id FROM trip_rental_driver WHERE deleted_at IS NULL"
      )
    ).toEqual([{ id: contactOf(keep) }]);
    expect(findPartyReferences(trip.engine().data.db, gone)).toEqual([]);
    // The one that stays may have none of it, and the two may say the same.
    merge(trip, third, keep);
    expect(trip.get(CUSTOMER, third.id)).toMatchObject({
      risky: true,
      risk_reason: "Geç getirdi · Hasar",
      id_no: "10000000146",
    });
  });

  it("merges a card that is no customer without a row of ours", () => {
    const trip = openTrip();
    const { party } = trip.engine().services;
    const [keepId, mergeId] = ["A", "B"].map(
      (name) => party.contacts.save({ kind: "other", name }).id
    ) as [never, never];
    party.accounts.ensure(keepId);
    party.accounts.ensure(mergeId);
    party.contacts.merge({ keepId, mergeId, mergeVersion: 1 });
    expect(party.contacts.get(mergeId)).toBeNull();
  });
});

describe("a contract's deductible (section 3.4/10)", () => {
  it("is only on casco and only for a renter who is no consumer", () => {
    const trip = openTrip();
    const renter = trip.customer("Kiracı");
    const car = trip.vehicle(trip.vehicleClass("Ekonomi"));
    const write = (renter_is_consumer: number, cover_kind: string) => () =>
      contract(trip, renter, car, {
        renter_is_consumer,
        cover_kind,
        cover_deductible: tl(5_000),
      });
    expect(write(0, "kasko")).not.toThrow();
    expect(write(1, "kasko")).toThrow(/CHECK/);
    expect(write(0, "own_cover")).toThrow(/CHECK/);
    expect(write(1, "own_cover")).toThrow(/CHECK/);
  });
});
