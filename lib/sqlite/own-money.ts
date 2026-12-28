import type { Kurus } from "@handijitcom/decimal";
import type { AccountId, MovementId } from "@handijitcom/domain-party";

import type { SourceRef } from "./money-source";
import type { TripWorld } from "./world";

type Books = Pick<TripWorld, "hooks" | "services">;

/** A record's own money, as its page and its papers say it: never the customer's other debts. */
type OwnMoney = {
  readonly total: number;
  readonly paid: number;
  readonly left: number;
  /** What was paid over the total. */
  readonly back: number;
};

/** The down payments taken for these records that were not taken back, less what was given back of each. */
const downPayments = (
  { services: { party, treasury } }: Pick<TripWorld, "services">,
  refs: readonly SourceRef[]
) =>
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
      ...row,
      amount: party.ledger
        .allocations(row.partyMovementId as MovementId)
        .filter(({ debitId }) => party.ledger.get(debitId)?.kind === "payment")
        .reduce((left, { amount }) => left - amount, row.amount as number),
    }));

/** What an account's open records hold: given back to the customer last, when nothing else is left. */
const heldFor = (books: Books, account: string): ReadonlySet<string> =>
  new Set(
    books.hooks.advances
      .flatMap((of) => of(account))
      .flatMap((refs) => downPayments(books, refs))
      .map(({ partyMovementId }) => partyMovementId as string)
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
      .flatMap((refs) => downPayments(books, refs))
      .map(({ partyMovementId }) => partyMovementId as string)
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
  const paid = downPayments(books, advances).reduce(
    (sum, { amount }) => sum + amount,
    0
  );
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
        ledger.get(id as MovementId)?.openAmount ?? 0;
      const part = Math.min(open(credit), open(movement.id));
      if (part === 0) continue;
      ledger.allocate(movement.id, credit as MovementId, part as Kurus);
      owed -= part;
    }
  }
  ledger.settle(account as AccountId);
};

export type { OwnMoney };
export { downPayments, heldFor, ownMoney, payOwnFirst };
