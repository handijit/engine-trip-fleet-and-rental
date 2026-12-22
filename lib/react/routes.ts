import type { LICENSE_SECTION } from "@handijitcom/app-kit/program-react";

/** Ayarlar's sections. */
type SettingsSection =
  | "company"
  | "classes"
  | "prices"
  | "extras"
  | "rental"
  | "vehicles"
  | "stock"
  | "messages"
  | "import"
  | "sample"
  | "backup"
  | typeof LICENSE_SECTION;

type VehiclesTab = "available" | "rented" | "off" | "documents" | "all";
type StockTab =
  "in_stock" | "reserved" | "consignment" | "partnership" | "sold" | "all";
type CustomersTab = "person" | "company" | "debtors" | "risky" | "all";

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
  | { readonly view: "stock-new" }
  | {
      readonly view: "stock-vehicle";
      readonly id: string;
      /** `summary`, `expenses`, `damage`, `interests`, `files`, `listing`. */
      readonly tab?: string;
    }
  | { readonly view: "customers"; readonly tab?: CustomersTab }
  | {
      readonly view: "customer";
      readonly id: string;
      /** `summary`, `account`, `files`. */
      readonly tab?: string;
    }
  | { readonly view: "prices" }
  | { readonly view: "reports" }
  | { readonly view: "report"; readonly id: string }
  | { readonly view: "import" }
  | { readonly view: "settings"; readonly section?: SettingsSection };

export type { CustomersTab, Route, SettingsSection, StockTab, VehiclesTab };
