import {
  checkAvailability,
  checkExtension,
  classFree,
  freeVehicles,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type {
  Booking,
  ClassPlan,
  FleetVehicle,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { describe, expect, it } from "vitest";

const day = (date: number, time = "10:00"): string =>
  `2027-03-${String(date).padStart(2, "0")}T${time}`;
const vehicle = (id: string, more: Partial<FleetVehicle> = {}) => ({
  id,
  status: "available" as const,
  backAt: null,
  ...more,
});
const booking = (
  id: string,
  vehicleId: string | null,
  from: number,
  to: number,
  isOut = false
): Booking => ({
  id,
  vehicleId,
  startsAt: day(from),
  endsAt: day(to),
  isOut,
});
const plan = (
  bookings: readonly Booking[],
  more: Partial<ClassPlan> = {}
): ClassPlan => ({
  vehicles: [vehicle("a"), vehicle("b")],
  bookings,
  now: day(1),
  prepMinutes: 0,
  ...more,
});
const range = (from: number, to: number) => ({
  startsAt: day(from),
  endsAt: day(to),
});

describe("a plate", () => {
  const busy = plan([booking("r1", "a", 5, 8)]);
  const ask = (from: number, to: number, given = busy, except?: string) =>
    checkAvailability(
      {
        ...range(from, to),
        vehicleId: "a",
        ...(except === undefined ? {} : { except }),
      },
      given
    );

  it("is free up to the moment it is taken and from the moment it is back", () => {
    expect(ask(3, 5)).toEqual({ isFree: true });
    expect(ask(8, 9)).toEqual({ isFree: true });
    expect(ask(7, 9)).toEqual({
      isFree: false,
      reason: "vehicleBusy",
      conflicts: ["r1"],
    });
    expect(ask(4, 10)).toMatchObject({ reason: "vehicleBusy" });
    // The booking being changed is not in its own way.
    expect(ask(7, 9, busy, "r1")).toEqual({ isFree: true });
  });

  it("is made ready before and after", () => {
    const ready = { ...busy, prepMinutes: 60 };
    expect(ask(8, 9, ready)).toMatchObject({ reason: "vehicleBusy" });
    expect(ask(3, 5, ready)).toMatchObject({ reason: "vehicleBusy" });
    expect(
      checkAvailability(
        { vehicleId: "a", startsAt: day(8, "11:00"), endsAt: day(9) },
        ready
      )
    ).toEqual({ isFree: true });
  });

  it("still with its renter is not free when the time is up", () => {
    const late = plan([booking("r1", "a", 5, 8, true)], {
      now: day(9, "15:00"),
    });
    expect(ask(9, 11, late)).toMatchObject({ reason: "vehicleBusy" });
    expect(ask(10, 11, late)).toEqual({ isFree: true });
    // Not late yet, it is taken until the day it was promised for.
    const out = plan([booking("r1", "a", 5, 8, true)], { now: day(6) });
    expect(ask(7, 9, out)).toMatchObject({ reason: "vehicleBusy" });
  });

  it("out of service is not rented; one in maintenance is from the day it is back", () => {
    const off = (more: Partial<FleetVehicle>) =>
      ask(5, 6, plan([], { vehicles: [vehicle("a", more), vehicle("b")] }));
    expect(off({ status: "damaged" })).toMatchObject({ reason: "vehicleOff" });
    expect(off({ status: "maintenance" })).toMatchObject({
      reason: "vehicleOff",
    });
    expect(off({ status: "maintenance", backAt: day(5) })).toEqual({
      isFree: true,
    });
    expect(off({ status: "maintenance", backAt: day(6) })).toMatchObject({
      reason: "vehicleOff",
    });
    expect(
      checkAvailability({ ...range(5, 6), vehicleId: "x" }, busy)
    ).toMatchObject({ reason: "vehicleOff" });
  });
});

describe("a class", () => {
  it("is sold no more often than it has vehicles", () => {
    // S02: the last vehicle for two reservations.
    const one = plan([booking("r1", "a", 5, 8), booking("r2", null, 6, 9)]);
    expect(classFree(range(7, 10), one)).toBe(0);
    expect(
      checkAvailability({ ...range(7, 10), vehicleId: null }, one)
    ).toEqual({ isFree: false, reason: "classFull", conflicts: [] });
    expect(
      checkAvailability({ ...range(9, 10), vehicleId: null }, one)
    ).toEqual({ isFree: true });
    // The free plate is the one the reservation without a plate waits for.
    expect(
      checkAvailability({ ...range(7, 10), vehicleId: "b" }, one)
    ).toMatchObject({ reason: "classFull" });
    expect(classFree({ ...range(7, 10), except: "r2" }, one)).toBe(1);
  });

  it("counts the worst moment, not every booking of the range", () => {
    // One after the other: never more than one at a time.
    const apart = plan([
      booking("r1", null, 5, 6),
      booking("r2", null, 6, 7),
      booking("r3", null, 7, 8),
    ]);
    expect(classFree(range(4, 9), apart)).toBe(1);
  });

  it("does not count a vehicle that is off twice", () => {
    const vehicles = [vehicle("a", { status: "damaged" }), vehicle("b")];
    expect(
      classFree(range(5, 6), plan([booking("r1", "a", 4, 9)], { vehicles }))
    ).toBe(1);
    // Oversold: a vehicle broke down after its class was booked full.
    expect(
      classFree(
        range(5, 6),
        plan([booking("r1", null, 4, 9), booking("r2", null, 4, 9)], {
          vehicles,
        })
      )
    ).toBe(-1);
  });

  it("offers the plate that keeps the long gaps whole", () => {
    const three = plan(
      [
        booking("r1", "a", 1, 2),
        booking("r2", "b", 3, 6),
        booking("r3", "c", 6, 9),
      ],
      { vehicles: [vehicle("a"), vehicle("b"), vehicle("c"), vehicle("d")] }
    );
    expect(freeVehicles(range(6, 8), three)).toEqual(["b", "a", "d"]);
    expect(freeVehicles({ ...range(7, 8), except: "r3" }, three)).toEqual([
      "b",
      "a",
      "c",
      "d",
    ]);
  });
});

describe("an extension", () => {
  const own = booking("r1", "a", 5, 8, true) as Booking & { vehicleId: string };

  it("asks only for the days it adds", () => {
    const next = plan([own, booking("r2", "a", 10, 12)]);
    expect(checkExtension(own, day(10), next)).toEqual({ isFree: true });
    expect(checkExtension(own, day(11), next)).toEqual({
      isFree: false,
      reason: "vehicleBusy",
      conflicts: ["r2"],
    });
    expect(checkExtension(own, day(7), next)).toEqual({ isFree: true });
  });

  it("does not take the class's last vehicle from a reservation", () => {
    const full = plan([
      own,
      booking("r2", "b", 7, 12),
      booking("r3", null, 9, 11),
    ]);
    expect(checkExtension(own, day(10), full)).toMatchObject({
      reason: "classFull",
    });
    expect(checkExtension(own, day(9), full)).toEqual({ isFree: true });
  });
});
