/** A line of Bugün as `dashboard.today` gives it. */
type TodayLine = {
  readonly group: string;
  readonly id: string;
  readonly title: string;
  readonly text: string;
  readonly due: string | null;
  readonly isOver?: boolean;
  readonly state: string;
};

/** What a text says of time: a day, a number of days, a period. */
const TIMED = /\d{2}\.\d{2}\.\d{4}|gün|süre/iu;

/**
 * The guard of Bugün's badges: a line without a day is never late nor coming near, and its text
 * names no day; one with a day is one of the two.
 */
const isDayTold = ({ due, isOver = false, text, state }: TodayLine): boolean =>
  due === null && !isOver
    ? state !== "late" && state !== "near" && !TIMED.test(text)
    : state === "late" || state === "near";

export type { TodayLine };
export { isDayTold };
