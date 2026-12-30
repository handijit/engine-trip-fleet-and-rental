import { calculateCommercialDocument } from "@handijitcom/domain-commercial-document";
import type {
  DocumentDiscount,
  LineInput,
} from "@handijitcom/domain-commercial-document";
import type { Row } from "@handijitcom/data";
import { tripError } from "@handijitcom/engine-trip-fleet-and-rental";
import { z } from "zod";

import { kurus } from "./input";
import { money } from "./money";

/** A discount of a whole job, as the invoice package takes it: an amount, or a share of the total. */
type Discount = DocumentDiscount;

/** What a record keeps of its discount; its own amount columns are what is left after it. */
type DiscountColumns = {
  readonly discount_kind: "" | "amount" | "rate";
  /** Kuruş of an amount, hundredths of a percent of a rate. */
  readonly discount_value: number;
  /** What it takes off now. */
  readonly discount_amount: number;
};

const discountInput = z
  .union([
    z.object({ amount: kurus }).strict(),
    z.object({ rate: z.number().int().min(1).max(10_000) }).strict(),
  ])
  .nullable() as unknown as z.ZodType<Discount | null>;

const discountOf = ({
  discount_kind: kind,
  discount_value: value,
}: Pick<
  DiscountColumns,
  "discount_kind" | "discount_value"
>): Discount | null =>
  kind === "" || value === 0
    ? null
    : ({ [kind]: value } as unknown as Discount);

/** What a discount takes off a total with VAT inside: the invoice package's own arithmetic. */
const takenOff = (gross: number, discount: Discount | null): number =>
  discount === null || gross === 0
    ? 0
    : calculateCommercialDocument({
        // No rate of a day is read for a line without VAT.
        date: "2026-01-01",
        pricesIncludeVat: true,
        documentDiscount: discount,
        lines: [
          {
            description: "",
            quantity: 10_000,
            unitPrice: gross * 100,
            vatRate: 0,
          } as unknown as LineInput,
        ],
      }).totals.documentDiscount;

/**
 * A total after its discount. A share is of the total as it is now; an amount stays, as far as the
 * total goes. One typed over the total is refused (`isTyped`).
 */
const discounted = (
  gross: number,
  discount: Discount | null,
  isTyped = false
): { readonly net: number; readonly columns: DiscountColumns } => {
  if (
    isTyped &&
    discount !== null &&
    "amount" in discount &&
    discount.amount > gross
  )
    throw tripError(
      "INVALID",
      `İskonto toplamı (${money(gross)}) aşamaz.`,
      "discount"
    );
  const amount = takenOff(gross, discount);
  return {
    net: gross - amount,
    columns: {
      discount_kind:
        discount === null ? "" : "rate" in discount ? "rate" : "amount",
      discount_value:
        discount === null
          ? 0
          : "rate" in discount
            ? discount.rate
            : discount.amount,
      discount_amount: amount,
    },
  };
};

const columnsOf = (row: Row): DiscountColumns => row as DiscountColumns;

export type { Discount, DiscountColumns };
export { columnsOf, discounted, discountInput, discountOf };
