import type { DataHost } from "@handijitcom/data/node";
import type { TripProgramDefinition } from "@handijitcom/engine-trip-fleet-and-rental";
import { RECORDS } from "@handijitcom/engine-trip-fleet-and-rental";
import { createEngineDataHost } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  OperationTable,
  SampleScript,
} from "@handijitcom/engine-kit/sqlite";

import { TRIP_MIGRATION_CHAIN } from "./chain";
import { createCharges } from "./charges";
import { createContracts } from "./contracts";
import { createDayLock } from "./day-lock";
import { attachmentsModule } from "./modules/attachments";
import { billingModule } from "./modules/billing";
import { chargesModule } from "./modules/charges";
import { coreModule } from "./modules/core";
import { dashboardModule } from "./modules/dashboard";
import { partyModule } from "./modules/party";
import { ratesModule } from "./modules/rates";
import { rentalModule } from "./modules/rental";
import { sampleModule } from "./modules/sample";
import { shellModule } from "./modules/shell";
import { stockModule } from "./modules/stock";
import { transferModule } from "./modules/transfer";
import { upkeepModule } from "./modules/upkeep";
import { vehiclesModule } from "./modules/vehicles";
import { registerOutputs } from "./outputs";
import { ENGINE } from "./schema";
import { createWorld } from "./world";
import type { TripWorld } from "./world";

type TripDataHostOptions = {
  readonly program: TripProgramDefinition;
  /** The documents' stylesheet (`readDocumentCss()` of `@handijitcom/print/node`). */
  readonly stylesheet: string;
  /** The sector's data part: its `paket_` tables, its operations and its sample. */
  readonly sector?: {
    readonly modules?: readonly EngineModule[];
    readonly operations?: (world: TripWorld) => OperationTable;
    readonly sample?: SampleScript;
  };
  /** The clock in milliseconds; default `Date.now()`. */
  readonly now?: () => number;
};

const NO_SAMPLE: SampleScript = () => undefined;

/** The data process's host of a program on the engine, over `data.sqlite`. */
const createTripDataHost = ({
  program,
  stylesheet,
  sector = {},
  now,
}: TripDataHostOptions): DataHost =>
  createEngineDataHost({
    engine: ENGINE,
    databaseFile: "data.sqlite",
    modules: TRIP_MIGRATION_CHAIN,
    records: RECORDS,
    isModuleOn: program.isModuleOn,
    text: program.text,
    beforeWrite: createDayLock,
    ...(now === undefined ? {} : { now }),
    ...(sector.modules === undefined
      ? {}
      : { sector: { modules: sector.modules } }),
    operations: (engine) => {
      const world = createWorld(engine, { program, stylesheet });
      const contracts = createContracts(world);
      const charges = createCharges(world, contracts);
      const operations = {
        ...coreModule(world),
        ...partyModule(world),
        ...attachmentsModule(world),
        ...billingModule(world),
        ...ratesModule(world),
        ...vehiclesModule(world),
        ...upkeepModule(world),
        ...rentalModule(world, contracts, charges),
        ...chargesModule(world, charges),
        ...stockModule(world),
        ...shellModule(world),
        ...dashboardModule(world),
        ...transferModule(world),
        ...sampleModule(world, sector.sample ?? NO_SAMPLE),
        ...sector.operations?.(world),
      };
      registerOutputs(world, contracts, charges);
      if (program.isModuleOn("billing")) world.services.invoices.ensureSeries();
      world.outputs.install();
      return operations;
    },
  });

export type { TripDataHostOptions };
export { createTripDataHost };
