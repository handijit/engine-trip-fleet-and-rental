import type { TripModule } from "./modules";
import { omit } from "./omit";

/** The lists a figure of the bottom bar opens, by the tab's filters: the screen's tab and the figure read them here. */
const BAR_FILTERS = {
  rented: { state: ["rented"] },
  available: { state: ["available"] },
  returning: { "returns-today": true },
  /** Those a deposit was taken for stand in the gallery too. */
  inStock: { status: ["in_stock", "reserved"] },
  creditors: { creditor: true },
};

type BarFigureId =
  | "available"
  | "bank"
  | "cash"
  | "inStock"
  | "payable"
  | "receivable"
  | "rented"
  | "returning"
  | "stockValue";

/** A figure of the bottom bar: what it says, and the screen and the tab whose list it counts. */
type BarFigure = {
  readonly id: BarFigureId;
  readonly label: string;
  /** Kuruş for money, a number of rows otherwise. */
  readonly kind: "count" | "money";
  readonly route:
    | { readonly view: "customers"; readonly tab: "creditors" | "debtors" }
    | { readonly view: "rentals"; readonly tab: "returning" }
    | { readonly view: "report"; readonly id: "stock" }
    | { readonly view: "stock"; readonly tab: "standing" }
    | { readonly view: "till"; readonly tab: "till" }
    | { readonly view: "vehicles"; readonly tab: "available" | "rented" };
};

/** The figures by the module whose list they are of, in the bar's order. */
const FIGURES: readonly (BarFigure & { readonly module: TripModule })[] = [
  {
    module: "rental",
    id: "rented",
    label: "Kirada",
    kind: "count",
    route: { view: "vehicles", tab: "rented" },
  },
  {
    module: "rental",
    id: "available",
    label: "Boşta",
    kind: "count",
    route: { view: "vehicles", tab: "available" },
  },
  {
    module: "rental",
    id: "returning",
    label: "Bugün dönecek",
    kind: "count",
    route: { view: "rentals", tab: "returning" },
  },
  {
    module: "stock",
    id: "inStock",
    label: "Stoktaki araç",
    kind: "count",
    route: { view: "stock", tab: "standing" },
  },
  {
    module: "stock",
    id: "stockValue",
    label: "Stok değeri",
    kind: "money",
    route: { view: "report", id: "stock" },
  },
  {
    module: "billing",
    id: "receivable",
    label: "Alacak",
    kind: "money",
    route: { view: "customers", tab: "debtors" },
  },
  // Only a gallery buys from those it sells to; its design asks for it.
  {
    module: "deals",
    id: "payable",
    label: "Borç",
    kind: "money",
    route: { view: "customers", tab: "creditors" },
  },
  {
    module: "billing",
    id: "cash",
    label: "Kasa",
    kind: "money",
    route: { view: "till", tab: "till" },
  },
  {
    module: "billing",
    id: "bank",
    label: "Banka",
    kind: "money",
    route: { view: "till", tab: "till" },
  },
];

/** The figures of a program's bottom bar: those of the modules it has. */
const barFiguresOf = (
  isModuleOn: (module: TripModule) => boolean
): readonly BarFigure[] =>
  FIGURES.filter(({ module }) => isModuleOn(module)).map((figure) =>
    omit(figure, "module")
  );

export { BAR_FILTERS, barFiguresOf };
export type { BarFigure, BarFigureId };
