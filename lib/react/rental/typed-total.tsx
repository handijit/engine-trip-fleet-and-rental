import { rentalDays } from "@handijitcom/engine-trip-fleet-and-rental";
import { Alert } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { moneyText } from "../kit";

/** A total typed by hand, and the days it was typed for. */
type TypedTotal = { readonly amount: number; readonly days: number };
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

/** A typed total is of its days alone: another number of days lets go of it. */
const standingTotal = (typed: TypedTotal | null, span: Span): number | null => {
  const days = daysOf(span);
  return typed === null || (days !== null && days !== typed.days)
    ? null
    : typed.amount;
};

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
  const days = daysOf(span);
  if (typed === null || days === null || days === typed.days) return null;
  const gone = `Süre ${String(typed.days)} günden ${String(days)} güne değişti; elle yazdığınız ${moneyText(typed.amount) as string} silindi.`;
  if (price.days !== days) return <Alert tone="info">{gone}</Alert>;
  return (
    <Alert tone="info">
      {price.total === null
        ? `${gone} Bu sürenin liste fiyatı yok; tutarı yazın.`
        : `${gone} Yeni tutar ${moneyText(price.total) as string}. İsterseniz yeniden yazın.`}
    </Alert>
  );
};

export type { TypedTotal };
export { daysOf, DroppedTotal, standingTotal };
