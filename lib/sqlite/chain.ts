import { ACCESS_MODULE } from "@handijitcom/access/sqlite";
import { ASSET_MODULE } from "@handijitcom/domain-asset/sqlite";
import { ATTACHMENT_MODULE } from "@handijitcom/domain-attachment/sqlite";
import { BILLING_SCHEDULE_MODULE } from "@handijitcom/domain-billing-schedule/sqlite";
import { COMMERCIAL_DOCUMENT_MODULE } from "@handijitcom/domain-commercial-document/sqlite";
import { CUSTOM_FIELD_MODULE } from "@handijitcom/domain-custom-field/sqlite";
import { DOC_TEMPLATE_MODULE } from "@handijitcom/doc-template/sqlite";
import { EMPLOYEE_MODULE } from "@handijitcom/domain-employee/sqlite";
import { PARTY_MODULE } from "@handijitcom/domain-party/sqlite";
import { PRICING_MODULE } from "@handijitcom/domain-pricing/sqlite";
import { PRINT_MODULE } from "@handijitcom/print/sqlite";
import { PRODUCT_MODULE } from "@handijitcom/domain-product/sqlite";
import { REMINDER_MODULE } from "@handijitcom/domain-reminder/sqlite";
import { REPORT_MODULE } from "@handijitcom/report/sqlite";
import { TAX_MODULE } from "@handijitcom/domain-tax/sqlite";
import { TREASURY_MODULE } from "@handijitcom/domain-treasury/sqlite";
import { VEHICLE_MODULE } from "@handijitcom/domain-vehicle/sqlite";
import { defineEngineModule } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  EngineModuleSpec,
} from "@handijitcom/engine-kit/sqlite";

import {
  ENGINE,
  TRIP_SCHEMA_V1_SQL,
  TRIP_SCHEMA_V2_SQL,
  TRIP_TABLES,
} from "./schema";

/** The packages' tables, in the engine document's order (section 3.3). */
const PACKAGE_MODULES: readonly EngineModuleSpec[] = [
  ACCESS_MODULE,
  PRINT_MODULE,
  REPORT_MODULE,
  DOC_TEMPLATE_MODULE,
  PARTY_MODULE,
  TAX_MODULE,
  CUSTOM_FIELD_MODULE,
  ATTACHMENT_MODULE,
  REMINDER_MODULE,
  EMPLOYEE_MODULE,
  PRODUCT_MODULE,
  PRICING_MODULE,
  COMMERCIAL_DOCUMENT_MODULE,
  TREASURY_MODULE,
  BILLING_SCHEDULE_MODULE,
  ASSET_MODULE,
  VEHICLE_MODULE,
];

/** The engine's own module. */
const TRIP_MODULE: EngineModule = defineEngineModule({
  name: ENGINE.name,
  layer: "engine",
  tables: TRIP_TABLES,
  steps: [TRIP_SCHEMA_V1_SQL, TRIP_SCHEMA_V2_SQL],
});

/** The migration chain (engine document section 3.3): it only ever grows. */
const TRIP_MIGRATION_CHAIN: readonly EngineModule[] = Object.freeze([
  ...PACKAGE_MODULES.map((module) => defineEngineModule(module)),
  TRIP_MODULE,
]);

export { TRIP_MIGRATION_CHAIN, TRIP_MODULE };
