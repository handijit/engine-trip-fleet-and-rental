/** A discount of a whole job: kuruş of it, or hundredths of a percent of it. */
type JobDiscount = { readonly amount: number } | { readonly rate: number };

/** A discount as a paper names it: "İskonto", "İskonto (%10)". */
const discountName = (discount: JobDiscount | null): string =>
  discount !== null && "rate" in discount
    ? `İskonto (%${(discount.rate / 100).toLocaleString("tr")})`
    : "İskonto";

/** What a paper writes of a discount between the subtotal and the total. */
type DiscountShown = {
  readonly gross: number;
  readonly name: string;
  /** Below nought: it is taken off. */
  readonly amount: number;
};
/** Null when nothing was taken off: the paper then says the total alone. */
const discountShown = (
  net: number,
  {
    discount,
    amount,
  }: { readonly discount: JobDiscount | null; readonly amount: number },
  /** What the return took off beside it: the two are one figure. */
  cut = 0
): DiscountShown | null => {
  const whole = amount + cut;
  return whole === 0
    ? null
    : {
        gross: net + whole,
        name: cut === 0 ? discountName(discount) : discountName(null),
        amount: -whole,
      };
};

export type { DiscountShown, JobDiscount };
export { discountName, discountShown };
