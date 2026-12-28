/** The lists a figure of the bottom bar opens, by the tab's filters: the screen's tab and the figure read them here. */
const BAR_FILTERS = {
  rented: { state: ["rented"] },
  available: { state: ["available"] },
  returning: { "returns-today": true },
  inStock: { status: ["in_stock"] },
  creditors: { creditor: true },
};

/** A figure of the bottom bar: what it says, and the screen and the tab whose list it counts. */
type BarFigure = {
  readonly id: string;
  readonly label: string;
  /** Kuruş for money, a number of rows otherwise. */
  readonly value: number;
  readonly kind: "count" | "money";
  readonly route:
    | { readonly view: string; readonly tab: string }
    | { readonly view: "report"; readonly id: string };
};

export { BAR_FILTERS };
export type { BarFigure };
