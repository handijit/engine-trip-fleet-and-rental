import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  createHelpScreenOf,
  EngineProvider,
  FirstStart,
  ImportPage,
  ProgramFrame,
  ProgramSearch,
} from "@handijitcom/app-kit/program-react";
import type { ProgramFrameProps } from "@handijitcom/app-kit/program-react";
import type { SearchHit } from "@handijitcom/app-kit/react";
import { createAttachmentClient } from "@handijitcom/domain-attachment";
import {
  ALL_RECORDS,
  ATTACHMENTS_CHANNEL,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type { TripProgramDefinition } from "@handijitcom/engine-trip-fleet-and-rental";
import { useMemo, useState } from "react";
import type { FC, ReactNode } from "react";

import { HELP } from "./help";
import { AttachmentsContext } from "./kit";
import { MENU, SETTINGS_ITEM } from "./menu";
import { CustomerPage } from "./pages/CustomerPage";
import { CustomersPage } from "./pages/CustomersPage";
import { PricesPage } from "./pages/PricesPage";
import { ReportDetailScreen, ReportsScreen } from "./pages/ReportsScreen";
import { SettingsScreen } from "./pages/SettingsScreen";
import { StockNewPage } from "./pages/StockNewPage";
import { StockPage } from "./pages/StockPage";
import { StockVehiclePage } from "./pages/StockVehiclePage";
import { TodayPage } from "./pages/TodayPage";
import { VehiclePage } from "./pages/VehiclePage";
import { VehiclesPage } from "./pages/VehiclesPage";
import type { Route } from "./routes";

type TripProgramProps = {
  readonly program: TripProgramDefinition;
  /** The page's `window.desktop` as a client (`createClient()` of electron/renderer). */
  readonly bridge: ProgramBridge;
};

/** The page of what the search found (`shell.search`). */
const routeOf = ({ kind, id }: SearchHit): Route | null => {
  switch (kind) {
    case "vehicle":
    case "customer":
      return { view: kind, id: String(id) };
    case "stock_vehicle":
      return { view: "stock-vehicle", id: String(id) };
    default:
      return null;
  }
};

/** A route's tab as its page takes it: none is the page's own first. */
const tabOf = <Tab extends string>(route: {
  readonly tab?: Tab;
}): { readonly tab?: Tab } =>
  route.tab === undefined ? {} : { tab: route.tab };

/** A whole program on the engine: app-kit's frame with the program's menu and screens. */
const TripProgram: FC<TripProgramProps> = ({ program, bridge }) => {
  const glyph = program.glyph as ProgramFrameProps<Route>["glyph"];
  // An import may be taken back from its message while another screen is open: that screen is
  // then drawn again and reads what is left.
  const [imports, setImports] = useState(0);
  const items = useMemo(
    () =>
      program.menu.map((id) => {
        const { term, label, ...item } = MENU[id];
        return {
          id,
          ...item,
          label: term === undefined ? label : program.term(term),
        };
      }),
    [program]
  );
  const files = useMemo(
    () =>
      program.isModuleOn("attachments")
        ? createAttachmentClient(
            (method, args) =>
              bridge.invoke(ATTACHMENTS_CHANNEL, { method, args }) as never
          )
        : null,
    [bridge, program]
  );
  const helpScreenOf = useMemo(
    () => createHelpScreenOf([...items, SETTINGS_ITEM]),
    [items]
  );
  const screenOf = (route: Route): ReactNode => {
    switch (route.view) {
      case "today":
        return <TodayPage key={imports} />;
      case "vehicles":
        return <VehiclesPage key={imports} {...tabOf(route)} />;
      case "vehicle":
        return <VehiclePage key={route.id} id={route.id} {...tabOf(route)} />;
      case "stock":
        return <StockPage key={imports} {...tabOf(route)} />;
      case "stock-new":
        return <StockNewPage />;
      case "stock-vehicle":
        return (
          <StockVehiclePage key={route.id} id={route.id} {...tabOf(route)} />
        );
      case "customers":
        return <CustomersPage key={imports} {...tabOf(route)} />;
      case "customer":
        return <CustomerPage key={route.id} id={route.id} {...tabOf(route)} />;
      case "prices":
        return <PricesPage />;
      case "reports":
        return <ReportsScreen />;
      case "report":
        return <ReportDetailScreen key={route.id} id={route.id} />;
      case "import":
        return (
          <ImportPage
            onDone={(outcome) => {
              if (outcome !== "cancelled") setImports((count) => count + 1);
            }}
          />
        );
      case "settings":
        // Not keyed by the section: a screen drawn anew would lose its unsaved fields.
        return (
          <SettingsScreen
            bridge={bridge}
            {...(route.section === undefined ? {} : { section: route.section })}
          />
        );
    }
  };
  return (
    <ProgramFrame<Route>
      name={program.name}
      glyph={glyph}
      bridge={bridge}
      initial={{ view: "today" }}
      items={items}
      settings={SETTINGS_ITEM}
      search={
        <ProgramSearch<Route>
          routeOf={routeOf}
          placeholder="Plaka, şasi, müşteri ya da telefon ara"
          kindLabels={{
            vehicle: program.term("vehicle"),
            stock_vehicle: program.term("stockVehicle"),
            customer: program.term("customer"),
          }}
        />
      }
      help={HELP}
      helpScreenOf={helpScreenOf}
      firstRun={(done) => (
        <FirstStart
          name={program.name}
          glyph={glyph}
          objects={`${program.term("vehicle.plural").toLocaleLowerCase("tr-TR")} ve ${program.term("customer.plural").toLocaleLowerCase("tr-TR")}`}
          done={done}
        />
      )}
    >
      {(route) => (
        <EngineProvider
          profile={program}
          terms={program.lookup}
          records={ALL_RECORDS}
        >
          <AttachmentsContext value={files}>
            {screenOf(route)}
          </AttachmentsContext>
        </EngineProvider>
      )}
    </ProgramFrame>
  );
};

export type { TripProgramProps };
export { TripProgram };
