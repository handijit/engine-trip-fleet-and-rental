import type { DataContext } from "@handijitcom/data/sqlite";
import type {
  Booking,
  ClassPlan,
  FleetVehicle,
  Range,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { addMinutes } from "@handijitcom/engine-trip-fleet-and-rental";

import type { TripWorld } from "./world";

/** The vehicles and what they are booked for, as the pure rules (`shared/rules`) read them. */
type Fleet = {
  /** One class's vehicles and every booking that may meet a range. */
  readonly planOf: (classId: string, range: Range) => ClassPlan;
  /** The open rental lines of one vehicle that meet a range. */
  readonly linesOf: (vehicleId: string, range: Range) => readonly Booking[];
  /** What a vehicle is still promised to from now on: rented out, or booked by its plate. */
  readonly promisesOf: (vehicleId: string) => readonly Booking[];
};

/** What a rental line may still take after its planned end: a late one is read until now. */
const LINE = `SELECT l.id AS id, l.vehicle_id AS vehicleId, l.starts_at AS startsAt,
    l.ends_at AS endsAt, l.status = 'out' AS isOut
  FROM trip_rental_line l
  WHERE l.deleted_at IS NULL AND l.status IN ('reserved', 'out') AND l.starts_at < ?1
    AND (l.ends_at > ?2 OR l.status = 'out')`;
const RESERVED = `SELECT r.id AS id, r.vehicle_id AS vehicleId, r.pickup_at AS startsAt,
    r.return_at AS endsAt, 0 AS isOut
  FROM trip_reservation r
  WHERE r.deleted_at IS NULL AND r.status IN ('pending', 'confirmed') AND r.pickup_at < ?1
    AND r.return_at > ?2`;
const RESERVATION = `${RESERVED} AND r.class_id = ?3`;
const NO_END = "9999-12-31T23:59";

type BookingRow = Omit<Booking, "isOut"> & { readonly isOut: number };

const createFleet = (
  { db }: Pick<DataContext, "db">,
  { setting, wallNow }: Pick<TripWorld, "setting" | "wallNow">
): Fleet => {
  const bookings = (sql: string, ...params: string[]): Booking[] =>
    (db.prepare(sql).all(...params) as BookingRow[]).map((row) => ({
      ...row,
      isOut: row.isOut === 1,
    }));
  /** The range a query asks for: wider by the time a vehicle is made ready in. */
  const bounds = ({ startsAt, endsAt }: Range): [string, string] => {
    const prep = setting("rental.prepMinutes");
    return [addMinutes(endsAt, prep), addMinutes(startsAt, -prep)];
  };
  const linesOf: Fleet["linesOf"] = (vehicleId, { startsAt, endsAt }) =>
    bookings(
      `${LINE} AND l.vehicle_id = ?3 ORDER BY l.starts_at`,
      endsAt,
      startsAt,
      vehicleId
    );
  return {
    planOf: (classId, range) => ({
      vehicles: db
        .prepare(
          `SELECT v.id AS id, v.status AS status, v.status_until AS backAt
           FROM trip_vehicle v JOIN asset_object o ON o.id = v.object_id
           WHERE v.class_id = ? AND v.deleted_at IS NULL AND v.status <> 'sold'
           ORDER BY o.code_key`
        )
        .all(classId) as FleetVehicle[],
      bookings: [
        ...bookings(
          `${LINE} AND l.vehicle_id IN (SELECT id FROM trip_vehicle WHERE class_id = ?3)`,
          ...bounds(range),
          classId
        ),
        ...bookings(RESERVATION, ...bounds(range), classId),
      ],
      now: wallNow(),
      prepMinutes: setting("rental.prepMinutes"),
    }),
    linesOf,
    promisesOf: (vehicleId) => [
      ...linesOf(vehicleId, { startsAt: wallNow(), endsAt: NO_END }),
      ...bookings(
        `${RESERVED} AND r.vehicle_id = ?3`,
        NO_END,
        wallNow(),
        vehicleId
      ),
    ],
  };
};

export type { Fleet };
export { createFleet };
