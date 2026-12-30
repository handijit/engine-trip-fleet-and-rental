import { SALES_INVOICE_TYPES } from "@handijitcom/domain-commercial-document";
import type {
  CommercialDocument,
  LineInput,
} from "@handijitcom/domain-commercial-document";
import type { RecordRef } from "@handijitcom/domain-commercial-document";

import { TRIP_RECORD_TYPES } from "@handijitcom/engine-trip-fleet-and-rental";

import type { SourceRef } from "./money-source";
import type { TripWorld } from "./world";

const [SALES_INVOICE, SALES_RETURN] = SALES_INVOICE_TYPES;
/** One, as a document's quantity. */
const ONE = 10_000;
/** A kuruş in a unit price's ten-thousandths. */
const PRICE_OF_KURUS = 100;

type LineTerms = {
  /** What the amount is of, when it is a price by the day. */
  readonly days?: number;
  /** Its card's rate, the company's without one, or the law's own. */
  readonly vatRate: number;
};

/**
 * A line of one amount with its VAT inside, naming the record it is of. Why a line has no VAT is the
 * company's to say: its rate was made 0 by hand, on the extra's card or in the settings.
 */
const invoiceLine = (
  description: string,
  amount: number,
  origin: SourceRef,
  { days = 1, vatRate }: LineTerms
): LineInput => {
  // So many days at a price a day, when the amount is a whole price of them.
  const isDaily = days > 1 && (amount * PRICE_OF_KURUS) % days === 0;
  return {
    description,
    quantity: (isDaily ? days * ONE : ONE) as LineInput["quantity"],
    unitCode: isDaily ? "DAY" : "C62",
    unitPrice: ((amount * PRICE_OF_KURUS) /
      (isDaily ? days : 1)) as NonNullable<LineInput["unitPrice"]>,
    vatRate: vatRate as NonNullable<LineInput["vatRate"]>,
    origin: origin as RecordRef,
  };
};

/**
 * What standing invoices already say of a record, drafts among them unless only the issued count.
 * The discount of an invoice is of the record's own lines alone, whatever else is charged on it.
 */
const invoicedOf = (
  { services: { documents, invoices } }: Pick<TripWorld, "services">,
  origin: SourceRef,
  isIssuedOnly = false
): number =>
  invoices
    .liveInvoices({ origin: origin as RecordRef })
    .filter(({ finalizedAt }) => !isIssuedOnly || finalizedAt !== null)
    .reduce((whole, { id }) => {
      const { lines, totals } = documents.get(id) as CommercialDocument;
      const own = lines.filter((line) => line.origin?.id === origin.id);
      return own.length === 0
        ? whole
        : own.reduce(
            (sum, line) => sum + line.payableAmount + line.allocatedDiscount,
            whole - totals.documentDiscount
          );
    }, 0);

/**
 * Which of the charges stand on a live invoice, by the package's own rule (a cancelled invoice and
 * a line returned whole ask again), each invoice read once however many charges it has. A draft let
 * go of keeps its lines, so whether it stands is asked of the document.
 */
const invoicedCharges = (
  { data, services: { documents } }: Pick<TripWorld, "data" | "services">,
  charges: readonly string[]
): ReadonlySet<string | undefined> => {
  const rows = data.db
    .prepare(
      `SELECT DISTINCT l.document_id AS id FROM json_each(?) c
       CROSS JOIN commercialdocument_line l ON l.origin_type = ? AND l.origin_id = c.value
         AND l.deleted_at IS NULL
       CROSS JOIN commercialdocument_document d ON d.id = l.document_id AND d.deleted_at IS NULL`
    )
    .all(JSON.stringify(charges), TRIP_RECORD_TYPES.chargeback) as {
    id: string;
  }[];
  return new Set(
    rows.flatMap(({ id }) => {
      const { type, status, storedStatus, lines } = documents.get(
        id
      ) as CommercialDocument;
      if (
        type !== SALES_INVOICE ||
        status === "cancelled" ||
        status === "rejected"
      )
        return [];
      const returned =
        storedStatus === "final"
          ? new Set(
              documents
                .remaining(id, SALES_RETURN)
                .filter(({ remaining }) => remaining === 0)
                .map(({ lineId }) => lineId)
            )
          : new Set<string>();
      return lines
        .filter((line) => !returned.has(line.id))
        .map(({ origin }) => origin?.id);
    })
  );
};

/** A draft of what a record has not been invoiced for; null when nothing is left. */
const draftInvoice = (
  { clock, deposits, services }: TripWorld,
  ref: SourceRef
): { readonly id: string; readonly version: number } | null => {
  const { account, lines, discount } = deposits.sourceOf(ref).invoice(ref.id);
  if (lines.length === 0) return null;
  const { id, version } = services.documents.createDraft({
    type: SALES_INVOICE,
    date: clock.today(),
    accountId: account,
    pricesIncludeVat: true,
    documentDiscount: discount ?? null,
    lines: [...lines],
  });
  return { id, version };
};

/**
 * Lets go of a record's drafts, whose amounts no longer hold; answers whom the last one was made out
 * to. An issued invoice stays as it is printed.
 */
const dropDrafts = (
  { services: { documents, invoices } }: Pick<TripWorld, "services">,
  origin: SourceRef
): string | null => {
  let recipient: string | null = null;
  for (const { id, version, finalizedAt } of invoices.liveInvoices({
    origin: origin as RecordRef,
  })) {
    if (finalizedAt !== null) continue;
    recipient = (documents.get(id) as CommercialDocument).accountId;
    documents.removeDraft(id, version);
  }
  return recipient;
};

/** A draft of what is not invoiced yet, made out to another than the renter when one is named. */
const draftInvoiceFor = (
  world: TripWorld,
  ref: SourceRef,
  recipient: string | null
): { readonly id: string } | null => {
  const invoice = draftInvoice(world, ref);
  if (invoice !== null && recipient !== null)
    world.services.documents.updateDraft(invoice.id, invoice.version, {
      accountId: recipient as CommercialDocument["accountId"],
    });
  return invoice;
};

/**
 * Writes a record's drafts anew after its amount changed; none is written where none was. One made
 * out to another person than the record's own stays theirs.
 */
const renewDrafts = (
  world: TripWorld,
  ref: SourceRef,
  /** Whose the record was when the drafts were written. */
  account: string
): void => {
  const recipient = dropDrafts(world, ref);
  if (recipient !== null)
    draftInvoiceFor(world, ref, recipient === account ? null : recipient);
};

export {
  draftInvoice,
  draftInvoiceFor,
  dropDrafts,
  invoicedCharges,
  invoicedOf,
  invoiceLine,
  renewDrafts,
  SALES_INVOICE,
};
