import { SALES_INVOICE_TYPES } from "@handijitcom/domain-commercial-document";
import type {
  CommercialDocument,
  LineInput,
} from "@handijitcom/domain-commercial-document";
import type { RecordRef } from "@handijitcom/domain-commercial-document";

import type { SourceRef } from "./money-source";
import type { TripWorld } from "./world";

const [SALES_INVOICE] = SALES_INVOICE_TYPES;
/** The general rate (KDV Kanunu md. 28), in hundredths of a percent. */
const GENERAL_VAT = 2_000;
/** One, as a document's quantity. */
const ONE = 10_000;
/** A kuruş in a unit price's ten-thousandths. */
const PRICE_OF_KURUS = 100;

/** A line of one amount with its VAT inside, naming the record it is of. */
const invoiceLine = (
  description: string,
  amount: number,
  origin: SourceRef,
  days = 1
): LineInput => {
  // So many days at a price a day, when the amount is a whole price of them.
  const isDaily = days > 1 && (amount * PRICE_OF_KURUS) % days === 0;
  return {
    description,
    quantity: (isDaily ? days * ONE : ONE) as LineInput["quantity"],
    unitCode: isDaily ? "DAY" : "C62",
    unitPrice: ((amount * PRICE_OF_KURUS) /
      (isDaily ? days : 1)) as NonNullable<LineInput["unitPrice"]>,
    vatRate: GENERAL_VAT as NonNullable<LineInput["vatRate"]>,
    origin: origin as RecordRef,
  };
};

/** What standing invoices, drafts among them, already say of a record. */
const invoicedOf = (
  { services: { documents, invoices } }: Pick<TripWorld, "services">,
  origin: SourceRef
): number =>
  invoices
    .liveInvoices({ origin: origin as RecordRef })
    .flatMap(({ id }) => (documents.get(id) as CommercialDocument).lines)
    .filter((line) => line.origin?.id === origin.id)
    .reduce((sum, line) => sum + line.payableAmount, 0);

/** A draft of what a record has not been invoiced for; null when nothing is left. */
const draftInvoice = (
  { clock, deposits, services }: TripWorld,
  ref: SourceRef
): { readonly id: string; readonly version: number } | null => {
  const { account, lines } = deposits.sourceOf(ref).invoice(ref.id);
  if (lines.length === 0) return null;
  const { id, version } = services.documents.createDraft({
    type: SALES_INVOICE,
    date: clock.today(),
    accountId: account,
    pricesIncludeVat: true,
    lines: [...lines],
  });
  return { id, version };
};

export { draftInvoice, invoicedOf, invoiceLine, SALES_INVOICE };
