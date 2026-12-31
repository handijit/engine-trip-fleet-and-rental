import type { Kurus } from "@handijitcom/decimal";
import type { AccountId, MovementId } from "@handijitcom/domain-party";
import { tripError } from "@handijitcom/engine-trip-fleet-and-rental";

import { accountName } from "./account";
import type { SourceRef } from "./money-source";
import type { TripWorld } from "./world";

type Books = Pick<TripWorld, "data" | "hooks" | "services">;

/** A record's own money, as its page and its papers say it: never the customer's other debts. */
type OwnMoney = {
  readonly total: number;
  readonly paid: number;
  readonly left: number;
  /** What was paid over the total. */
  readonly back: number;
};

/** A payment that stands for a record whose debt is not written, or no longer is. */
type Taken = {
  readonly id: string;
  readonly number: string | null;
  readonly date: string;
  readonly method: string;
  readonly amount: number;
  /** The account's movement. */
  readonly credit: string;
  /** Our till or bank account it was taken into. */
  readonly from: string;
};

/** The down payments taken for these records that were not taken back, less what was given back of each. */
const downPayments = (
  { services: { party, treasury } }: Pick<TripWorld, "services">,
  refs: readonly SourceRef[]
): Taken[] =>
  refs
    .flatMap(
      ({ type, id }) =>
        treasury.movements({
          sourceType: type,
          sourceId: id,
          kinds: ["down_payment"],
          onlyStanding: true,
        }).rows
    )
    .map((row) => ({
      id: row.id,
      number: row.number,
      date: row.date,
      method: row.method as string,
      amount: party.ledger
        .allocations(row.partyMovementId as MovementId)
        .filter(({ debitId }) => party.ledger.get(debitId)?.kind === "payment")
        .reduce((left, { amount }) => left - amount, row.amount as number),
      credit: row.partyMovementId as string,
      from: row.accountId as string,
    }));

const KEPT = `SELECT c.id AS credit, m.id AS id, m.number AS number, m.date AS date, m.method AS method,
    m.account_id AS "from",
    MIN(MAX(matched), c.amount - COALESCE((SELECT SUM(g.amount) FROM party_allocation g
      JOIN party_movement gd ON gd.id = g.debit_id
      WHERE g.credit_id = c.id AND gd.kind = 'payment'
        AND g.reversal_of IS NULL AND g.reversed_by IS NULL), 0)) AS amount
  FROM (SELECT al.credit_id AS credit_id, SUM(al.amount) AS matched
      FROM party_movement d
      JOIN party_allocation al ON al.debit_id = d.id AND al.reversal_of IS NULL
      JOIN party_allocation e ON e.id = al.reversed_by
      WHERE d.source_type = ?1 AND d.source_id = ?2 AND d.side = 'debit' AND d.reversal_of IS NULL
        AND e.id > (SELECT MAX(n.id) FROM party_allocation n
          WHERE n.debit_id = d.id AND n.reversal_of IS NULL)
      GROUP BY d.id, al.credit_id)
  CROSS JOIN party_movement c ON c.id = credit_id AND c.reversed_by IS NULL
  JOIN treasury_movement m ON +c.source_type = 'treasury.movement' AND m.id = c.source_id
    AND m.kind <> 'down_payment'
  WHERE NOT EXISTS (SELECT 1 FROM party_movement o
    WHERE o.source_type = ?1 AND o.source_id = ?2 AND o.side = 'debit'
      AND o.reversal_of IS NULL AND o.reversed_by IS NULL)
  GROUP BY c.id ORDER BY m.date, m.id`;
/**
 * What was collected for these records' debts that were taken back with a delivery: the money each
 * debt was matched with to its end (ids grow, so those matches ended after the last was made) and
 * that still stands, but for what was given back to the customer since. A record with a debt has
 * none: that debt is matched with its money itself.
 */
const keptPayments = (
  { data }: Pick<TripWorld, "data">,
  refs: readonly SourceRef[]
): readonly Taken[] => {
  const kept = data.db.prepare(KEPT);
  return refs
    .flatMap(({ type, id }) => kept.all(type, id) as unknown as Taken[])
    .filter(({ amount }) => amount > 0);
};

/** What was taken for these records and stands, the first first. */
const takenRows = (
  books: Pick<TripWorld, "data" | "services">,
  refs: readonly SourceRef[]
): readonly Taken[] =>
  [...downPayments(books, refs), ...keptPayments(books, refs)].toSorted(
    (one, other) => one.date.localeCompare(other.date)
  );
const takenFor = (
  books: Pick<TripWorld, "data" | "services">,
  refs: readonly SourceRef[]
): number =>
  takenRows(books, refs).reduce((sum, { amount }) => sum + amount, 0);
/**
 * Money taken for a record stands on the account it was taken from, and pays no debt of another:
 * while it stands, the record is that customer's.
 */
const keepPayer = (
  world: Pick<TripWorld, "data" | "deposits" | "services">,
  refs: readonly SourceRef[],
  customer: string | null,
  field: string
): void => {
  const { ledger } = world.services.party;
  const payer = [
    ...takenRows(world, refs)
      .filter(({ amount }) => amount > 0)
      .map(
        ({ credit }) =>
          (ledger.get(credit as MovementId) as { accountId: string }).accountId
      ),
    ...refs.flatMap((ref) => world.deposits.holdersOf(ref)),
  ].find((account) => account !== customer);
  if (payer === undefined) return;
  const { name } = world.data.db
    .prepare(`SELECT ${accountName("?")} AS name`)
    .get(payer) as { name: string };
  throw tripError(
    "INVALID",
    `Bu kaydın parası ${name} adına alındı; müşterisi değişecekse önce o tahsilatı ya da teminatı geri alın.`,
    field
  );
};
/** The account's credits of that money. */
const creditsFor = (
  books: Pick<TripWorld, "data" | "services">,
  refs: readonly SourceRef[]
): string[] => takenRows(books, refs).map(({ credit }) => credit);

/** What an account's open records hold: given back to the customer last, when nothing else is left. */
const heldFor = (books: Books, account: string): ReadonlySet<string> =>
  new Set(
    books.hooks.advances
      .flatMap((of) => of(account))
      .flatMap((refs) => creditsFor(books, refs))
  );

/**
 * What was paid ahead for the account's other rentals and sales, whose debt is not written yet: the
 * account matches it with any debt, and it stays the money of the record it was taken for.
 */
const heldElsewhere = (
  books: Books,
  account: string,
  own: readonly SourceRef[]
): ReadonlySet<string> => {
  const { ledger } = books.services.party;
  const ownIds = new Set(own.map(({ id }) => id));
  return new Set(
    books.hooks.advances
      .flatMap((of) => of(account))
      .filter(
        (refs) =>
          !refs.some(({ id }) => ownIds.has(id)) &&
          refs.every(
            ({ type, id }) =>
              ledger.sourceDebts({ sourceType: type, sourceId: id }).length ===
              0
          )
      )
      .flatMap((refs) => creditsFor(books, refs))
  );
};

/**
 * What of a record's total is paid. Its debts on the account say it once they are written; before
 * that it is what was taken ahead for it.
 */
const ownMoney = (
  books: Books,
  {
    total,
    debts,
    advances,
  }: {
    readonly total: number;
    readonly debts: readonly SourceRef[];
    readonly advances: readonly SourceRef[];
  }
): OwnMoney => {
  const { ledger } = books.services.party;
  const written = debts.flatMap(({ type, id }) =>
    ledger.sourceDebts({ sourceType: type, sourceId: id })
  );
  if (written.length > 0) {
    const [{ movement: first }] = written as [(typeof written)[number]];
    const held = heldElsewhere(books, first.accountId, [...debts, ...advances]);
    const open = written.reduce(
      (sum, { movement }) =>
        sum +
        movement.openAmount +
        (held.size === 0
          ? 0
          : ledger
              .allocations(movement.id)
              .filter(({ creditId }) => held.has(creditId))
              .reduce((taken, { amount }) => taken + amount, 0)),
      0
    );
    const left = Math.min(total, open);
    return { total, paid: total - left, left, back: 0 };
  }
  const paid = takenFor(books, advances);
  return {
    total,
    paid,
    left: Math.max(0, total - paid),
    back: Math.max(0, paid - total),
  };
};

/**
 * What was taken for a record closes its own debts first; what is left of it goes to the oldest
 * (ORTAK section 17). A part already given back to the customer stays given. Called as the debts are
 * written, so nothing was matched with them by hand yet.
 */
const payOwnFirst = (
  { services }: Pick<TripWorld, "services">,
  account: string,
  debts: readonly SourceRef[],
  credits: readonly string[]
): void => {
  const { ledger } = services.party;
  const written = () =>
    debts.flatMap(({ type, id }) =>
      ledger.sourceDebts({ sourceType: type, sourceId: id })
    );
  // Money of another record closed it as it was written: its own comes first.
  for (const { movement } of written())
    for (const { id, creditId } of ledger.allocations(movement.id))
      if (!credits.includes(creditId)) ledger.unallocate(id);
  const own = written();
  const ownIds = new Set<string>(own.map(({ movement }) => movement.id));
  let owed = own.reduce((sum, { movement }) => sum + movement.openAmount, 0);
  for (const credit of credits) {
    if (owed === 0) break;
    // An older debt took a part of it as this one was written.
    for (const { id, debitId } of ledger.allocations(credit as MovementId))
      if (!ownIds.has(debitId) && ledger.get(debitId)?.kind !== "payment")
        ledger.unallocate(id);
    for (const { movement } of own) {
      const open = (id: string): number =>
        (ledger.get(id as MovementId) as { openAmount: number }).openAmount;
      const part = Math.min(open(credit), open(movement.id));
      if (part === 0) continue;
      ledger.allocate(movement.id, credit as MovementId, part as Kurus);
      owed -= part;
    }
  }
  ledger.settle(account as AccountId);
};

export type { OwnMoney };
export {
  creditsFor,
  downPayments,
  heldFor,
  keepPayer,
  keptPayments,
  takenFor,
  takenRows,
  ownMoney,
  payOwnFirst,
};
