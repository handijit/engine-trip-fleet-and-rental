/** The names other packages' rows call the engine's records by (`source_type`, `entity_type`). */
const TRIP_RECORD_TYPES = Object.freeze({
  vehicle: "trip.vehicle",
  vehicleExpense: "trip.vehicle_expense",
  stockVehicle: "trip.stock_vehicle",
} as const);

/** A state's colour on the screens (`ux/trip-fleet-and-rental.md` sections 1.2 and 2.2). */
type Tone = "info" | "warning" | "success" | "danger" | "neutral";

export type { Tone };
export { TRIP_RECORD_TYPES };
