import type { TableDefinition } from "@handijitcom/data";
import { settingTable } from "@handijitcom/engine-kit/sqlite";

/** The engine's catalog short name and its tables' prefix (engine document section 1). */
const ENGINE = Object.freeze({ name: "trip", prefix: "trip_" });

const SETTING = settingTable(ENGINE.prefix);

/**
 * The engine's tables (engine document section 3.1) as one migration step. Until the engine is
 * published this step may change; once a program has shipped, every change is a new step.
 */
const TRIP_SCHEMA_V1_SQL = SETTING.step;

/** The declarations of the tables, for the undo stack, the sample and the backup. */
const TRIP_TABLES: readonly TableDefinition[] = Object.freeze([SETTING.table]);

const SETTING_TABLE = SETTING.table;

export { ENGINE, SETTING_TABLE, TRIP_SCHEMA_V1_SQL, TRIP_TABLES };
