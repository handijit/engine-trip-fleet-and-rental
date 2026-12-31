import {
  commercialDocumentLiveData,
  commercialDocumentPaper,
  commercialDocumentPrintData,
  commercialDocumentTemplates,
} from "@handijitcom/domain-commercial-document";
import type { CommercialDocument } from "@handijitcom/domain-commercial-document";
import {
  receiptLiveData,
  receiptPrintData,
  sessionPrintData,
  treasuryTemplates,
} from "@handijitcom/domain-treasury";
import type { TemplateDefinition } from "@handijitcom/doc-template";
import {
  CUSTOMER,
  OUTPUT_NAMES,
  tripError,
} from "@handijitcom/engine-trip-fleet-and-rental";

import type { MoneySource, SourceRef } from "./money-source";
import { ownMoney } from "./own-money";
import { movementOf, vehicleBoxes } from "./paper-about";
import { OWN_PAID } from "./templates";
import type { TripWorld } from "./world";

/**
 * Kapora makbuzu (TBK md. 177, 178): the money binds the bargain and comes off the price; it is
 * no forfeit, and the paper never says it is not given back. It speaks of this money alone: a balance
 * beside it would read as money the business owes.
 */
const kapora = (roll: boolean): TemplateDefinition => ({
  key: roll ? "trip.down-payment-roll" : "trip.down-payment",
  name: "Kapora makbuzu",
  kind: "receipt",
  paper: roll ? "receipt-80" : "A5-landscape",
  source: `{{> letterhead}}
{{#if stamp}}<p class="hd-note"><strong>{{stamp}}</strong></p>{{/if}}
<p>No: <strong>{{number}}</strong> · Tarih: {{date | day}}</p>
<p>{{party}} adlı müşteriden{{#if phone}} ({{phone | phone}}){{/if}}, {{subject}} için <strong>{{amount | money:currency}}</strong> ({{amount | words}}) {{method}} ile alınmıştır.</p>
<p>Bu tutar bağlanma parasıdır ve toplam bedelden düşülür. Cayma parası değildir. Bu makbuz fatura yerine geçmez.</p>
<div class="hd-signs"><div><span class="hd-sign__title">Teslim alan: {{company.name}}</span></div></div>
{{> footer}}`,
});

/** The money's papers: a receipt, a down payment's, the day end's report, the invoice. */
const registerBillingOutputs = (world: TripWorld): void => {
  const { hooks, outputs, program, services } = world;
  const { documents, treasury } = services;
  const templates = treasuryTemplates();
  const title = (code: string) => (movementId: string) =>
    `${OUTPUT_NAMES[code] as string} ${treasury.receiptData(movementId as never).number}`;
  const fileName = (code: string) => (movementId: string) => {
    const { number, partyName } = treasury.receiptData(movementId as never);
    return {
      of: partyName,
      document: OUTPUT_NAMES[code] as string,
      detail: number,
    };
  };
  const live = (movementId: string) =>
    receiptLiveData(treasury.receiptData(movementId as never));

  /** Every receipt is of an account's money: an expense has none. */
  const phoneOf = (account: string | null): string | null =>
    world.record(CUSTOMER.id).get(account as string)?.["phone"] as
      string | null;

  outputs.register({
    code: "payment",
    layouts: {
      "receipt-80": templates.receiptRoll,
      "A5-landscape": templates.receipt,
    },
    title: title("payment"),
    fileName: fileName("payment"),
    data: (movementId, company) => {
      const { account, records } = movementOf(world, movementId);
      return receiptPrintData(treasury.receiptData(movementId as never), {
        company,
        partyPhone: phoneOf(account),
        about: vehicleBoxes(world, records),
      });
    },
    frozen: () => true,
    live,
  });
  outputs.register({
    code: "down-payment",
    layouts: { "receipt-80": kapora(true), "A5-landscape": kapora(false) },
    title: title("down-payment"),
    fileName: fileName("down-payment"),
    data: (movementId, company) => {
      const { amount, partyAccountId, sourceId, sourceType } =
        treasury.getMovement(movementId as never);
      const source = hooks.moneySources.get(sourceType as string);
      return {
        ...receiptPrintData(treasury.receiptData(movementId as never), {
          company,
        }),
        subject: (source as Required<MoneySource>).advanceFor(
          sourceId as string
        ),
        amount,
        phone: phoneOf(partyAccountId),
      };
    },
    frozen: () => true,
    live,
  });
  outputs.register({
    code: "cash-close",
    layouts: { A4: templates.closing, "receipt-80": templates.closingRoll },
    fileName: (sessionId) => {
      const { account, session } = treasury.sessionSummary(sessionId as never);
      return {
        of: account.name,
        document: OUTPUT_NAMES["cash-close"] as string,
        detail: session.closingDate ?? world.clock.today(),
      };
    },
    data: (sessionId, company) =>
      sessionPrintData(treasury.sessionSummary(sessionId as never), {
        company,
      }),
    frozen: (sessionId) =>
      treasury.sessionSummary(sessionId as never).session.status === "closed",
  });

  const documentOf = (documentId: string): CommercialDocument => {
    const document = documents.get(documentId);
    if (document === null) throw tripError("NOT_FOUND", "Fatura bulunamadı.");
    return document;
  };
  const invoiceName = ({ type }: CommercialDocument): string =>
    type === "sales_invoice" ? program.term("invoice") : "İade faturası";
  outputs.register({
    code: "invoice",
    layouts: {
      A4: commercialDocumentTemplates(undefined, {
        beforeFooter: OWN_PAID,
      }).invoice,
    },
    title: (documentId) => {
      const document = documentOf(documentId);
      return [invoiceName(document), document.number].filter(Boolean).join(" ");
    },
    fileName: (documentId) => {
      const document = documentOf(documentId);
      return {
        // Every invoice is made out to a card, whose name it carries.
        of: (document.party as { name: string }).name,
        document: invoiceName(document),
        // A draft has no number yet: its day.
        detail: document.number ?? document.date,
      };
    },
    data: (documentId, company) => {
      const document = documentOf(documentId);
      const own = document.lines.flatMap(({ origin }): SourceRef[] =>
        origin === null ? [] : [origin]
      );
      return {
        ...commercialDocumentPrintData(document, {
          company,
          about: vehicleBoxes(world, own),
        }),
        // An invoice writes no debt of its own: what is paid is that of the records it is of.
        own:
          document.type === "sales_invoice" &&
          own.every(
            ({ type, id }) =>
              hooks.moneySources.get(type)?.account(id) === document.accountId
          )
            ? ownMoney(world, {
                total: document.totals.payable,
                debts: own.filter(
                  ({ id }, index) =>
                    own.findIndex((other) => other.id === id) === index
                ),
                advances: own.flatMap(
                  ({ type, id }) =>
                    hooks.moneySources.get(type)?.advancesOf?.(id) ?? []
                ),
              })
            : null,
      };
    },
    frozen: (documentId) => commercialDocumentPaper(documentOf(documentId)),
    live: (documentId) => commercialDocumentLiveData(documentOf(documentId)),
  });
};

export { registerBillingOutputs };
