import { companyVatRate, VAT_RATE_SETTING } from "@handijitcom/app-kit";
import type { DataContext } from "@handijitcom/data/sqlite";
import { instantToZonedTime } from "@handijitcom/date";
import type { Outputs } from "@handijitcom/doc-template/sqlite";
import {
  createDocTemplateStore,
  createOutputs,
} from "@handijitcom/doc-template/sqlite";
import {
  BANK_ACCOUNTS_SETTING,
  serviceRecordOps,
} from "@handijitcom/engine-kit";
import type {
  FieldMap,
  RecordDefinition,
  RecordService,
} from "@handijitcom/engine-kit";
import type {
  SettingKey,
  TripProgramDefinition,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { SETTING_DEFAULTS } from "@handijitcom/engine-trip-fleet-and-rental";
import {
  companyLetterhead,
  createCompanyClock,
  createSettingStore,
} from "@handijitcom/engine-kit/sqlite";
import type {
  CompanyClock,
  EngineWorld,
  OperationTable,
  OperationWorld,
  SettingStore,
} from "@handijitcom/engine-kit/sqlite";

import { createDeposits } from "./deposits";
import type { Deposits } from "./deposits";
import { DOCUMENT_RULES } from "./document-rules";
import { createFleet } from "./fleet";
import type { Fleet } from "./fleet";
import { createHooks } from "./hooks";
import type { TripHooks } from "./hooks";
import { SETTING_TABLE } from "./schema";
import { createServices } from "./services";
import type { TripServices } from "./services";
import { createVehicleCards, registerPlate } from "./vehicle-card";
import type { VehicleCards } from "./vehicle-card";

/** What a world is made with. */
type WorldOptions = {
  readonly program: TripProgramDefinition;
  /** The documents' stylesheet (`readDocumentCss()`). */
  readonly stylesheet: string;
};

/** What a reference asks of the record it names. */
type Named = Pick<RecordService, "get" | "list" | "find">;

/** One open file's services (`createWorld`). */
type TripWorld = EngineWorld & {
  readonly program: TripProgramDefinition;
  readonly data: DataContext;
  readonly operations: OperationWorld;
  readonly clock: CompanyClock;
  /** Now on the company's wall clock (`YYYY-MM-DDTHH:MM`). */
  readonly wallNow: () => string;
  readonly settings: SettingStore;
  /** A setting's value, its default until the user changes it. */
  readonly setting: <T = number>(key: SettingKey) => T;
  /** The company's VAT rate now, for a line whose card has none; the line keeps it. */
  readonly vatRate: () => number;
  readonly outputs: Outputs;
  /** The domain packages' services. */
  readonly services: TripServices;
  /** What the later modules and the sector add to the earlier ones. */
  readonly hooks: TripHooks;
  /** A vehicle's card over its object, its profile and `trip_vehicle`. */
  readonly cards: VehicleCards;
  /** The deposits held for the rentals. */
  readonly deposits: Deposits;
  /** The vehicles and what they are booked for, as the pure rules read them. */
  readonly fleet: Fleet;
  /**
   * A record's channels over the service that keeps it, known from then on to the records that
   * refer to it. `refs`: records it may name that their own list leaves out.
   */
  readonly bridge: <F extends FieldMap>(
    definition: RecordDefinition<F>,
    service: RecordService,
    refs?: Readonly<Record<string, Named>>
  ) => OperationTable;
  /** The service of a record a module bridged. */
  readonly record: (id: string) => RecordService;
};

const TIME_ZONE = "Europe/Istanbul";

/**
 * One open file's services, made once and handed to every module: engine-kit's world, the
 * company's clock, the settings, the outputs and the domain packages.
 */
const createWorld = (
  engine: EngineWorld,
  { program, stylesheet }: WorldOptions
): TripWorld => {
  const { context, undo } = engine;
  const { data, transaction } = context;
  const hooks = createHooks(context.events);
  const records = new Map<string, RecordService>();
  const operations: OperationWorld = {
    isModuleOn: program.isModuleOn,
    track: undo.track,
    transaction,
  };
  const clock = createCompanyClock(data);
  const wallNow = (): string => {
    const { date, time } = instantToZonedTime(new Date(clock.now()), {
      timeZone: TIME_ZONE,
    });
    return `${date}T${time.slice(0, 5)}`;
  };
  const settings = createSettingStore(data, {
    table: SETTING_TABLE,
    defaults: {
      ...SETTING_DEFAULTS,
      [VAT_RATE_SETTING]: program.vatRate,
      [BANK_ACCOUNTS_SETTING]: [],
    },
  });
  const setting: TripWorld["setting"] = <T>(key: SettingKey) =>
    settings.read(key) as T;
  const vatRate = (): number => companyVatRate(settings) as number;
  const services = createServices(context, clock, hooks, {
    vatRate,
    // A gallery's e-documents are cut outside the program (engine document section 7.4).
    hasEInvoice: program.isModuleOn("rental"),
  });
  registerPlate(engine.db.raw);
  const outputs = createOutputs({
    data,
    store: createDocTemplateStore(data),
    company: () => companyLetterhead(data, settings),
    stylesheet,
  });
  return {
    ...engine,
    program,
    data,
    operations,
    clock,
    wallNow,
    settings,
    setting,
    vatRate,
    outputs: {
      ...outputs,
      register: (provider) =>
        outputs.register({
          ...provider,
          choices: DOCUMENT_RULES[provider.code] ?? {},
        }),
    },
    hooks,
    services,
    cards: createVehicleCards(data, services, clock.today),
    deposits: createDeposits({ clock, data, hooks, services }),
    fleet: createFleet(data, { wallNow, setting }),
    bridge: (definition, service, refs = {}) => {
      records.set(definition.id, service);
      return serviceRecordOps(definition, service, {
        track: undo.track,
        isModuleOn: program.isModuleOn,
        text: program.text,
        transaction,
        batches: engine.serviceImports,
        refs: (record) => refs[record] ?? records.get(record),
      });
    },
    record: (id) => records.get(id) as RecordService,
  };
};

export type { Named, TripWorld, WorldOptions };
export { createWorld };
