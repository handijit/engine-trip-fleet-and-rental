/** The general rate (KDV Kanunu md. 28), in hundredths of a percent. */
const GENERAL_VAT = 2_000;
/** What a supplier's paper may differ by without a question: 1 TL. */
const VAT_TOLERANCE = 100;
/** What is paid without VAT: a policy (KDV Kanunu md. 17/4-e) and the motor vehicle tax. */
const KINDS_WITHOUT_VAT: readonly string[] = Object.freeze([
  "insurance",
  "tax",
]);

/** The VAT of an expense by its kind, before the supplier's own paper says otherwise. */
const expenseVat = (kind: string | null, amount: number): number =>
  kind !== null && KINDS_WITHOUT_VAT.includes(kind)
    ? 0
    : Math.round((amount * GENERAL_VAT) / 10_000);

/** Whether a VAT written by hand is too far from the calculated one to be a rounding. */
const isVatFar = (calculated: number, written: number): boolean =>
  Math.abs(calculated - written) > VAT_TOLERANCE;

export { expenseVat, GENERAL_VAT, isVatFar };
