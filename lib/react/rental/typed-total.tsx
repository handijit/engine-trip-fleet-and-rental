import { rentalDays } from "@handijitcom/engine-trip-fleet-and-rental";
import { Alert } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { moneyText } from "../kit";

/** A total typed by hand, and the dates it was typed for. */
type TypedTotal = {
  readonly amount: number;
  readonly startsAt: string;
  readonly endsAt: string;
};
type Span = {
  readonly startsAt: string;
  readonly endsAt: string;
  /** Unknown until the price is first read. */
  readonly graceMinutes: number | undefined;
};

/** The days between two times; null while a time is being written. */
const daysOf = ({ startsAt, endsAt, graceMinutes }: Span): number | null =>
  graceMinutes === undefined || startsAt === "" || endsAt <= startsAt
    ? null
    : rentalDays(startsAt, endsAt, graceMinutes);

/**
 * The days a typed total was for and the days now, once they differ. Its dates are kept and not
 * their number: it may be typed before the grace that counts them is read.
 */
const changeOf = (
  typed: TypedTotal | null,
  span: Span
): { readonly was: number; readonly now: number } | null => {
  if (typed === null) return null;
  const was = daysOf({ ...typed, graceMinutes: span.graceMinutes });
  const now = daysOf(span);
  return was === null || now === null || was === now ? null : { was, now };
};

/** A typed total is of its days alone: another number of days lets go of it. */
const standingTotal = (typed: TypedTotal | null, span: Span): number | null =>
  typed === null || changeOf(typed, span) !== null ? null : typed.amount;

/** Says, before saving, which typed total went and what stands in its place. */
const DroppedTotal = ({
  typed,
  span,
  price,
}: {
  readonly typed: TypedTotal | null;
  readonly span: Span;
  /** What the list says, of the days it says it for. */
  readonly price: { readonly days: number; readonly total: number | null };
}): ReactElement | null => {
  const change = changeOf(typed, span);
  if (typed === null || change === null) return null;
  const { was, now } = change;
  const gone = `Süre ${String(was)} günden ${String(now)} güne değişti; elle yazdığınız ${moneyText(typed.amount) as string} silindi.`;
  if (price.days !== now) return <Alert tone="info">{gone}</Alert>;
  return (
    <Alert tone="info">
      {price.total === null
        ? `${gone} Bu sürenin liste fiyatı yok; tutarı yazın.`
        : `${gone} Yeni tutar ${moneyText(price.total) as string}. İsterseniz yeniden yazın.`}
    </Alert>
  );
};

export type { TypedTotal };
export { DroppedTotal, standingTotal };
