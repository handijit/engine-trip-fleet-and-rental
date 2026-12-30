import { discountShown } from "@handijitcom/engine-trip-fleet-and-rental";
import type { JobDiscount } from "@handijitcom/engine-trip-fleet-and-rental";
import { formatMoney } from "@handijitcom/ui";

type Line = { readonly term: string; readonly description: string };

/** The two lines over a total that has a discount in it; none where nothing was taken off. */
const discountLines = (
  net: number,
  given: { readonly discount: JobDiscount | null; readonly amount: number },
  cut = 0
): readonly Line[] => {
  const shown = discountShown(net, given, cut);
  return shown === null
    ? []
    : [
        { term: "Ara toplam", description: formatMoney(shown.gross) },
        { term: shown.name, description: formatMoney(shown.amount) },
      ];
};

/** The same of a row that keeps its discount in columns. */
type DiscountCells = {
  readonly discount_kind: "" | "amount" | "rate";
  readonly discount_value: number;
  readonly discount_amount: number;
};
const discountOfRow = (
  row: DiscountCells
): { readonly discount: JobDiscount | null; readonly amount: number } => ({
  discount:
    row.discount_kind === ""
      ? null
      : row.discount_kind === "rate"
        ? { rate: row.discount_value }
        : { amount: row.discount_value },
  amount: row.discount_amount,
});

/** The records a whole discount is typed for, and the operation that writes it. */
const DISCOUNT_OF = {
  "deals.deal": { channel: "deals.discount", key: "deal" },
  "rental.contract": { channel: "rental.contract.discount", key: "contract" },
  "rental.reservation": {
    channel: "rental.reservation.discount",
    key: "reservation",
  },
} as const;
type DiscountedRecord = keyof typeof DISCOUNT_OF;
/**
 * Whether a row's own cells already say its discount no longer changes. What they do not say (a
 * final invoice) the engine refuses with its sentence beside the cell.
 */
const isDiscountClosed = (
  row: Readonly<Record<string, unknown>>,
  record: DiscountedRecord
): boolean =>
  record === "deals.deal"
    ? row["stage"] === "delivered" || row["stage"] === "cancelled"
    : record === "rental.reservation"
      ? row["is_open"] !== true || row["quoted_total"] === null
      : row["status"] === "cancelled" ||
        (row["contract_kind"] === "long_term" && row["status"] !== "draft");

export type { DiscountCells, DiscountedRecord };
export { DISCOUNT_OF, discountLines, discountOfRow, isDiscountClosed };
