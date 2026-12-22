import { addMinutes } from "./wall-time";

/** A stretch of the wall clock, its end not in it (`[startsAt, endsAt)`). */
type Range = { readonly startsAt: string; readonly endsAt: string };

/** The states of a vehicle that is not rented to anyone (`trip_vehicle.status`). */
type FleetStatus =
  "available" | "maintenance" | "damaged" | "out_of_service" | "sold";

/** A vehicle of a class, as the plan sees it. */
type FleetVehicle = {
  readonly id: string;
  readonly status: FleetStatus;
  /** The moment a vehicle in maintenance is back; null: not known. */
  readonly backAt: string | null;
};

/**
 * What takes a vehicle or a place of its class: a rental's line, or a reservation, which names a
 * plate or (`vehicleId` null) any vehicle of the class.
 */
type Booking = Range & {
  readonly id: string;
  readonly vehicleId: string | null;
  /** The vehicle is with the renter now: a late one is not free when its time is up. */
  readonly isOut: boolean;
};

/** One class's plan over which every question is answered. */
type ClassPlan = {
  readonly vehicles: readonly FleetVehicle[];
  readonly bookings: readonly Booking[];
  /** Now on the wall clock. */
  readonly now: string;
  /** The minutes a vehicle is made ready in after a rental (`rental.prepMinutes`). */
  readonly prepMinutes: number;
};

/** What is asked for: a range, a plate or any of the class, and the booking being changed. */
type Request = Range & {
  readonly vehicleId: string | null;
  readonly except?: string;
};

type Answer =
  | { readonly isFree: true }
  | {
      readonly isFree: false;
      /** `vehicleOff`: not in service then; `vehicleBusy`: booked; `classFull`: none left. */
      readonly reason: "vehicleOff" | "vehicleBusy" | "classFull";
      /** The bookings in the way, of the plate asked for. */
      readonly conflicts: readonly string[];
    };

const overlaps = (one: Range, other: Range): boolean =>
  one.startsAt < other.endsAt && other.startsAt < one.endsAt;

const later = (one: string, other: string): string =>
  one > other ? one : other;

/** What a booking really takes: a vehicle still out lasts until now, and each is made ready after. */
const takenBy = (booking: Booking, { now, prepMinutes }: ClassPlan): Range => ({
  startsAt: booking.startsAt,
  endsAt: addMinutes(
    booking.isOut ? later(booking.endsAt, now) : booking.endsAt,
    prepMinutes
  ),
});

/** A request with the time its own vehicle is made ready in. */
const wanted = (request: Range, { prepMinutes }: ClassPlan): Range => ({
  startsAt: request.startsAt,
  endsAt: addMinutes(request.endsAt, prepMinutes),
});

/** Whether a vehicle is in service over a range: one in maintenance is from the day it is back. */
const isInService = (vehicle: FleetVehicle, range: Range): boolean =>
  vehicle.status === "available" ||
  (vehicle.status === "maintenance" &&
    vehicle.backAt !== null &&
    vehicle.backAt <= range.startsAt);

/** The bookings of one plate a range meets. */
const conflictsOf = (
  vehicleId: string,
  request: Omit<Request, "vehicleId">,
  plan: ClassPlan
): readonly Booking[] => {
  const range = wanted(request, plan);
  return plan.bookings.filter(
    (booking) =>
      booking.vehicleId === vehicleId &&
      booking.id !== request.except &&
      overlaps(takenBy(booking, plan), range)
  );
};

/**
 * How many vehicles of the class nobody has at the worst moment of a range (engine document
 * section 3.4/1): the vehicles in service, less those booked by their plate, less the bookings
 * without one. Below zero the class is sold twice.
 */
const classFree = (
  request: Omit<Request, "vehicleId">,
  plan: ClassPlan
): number => {
  const range = wanted(request, plan);
  const taken = plan.bookings
    .filter(({ id }) => id !== request.except)
    .map((booking) => ({ ...takenBy(booking, plan), of: booking.vehicleId }))
    .filter((booking) => overlaps(booking, range));
  // The count only falls where something starts or a vehicle goes: those moments are enough.
  const moments = [
    range.startsAt,
    ...taken
      .map(({ startsAt }) => startsAt)
      .filter((startsAt) => startsAt > range.startsAt),
  ];
  return Math.min(
    ...moments.map((at) => {
      const instant = { startsAt: at, endsAt: addMinutes(at, 1) };
      const now = taken.filter((booking) => overlaps(booking, instant));
      const booked = new Set(now.map(({ of }) => of));
      return (
        plan.vehicles.filter(
          (vehicle) => isInService(vehicle, instant) && !booked.has(vehicle.id)
        ).length - now.filter(({ of }) => of === null).length
      );
    })
  );
};

/** Whether a range can be booked, for a plate or for any vehicle of the class. */
const checkAvailability = (request: Request, plan: ClassPlan): Answer => {
  if (request.vehicleId !== null) {
    const vehicle = plan.vehicles.find(({ id }) => id === request.vehicleId);
    if (vehicle === undefined || !isInService(vehicle, request))
      return { isFree: false, reason: "vehicleOff", conflicts: [] };
    const conflicts = conflictsOf(vehicle.id, request, plan);
    if (conflicts.length > 0)
      return {
        isFree: false,
        reason: "vehicleBusy",
        conflicts: conflicts.map(({ id }) => id),
      };
  }
  // A plate that is free may still be the last one a booking without a plate waits for.
  return classFree(request, plan) > 0
    ? { isFree: true }
    : { isFree: false, reason: "classFull", conflicts: [] };
};

/**
 * The plates a range may be given, the best first: the one whose last rental ends closest before
 * it, so the long gaps stay whole for the next booking; then by the order of the fleet.
 */
const freeVehicles = (
  request: Omit<Request, "vehicleId">,
  plan: ClassPlan
): readonly string[] => {
  const endBefore = (vehicleId: string): string =>
    plan.bookings
      .filter(
        (booking) =>
          booking.vehicleId === vehicleId &&
          booking.id !== request.except &&
          booking.startsAt < request.startsAt
      )
      .reduce(
        (last, booking) => later(last, takenBy(booking, plan).endsAt),
        ""
      );
  return plan.vehicles
    .filter(
      (vehicle) =>
        isInService(vehicle, request) &&
        conflictsOf(vehicle.id, request, plan).length === 0
    )
    .map(({ id }) => ({ id, end: endBefore(id) }))
    .sort((one, other) =>
      one.end === other.end ? 0 : one.end > other.end ? -1 : 1
    )
    .map(({ id }) => id);
};

/**
 * Whether a rental may last until a later end: only what it adds is asked, so a plan that was
 * already full before does not refuse it for days it has.
 */
const checkExtension = (
  booking: Booking & { readonly vehicleId: string },
  endsAt: string,
  plan: ClassPlan
): Answer =>
  endsAt <= booking.endsAt
    ? { isFree: true }
    : checkAvailability(
        {
          vehicleId: booking.vehicleId,
          startsAt: booking.endsAt,
          endsAt,
          except: booking.id,
        },
        plan
      );

export type {
  Answer,
  Booking,
  ClassPlan,
  FleetStatus,
  FleetVehicle,
  Range,
  Request,
};
export { checkAvailability, checkExtension, classFree, freeVehicles, overlaps };
