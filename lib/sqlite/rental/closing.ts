import { TRIP_RECORD_TYPES } from "@handijitcom/engine-trip-fleet-and-rental";

import type { Contracts } from "../contracts";
import { draftInvoice } from "../invoicing";
import type { TripWorld } from "../world";
import { createComparison } from "./compare";
import { OPEN_AMOUNT } from "./contract";

type Settled = {
  readonly id: string;
  readonly status: "closed" | "returned";
  readonly isDone: 0 | 1;
};

/** How a rental whose vehicle came back ends. */
type Closing = {
  /** Its differences are written: the invoice's draft is prepared, and it closes when nothing is left. */
  readonly settle: (
    contract: string,
    /** Whom the draft is made out to, when it is not the renter. */
    recipient?: string | null
  ) => { readonly invoice: string | null };
  /** Closes it when nothing is left. */
  readonly finish: (contract: string) => void;
  /** A vehicle back as it left, in its time and with nothing owed or held, asks for nothing. */
  readonly settleClean: (contract: string) => void;
};

/**
 * A returned rental closes by itself once its differences are written, nothing is owed for it and
 * no deposit is held; money taken back opens it again, a debt written later (a toll) does not.
 */
const createClosing = (world: TripWorld, contracts: Contracts): Closing => {
  const { clock, data, deposits, hooks, services } = world;
  const { compare } = createComparison(world, contracts);
  const settledOf = (account: string): Settled[] =>
    data.db
      .prepare(
        `SELECT t.id AS id, t.status AS status, ${OPEN_AMOUNT} = 0 AND NOT EXISTS (
           SELECT 1 FROM trip_deposit d WHERE d.source_type = '${TRIP_RECORD_TYPES.contract}'
             AND d.source_id = t.id AND d.status IN ('held','partly_captured')
             AND d.deleted_at IS NULL) AS isDone
         FROM trip_rental_contract t WHERE t.account_id = ? AND t.settled_at IS NOT NULL
           AND t.status IN ('returned','closed') AND t.deleted_at IS NULL`
      )
      .all(account) as Settled[];
  const watch = (account: string) => {
    const done = new Set(
      settledOf(account).flatMap(({ id, isDone }) => (isDone === 1 ? [id] : []))
    );
    return (): void => {
      for (const { id, isDone, status } of settledOf(account))
        if (isDone === 1 && status === "returned")
          contracts.update(id, { status: "closed", closed_at: clock.now() });
        else if (isDone === 0 && status === "closed" && done.has(id))
          contracts.update(id, { status: "returned", closed_at: null });
    };
  };
  hooks.closings.push(watch);

  const finish = (id: string): void => {
    watch(contracts.need(id).account_id)();
  };
  const settle: Closing["settle"] = (id, recipient = null) => {
    contracts.update(id, { settled_at: clock.now() });
    const invoice = draftInvoice(world, {
      type: TRIP_RECORD_TYPES.contract,
      id,
    });
    if (invoice !== null && recipient !== null)
      services.documents.updateDraft(invoice.id, invoice.version, {
        accountId: recipient,
      });
    finish(id);
    return { invoice: invoice?.id ?? null };
  };
  return {
    finish,
    settle,
    settleClean: (id) => {
      const contract = contracts.need(id);
      const { differences, earlyDays } = compare(contract);
      if (
        differences.length === 0 &&
        earlyDays === 0 &&
        contracts.openOf(contracts.debtsOf(contract)) === 0 &&
        deposits.heldOf({ type: TRIP_RECORD_TYPES.contract, id }) === 0
      )
        settle(id);
    },
  };
};

export type { Closing };
export { createClosing };
