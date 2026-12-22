/**
 * The company's wall clock (`YYYY-MM-DDTHH:MM`, ORTAK section 5): handovers and rentals are kept
 * on it and never turned to UTC. Turkey has one offset all year, so a day is 1,440 minutes.
 */
const DAY_MINUTES = 1_440;
const MINUTE_MS = 60_000;

/** Minutes since 1970 on the wall clock; the seconds a moment may carry are left out. */
const minutesOf = (at: string): number =>
  Date.parse(`${at.slice(0, 16)}Z`) / MINUTE_MS;

const minutesBetween = (from: string, to: string): number =>
  minutesOf(to) - minutesOf(from);

const addMinutes = (at: string, minutes: number): string =>
  new Date((minutesOf(at) + minutes) * MINUTE_MS).toISOString().slice(0, 16);

export { addMinutes, DAY_MINUTES, minutesBetween };
