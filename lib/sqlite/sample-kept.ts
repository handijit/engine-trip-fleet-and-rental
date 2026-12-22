import type { DataContext } from "@handijitcom/data/sqlite";
import type { moduleTables } from "@handijitcom/engine-kit/sqlite";
import { TRIP_RECORD_TYPES } from "@handijitcom/engine-trip-fleet-and-rental";

/** The classes whose rows are worked out from others: they hold on to nothing. */
const WORKED_OUT = new Set(["auxiliary", "derived"]);

/** The table of each record another row names by its type and id. */
const TABLE_OF: Readonly<Record<string, string>> = {
  [TRIP_RECORD_TYPES.vehicle]: "asset_object",
  [TRIP_RECORD_TYPES.stockVehicle]: "trip_stock_vehicle",
  [TRIP_RECORD_TYPES.appraisal]: "trip_appraisal",
  [TRIP_RECORD_TYPES.handover]: "trip_handover",
  [TRIP_RECORD_TYPES.vehicleExpense]: "trip_vehicle_expense",
  [TRIP_RECORD_TYPES.reservation]: "trip_reservation",
  [TRIP_RECORD_TYPES.contract]: "trip_rental_contract",
  [TRIP_RECORD_TYPES.chargeback]: "trip_chargeback",
  [TRIP_RECORD_TYPES.deposit]: "trip_deposit",
  [TRIP_RECORD_TYPES.deal]: "trip_deal",
  [TRIP_RECORD_TYPES.dealShare]: "trip_deal_distribution",
  "party.account": "party_account",
  "billingschedule.accrual": "billingschedule_accrual",
};
/** Where money, invoices and papers say what they are for. */
const NAMED_BY = [
  ["party_movement", "source_type", "source_id"],
  ["treasury_movement", "source_type", "source_id"],
  ["trip_deposit", "source_type", "source_id"],
  ["commercialdocument_line", "origin_type", "origin_id"],
  ["attachment_document", "entity_type", "entity_id"],
] as const;
/** The same by a column the database does not enforce: `[row, its column, what it stands on]`. */
const STOOD_ON = [
  ["trip_rental_contract", "billing_schedule_id", "billingschedule_schedule"],
  ["trip_deposit", "treasury_deposit_id", "treasury_deposit"],
] as const;
/** What a record's page cannot be opened without: `[part, its column, the record's table]`. */
const PARTS = [
  ["trip_rental_contract", "billing_schedule_id", "billingschedule_schedule"],
  ["trip_deposit", "treasury_deposit_id", "treasury_deposit"],
  ["party_account", "contact_id", "party_contact"],
  ["trip_customer", "account_id", "party_account"],
  ["vehicle_profile", "object_id", "asset_object"],
  ["trip_vehicle", "object_id", "asset_object"],
  ["asset_search_row", "object_id", "asset_object"],
  ["asset_meter_reading", "object_id", "asset_object"],
  ["asset_type_revision", "type_id", "asset_type"],
  ["product_variant", "product_id", "product_product"],
  ["product_flag", "product_id", "product_product"],
  ["product_search_row", "product_id", "product_product"],
  ["pricing_rule_row", "revision_id", "pricing_tariff_revision"],
  ["trip_stock_share", "stock_vehicle_id", "trip_stock_vehicle"],
  ["trip_rental_line", "contract_id", "trip_rental_contract"],
  ["trip_rental_driver", "contract_id", "trip_rental_contract"],
  ["trip_rental_extra", "contract_id", "trip_rental_contract"],
  ["trip_rental_notice", "contract_id", "trip_rental_contract"],
  ["trip_handover", "line_id", "trip_rental_line"],
  ["commercialdocument_line", "document_id", "commercialdocument_document"],
  ["commercialdocument_tax", "document_id", "commercialdocument_document"],
] as const;

/**
 * What the daily job wrote on the sample's long rentals after it was loaded: the month, its debt
 * and its invoice while that is a draft. Nobody of the company did it, so it is the sample's too.
 */
const WRITTEN_BY_THE_DAY = [
  [
    "billingschedule_accrual",
    `SELECT id FROM billingschedule_accrual WHERE schedule_id IN
       (SELECT row_id FROM data_sample WHERE table_name = 'billingschedule_schedule')`,
  ],
  [
    "party_movement",
    `SELECT party_movement_id AS id FROM billingschedule_accrual WHERE id IN
       (SELECT row_id FROM data_sample WHERE table_name = 'billingschedule_accrual')`,
  ],
  [
    "party_item_due",
    `SELECT id FROM party_item_due WHERE movement_id IN
       (SELECT row_id FROM data_sample WHERE table_name = 'party_movement')`,
  ],
  [
    "commercialdocument_document",
    `SELECT DISTINCT d.id FROM commercialdocument_document d JOIN commercialdocument_line l ON l.document_id = d.id
      WHERE d.status = 'draft' AND l.origin_type = 'billingschedule.accrual' AND l.origin_id IN
       (SELECT row_id FROM data_sample WHERE table_name = 'billingschedule_accrual')`,
  ],
  [
    "commercialdocument_line",
    `SELECT id FROM commercialdocument_line WHERE origin_type = 'billingschedule.accrual' AND document_id IN
       (SELECT row_id FROM data_sample WHERE table_name = 'commercialdocument_document')`,
  ],
  [
    "commercialdocument_tax",
    `SELECT id FROM commercialdocument_tax WHERE document_id IN
       (SELECT row_id FROM data_sample WHERE table_name = 'commercialdocument_document')`,
  ],
] as const;

/** A row the sample did not write, or one it no longer takes with it. */
const isOwn = (table: string, id: string): string =>
  `NOT EXISTS (SELECT 1 FROM data_sample s WHERE s.table_name = '${table}' AND s.row_id = ${id})`;

/**
 * Takes the sample's mark off what the company built on: the vehicle it sold, the customer it
 * rented to, the till day its money went into; what those stand on in turn, and the parts they
 * cannot be shown without. The rest of the sample goes.
 */
const keepWhatIsUsed = (
  { db }: DataContext,
  registry: ReturnType<typeof moduleTables>
): void => {
  for (const [table, rows] of WRITTEN_BY_THE_DAY)
    db.exec(
      `INSERT OR IGNORE INTO data_sample (table_name, row_id, created_at)
       SELECT '${table}', id, (SELECT MIN(created_at) FROM data_sample) FROM (${rows})`
    );
  const release = (table: string, rows: string) =>
    db.prepare(
      `DELETE FROM data_sample WHERE table_name = '${table}' AND row_id IN (${rows})`
    );
  const stoodOn = registry
    .list()
    .filter(({ class: kind, key }) => key.length === 1 && !WORKED_OUT.has(kind))
    .flatMap(({ key: [own], name: child }) =>
      (
        db
          .prepare(
            `SELECT "from" AS "column", "table" AS parent FROM pragma_foreign_key_list(?)`
          )
          .all(child) as { column: string; parent: string }[]
      ).map(({ column, parent }) =>
        release(
          parent,
          `SELECT c."${column}" FROM "${child}" c WHERE ${isOwn(child, `c."${own as string}"`)}`
        )
      )
    );
  const named = NAMED_BY.flatMap(([child, type, id]) =>
    Object.entries(TABLE_OF).map(([record, table]) =>
      release(
        table,
        `SELECT c.${id} FROM ${child} c WHERE c.${type} = '${record}' AND ${isOwn(child, "c.id")}`
      )
    )
  );
  const loose = STOOD_ON.map(([child, column, table]) =>
    release(
      table,
      `SELECT c.${column} FROM ${child} c WHERE c.${column} IS NOT NULL AND ${isOwn(child, "c.id")}`
    )
  );
  const parts = PARTS.map(([part, column, whole]) =>
    release(
      part,
      `SELECT c.${registry.get(part).key[0] as string} FROM ${part} c WHERE c.${column} IS NOT NULL AND ${isOwn(whole, `c.${column}`)}`
    )
  );
  const all = [...stoodOn, ...named, ...loose, ...parts];
  while (all.reduce((sum, one) => sum + Number(one.run().changes), 0) > 0);
};

export { keepWhatIsUsed };
