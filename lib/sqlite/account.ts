import type { Kurus } from "@handijitcom/decimal";
import type { AccountId } from "@handijitcom/domain-party";
import type { PartyStore } from "@handijitcom/domain-party/sqlite";

/** What one record of ours owes an account: a purchase, an expense not paid yet. */
type Payable = {
  readonly sourceType: string;
  readonly sourceId: string;
  /** Null: no one is owed (any more). */
  readonly accountId: string | null;
  readonly amount: number;
  readonly date: string;
  /** The record's name on the statement. */
  readonly reference: string;
};

/**
 * Sets what a record owes (engine document section 3.5): posted when missing, reversed and posted
 * again when anything of it changed, reversed when nothing is owed. The record has one live
 * posting at most, equal to its amount.
 */
const setPayable = (
  { ledger }: Pick<PartyStore, "ledger">,
  payable: Payable
): void => {
  const { sourceType, sourceId, accountId, amount, date, reference } = payable;
  const owed = accountId !== null && amount > 0 ? accountId : null;
  const stored = ledger.findBySource(sourceType, sourceId);
  if (stored !== null) {
    if (
      stored.accountId === owed &&
      stored.amount === amount &&
      stored.date === date &&
      stored.reference === reference
    )
      return;
    ledger.reverse(stored.id, { reason: "Kayıt değişti" });
  }
  if (owed !== null)
    ledger.post({
      accountId: owed as AccountId,
      date,
      dueDate: null,
      kind: "charge",
      side: "credit",
      amount: amount as Kurus,
      sourceType,
      sourceId,
      reference,
    });
};

/** The name on an account, for a query that has its id. */
const accountName = (column: string): string =>
  `(SELECT c.name FROM party_account a JOIN party_contact c ON c.id = a.contact_id
    WHERE a.id = ${column})`;

export type { Payable };
export { accountName, setPayable };
