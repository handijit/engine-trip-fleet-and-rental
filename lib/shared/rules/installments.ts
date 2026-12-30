import { addMonths } from "@handijitcom/date";

/** A part of what is left of a sale, to be paid on its own day. */
type Installment = { readonly dueOn: string; readonly amount: number };

/** So many monthly parts of an amount from their first day; the kuruş left over go to the last. */
const installmentsOf = (
  amount: number,
  count: number,
  firstOn: string
): Installment[] => {
  const each = Math.floor(amount / count);
  return Array.from({ length: count }, (_, index) => ({
    // Each from the first day itself: one on the 31st goes back to it after a shorter month.
    dueOn: addMonths(firstOn, index),
    amount: index === count - 1 ? amount - each * (count - 1) : each,
  }));
};

const sumOf = (parts: readonly Installment[]): number =>
  parts.reduce((sum, { amount }) => sum + amount, 0);

/** The parts of a sale that costs less now: what it costs less comes off the last ones first. */
const installmentsWithin = (
  parts: readonly Installment[],
  most: number
): Installment[] => {
  let over = Math.max(0, sumOf(parts) - most);
  return parts
    .toReversed()
    .flatMap((part) => {
      const off = Math.min(over, part.amount);
      over -= off;
      return part.amount === off
        ? []
        : [{ ...part, amount: part.amount - off }];
    })
    .toReversed();
};

export type { Installment };
export { installmentsOf, installmentsWithin, sumOf as installmentsTotal };
