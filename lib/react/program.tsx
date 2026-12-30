import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  createHelpScreenOf,
  DayStart,
  EngineProvider,
  FirstStart,
  ProgramFrame,
  ProgramSearch,
} from "@handijitcom/app-kit/program-react";
import type { ProgramFrameProps } from "@handijitcom/app-kit/program-react";
import { pressNewRecord, useNavigation } from "@handijitcom/app-kit/react";
import type { GuidedTour, SearchHit } from "@handijitcom/app-kit/react";
import { createAttachmentClient } from "@handijitcom/domain-attachment";
import {
  ALL_RECORDS,
  ATTACHMENTS_CHANNEL,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type { TripProgramDefinition } from "@handijitcom/engine-trip-fleet-and-rental";
import { useEffect, useMemo, useState } from "react";
import type { FC } from "react";

import { barOf } from "./bar";
import { helpOf } from "./help";
import { AttachmentsContext } from "./kit";
import { MENU, SETTINGS_ITEM } from "./menu";
import { REF_FILTERS } from "./ref-filters";
import { isWriteRoute, tabIdentity } from "./routes";
import type { Route } from "./routes";
import { Screen } from "./screen";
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
const TABS = { identity: tabIdentity };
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
/** Where Ctrl+N goes from a screen without such a button: the list the screen is of. */
const newOn = (view: Route["view"], hasRental: boolean): Route => {
  if (view === "till")
    return { view: "till", tab: "collections", isAdding: true };
  if (hasRental) return { view: "rental-new" };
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
    if (command === "ask") {
      navigation.navigate({ view: "calendar", isAsking: true });
      return;
    }
    // The open list's own button; where vehicles are rented the key is a new rental, but at the till.
    const isOwn = !hasRental || view === "till";
    if (isOwn && pressNewRecord() !== "none") return;
    navigation.navigate(newOn(view, hasRental));
    // Once, when the key was pressed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command]);
  return null;
};

/** A whole program on the engine: app-kit's frame with the program's menu and screens. */
const TripProgram: FC<TripProgramProps> = ({
  program,
  bridge,
  tours: own = NO_TOURS,
}) => {
  const glyph = program.glyph as ProgramFrameProps<Route>["glyph"];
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
  const bar = useMemo(() => barOf(program), [program]);
  const [command, setCommand] = useState<Command | null>(null);
  const shortcuts = useMemo(
    () => [
      {
        id: "trip.new",
        shortcut: "Mod+N",
        label: hasRental ? "Yeni kiralama" : "Açık listeye yeni kayıt",
        group: "Program",
        run: () => setCommand("new"),
        writes: true,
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
  return (
    <ProgramFrame<Route>
      name={program.name}
      glyph={glyph}
      bridge={bridge}
      initial={{ view: "today" }}
      items={items}
      settings={SETTINGS_ITEM}
      tabs={TABS}
      bar={bar}
      shortcuts={shortcuts}
      isWriteRoute={isWriteRoute}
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
          refFilters={REF_FILTERS}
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
                <Screen route={route} bridge={bridge} />
              </DayStart>
            ) : (
              <Screen route={route} bridge={bridge} />
            )}
          </AttachmentsContext>
        </EngineProvider>
      )}
    </ProgramFrame>
  );
};

export type { TripProgramProps };
export { TripProgram };
