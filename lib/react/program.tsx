import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  createHelpScreenOf,
  DayStart,
  EngineProvider,
  FirstStart,
  ImportPage,
  ProgramFrame,
  ProgramSearch,
} from "@handijitcom/app-kit/program-react";
import type { ProgramFrameProps } from "@handijitcom/app-kit/program-react";
import { useNavigation } from "@handijitcom/app-kit/react";
import type { GuidedTour, SearchHit } from "@handijitcom/app-kit/react";
import { createAttachmentClient } from "@handijitcom/domain-attachment";
import {
  ALL_RECORDS,
  ATTACHMENTS_CHANNEL,
  omit,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type { TripProgramDefinition } from "@handijitcom/engine-trip-fleet-and-rental";
import { Fragment, useEffect, useMemo, useState } from "react";
import type { FC, ReactNode } from "react";

import { helpOf } from "./help";
import { ChargesImportPage } from "./charges/import";
import { ChargesPage } from "./charges/page";
import { AppraisalPage, AppraisalsPage } from "./gallery/appraisal";
import { DealPage } from "./gallery/deal-page";
import { DealsPage } from "./gallery/deals";
import { WantedPage } from "./gallery/wanted";
import { AttachmentsContext } from "./kit";
import { MENU, SETTINGS_ITEM } from "./menu";
import { CustomerPage } from "./pages/CustomerPage";
import { CustomersPage } from "./pages/CustomersPage";
import { DayEndPage, DayEndsPage } from "./pages/DayEndPage";
import { InvoicePage } from "./pages/InvoicePage";
import { PricesPage } from "./pages/PricesPage";
import { ReportDetailScreen, ReportsScreen } from "./pages/ReportsScreen";
import { SettingsScreen } from "./pages/SettingsScreen";
import { StaffPage } from "./pages/StaffPage";
import { StockNewPage } from "./pages/StockNewPage";
import { StockPage } from "./pages/StockPage";
import { StockVehiclePage } from "./pages/StockVehiclePage";
import { TillPage } from "./pages/TillPage";
import { TodayPage } from "./pages/TodayPage";
import { VehiclePage } from "./pages/VehiclePage";
import { VehiclesPage } from "./pages/VehiclesPage";
import { CalendarPage } from "./rental/calendar";
import { HandoverPage } from "./rental/handover";
import { RentalsPage } from "./rental/list";
import { RentalNewPage } from "./rental/new";
import { RentalPage } from "./rental/page";
import { ReservationPage } from "./rental/reservation";
import { ReturnPage } from "./rental/return";
import type { Route } from "./routes";
import { toursOf } from "./tours";

type TripProgramProps = {
  readonly program: TripProgramDefinition;
  /** The page's `window.desktop` as a client (`createClient()` of electron/renderer). */
  readonly bridge: ProgramBridge;
  /**
   * The guided tours of the program's own main tasks, after the engine's (a module constant): the
   * engine has the general one and those of the tasks every program shares.
   */
  readonly tours?: readonly GuidedTour<Route>[];
};
const NO_TOURS: readonly GuidedTour<Route>[] = [];

/** The page of what the search found (`shell.search`). */
const routeOf = ({ kind, id }: SearchHit): Route | null => {
  switch (kind) {
    case "vehicle":
    case "customer":
    case "reservation":
    case "deal":
      return { view: kind, id: String(id) };
    case "stock_vehicle":
      return { view: "stock-vehicle", id: String(id) };
    case "contract":
      return { view: "rental", id: String(id) };
    default:
      return null;
  }
};

type Command = "ask" | "new";
/** What "yenisi" is on a gallery's screen; on the others a vehicle is bought. */
const newOn = (view: Route["view"]): Route => {
  switch (view) {
    case "appraisals":
    case "appraisal":
      return { view: "appraisal", id: null };
    case "deals":
    case "deal":
      return { view: "deals", isAdding: true };
    case "wanted":
      return { view: "wanted", isAdding: true };
    case "customers":
      return { view: "customers", isAdding: true };
    case "staff":
      return { view: "staff", isAdding: true };
    default:
      return { view: "stock-new" };
  }
};

/** Runs a shortcut where the navigation is known: inside the frame. */
const RunCommand = ({
  command,
  hasRental,
  view,
  onDone,
}: {
  readonly command: Command;
  readonly hasRental: boolean;
  readonly view: Route["view"];
  readonly onDone: () => void;
}): null => {
  const navigation = useNavigation<Route>();
  useEffect(() => {
    onDone();
    navigation.navigate(
      command === "ask"
        ? { view: "calendar", isAsking: true }
        : hasRental
          ? { view: "rental-new" }
          : newOn(view)
    );
    // Once, when the key was pressed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command]);
  return null;
};

/** The screens that hold what was not saved yet: an import taken back does not empty them. */
const HALF_FILLED: ReadonlySet<Route["view"]> = new Set([
  "import",
  "settings",
  "rental-new",
  "handover",
  "return",
  "stock-new",
  "appraisal",
  "charges-import",
  "day-end",
]);

/** A whole program on the engine: app-kit's frame with the program's menu and screens. */
const TripProgram: FC<TripProgramProps> = ({
  program,
  bridge,
  tours: own = NO_TOURS,
}) => {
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
  const help = useMemo(() => helpOf(program.isModuleOn), [program]);
  const tours = useMemo(
    () =>
      toursOf(
        program,
        Object.fromEntries(items.map(({ id, label }) => [id, label])),
        own
      ),
    [items, own, program]
  );
  const hasRental = program.isModuleOn("rental");
  const [command, setCommand] = useState<Command | null>(null);
  const shortcuts = useMemo(
    () => [
      {
        id: "trip.new",
        shortcut: "Mod+N",
        label: hasRental ? "Yeni kiralama" : "Açık listeye yeni kayıt",
        group: "Program",
        run: () => setCommand("new"),
      },
      ...(hasRental
        ? [
            {
              id: "trip.ask",
              shortcut: "F2",
              label: "Müsaitlik sor",
              group: "Program",
              run: () => setCommand("ask"),
            },
          ]
        : []),
    ],
    [hasRental]
  );
  const screenOf = (route: Route): ReactNode => {
    switch (route.view) {
      case "today":
        return <TodayPage />;
      case "calendar":
        return (
          <CalendarPage
            key={String(route.isAsking ?? false)}
            {...omit(route, "view")}
          />
        );
      case "rentals":
        return <RentalsPage {...omit(route, "view")} />;
      case "rental-new":
        return <RentalNewPage {...omit(route, "view")} />;
      case "rental":
        return <RentalPage key={route.id} {...omit(route, "view")} />;
      case "reservation":
        return <ReservationPage key={route.id} id={route.id} />;
      case "handover":
        return <HandoverPage key={route.id} {...omit(route, "view")} />;
      case "return":
        return <ReturnPage key={route.id} id={route.id} />;
      case "vehicles":
        return <VehiclesPage {...omit(route, "view")} />;
      case "vehicle":
        return <VehiclePage key={route.id} {...omit(route, "view")} />;
      case "charges":
        return <ChargesPage {...omit(route, "view")} />;
      case "charges-import":
        return <ChargesImportPage />;
      case "stock":
        return <StockPage {...omit(route, "view")} />;
      case "stock-new":
        return <StockNewPage {...omit(route, "view")} />;
      case "stock-vehicle":
        return <StockVehiclePage key={route.id} {...omit(route, "view")} />;
      case "appraisals":
        return <AppraisalsPage {...omit(route, "view")} />;
      case "appraisal":
        return (
          <AppraisalPage key={route.id ?? "new"} {...omit(route, "view")} />
        );
      case "deals":
        return (
          <DealsPage
            key={String(route.isAdding ?? false)}
            {...omit(route, "view")}
          />
        );
      case "deal":
        return <DealPage key={route.id} {...omit(route, "view")} />;
      case "wanted":
        return (
          <WantedPage
            key={String(route.isAdding ?? false)}
            {...omit(route, "view")}
          />
        );
      case "customers":
        return (
          <CustomersPage
            key={String(route.isAdding ?? false)}
            {...omit(route, "view")}
          />
        );
      case "customer":
        return <CustomerPage key={route.id} {...omit(route, "view")} />;
      case "till":
        return <TillPage {...omit(route, "view")} />;
      case "invoice":
        return <InvoicePage key={route.id} id={route.id} />;
      case "day-end":
        return <DayEndPage />;
      case "day-ends":
        return <DayEndsPage />;
      case "prices":
        return <PricesPage {...omit(route, "view")} />;
      case "staff":
        return (
          <StaffPage
            key={String(route.isAdding ?? false)}
            {...omit(route, "view")}
          />
        );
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
        return <SettingsScreen bridge={bridge} {...omit(route, "view")} />;
    }
  };
  const drawn = (route: Route): ReactNode => (
    <Fragment key={HALF_FILLED.has(route.view) ? "kept" : imports}>
      {screenOf(route)}
    </Fragment>
  );
  return (
    <ProgramFrame<Route>
      name={program.name}
      glyph={glyph}
      bridge={bridge}
      initial={{ view: "today" }}
      items={items}
      settings={SETTINGS_ITEM}
      shortcuts={shortcuts}
      search={
        <ProgramSearch<Route>
          routeOf={routeOf}
          placeholder={
            hasRental
              ? "Plaka, müşteri, telefon ya da sözleşme no ara"
              : "Plaka, şasi, müşteri ya da telefon ara"
          }
          kindLabels={{
            vehicle: program.term("vehicle"),
            stock_vehicle: program.term("stockVehicle"),
            customer: program.term("customer"),
            contract: program.term("contract"),
            reservation: program.term("reservation"),
            deal: program.term("deal"),
          }}
        />
      }
      help={help}
      tours={tours}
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
            {command !== null && (
              <RunCommand
                command={command}
                hasRental={hasRental}
                view={route.view}
                onDone={() => setCommand(null)}
              />
            )}
            {hasRental ? (
              // A long rental's month that came is on the account before a screen counts it.
              <DayStart channel="rental.longTerm.accrue">
                {drawn(route)}
              </DayStart>
            ) : (
              drawn(route)
            )}
          </AttachmentsContext>
        </EngineProvider>
      )}
    </ProgramFrame>
  );
};

export type { TripProgramProps };
export { TripProgram };
