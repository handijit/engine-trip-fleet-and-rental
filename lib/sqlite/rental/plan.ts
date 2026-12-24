import {
  addMinutes,
  checkAvailability,
  checkDriver,
  classFree,
  freeVehicles,
  tripError,
  VEHICLE_CLASS,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type {
  Answer,
  DriverFacts,
  DriverLimits,
  Range,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { EngineError } from "@handijitcom/engine-kit";
import type { RecordServiceRow } from "@handijitcom/engine-kit";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { eligibilityText } from "../contracts";
import { day, id, wallTime } from "../input";
import { quoteRental } from "../quote";
import { CARD_JOINS, plateSql } from "../vehicle-card";
import { EVERY_ROW } from "../search";
import type { TripWorld } from "../world";

/** The most days the calendar shows at once. */
const MAX_GRID_DAYS = 62;
const DAY_MINUTES = 1_440;

type VehicleRow = {
  readonly id: string;
  readonly classId: string;
  readonly plate: string;
  readonly title: string;
  readonly status: string;
  readonly backAt: string | null;
};

/** Throws when a range cannot be booked, with what is in the way. */
const refuseBusy = (answer: Answer, isForPlate: boolean): void => {
  if (answer.isFree) return;
  const { reason, conflicts } = answer;
  if (reason === "classFull")
    throw tripError(
      "BLOCKED",
      isForPlate
        ? "Bu araç boş ama sınıfın öteki rezervasyonlarına araç kalmıyor."
        : "Bu sınıfta o tarihlerde boş araç yok.",
      undefined,
      { reason }
    );
  throw tripError(
    "CONFLICT",
    reason === "vehicleOff"
      ? "Bu araç o tarihlerde bakımda, hasarlı ya da hizmet dışı."
      : "Bu araç o tarihlerde başka bir kiralamada ya da rezervasyonda.",
    "vehicle",
    { reason, conflicts: [...conflicts] }
  );
};

/** What a class asks of its drivers. */
const limitsOf = (vehicleClass: RecordServiceRow): DriverLimits => ({
  minAge: vehicleClass["min_driver_age"] as number,
  minLicenceYears: vehicleClass["min_licence_years"] as number,
});

/** The classes in use whose rules a driver keeps, for the one who may not take the class asked. */
const suitableClasses = (
  world: TripWorld,
  driver: DriverFacts,
  pickupOn: string
): string[] =>
  world
    .record(VEHICLE_CLASS.id)
    .list({
      search: "",
      filters: { active: true },
      sort: { field: "name", direction: "asc" },
      offset: 0,
      limit: EVERY_ROW,
    })
    .rows.filter(
      (row) => checkDriver(driver, limitsOf(row), pickupOn).isEligible
    )
    .map((row) => row["name"] as string);

const classOf = (world: TripWorld, vehicleClass: string): RecordServiceRow => {
  const row = world.record(VEHICLE_CLASS.id).get(vehicleClass);
  if (row === null)
    throw tripError("NOT_FOUND", "Araç sınıfı bulunamadı.", "vehicleClass");
  return row;
};

const range = z
  .object({ startsAt: wallTime, endsAt: wallTime })
  .refine(({ startsAt, endsAt }) => endsAt > startsAt, {
    path: ["endsAt"],
    message: "Dönüş alıştan sonra olmalı.",
  });

/** The plan of the fleet: who has which vehicle, what is free and what it would cost. */
const planOperations = (world: TripWorld): OperationTable => {
  const { data, fleet, operations, wallNow } = world;
  const vehicles = (vehicleClass: string | null): VehicleRow[] =>
    data.db
      .prepare(
        `SELECT t.id AS id, t.class_id AS classId, ${plateSql("o.code")} AS plate,
           TRIM(p.make || ' ' || p.model) AS title, t.status AS status, t.status_until AS backAt
         FROM trip_vehicle t ${CARD_JOINS}
         WHERE t.deleted_at IS NULL AND t.status <> 'sold' AND t.class_id IS NOT NULL
           AND (?1 IS NULL OR t.class_id = ?1) ORDER BY o.code_key`
      )
      .all(vehicleClass) as VehicleRow[];

  return operationTable(operations, "rental", {
    "rental.availability.grid": operation({
      input: z.object({
        from: day,
        days: z.number().int().min(1).max(MAX_GRID_DAYS),
        vehicleClass: id.nullable().default(null),
      }),
      run: ({ from, days, vehicleClass }) => {
        const startsAt = `${from}T00:00`;
        const endsAt = addMinutes(startsAt, days * DAY_MINUTES);
        const rows = vehicles(vehicleClass);
        const lines = data.db
          .prepare(
            `SELECT l.id AS id, l.contract_id AS record, l.vehicle_id AS vehicle,
               l.starts_at AS startsAt, COALESCE(l.returned_at, l.ends_at) AS endsAt,
               l.status AS status, c.code AS code, n.name AS name
             FROM trip_rental_line l JOIN trip_rental_contract c ON c.id = l.contract_id
             JOIN party_account a ON a.id = c.account_id JOIN party_contact n ON n.id = a.contact_id
             WHERE l.deleted_at IS NULL AND l.status <> 'cancelled' AND l.starts_at < ?1
               AND (COALESCE(l.returned_at, l.ends_at) > ?2 OR l.status = 'out')
             ORDER BY l.starts_at, l.id`
          )
          .all(endsAt, startsAt) as {
          id: string;
          record: string;
          vehicle: string;
          startsAt: string;
          endsAt: string;
          status: string;
          code: string;
          name: string;
        }[];
        const reservations = data.db
          .prepare(
            `SELECT r.id AS id, r.vehicle_id AS vehicle, r.class_id AS classId,
               r.pickup_at AS startsAt, r.return_at AS endsAt, r.status AS status,
               r.code AS code, r.contact_name AS name
             FROM trip_reservation r
             WHERE r.deleted_at IS NULL AND r.status IN ('pending', 'confirmed')
               AND r.pickup_at < ?1 AND r.return_at > ?2 AND (?3 IS NULL OR r.class_id = ?3)
             ORDER BY r.pickup_at, r.id`
          )
          .all(endsAt, startsAt, vehicleClass) as {
          id: string;
          vehicle: string | null;
          classId: string;
          startsAt: string;
          endsAt: string;
          status: string;
          code: string;
          name: string;
        }[];
        const now = wallNow();
        const shown = new Set(rows.map((row) => row.id));
        return {
          from,
          days,
          vehicles: rows,
          items: [
            ...lines
              .filter(({ vehicle }) => shown.has(vehicle))
              .map((line) => ({
                ...line,
                type: "contract" as const,
                // A vehicle still out takes its place until it is back.
                endsAt:
                  line.status === "out" && line.endsAt < now
                    ? now
                    : line.endsAt,
                isLate: line.status === "out" && line.endsAt < now,
              })),
            ...reservations.map((reservation) => ({
              ...reservation,
              record: reservation.id,
              type: "reservation" as const,
              isLate: false,
            })),
            ...rows
              .filter(
                ({ status, backAt }) =>
                  status !== "available" &&
                  (backAt === null || backAt > startsAt)
              )
              .map(({ id: vehicle, status, backAt }) => ({
                id: `off:${vehicle}`,
                type: "off" as const,
                record: vehicle,
                vehicle,
                startsAt,
                endsAt: backAt !== null && backAt < endsAt ? backAt : endsAt,
                status,
                code: "",
                name: "",
                isLate: false,
              })),
          ],
        };
      },
    }),
    "rental.availability.check": operation({
      input: z.object({
        vehicleClass: id,
        vehicle: id.nullable().default(null),
        startsAt: wallTime,
        endsAt: wallTime,
        except: id.optional(),
      }),
      run: ({ vehicleClass, vehicle, startsAt, endsAt, except }) => {
        range.parse({ startsAt, endsAt });
        const plan = fleet.planOf(vehicleClass, { startsAt, endsAt });
        const request = {
          startsAt,
          endsAt,
          ...(except === undefined ? {} : { except }),
        };
        const cards = new Map(
          vehicles(vehicleClass).map((row) => [row.id, row])
        );
        const free = classFree(request, plan);
        return {
          answer: checkAvailability({ ...request, vehicleId: vehicle }, plan),
          classFree: free,
          vehicles:
            free <= 0
              ? []
              : freeVehicles(request, plan).map((each) => {
                  const { plate, title } = cards.get(each) as VehicleRow;
                  return { id: each, plate, title };
                }),
        };
      },
    }),
    // "Müsaitlik sor": what a caller asks on the phone, every class with its place and its price.
    "rental.availability.ask": operation({
      // `except`: the reservation or rental being written does not stand in its own way.
      input: range.and(z.object({ except: id.optional() })),
      run: ({ startsAt, endsAt, except }: Range & { except?: string }) =>
        world
          .record(VEHICLE_CLASS.id)
          .list({
            search: "",
            filters: { active: true },
            sort: { field: "name", direction: "asc" },
            offset: 0,
            limit: EVERY_ROW,
          })
          .rows.map((row) => {
            const plan = fleet.planOf(row.id, { startsAt, endsAt });
            const quote = tryQuote(world, {
              vehicleClass: row.id,
              startsAt,
              endsAt,
              extras: [],
            });
            return {
              id: row.id,
              name: row["name"],
              vehicleCount: plan.vehicles.length,
              free: Math.max(
                0,
                classFree(
                  {
                    startsAt,
                    endsAt,
                    ...(except === undefined ? {} : { except }),
                  },
                  plan
                )
              ),
              days: quote?.days ?? null,
              total: quote?.total ?? null,
            };
          }),
    }),
    "rental.eligibility.check": operation({
      input: z.object({
        vehicleClass: id,
        birthOn: day.nullable(),
        licenceClass: z.string().max(30),
        licenceIssuedOn: day.nullable(),
        licenceValidUntil: day.nullable().default(null),
        pickupOn: day,
      }),
      run: ({ vehicleClass, pickupOn, ...driver }) => {
        const limits = limitsOf(classOf(world, vehicleClass));
        const answer = checkDriver(driver, limits, pickupOn);
        return {
          ...answer,
          text: eligibilityText(answer, limits),
          suitable: answer.isEligible
            ? []
            : suitableClasses(world, driver, pickupOn),
        };
      },
    }),
  });
};

/** A price when the list has one; a rental may be booked before its prices are written. */
const tryQuote = (
  world: TripWorld,
  request: Parameters<typeof quoteRental>[1]
): ReturnType<typeof quoteRental> | null => {
  try {
    return quoteRental(world, request);
  } catch (error) {
    if (error instanceof EngineError && error.code === "INVALID") return null;
    throw error;
  }
};

export {
  classOf,
  limitsOf,
  planOperations,
  refuseBusy,
  suitableClasses,
  tryQuote,
};
