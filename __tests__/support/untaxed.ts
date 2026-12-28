import { PROGRAM } from "../../host/program";
import { openRental } from "./rental";
import { price } from "./trip";

type Rental = ReturnType<typeof openRental>;

/** A signed rental with an extra, and the draft of its invoice; the extra's own rate as given. */
const drafted = (extraRate: number | null, prepare?: (r: Rental) => void) => {
  const rental = openRental({ program: PROGRAM });
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  prepare?.(rental);
  const extra = rental.add("rates.extra", {
    name: "Bebek koltuğu",
    per: "rental",
    sale_price: price(500),
    vat_rate: extraRate,
  });
  const customer = rental.driver("Ali Demir");
  const { id } = rental.save({
    customer: customer.id,
    isConsumer: false,
    drivers: [{ customer: customer.id }],
    extras: [{ extra: extra.id, qty: 1 }],
  });
  rental.sign(rental.out(id));
  const { id: invoice } = rental.call<{ id: string }>("billing.invoice.draft", {
    source: rental.contractRef(id),
  });
  const { document } = rental.call<{
    document: {
      version: number;
      lines: { vatRate: number; id: string; exemptionCode: string | null }[];
    };
  }>("billing.invoice.detail", { invoice });
  return { rental, invoice, document };
};

export { drafted };
export type { Rental };
