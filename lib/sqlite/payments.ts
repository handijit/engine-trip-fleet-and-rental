import type { Kurus } from "@handijitcom/decimal";
import type { AccountId } from "@handijitcom/domain-party";
import type { MovementId } from "@handijitcom/domain-treasury";
import type { RecordServiceRow } from "@handijitcom/engine-kit";
import { CUSTOMER, tripError } from "@handijitcom/engine-trip-fleet-and-rental";

import type { TripHooks } from "./hooks";
import type { PayMethod, SourceRef } from "./money-source";
import type { TripWorld } from "./world";

/** The paper money left behind it, to print. */
type MoneyPaper = {
  readonly id: string;
  readonly number: string | null;
  readonly output: string;
};
type Payments = {
  readonly needCustomer: (customer: string) => RecordServiceRow;
  /** Takes money of a customer or for a record; answers the till's movement. */
  readonly collect: (payment: {
    readonly customer: string | null;
    readonly amount: number;
    readonly how: PayMethod;
    readonly ref: SourceRef | null;
  }) => string;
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
  const collect: Payments["collect"] = ({ customer, amount, how, ref }) => {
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
      }).cash.sourceId;
    }
    const from = deposits.sourceOf(ref);
    from.checkPayment(ref.id, how);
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
    });
    ledger.settle(account as AccountId);
    return cash.sourceId;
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
    paperOf,
  };
};

export type { MoneyPaper, Payments };
export { aroundMoney, createPayments };
