import type { RecordDefinition } from "@handijitcom/engine-kit";

import { APPRAISAL } from "./records/appraisal";
import { DEPOSIT, INVOICE, PAYMENT } from "./records/billing";
import { CHARGEBACK } from "./records/charges";
import { DEAL } from "./records/deals";
import { CUSTOMER } from "./records/party";
import { EXTRA, PRICE, VEHICLE_CLASS } from "./records/rates";
import { CONTRACT, RESERVATION } from "./records/rental";
import { EMPLOYEE } from "./records/staff";
import { STOCK_VEHICLE } from "./records/stock";
import { EXPENSE, VEHICLE } from "./records/vehicles";
import { WANTED } from "./records/wanted";

/** The records engine-kit keeps itself (their tables come from the definition). */
const RECORDS: readonly RecordDefinition[] = Object.freeze([]);

/** The records a domain package or the engine's own service keeps (`serviceRecordOps`). */
const SERVICE_RECORDS: readonly RecordDefinition[] = Object.freeze([
  CUSTOMER,
  VEHICLE_CLASS,
  VEHICLE,
  EXPENSE,
  EXTRA,
  PRICE,
  RESERVATION,
  CONTRACT,
  CHARGEBACK,
  EMPLOYEE,
  APPRAISAL,
  STOCK_VEHICLE,
  WANTED,
  DEAL,
  PAYMENT,
  DEPOSIT,
  INVOICE,
] as unknown as readonly RecordDefinition[]);

/** Every record, in the order the export and the import list them. */
const ALL_RECORDS: readonly RecordDefinition[] = Object.freeze([
  ...RECORDS,
  ...SERVICE_RECORDS,
]);

/** Whether a record goes into the Excel export; one that declares no columns stays out. */
const isExported = (record: Pick<RecordDefinition, "export">): boolean =>
  typeof record.export === "object";

/** Whether a spreadsheet can bring the record in. */
const isImported = (record: Pick<RecordDefinition, "import">): boolean =>
  typeof record.import === "object";

export { ALL_RECORDS, isExported, isImported, RECORDS, SERVICE_RECORDS };
