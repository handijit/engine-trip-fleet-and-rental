/** What a supplier's paper may differ by without a question: 1 TL. */
const VAT_TOLERANCE = 100;
/** What is paid without VAT: a policy (KDV Kanunu md. 17/4-e) and the motor vehicle tax. */
const KINDS_WITHOUT_VAT: readonly string[] = Object.freeze([
  "insurance",
  "tax",
]);

/** The VAT of an expense by its kind, before the supplier's own paper says otherwise. */
const expenseVat = (
  kind: string | null,
  amount: number,
  /** The company's rate, in hundredths of a percent. */
  rate: number
): number =>
  kind !== null && KINDS_WITHOUT_VAT.includes(kind)
    ? 0
    : Math.round((amount * rate) / 10_000);

/** Whether a VAT written by hand is too far from the calculated one to be a rounding. */
const isVatFar = (calculated: number, written: number): boolean =>
  Math.abs(calculated - written) > VAT_TOLERANCE;

export { expenseVat, isVatFar };
