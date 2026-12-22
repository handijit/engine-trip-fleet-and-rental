import type { MenuItemId } from "@handijitcom/engine-trip-fleet-and-rental";
import type { ReactNode } from "react";
import {
  BarChart,
  CarFront,
  Gear,
  House,
  People,
  Tag,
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
  vehicles: {
    label: "Araçlar",
    term: "vehicle.plural",
    route: { view: "vehicles" },
    matches: ["vehicle"],
    icon: <CarFront />,
  },
  stock: {
    label: "Stok araçlar",
    term: "stockVehicle.plural",
    route: { view: "stock" },
    matches: ["stock-vehicle", "stock-new"],
    icon: <Tag />,
  },
  customers: {
    label: "Müşteriler",
    term: "customer.plural",
    route: { view: "customers" },
    matches: ["customer"],
    icon: <People />,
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
  matches: ["import", "prices"] as const,
  icon: <Gear />,
};

export { MENU, SETTINGS_ITEM };
