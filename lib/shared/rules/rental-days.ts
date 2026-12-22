import { addDays } from "@handijitcom/date";

import { DAY_MINUTES, minutesBetween } from "./wall-time";

/** The setting `rental.graceMinutes` until the user changes it: 2 hours. */
const DEFAULT_GRACE_MINUTES = 120;
/** The least grace a consumer's short rental may have (Kiralama Yön. md. 13/8). */
const MIN_CONSUMER_GRACE_MINUTES = 60;
/** The longest a consumer's rental stays a short one (md. 2, 4). */
const SHORT_RENTAL_DAYS = 29;

/**
 * The days a rental is charged for: every started 24 hours is one, and the grace after the last
 * full day starts none. At least one.
 */
const rentalDays = (
  startsAt: string,
  endsAt: string,
  graceMinutes: number
): number =>
  Math.max(
    1,
    Math.ceil((minutesBetween(startsAt, endsAt) - graceMinutes) / DAY_MINUTES)
  );

/** The calendar day each charged day starts on: its season and its weekend price are read there. */
const chargedDays = (startsAt: string, days: number): readonly string[] =>
  Array.from({ length: days }, (_, index) =>
    addDays(startsAt.slice(0, 10), index)
  );

type LateReturn = {
  /** Minutes after the planned end; 0 for one in time. */
  readonly lateMinutes: number;
  /** Days to charge beside the rental's own; 0 within the grace. */
  readonly extraDays: number;
};

/**
 * What a return after the planned end costs in days. The renter has paid for whole days of 24
 * hours, so only a day that starts after the paid ones, and after the grace, is an extra one.
 */
const lateReturn = (
  rental: { readonly startsAt: string; readonly endsAt: string },
  returnedAt: string,
  graceMinutes: number
): LateReturn => {
  const lateMinutes = Math.max(0, minutesBetween(rental.endsAt, returnedAt));
  return {
    lateMinutes,
    extraDays:
      lateMinutes <= graceMinutes
        ? 0
        : rentalDays(rental.startsAt, returnedAt, graceMinutes) -
          rentalDays(rental.startsAt, rental.endsAt, graceMinutes),
  };
};

export type { LateReturn };
export {
  chargedDays,
  DEFAULT_GRACE_MINUTES,
  lateReturn,
  MIN_CONSUMER_GRACE_MINUTES,
  rentalDays,
  SHORT_RENTAL_DAYS,
};
