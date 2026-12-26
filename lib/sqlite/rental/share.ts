import { createStore } from "@handijitcom/data/sqlite";

import { TRIP_TABLE } from "../schema";
import { RENT_DEBTS_OF_ONE, RENT_DEBTS_OF_ONE_BINDS } from "../vehicle-money";
import type { RentShare } from "../vehicle-money";
import type { TripWorld } from "../world";

/** A debt of the rent, without VAT, and the time it is of (a month's; a short one's is all of it). */
type Debt = {
  readonly net: number;
  readonly from: string;
  readonly to: string;
};
type Stay = {
  readonly vehicle: string;
  readonly from: string;
  readonly to: string;
  readonly isSwap: number;
};

const minutesOf = (from: string, to: string): number =>
  Math.max(0, (Date.parse(`${to}Z`) - Date.parse(`${from}Z`)) / 60_000);
const later = (one: string, other: string): string =>
  one > other ? one : other;
const earlier = (one: string, other: string): string =>
  one < other ? one : other;

/** Adds to each vehicle its part of a debt, by the minutes it was with the renter, to the kuruş. */
const shareOut = (
  parts: Map<string, number>,
  { net, from, to }: Debt,
  stays: readonly Stay[]
): void => {
  const minutes = stays.map((stay) =>
    minutesOf(later(stay.from, from), earlier(stay.to, to))
  );
  const whole = minutes.reduce((sum, part) => sum + part, 0);
  let upto = 0;
  let given = 0;
  for (const [at, { vehicle }] of stays.entries()) {
    upto += minutes[at] as number;
    // No vehicle was out in it: it is the first one's.
    const until = whole === 0 ? net : Math.round((net * upto) / whole);
    parts.set(vehicle, (parts.get(vehicle) as number) + until - given);
    given = until;
  }
};

/**
 * Shares the rent of a contract whose vehicle was swapped. Each debt is the first vehicle's on its
 * own day, for good; what the others have of all the debts, as it is known now, is moved from it
 * today. Called after all that changes a part: a swap, a return, another end, another rent, a new
 * month. The days before keep what they said.
 */
const shareRent = (
  { clock, data }: Pick<TripWorld, "clock" | "data">,
  contract: string
): void => {
  const stays = data.db
    .prepare(
      `SELECT vehicle_id AS vehicle, starts_at AS "from", COALESCE(returned_at, ends_at) AS "to",
         swapped_from_id IS NOT NULL AS isSwap
       FROM trip_rental_line WHERE contract_id = ? AND deleted_at IS NULL
       ORDER BY starts_at, created_at, id`
    )
    .all(contract) as Stay[];
  const [first] = stays;
  if (first === undefined || stays.every(({ isSwap }) => isSwap === 0)) return;
  const debts = data.db
    .prepare(RENT_DEBTS_OF_ONE)
    .all(
      ...Array.from({ length: RENT_DEBTS_OF_ONE_BINDS }, () => contract)
    ) as Debt[];
  const moved = new Map(stays.map(({ vehicle }) => [vehicle, 0]));
  for (const debt of debts) {
    shareOut(moved, debt, stays);
    moved.set(first.vehicle, (moved.get(first.vehicle) as number) - debt.net);
  }
  const today = clock.today();
  const { version, share_json: kept } = data.db
    .prepare(
      "SELECT version, share_json FROM trip_rental_contract WHERE id = ?"
    )
    .get(contract) as { version: number; share_json: string };
  const before = (JSON.parse(kept) as RentShare[]).filter(
    ({ on }) => on !== today
  );
  for (const { vehicle, amount } of before)
    moved.set(vehicle, (moved.get(vehicle) as number) - amount);
  const shares: RentShare[] = [
    ...before,
    ...[...moved]
      .filter(([, amount]) => amount !== 0)
      .map(([vehicle, amount]) => ({ on: today, vehicle, amount })),
  ];
  const said = JSON.stringify(shares);
  if (said !== kept)
    createStore(data, TRIP_TABLE.rental_contract).update(contract, version, {
      share_json: said,
    });
};

export { shareRent };
