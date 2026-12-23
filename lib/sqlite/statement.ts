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

type Books = Pick<TripWorld, "data" | "hooks" | "services">;

/**
 * What the account paid ahead for its other rentals and sales and no debt of theirs has used yet,
 * by the movement it came with, less what was given back: it stands on their papers alone. A
 * record that ended leaves none: what is over there is the customer's credit.
 */
const heldElsewhere = (
  { data, hooks, services: { party } }: Books,
  accountId: string,
  own: readonly SourceRef[]
): ReadonlyMap<string, Kurus> => {
  const ownIds = new Set(own.map(({ id }) => id));
  const paidFor = data.db.prepare(
    `SELECT m.party_movement_id AS id, m.amount AS paid,
       m.amount - COALESCE((SELECT SUM(a.amount) FROM party_allocation a
         JOIN party_movement p ON p.id = a.debit_id AND p.kind = 'payment'
         WHERE a.credit_id = m.party_movement_id AND a.reversed_by IS NULL AND a.reversal_of IS NULL), 0) AS kept
     FROM treasury_movement m
     JOIN json_each(?1) r ON m.source_type = r.value ->> 'type' AND m.source_id = r.value ->> 'id'
     WHERE m.party_account_id = ?2 AND m.amount > 0 AND m.reversed_by IS NULL AND m.reversal_of IS NULL
     ORDER BY m.date DESC, m.id DESC`
  );
  const held = new Map<string, Kurus>();
  for (const refs of hooks.advances.flatMap((of) => of(accountId))) {
    if (refs.some(({ id }) => ownIds.has(id))) continue;
    const rows = paidFor.all(JSON.stringify(refs), accountId) as {
      id: string;
      paid: number;
      kept: number;
    }[];
    const debt = refs
      .flatMap(({ type, id }) =>
        party.ledger.sourceDebts({ sourceType: type, sourceId: id })
      )
      .reduce((sum, { movement }) => sum + movement.amount, 0);
    // The first money is used first: what waits is of the last.
    let ahead = rows.reduce((sum, { paid }) => sum + paid, -debt);
    for (const { id, kept } of rows) {
      const waits = Math.max(0, Math.min(ahead, kept));
      held.set(id, waits as Kurus);
      ahead -= waits;
    }
  }
  return held;
};

/**
 * The debt line a customer's paper ends with (ORTAK section 17): what was owed before, the
 * paper's own amount, what was paid for it and what is owed now.
 */
const debtLine = (
  world: Books,
  accountId: string,
  document: number,
  own: readonly SourceRef[]
): AccountLine => {
  const { party, treasury } = world.services;
  const held = heldElsewhere(world, accountId, own);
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
      heldOf: ({ id }) => held.get(id) ?? (0 as Kurus),
    }
  );
};

export { debtLine, STATEMENT_SOURCES };
