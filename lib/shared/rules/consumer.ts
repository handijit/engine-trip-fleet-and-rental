import { addDays } from "@handijitcom/date";

import { SHORT_RENTAL_DAYS } from "./rental-days";
import { addMinutes, DAY_MINUTES } from "./wall-time";

/*
 * The limits of a consumer's short rental (Motorlu Kara Taşıtlarının Kiralanması Hakkında
 * Yönetmelik, in force from 1 January 2027), each with its article.
 */

/** The last day of the shorter step: 1–6 days, then 7–29 (md. 11, 13/2, 14/1). */
const SHORT_STEP_DAYS = 6;
const HOUR = 60;
/** A cancellation more than this before the pickup costs nothing (md. 11/7). */
const FREE_CANCEL_MINUTES = 24 * HOUR;
/** The renter gets the deposit and a cancelled down payment back within these days (md. 11, 14/4). */
const BACK_DAYS = 7;

/** Whether the regulation's rules hold: a consumer, 29 days at the most (md. 2, 4). */
const isShortConsumer = (rental: {
  readonly isConsumer: boolean;
  readonly days: number;
}): boolean => rental.isConsumer && rental.days <= SHORT_RENTAL_DAYS;

/** So many days' rent of a rental, never rounded up against the renter. */
const daysOfRent = (rent: number, days: number, count: number): number =>
  Math.floor((rent * count) / days);

/** The most a deposit may be: 3 days' rent for 1–6 days, 7 days' for 7–29 (md. 14/1). */
const maxDeposit = (rent: number, days: number): number =>
  daysOfRent(rent, days, days <= SHORT_STEP_DAYS ? 3 : 7);

/** The kinds of charge a consumer's deposit may be cut for (md. 14/2). */
const DEPOSIT_CHARGES: readonly string[] = Object.freeze([
  "toll",
  "toll_violation",
  "traffic_fine",
  "damage",
  "fuel",
  "extra_km",
  "late_return",
]);

/** What a rental asks for as its deposit: its class's, a consumer's no more than the law lets. */
const askedDeposit = ({
  asked,
  days,
  isRegulated,
  rent,
}: {
  readonly asked: number;
  readonly days: number;
  readonly isRegulated: boolean;
  readonly rent: number;
}): number => (isRegulated ? Math.min(asked, maxDeposit(rent, days)) : asked);

/** The least km a day may be limited to: 150 for 1–6 days, 100 for 7–29 (md. 13/2). */
const minDailyKm = (days: number): number =>
  days <= SHORT_STEP_DAYS ? 150 : 100;

type Booked = {
  readonly pickupAt: string;
  readonly days: number;
  /** The rent of all its days. */
  readonly rent: number;
};

/** The most a cancellation may cost: nothing until 24 hours before, then one day (md. 11/7, 11/8). */
const cancelCut = ({ pickupAt, days, rent }: Booked, now: string): number =>
  addMinutes(now, FREE_CANCEL_MINUTES) < pickupAt
    ? 0
    : daysOfRent(rent, days, 1);

/** The moment a vehicle nobody came for may be given to someone else: 12 hours, or a day (md. 11/8). */
const heldUntil = ({
  pickupAt,
  days,
}: Pick<Booked, "days" | "pickupAt">): string =>
  addMinutes(pickupAt, days <= SHORT_STEP_DAYS ? 12 * HOUR : DAY_MINUTES);

/**
 * The most a renter who never came may be charged: one day's rent for 1–6 days, three for 7 and
 * more (md. 11/9). The reservation keeps its place in the plan until it is written, so the vehicle
 * never goes to someone else while it is held.
 */
const noShowCut = ({ days, rent }: Pick<Booked, "days" | "rent">): number =>
  daysOfRent(rent, days, days <= SHORT_STEP_DAYS ? 1 : 3);

/** The last day the renter's money goes back on. */
const moneyBackOn = (endedOn: string): string => addDays(endedOn, BACK_DAYS);

export type { Booked };
export {
  askedDeposit,
  cancelCut,
  daysOfRent,
  DEPOSIT_CHARGES,
  heldUntil,
  isShortConsumer,
  maxDeposit,
  minDailyKm,
  moneyBackOn,
  noShowCut,
};
