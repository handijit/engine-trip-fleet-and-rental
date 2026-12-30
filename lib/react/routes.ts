import type { SettingsSectionId } from "@handijitcom/app-kit/react";

type VehiclesTab =
  | "available"
  | "rented"
  | "off"
  | "documents"
  | "all"
  | "classes"
  | "checklist"
  | "rules";
type PricesTab = "list" | "extras" | "rules";
type StaffTab = "active" | "left" | "all";
type StockTab =
  | "in_stock"
  | "standing"
  | "reserved"
  | "consignment"
  | "partnership"
  | "sold"
  | "all"
  | "rules";
/** `collections` and `payments` are the till's own list, what came in and what went out. */
type TillTab =
  "collections" | "payments" | "advances" | "deposits" | "invoices" | "till";
type RentalsTab =
  | "reservations"
  | "draft"
  | "open"
  | "overdue"
  | "returning"
  | "closing"
  | "papers"
  | "all"
  | "rules";
type ChargesTab = "unmatched" | "matched" | "charged" | "disputed" | "all";
type AppraisalsTab = "open" | "accepted" | "rejected" | "expired";
type DealsTab = "board" | "all";
type WantedTab = "matched" | "open" | "closed";
type CustomersTab =
  | "person"
  | "company"
  | "buyers"
  | "sellers"
  | "partners"
  | "debtors"
  | "creditors"
  | "risky"
  | "all";

/** A place of the plan a new rental starts from. */
type RentalStart = {
  readonly startsAt: string;
  readonly endsAt: string;
  readonly vehicle?: string;
  readonly vehicleClass?: string;
};

/** Every screen of the program: one route per screen, a record's page carries its id. */
type Route =
  | { readonly view: "today" }
  | { readonly view: "vehicles"; readonly tab?: VehiclesTab }
  | {
      readonly view: "vehicle";
      readonly id: string;
      /** The page's tab (`summary`, `expenses`, `damage`, `upkeep`, `files`). */
      readonly tab?: string;
    }
  | { readonly view: "stock"; readonly tab?: StockTab }
  | {
      readonly view: "stock-new";
      /** The appraisal the vehicle is bought by. */
      readonly appraisal?: string;
    }
  | {
      readonly view: "stock-vehicle";
      readonly id: string;
      /** `summary`, `expenses`, `damage`, `interests`, `files`, `listing`. */
      readonly tab?: string;
    }
  | {
      readonly view: "customers";
      readonly tab?: CustomersTab;
      readonly isAdding?: boolean;
    }
  | {
      readonly view: "staff";
      readonly tab?: StaffTab;
      readonly isAdding?: boolean;
    }
  | {
      readonly view: "customer";
      readonly id: string;
      /** `summary`, `account`, `files`. */
      readonly tab?: string;
    }
  | {
      readonly view: "calendar";
      /** "Müsaitlik sor" stands open (F2). */
      readonly isAsking?: boolean;
    }
  | { readonly view: "rentals"; readonly tab?: RentalsTab }
  | {
      readonly view: "rental-new";
      /** What the wizard opens with: a draft contract, a reservation, or a place of the plan. */
      readonly contract?: string;
      readonly reservation?: string;
      readonly start?: RentalStart;
      /** The renter whose page it was started from. */
      readonly customer?: string;
    }
  | {
      readonly view: "rental";
      readonly id: string;
      /** `summary`, `drivers`, `handover`, `account`, `notice`, `history`. */
      readonly tab?: string;
      /** Written just now with a deposit to take: it is asked for at once. */
      readonly isNew?: boolean;
    }
  | { readonly view: "reservation"; readonly id: string }
  | {
      readonly view: "handover";
      readonly id: string;
      readonly kind: "in" | "out";
    }
  | { readonly view: "return"; readonly id: string }
  | {
      readonly view: "charges";
      readonly tab?: ChargesTab;
      /** One of them opened at once (from Bugün). */
      readonly charge?: string;
    }
  | { readonly view: "charges-import" }
  | { readonly view: "appraisals"; readonly tab?: AppraisalsTab }
  | {
      readonly view: "appraisal";
      /** Null: a new one. */
      readonly id: string | null;
      readonly isEditing?: boolean;
    }
  | {
      readonly view: "deals";
      readonly tab?: DealsTab;
      /** The form of a new one stands open (Ctrl+N). */
      readonly isAdding?: boolean;
    }
  | {
      readonly view: "deal";
      readonly id: string;
      /** `summary`, `account`, `tradein`, `files`, `shares`. */
      readonly tab?: string;
      /** Opened just now: its down payment is asked for at once. */
      readonly isNew?: boolean;
    }
  | {
      readonly view: "wanted";
      readonly tab?: WantedTab;
      readonly isAdding?: boolean;
    }
  | {
      readonly view: "till";
      readonly tab?: TillTab;
      /** The window of a collection stands open (Ctrl+N). */
      readonly isAdding?: boolean;
    }
  | { readonly view: "invoice"; readonly id: string }
  | { readonly view: "day-end" }
  | { readonly view: "day-ends" }
  | { readonly view: "prices"; readonly tab?: PricesTab }
  | { readonly view: "reports" }
  | { readonly view: "report"; readonly id: string }
  | { readonly view: "import" }
  | { readonly view: "settings"; readonly section?: SettingsSectionId };

/**
 * The screens that are a form from the start: a read-only program opens none of them. "Hesabı kapat" shows
 * how the vehicle left and came back beside its fields, so it stays open to be read.
 */
const isWriteRoute = (route: Route): boolean => {
  switch (route.view) {
    case "rental-new":
    case "handover":
    case "charges-import":
    case "stock-new":
    case "import":
      return true;
    case "appraisal":
      return route.id === null || route.isEditing === true;
    case "customers":
    case "deals":
    case "staff":
    case "till":
    case "wanted":
      return route.isAdding === true;
    default:
      return false;
  }
};

/** What makes two routes one tab: the view and its record, and what a new rental starts from. */
const tabIdentity = (route: Route): string => {
  switch (route.view) {
    case "rental-new":
      return JSON.stringify([
        route.view,
        route.contract,
        route.reservation,
        route.start,
        route.customer,
      ]);
    case "stock-new":
      return `${route.view}:${route.appraisal ?? ""}`;
    case "handover":
      return `${route.view}:${route.kind}:${route.id}`;
    default:
      return "id" in route ? `${route.view}:${route.id ?? ""}` : route.view;
  }
};

export type {
  AppraisalsTab,
  ChargesTab,
  CustomersTab,
  DealsTab,
  PricesTab,
  RentalStart,
  RentalsTab,
  Route,
  StaffTab,
  StockTab,
  TillTab,
  VehiclesTab,
  WantedTab,
};
export { isWriteRoute, tabIdentity };
