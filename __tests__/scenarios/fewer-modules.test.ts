import {
  defineTripProgram,
  MODULE_LIST,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type { AccountId } from "@handijitcom/domain-party";
import type { Kurus } from "@handijitcom/decimal";
import { describe, expect, it } from "vitest";

import { DAY, openTrip, tl } from "../support/trip";
import type { Row } from "../support/trip";

/** A program without some modules, and without what needs them. */
const without = (...left: readonly string[]) =>
  openTrip({
    program: defineTripProgram({
      id: "az",
      name: "Az",
      glyph: "program-frame",
      modules: MODULE_LIST.filter((module) => !left.includes(module)),
    }),
  });

describe("a program with fewer modules", () => {
  it("of a gallery has vehicles of no class, and their printouts", () => {
    const trip = without("rates", "rental", "charges");
    const card = trip.add("vehicles.vehicle", {
      plate: "34 ABC 123",
      make: "Fiat",
      model: "Egea",
    });
    expect(trip.text(trip.print("vehicle-card", card.id).html)).toContain(
      "Fiat Egea"
    );
    const foreign = trip.stock({ plate: "B AB 1234", is_foreign_plate: true });
    expect(trip.get("stock.vehicle", foreign.id)).toMatchObject({
      plate: "BAB1234",
      is_foreign_plate: true,
    });
  });

  it("of a gallery has no report of deposits, a rental fleet has", () => {
    const asked = { id: "deposits", request: { filters: {} } };
    expect(
      without("rates", "rental", "charges").refusal(
        "dashboard.report.page",
        asked
      )
    ).toBe("NOT_FOUND");
    expect(
      without("stock", "deals", "wanted").call("dashboard.report.page", asked)
    ).toMatchObject({ rows: [] });
  });

  it("of a rental fleet has no stock to print or to list", () => {
    const trip = without("stock", "deals", "wanted");
    const clio = trip.vehicle(trip.vehicleClass("Ekonomi"));
    expect(trip.print("plate-label", clio.id).widthMm).toBe(60);
    const refusal = (output: string) =>
      trip.refusal("outputs.render", { output, record: "yok" });
    expect(refusal("plate-label")).toBe("NOT_FOUND");
    expect(refusal("price-card")).toBe("NOT_FOUND");
    expect(() => trip.refusal("stock.vehicle:list", {})).toThrow("kapalı");
  });

  it("of nothing but the core has no paper to print", () => {
    const trip = without(
      "party",
      "staff",
      "billing",
      "vehicles",
      "upkeep",
      "rates",
      "stock",
      "wanted",
      "deals",
      "rental",
      "charges"
    );
    for (const output of ["account-statement", "vehicle-card"])
      expect(trip.refusal("outputs.render", { output, record: "yok" })).toBe(
        "NOT_FOUND"
      );
  });

  it("without files has no records of them", () => {
    expect(() =>
      without("attachments").answer("attachment-records", {})
    ).toThrow("Unknown channel");
  });
});

describe("what the till's half stands on", () => {
  it("writes a customer's collection to the account and an invoice with the card's phone", () => {
    const trip = openTrip();
    const veli: Row = trip.customer("Veli Can", { opening_balance: tl(500) });
    const {
      services: { documents, treasury },
    } = trip.engine();
    treasury.recordMovement({
      kind: "collection",
      accountId: treasury.accountFor({ method: "cash" }).id,
      amount: tl(200) as Kurus,
      date: DAY as never,
      method: "cash",
      partyAccountId: veli.id as AccountId,
    } as never);
    expect(trip.balance(veli)).toBe(tl(300));
    expect(
      documents.createDraft({
        type: "sales_invoice",
        date: DAY,
        accountId: veli.id,
        lines: [],
      } as never)
    ).toMatchObject({ party: { name: "Veli Can" } });
  });
});
