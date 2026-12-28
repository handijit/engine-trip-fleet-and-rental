import type { Kurus } from "@handijitcom/decimal";
import type { AccountId } from "@handijitcom/domain-party";
import { TRIP_RECORD_TYPES } from "@handijitcom/engine-trip-fleet-and-rental";

import type { ContractRow, Contracts } from "../contracts";
import { draftInvoice } from "../invoicing";
import type { TripWorld } from "../world";
import { shareRent } from "./share";

const ACCRUAL = "billingschedule.accrual";
const MONTHLY = { schema: 1, frequency: "monthly" } as const;

/** Charges the months that have started, of one schedule or of all; answers how many were new. */
const accrueRent = (world: TripWorld, schedule?: string): number => {
  const { clock, services } = world;
  const { created } = services.billingSchedule.runSchedules({
    upTo: clock.today(),
    postedOn: clock.today(),
    ...(schedule === undefined ? {} : { scheduleIds: [schedule as never] }),
  });
  for (const {
    id: accrual,
    accountId,
    dueDate,
    partyMovementId: movementId,
  } of created) {
    // A month is due the day it starts; a debt without a day of its own is never late.
    services.party.ledger.setDue({ movementId, dueOn: dueDate });
    services.party.ledger.settle(accountId);
    draftInvoice(world, { type: ACCRUAL, id: accrual });
  }
  // A month of a swapped contract is of the vehicles that were out in it.
  for (const billed of new Set(created.map(({ scheduleId }) => scheduleId)))
    shareRent(
      world,
      services.billingSchedule.getSchedule(billed as never).sourceId as string
    );
  return created.length;
};

/** Changes the schedule of a long rental's months; the rest of it stays as it is. */
const saveSchedule = (
  { services: { billingSchedule } }: Pick<TripWorld, "services">,
  { billing_schedule_id: id }: ContractRow,
  change: {
    readonly amount?: number;
    readonly startsOn?: string;
    readonly endsOn?: string;
    readonly status?: "active" | "paused";
  }
): void => {
  const schedule = billingSchedule.getSchedule(id as never);
  billingSchedule.saveSchedule({
    id: schedule.id,
    version: schedule.version,
    accountId: schedule.accountId,
    sourceType: schedule.sourceType,
    sourceId: schedule.sourceId,
    amount: (change.amount ?? schedule.amount) as Kurus,
    rule:
      change.startsOn === undefined
        ? schedule.rule
        : { ...MONTHLY, start: change.startsOn },
    startsOn: change.startsOn ?? schedule.startsOn,
    endsOn: change.endsOn ?? schedule.endsOn,
    proration: schedule.proration,
    description: schedule.description,
    status: change.status ?? schedule.status,
  });
};

/**
 * A long rental's months from the day it starts; the first is charged at once. One whose delivery
 * was taken back goes on with its own schedule: the reports of the days before read its months.
 */
const openSchedule = (
  world: TripWorld,
  contracts: Contracts,
  contract: ContractRow
): string => {
  const startsOn = contract.starts_at.slice(0, 10);
  const endsOn = contracts.lastDay(contract.starts_at, contract.ends_at);
  if (contract.billing_schedule_id !== null) {
    saveSchedule(world, contract, {
      amount: contract.total,
      startsOn,
      endsOn,
      status: "active",
    });
    return contract.billing_schedule_id;
  }
  return world.services.billingSchedule.saveSchedule({
    accountId: contract.account_id as AccountId,
    sourceType: TRIP_RECORD_TYPES.contract,
    sourceId: contract.id,
    amount: contract.total as Kurus,
    rule: { ...MONTHLY, start: startsOn },
    startsOn,
    endsOn,
    proration: "daily",
    description: contract.code,
  }).id;
};

/**
 * Moves the last day of a long rental's months: the day the vehicle came back, or its own end again
 * once that was taken back. The month the day falls in is charged anew by its days; one that is
 * paid or invoiced stays as it is when the rental ends sooner, corrected by hand if the two agree.
 */
const moveSchedule = (
  world: TripWorld,
  contract: ContractRow,
  { last, why }: { readonly last: string; readonly why: string }
): void => {
  const { clock, services } = world;
  const schedule = services.billingSchedule.getSchedule(
    contract.billing_schedule_id as never
  );
  const ended = schedule.endsOn as string;
  const isLonger = last > ended;
  saveSchedule(world, contract, { endsOn: last });
  for (const accrual of services.billingSchedule.listAccruals({
    scheduleId: schedule.id,
    limit: 1000,
  }).rows) {
    const drafts = services.invoices.liveInvoices({
      origin: { type: ACCRUAL, id: accrual.id },
    });
    const isKept =
      (accrual.periodEnd as string) <= (isLonger ? ended : last) ||
      (!isLonger && accrual.openAmount !== accrual.amount);
    if (isKept || drafts.some(({ finalizedAt }) => finalizedAt !== null))
      continue;
    for (const draft of drafts)
      services.documents.removeDraft(draft.id, draft.version);
    // The days before keep what they said; what is owed of the month is charged today.
    services.billingSchedule.reverseAccrual(accrual.id, why, clock.today());
  }
  accrueRent(world, schedule.id);
};

export { accrueRent, moveSchedule, openSchedule, saveSchedule };
