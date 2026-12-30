/** The names other packages' rows call the engine's records by (`source_type`, `entity_type`). */
const TRIP_RECORD_TYPES = Object.freeze({
  vehicle: "trip.vehicle",
  vehicleExpense: "trip.vehicle_expense",
  stockVehicle: "trip.stock_vehicle",
  reservation: "trip.reservation",
  contract: "trip.rental_contract",
  handover: "trip.handover",
  notice: "trip.rental_notice",
  chargeback: "trip.chargeback",
  deposit: "trip.deposit",
  /** One cut from a deposit held off the account, by the treasury's own step. */
  depositCapture: "trip.deposit_capture",
  appraisal: "trip.appraisal",
  wanted: "trip.wanted",
  deal: "trip.deal",
  /** What a sale leaves to a partner or to the vehicle's owner. */
  dealShare: "trip.deal_distribution",
  /** A debt written on a customer's account by hand ("Borç yaz"); the ledger keeps it alone. */
  charge: "trip.charge",
} as const);

/** A state's colour on the screens (`ux/trip-fleet-and-rental.md` sections 1.2 and 2.2). */
type Tone = "info" | "warning" | "success" | "danger" | "neutral";

/** A record of the engine by its type and id, as another package's row names it. */
type SourceRef = { readonly type: string; readonly id: string };

export type { SourceRef, Tone };
export { TRIP_RECORD_TYPES };
