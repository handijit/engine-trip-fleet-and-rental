import type { Kurus } from "@handijitcom/decimal";
import { accountLine } from "@handijitcom/domain-party";
import type {
  AccountId,
  AccountLine,
  StatementSource,
} from "@handijitcom/domain-party";
import { customerStatement } from "@handijitcom/domain-party/sqlite";
import { TRIP_RECORD_TYPES } from "@handijitcom/engine-trip-fleet-and-rental";

import type { SourceRef } from "./money-source";
import type { TripWorld } from "./world";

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

/**
 * The debt line a customer's paper ends with (ORTAK section 17): what was owed before, the
 * paper's own amount, what was paid for it and what is owed now.
 */
const debtLine = (
  { services: { party, treasury } }: Pick<TripWorld, "services">,
  accountId: string,
  document: number,
  own: readonly SourceRef[]
): AccountLine => {
  const paidFor = new Set(
    own.flatMap(({ type, id }) =>
      treasury
        .movements({ sourceType: type, sourceId: id })
        .rows.map(({ partyMovementId }) => partyMovementId as string)
    )
  );
  return accountLine(
    customerStatement(
      { ledger: party.ledger, sources: STATEMENT_SOURCES },
      accountId as AccountId,
      {}
    ),
    {
      document: document as Kurus,
      own: own.map(({ id }) => id),
      isOwnPayment: ({ id }) => paidFor.has(id),
    }
  );
};

export { debtLine, STATEMENT_SOURCES };
