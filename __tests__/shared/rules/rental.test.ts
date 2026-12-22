import {
  chargedDays,
  checkDriver,
  deductibleOwed,
  drivesCar,
  hasDeductible,
  isCoverAllowed,
  lateReturn,
  rentalDays,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { describe, expect, it } from "vitest";

const START = "2027-02-26T10:00";

describe("the days of a rental", () => {
  it.each([
    ["2027-02-26T11:00", 120, 1],
    ["2027-02-27T10:00", 120, 1],
    ["2027-02-27T12:00", 120, 1],
    ["2027-02-27T12:01", 120, 2],
    ["2027-02-27T10:01", 0, 2],
    ["2027-03-03T10:00", 120, 5],
  ])("until %s with %i minutes of grace is %i", (end, grace, days) => {
    expect(rentalDays(START, end, grace)).toBe(days);
  });

  it("are the calendar days each starts on, over a month's end", () => {
    expect(chargedDays(START, 4)).toEqual([
      "2027-02-26",
      "2027-02-27",
      "2027-02-28",
      "2027-03-01",
    ]);
  });
});

describe("a late return", () => {
  const rental = { startsAt: START, endsAt: "2027-03-03T10:00" };
  it.each([
    ["2027-03-02T18:00", 0, 0],
    ["2027-03-03T10:00", 0, 0],
    ["2027-03-03T12:00", 120, 0],
    // S01: three hours late, one past the grace.
    ["2027-03-03T13:00", 180, 1],
    ["2027-03-05T13:00", 3_060, 3],
  ])("at %s is %i minutes late and %i days more", (at, minutes, days) => {
    expect(lateReturn(rental, at, 120)).toEqual({
      lateMinutes: minutes,
      extraDays: days,
    });
  });

  it("inside a day already paid for starts no other", () => {
    // Five days are charged; the fifth ends at 10:00, the plan was 04:00.
    const short = { startsAt: START, endsAt: "2027-03-03T04:00" };
    expect(rentalDays(short.startsAt, short.endsAt, 60)).toBe(5);
    expect(lateReturn(short, "2027-03-03T09:00", 60)).toEqual({
      lateMinutes: 300,
      extraDays: 0,
    });
  });
});

describe("a driver", () => {
  const limits = { minAge: 21, minLicenceYears: 1 };
  const driver = {
    birthOn: "2000-03-01",
    licenceClass: "B",
    licenceIssuedOn: "2022-03-01",
    licenceValidUntil: "2032-03-01",
  };
  const check = (more: Partial<typeof driver> | object, on = "2027-03-01") =>
    checkDriver({ ...driver, ...more }, limits, on);

  it("of age with a valid licence may drive", () => {
    expect(check({})).toEqual({
      isEligible: true,
      isBlocked: false,
      issues: [],
    });
    expect(check({ licenceValidUntil: null }).isEligible).toBe(true);
  });

  it("below the company's limits needs a reason", () => {
    // S03: twenty years old, the class asks for 21; the birthday itself is enough.
    expect(check({ birthOn: "2006-03-02" })).toEqual({
      isEligible: false,
      isBlocked: false,
      issues: ["age"],
    });
    expect(check({ birthOn: "2006-03-01" }).isEligible).toBe(true);
    expect(check({ licenceIssuedOn: "2026-03-02" }).issues).toEqual([
      "licenceYears",
    ]);
    expect(check({ birthOn: null })).toMatchObject({
      isBlocked: false,
      issues: ["birthMissing"],
    });
  });

  it("without a licence for a car never drives", () => {
    expect(check({ licenceClass: "A2" })).toMatchObject({
      isBlocked: true,
      issues: ["licenceClass"],
    });
    expect(check({ licenceValidUntil: "2027-02-28" })).toMatchObject({
      isBlocked: true,
      issues: ["licenceExpired"],
    });
    expect(check({ licenceValidUntil: "2027-03-01" }).isEligible).toBe(true);
    expect(check({ licenceClass: "" }).issues).toEqual(["licenceMissing"]);
    expect(check({ licenceIssuedOn: null }).isBlocked).toBe(true);
  });

  it.each([
    ["A2, B", true],
    ["b", true],
    ["C1E", true],
    ["A1/M", false],
    ["F", false],
  ])("holding %s drives a car: %s", (classes, answer) => {
    expect(drivesCar(classes)).toBe(answer);
  });
});

describe("the casco deductible", () => {
  const cover = {
    kind: "kasko",
    isConsumer: false,
    deductible: 5_000,
  } as const;

  it("stands only in a commercial renter's contract under casco", () => {
    expect(isCoverAllowed(cover)).toBe(true);
    expect(isCoverAllowed({ ...cover, isConsumer: true })).toBe(false);
    expect(isCoverAllowed({ ...cover, kind: "own_cover" })).toBe(false);
    expect(isCoverAllowed({ ...cover, deductible: -1 })).toBe(false);
    expect(isCoverAllowed({ ...cover, isConsumer: true, deductible: 0 })).toBe(
      true
    );
    expect(hasDeductible({ kind: "kasko", isConsumer: true })).toBe(false);
  });

  it("is never owed by a consumer, and by no one above the damage", () => {
    expect(deductibleOwed(cover, 12_000)).toBe(5_000);
    expect(deductibleOwed(cover, 3_000)).toBe(3_000);
    expect(deductibleOwed({ ...cover, isConsumer: true }, 12_000)).toBe(0);
  });
});
