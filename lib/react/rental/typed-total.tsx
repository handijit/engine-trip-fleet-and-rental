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

/** What the list says, of the days it says it for; null while it is being read. */
type ListPrice = {
  readonly days: number;
  readonly total: number | null;
} | null;

/**
 * A typed total is of its days: another number of days lets go of it where the list has a price for
 * them. Where it has none, or has not said yet, the total stands: nothing else would be in its place.
 */
const standingTotal = (
  typed: TypedTotal | null,
  span: Span,
  price: ListPrice
): number | null => {
  if (typed === null) return null;
  const change = changeOf(typed, span);
  return change !== null && price?.days === change.now && price.total !== null
    ? null
    : typed.amount;
};

/** Under a typed total that stands: the days it was typed for, once they are others. */
const typedForText = (
  typed: TypedTotal | null,
  span: Span,
  price: ListPrice
): string | null => {
  const change = changeOf(typed, span);
  return change === null || standingTotal(typed, span, price) === null
    ? null
    : `Bu tutar ${String(change.was)} gün için yazılmıştı, şimdi ${String(change.now)} gün.`;
};

/** Says, before saving, which typed total went and what stands in its place. */
const DroppedTotal = ({
  typed,
  span,
  price,
}: {
  readonly typed: TypedTotal | null;
  readonly span: Span;
  readonly price: ListPrice;
}): ReactElement | null => {
  const change = changeOf(typed, span);
  if (typed === null || change === null || price?.total == null) return null;
  if (standingTotal(typed, span, price) !== null) return null;
  return (
    <Alert tone="info">
      {`Süre ${String(change.was)} günden ${String(change.now)} güne değişti; elle yazdığınız ${moneyText(typed.amount) as string} silindi. Yeni tutar ${moneyText(price.total) as string}. İsterseniz yeniden yazın.`}
    </Alert>
  );
};

export type { TypedTotal };
export { DroppedTotal, standingTotal, typedForText };
