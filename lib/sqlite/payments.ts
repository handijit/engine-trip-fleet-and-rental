import type { Kurus } from "@handijitcom/decimal";
import type { AccountId } from "@handijitcom/domain-party";
import type { MovementId } from "@handijitcom/domain-treasury";
import type { RecordServiceRow } from "@handijitcom/engine-kit";
import { CUSTOMER, tripError } from "@handijitcom/engine-trip-fleet-and-rental";

import type { TripHooks } from "./hooks";
import type { PayMethod, SourceRef } from "./money-source";
import { heldFor, takenRows } from "./own-money";
import type { TripWorld } from "./world";

/** The paper money left behind it, to print. */
type MoneyPaper = {
  readonly id: string;
  readonly number: string | null;
  readonly output: string;
};
/** The till's questions answered with yes. */
type Accepted = readonly string[];
type Payments = {
  readonly needCustomer: (customer: string) => RecordServiceRow;
  /** Takes money of a customer or for a record; answers the till's movement. */
  readonly collect: (payment: {
    readonly customer: string | null;
    readonly amount: number;
    readonly how: PayMethod;
    readonly ref: SourceRef | null;
    readonly accept?: Accepted;
  }) => string;
  /** Pays a customer what we owe them; answers the till's movement. */
  readonly pay: (payment: {
    readonly customer: string;
    readonly amount: number;
    readonly how: "cash" | "wire_transfer";
    readonly note: string;
    readonly accept?: Accepted;
  }) => string;
  /**
   * Gives back a part of what was taken for these records, from the till or the bank it was taken
   * into, the latest first. Read before the records end, called after: answers how.
   */
  readonly giverOf: (
    refs: readonly SourceRef[]
  ) => (back: {
    readonly customer: string;
    readonly amount: number;
    readonly note: string;
    readonly accept?: Accepted;
  }) => string[];
  /** The paper of a movement: a down payment's says what it is by law. */
  readonly paperOf: (movement: string) => MoneyPaper;
};

/** Moves an account's money: what waited for it closes, what stands no longer paid opens again. */
const aroundMoney = <Result>(
  { closings }: Pick<TripHooks, "closings">,
  account: string | null,
  move: () => Result
): Result => {
  const follow =
    account === null ? [] : closings.map((watch) => watch(account));
  const result = move();
  for (const after of follow) after();
  return result;
};

/** The money taken and its papers, for the till's own screen and for a rental's closing alike. */
const createPayments = (world: TripWorld): Payments => {
  const { clock, deposits, hooks, outputs, services } = world;
  const { party, treasury } = services;
  const { ledger } = party;

  const needCustomer = (customer: string): RecordServiceRow => {
    const row = world.record(CUSTOMER.id).get(customer);
    if (row === null)
      throw tripError("NOT_FOUND", "Müşteri bulunamadı.", "customer");
    return row;
  };
  /** The paper of a movement: a down payment's says what it is by law. */
  const paperOf: Payments["paperOf"] = (movementId) => {
    const { kind, number } = treasury.getMovement(movementId as MovementId);
    const output = kind === "down_payment" ? "down-payment" : "payment";
    outputs.render({ output, record: movementId });
    return { id: movementId, number, output };
  };
  const refuseCash = (customer: string): void => {
    for (const guard of hooks.cashGuards) {
      const why = guard(customer);
      if (why !== null) throw tripError("INVALID", why, "method");
    }
  };
  const collect: Payments["collect"] = ({
    customer,
    amount,
    how,
    ref,
    accept = [],
  }) => {
    const date = clock.today();
    const cashAccountId = treasury.accountFor({ method: how }).id;
    if (ref === null) {
      if (customer === null)
        throw tripError("INVALID", "Müşteriyi seçin.", "customer");
      needCustomer(customer);
      if (how === "cash") refuseCash(customer);
      return ledger.collect({
        accountId: customer as AccountId,
        date,
        amount: amount as Kurus,
        cashAccountId,
        method: how,
        allocate: "oldest",
        accept,
      }).cash.sourceId;
    }
    const from = deposits.sourceOf(ref);
    from.checkPayment(ref.id, how, amount);
    const account = from.account(ref.id);
    const subject = from.subject(ref.id);
    if (from.isAdvance(ref.id))
      return treasury.recordMovement({
        kind: "down_payment",
        accountId: cashAccountId,
        amount: amount as Kurus,
        date,
        method: how,
        partyAccountId: account as never,
        documentRef: from.reference(ref.id),
        description: subject,
        sourceType: ref.type,
        sourceId: ref.id,
        accept,
      }).id;
    if (how === "cash") refuseCash(account);
    // Taken for one record, its own debts close first; what is left, the oldest.
    let left = amount;
    const targets = from
      .debts(ref.id)
      .flatMap(({ type, id: record }) =>
        ledger.sourceDebts({ sourceType: type, sourceId: record })
      )
      .flatMap(({ movement }) => {
        const part = Math.min(left, movement.openAmount);
        left -= part;
        return part === 0
          ? []
          : [{ movementId: movement.id, amount: part as Kurus }];
      });
    const { cash } = ledger.collect({
      accountId: account as AccountId,
      date,
      amount: amount as Kurus,
      cashAccountId,
      method: how,
      description: subject,
      allocate: targets,
      accept,
    });
    ledger.settle(account as AccountId);
    return cash.sourceId;
  };

  /** Pays a customer from an account of ours. */
  const payFrom = (payment: {
    readonly customer: string;
    readonly amount: number;
    readonly how: string;
    readonly from: string;
    readonly note: string;
    /** The credits it is of, the first first; those of open records last without it. */
    readonly of?: readonly string[];
    readonly accept: Accepted;
  }): string => {
    const { customer, amount, how, from, note, of = [], accept } = payment;
    // What an open rental or sale holds stays its own as long as other money covers the payment.
    const held = heldFor(world, customer);
    const credits = ledger.openItems({
      accountId: customer as AccountId,
      side: "credit",
    });
    const rankOf = (id: string): number =>
      of.includes(id) ? 0 : held.has(id) ? 2 : 1;
    let left = amount;
    const targets = credits
      .toSorted((one, other) => rankOf(one.id) - rankOf(other.id))
      .flatMap(({ id, openAmount }) => {
        const part = Math.min(left, openAmount);
        left -= part;
        return part === 0 ? [] : [{ movementId: id, amount: part as Kurus }];
      });
    return ledger.pay({
      accountId: customer as AccountId,
      date: clock.today(),
      amount: amount as Kurus,
      cashAccountId: from,
      method: how,
      ...(note === "" ? {} : { description: note }),
      allocate: targets,
      accept,
    }).cash.sourceId;
  };

  return {
    collect: (payment) => {
      const { customer, ref } = payment;
      return aroundMoney(
        hooks,
        ref === null ? customer : deposits.sourceOf(ref).account(ref.id),
        () => collect(payment)
      );
    },
    needCustomer,
    pay: ({ customer, amount, how, note, accept = [] }) => {
      const owed = -ledger.accountSummary(customer as AccountId).balance;
      if (amount > owed)
        throw tripError(
          "INVALID",
          owed > 0
            ? "Tutar, bu kişiye olan borcunuzu aşıyor."
            : "Bu kişiye borcunuz yok.",
          "amount"
        );
      return payFrom({
        customer,
        amount,
        how,
        from: treasury.accountFor({ method: how }).id,
        note,
        accept,
      });
    },
    giverOf: (refs) => {
      const taken = takenRows(world, refs).toReversed();
      return ({ customer, amount, note, accept = [] }) => {
        let left = amount;
        return taken.flatMap((row) => {
          const part = Math.min(left, row.amount);
          left -= part;
          return part === 0
            ? []
            : [
                payFrom({
                  customer,
                  amount: part,
                  how: row.method,
                  from: row.from,
                  note,
                  of: [row.credit],
                  accept,
                }),
              ];
        });
      };
    },
    paperOf,
  };
};

export type { MoneyPaper, Payments };
export { aroundMoney, createPayments };
