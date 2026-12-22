import { DOC_TEMPLATE_MODULE } from "@handijitcom/doc-template/sqlite";
import { PARTY_MODULE } from "@handijitcom/domain-party/sqlite";
import { defineEngineModule } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  EngineModuleSpec,
} from "@handijitcom/engine-kit/sqlite";
import { REPORT_MODULE } from "@handijitcom/report/sqlite";

import { ENGINE, TRIP_SCHEMA_V1_SQL, TRIP_TABLES } from "./schema";

/** The packages' tables, in the engine document's order (section 3.3). */
const PACKAGE_MODULES: readonly EngineModuleSpec[] = [
  REPORT_MODULE,
  DOC_TEMPLATE_MODULE,
  PARTY_MODULE,
];

/** The engine's own module. */
const TRIP_MODULE: EngineModule = defineEngineModule({
  name: ENGINE.name,
  layer: "engine",
  tables: TRIP_TABLES,
  steps: [TRIP_SCHEMA_V1_SQL],
});

/** The migration chain (engine document section 3.3): it only ever grows. */
const TRIP_MIGRATION_CHAIN: readonly EngineModule[] = Object.freeze([
  ...PACKAGE_MODULES.map((module) => defineEngineModule(module)),
  TRIP_MODULE,
]);

export { TRIP_MIGRATION_CHAIN, TRIP_MODULE };
