import type {
  DocumentDiscount,
  LineInput,
} from "@handijitcom/domain-commercial-document";
import type { SourceRef } from "@handijitcom/engine-trip-fleet-and-rental";

/** How money comes in or goes out: the till, the POS, the bank. */
const PAY_METHODS = ["cash", "card", "wire_transfer"] as const;
type PayMethod = (typeof PAY_METHODS)[number];

/** How a deposit is held (`trip_deposit.kind`). */
const DEPOSIT_KINDS = ["cash", "card_hold", "transfer"] as const;
type DepositKind = (typeof DEPOSIT_KINDS)[number];

/** A record's rules for its deposit. */
type DepositRules = {
  /** Throws when a deposit of this kind and amount may not be taken; `held` is taken already. */
  readonly check: (
    id: string,
    deposit: {
      readonly kind: DepositKind;
      readonly amount: number;
      readonly held: number;
    }
  ) => void;
  /** The debts a cut may close, the first first. */
  readonly debts: (id: string) => readonly SourceRef[];
  /** Throws when nothing may be cut yet; `isTold`: the renter was told what is cut and why. */
  readonly checkCapture: (id: string, isTold: boolean) => void;
  /** The last day the law gives to return it, or null. */
  readonly backOn: (id: string) => string | null;
};

/** What an invoice is made of: whom it is to and its lines, each naming its record (`origin`). */
type InvoicePart = {
  readonly account: string;
  readonly lines: readonly LineInput[];
  /** The record's discount, taken off the lines together. */
  readonly discount?: DocumentDiscount | null;
};

/**
 * A record money is taken for: a reservation, a contract, a charge, a sale. The module that keeps
 * it says how; `billing` takes the money the same way for all.
 */
type MoneySource = {
  /** Who pays: the party account (a reservation without a customer's card opens one). */
  readonly account: (id: string) => string;
  /** Its name on the statement (`KS-000012`). */
  readonly reference: (id: string) => string;
  /** What the money is for, as a receipt says it. */
  readonly subject: (id: string) => string;
  /** What a down payment's receipt says it was taken for: the record's number and its vehicle. */
  readonly advanceFor?: (id: string) => string;
  /** The vehicle its papers name; null: none is put aside for it yet. */
  readonly vehicle: (
    id: string
  ) => { readonly plate: string; readonly name: string } | null;
  /** The records whose down payments are this one's too: a contract's reservation. */
  readonly advancesOf?: (id: string) => readonly SourceRef[];
  /** Whether what is taken now comes before the debt: a down payment. */
  readonly isAdvance: (id: string) => boolean;
  /** Throws when money may not be taken this way. */
  readonly checkPayment: (
    id: string,
    method: PayMethod,
    amount: number
  ) => void;
  /** Its debts, the first first: money taken for it closes them before any other. */
  readonly debts: (id: string) => readonly SourceRef[];
  readonly deposit?: DepositRules;
  /** What of it is not invoiced yet. */
  readonly invoice: (id: string) => InvoicePart;
};

export type {
  DepositKind,
  DepositRules,
  InvoicePart,
  MoneySource,
  PayMethod,
  SourceRef,
};
export { DEPOSIT_KINDS, PAY_METHODS };
