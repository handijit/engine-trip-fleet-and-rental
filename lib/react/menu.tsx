import type { MenuItemId } from "@handijitcom/engine-trip-fleet-and-rental";
import type { ReactNode } from "react";
import {
  ArrowLeftRight,
  BarChart,
  Binoculars,
  Calendar3,
  CarFront,
  CashStack,
  Gear,
  Handbag,
  House,
  Key,
  People,
  PersonBadge,
  Signpost,
  Tag,
  Tags,
} from "react-bootstrap-icons";

import type { Route } from "./routes";

type MenuItem = {
  readonly label: string;
  /** The engine's word it is called by, where a sector may say it its own way. */
  readonly term?: string;
  readonly route: Route;
  /** The other screens the item is current on (a record's page under its list). */
  readonly matches?: readonly Route["view"][];
  readonly icon: ReactNode;
};

/** Every item of the sidebar; the program's menu names those it has, in its order. */
const MENU: Readonly<Record<MenuItemId, MenuItem>> = {
  today: { label: "Bugün", route: { view: "today" }, icon: <House /> },
  calendar: {
    label: "Takvim",
    route: { view: "calendar" },
    icon: <Calendar3 />,
  },
  rentals: {
    label: "Kiralamalar",
    term: "contract.plural",
    route: { view: "rentals" },
    matches: ["rental", "rental-new", "reservation", "handover", "return"],
    icon: <Key />,
  },
  vehicles: {
    label: "Araçlar",
    term: "vehicle.plural",
    route: { view: "vehicles" },
    matches: ["vehicle"],
    icon: <CarFront />,
  },
  charges: {
    label: "Ceza ve geçişler",
    term: "chargeback.plural",
    route: { view: "charges" },
    matches: ["charges-import"],
    icon: <Signpost />,
  },
  stock: {
    label: "Stok araçlar",
    term: "stockVehicle.plural",
    route: { view: "stock" },
    matches: ["stock-vehicle", "stock-new"],
    icon: <Tag />,
  },
  appraisals: {
    label: "Alım ve takas",
    route: { view: "appraisals" },
    matches: ["appraisal"],
    icon: <ArrowLeftRight />,
  },
  deals: {
    label: "Satışlar",
    term: "deal.plural",
    route: { view: "deals" },
    matches: ["deal"],
    icon: <Handbag />,
  },
  wanted: {
    label: "Arayışlar",
    term: "wanted.plural",
    route: { view: "wanted" },
    icon: <Binoculars />,
  },
  customers: {
    label: "Müşteriler",
    term: "customer.plural",
    route: { view: "customers" },
    matches: ["customer"],
    icon: <People />,
  },
  till: {
    label: "Kasa ve faturalar",
    route: { view: "till" },
    matches: ["invoice", "day-end", "day-ends"],
    icon: <CashStack />,
  },
  prices: { label: "Fiyatlar", route: { view: "prices" }, icon: <Tags /> },
  staff: {
    label: "Personel",
    term: "staff.plural",
    route: { view: "staff" },
    icon: <PersonBadge />,
  },
  reports: {
    label: "Raporlar",
    route: { view: "reports" },
    matches: ["report"],
    icon: <BarChart />,
  },
};

const SETTINGS_ITEM = {
  id: "settings",
  route: { view: "settings" } as Route,
  matches: ["import"] as const,
  icon: <Gear />,
};

export { MENU, SETTINGS_ITEM };
