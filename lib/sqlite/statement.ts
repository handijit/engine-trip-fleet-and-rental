import type { StatementSource } from "@handijitcom/domain-party";
import { TRIP_RECORD_TYPES } from "@handijitcom/engine-trip-fleet-and-rental";

const named =
  (document: string): StatementSource =>
  (documentId, row) => ({
    document,
    documentId,
    number: row.documentLabel,
    label: row.documentLabel,
  });

/** How a statement names the rows the engine's own records wrote, and what a row opens. */
const STATEMENT_SOURCES = new Map([
  [TRIP_RECORD_TYPES.stockVehicle, named("purchase")],
  [TRIP_RECORD_TYPES.vehicleExpense, named("purchase")],
  [TRIP_RECORD_TYPES.contract, named("contract")],
  [TRIP_RECORD_TYPES.reservation, named("reservation")],
  [TRIP_RECORD_TYPES.chargeback, named("chargeback")],
  [TRIP_RECORD_TYPES.depositCapture, named("depositCapture")],
  [TRIP_RECORD_TYPES.deal, named("deal")],
  [TRIP_RECORD_TYPES.dealShare, named("dealShare")],
  ["billingschedule.accrual", named("accrual")],
]);

export { STATEMENT_SOURCES };
