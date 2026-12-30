import type { Kurus } from "@handijitcom/decimal";
import { moduleTables, sampleOps } from "@handijitcom/engine-kit/sqlite";
import { SAMPLE_CHANNELS } from "@handijitcom/engine-kit";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import { TRIP_MIGRATION_CHAIN } from "../chain";
import type { TripSampleScript } from "../sample-script";
import type { TripWorld } from "../world";

const ACCRUAL = "billingschedule_accrual";
const DOCUMENT = "commercialdocument_document";
const ACCRUED = `SELECT id FROM ${ACCRUAL} WHERE schedule_id IN
  (SELECT row_id FROM data_sample WHERE table_name = 'billingschedule_schedule')`;
const DEBTS = `SELECT party_movement_id FROM ${ACCRUAL} WHERE id IN (${ACCRUED})`;
const DRAFTS = `SELECT DISTINCT d.id FROM ${DOCUMENT} d JOIN commercialdocument_line l ON l.document_id = d.id
  WHERE d.status = 'draft' AND l.origin_type = 'billingschedule.accrual' AND l.origin_id IN (${ACCRUED})`;
/**
 * What the daily job wrote on the sample's long rentals after it was loaded: the month, its debt
 * and its invoice while that is a draft. Nobody of the company did it, so it is the sample's too.
 */
const WRITTEN_BY_THE_DAY: Readonly<Record<string, string>> = {
  [ACCRUAL]: ACCRUED,
  party_movement: `SELECT id FROM party_movement WHERE id IN (${DEBTS})`,
  party_item_due: `SELECT id FROM party_item_due WHERE movement_id IN (${DEBTS})`,
  [DOCUMENT]: DRAFTS,
  commercialdocument_line: `SELECT id FROM commercialdocument_line
    WHERE origin_type = 'billingschedule.accrual' AND document_id IN (${DRAFTS})`,
  commercialdocument_tax: `SELECT id FROM commercialdocument_tax WHERE document_id IN (${DRAFTS})`,
};

/** `sample`: the sector's sample through the engine's own operations, removed row by row. */
const sampleModule = (
  world: TripWorld,
  script: TripSampleScript
): OperationTable => {
  const { clock, data, hooks, operations, ops, services, undo } = world;
  const sample = sampleOps(operations, {
    data,
    script,
    ops,
    registry: moduleTables(TRIP_MIGRATION_CHAIN),
    clock,
    undo,
    alsoCleared: () =>
      Object.fromEntries(
        Object.entries(WRITTEN_BY_THE_DAY).map(([table, sql]) => [
          table,
          (data.db.prepare(sql).all() as { id: string }[]).map(({ id }) => id),
        ])
      ),
    // What a record's page cannot be opened without.
    keep: {
      parts: [
        ["trip_customer", "account_id"],
        ["trip_vehicle", "object_id"],
        ["trip_stock_share", "stock_vehicle_id"],
        ["trip_rental_line", "contract_id"],
        ["trip_rental_driver", "contract_id"],
        ["trip_rental_extra", "contract_id"],
        ["trip_rental_notice", "contract_id"],
        ["trip_handover", "line_id"],
        ["trip_chargeback", "line_id"],
        ["trip_deposit", "source_id"],
        ["commercialdocument_line", "origin_id"],
      ],
    },
    // What is left on the accounts is what the company moved itself.
    afterClear: () => {
      services.treasury.rebuildBalances();
      services.party.ledger.rebuildBalances();
    },
    extra: {
      dataFile: (
        data.db
          .prepare("SELECT file FROM pragma_database_list WHERE name = 'main'")
          .get() as { file: string }
      ).file,
      attach: ({ document, file }) => {
        services.attachments.putFile(file);
        services.attachments.createDocument(document);
      },
      isTillNew: () =>
        data.db.prepare("SELECT 1 FROM treasury_session LIMIT 1").get() ===
        undefined,
      openBank: (balance, day) => {
        const { treasury } = services;
        if (treasury.defaultAccount({ method: "wire_transfer" }) !== null)
          return;
        treasury.createAccount({
          kind: "bank",
          name: "Banka",
          allowNegative: true,
          openingBalance: balance as Kurus,
          openingDate: day,
        });
      },
      withoutPapers: (work) => {
        hooks.papers.isAsked = false;
        try {
          work();
        } finally {
          hooks.papers.isAsked = true;
        }
      },
    },
  });
  const load = sample[SAMPLE_CHANNELS.load] as OperationTable[string];
  return {
    ...sample,
    [SAMPLE_CHANNELS.load]: (input) =>
      data.transaction(() => {
        const answer = load(input);
        // The till, the bank and the POS it opened stay the company's: a day counted or money
        // taken on them after the sample is not the sample's to take away.
        data.db.exec(
          "DELETE FROM data_sample WHERE table_name IN ('treasury_account', 'treasury_balance')"
        );
        return answer;
      }),
  };
};

export { sampleModule };
