import type { DocumentChoiceRules } from "@handijitcom/doc-template";

/** What two people sign, or what the law words: it names whom to call, and nothing is added to it. */
const BINDING: DocumentChoiceRules = {
  phone: "always",
  signs: "always",
  note: "never",
};
/** A paper of the house: a note to the customer has no place on it. */
const INSIDE: DocumentChoiceRules = { signs: "on", note: "never" };

/**
 * What the company may switch on each document (ORTAK section 15). A document that is not here, and a
 * choice it leaves out, follow doc-template: the logo, the phone and the note are the company's to
 * choose; the signature boxes and the VAT always print.
 */
const DOCUMENT_RULES: Readonly<Record<string, DocumentChoiceRules>> = {
  // Kiralama Yön. md. 10: both sides sign it, and it names the lessor with their phone.
  "rental-contract": BINDING,
  "pre-information": BINDING,
  "privacy-notice": BINDING,
  "driver-notice": BINDING,
  "sale-protocol": BINDING,
  "consignment-slip": BINDING,
  "handover-slip": { signs: "always" },
  "delivery-slip": { signs: "always" },
  // Their own lines name the company with its phone.
  "reservation-confirm": { phone: "always" },
  "price-card": { phone: "always", note: "never" },
  "appraisal-form": { signs: "on" },
  payment: { signs: "on" },
  "down-payment": { signs: "on" },
  "cash-close": INSIDE,
  "profit-statement": INSIDE,
  "vehicle-card": INSIDE,
};

export { DOCUMENT_RULES };
