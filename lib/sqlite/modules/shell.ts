import { firstRunOps, searchOps } from "@handijitcom/engine-kit/sqlite";
import type {
  OperationTable,
  SearchSource,
} from "@handijitcom/engine-kit/sqlite";
import type { RecordServiceRow } from "@handijitcom/engine-kit";
import {
  ALL_RECORDS,
  CONTRACT,
  CONTRACT_STATES,
  CUSTOMER,
  DEAL,
  DEAL_STAGES,
  RESERVATION,
  RESERVATION_STATUSES,
  STOCK_STATUSES,
  STOCK_VEHICLE,
  VEHICLE,
  VEHICLE_STATES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { formatPhoneInput } from "@handijitcom/tr";

import { newestContracts } from "../search";
import type { TripWorld } from "../world";
import { labelOf } from "./stock";

/** `shell`: the first start and the search in the top bar. */
const shellModule = (world: TripWorld): OperationTable => {
  const { data, operations, program, settings } = world;
  const source = (
    record: { readonly id: string; readonly module: string },
    order: string,
    hit: (row: RecordServiceRow) => { title: string; subtitle: string }
  ): SearchSource => ({
    module: record.module,
    find: (text, limit) =>
      world
        .record(record.id)
        .list({
          search: text,
          filters: {},
          sort: { field: order, direction: "asc" },
          offset: 0,
          limit,
          // How many there are is not shown: they are not counted.
          countLimit: limit,
        })
        .rows.map((row) => ({ kind: record.id, id: row.id, ...hit(row) })),
  });
  return {
    ...firstRunOps(operations, {
      data,
      settings,
      hasRecords: () =>
        ALL_RECORDS.some(
          (record) =>
            program.isModuleOn(record.module) &&
            world.record(record.id).list({
              search: "",
              filters: {},
              sort: record.list.defaultSort,
              offset: 0,
              limit: 1,
            }).total > 0
        ),
    }),
    ...searchOps(operations, {
      sources: [
        source(VEHICLE, "plate", (row) => ({
          title: row["plate"] as string,
          subtitle: `${row["title"] as string} · ${labelOf(VEHICLE_STATES, row["state"])}`,
        })),
        source(STOCK_VEHICLE, "plate", (row) => ({
          title: row["plate"] as string,
          subtitle: `${row["title"] as string} · ${labelOf(STOCK_STATUSES, row["status"])}`,
        })),
        source(CUSTOMER, "name", (row) => ({
          title: row["name"] as string,
          subtitle: formatPhoneInput(row["phone"]),
        })),
        {
          module: CONTRACT.module,
          find: (text, limit) =>
            newestContracts(data.db, text, limit).map((contract) => {
              const row = world
                .record(CONTRACT.id)
                .get(contract) as RecordServiceRow;
              return {
                kind: CONTRACT.id,
                id: contract,
                title: `${row["code"] as string} · ${row["party_name"] as string}`,
                subtitle: `${row["plate"] as string} · ${labelOf(CONTRACT_STATES, row["state"])}`,
              };
            }),
        },
        source(RESERVATION, "code", (row) => ({
          title: `${row["code"] as string} · ${row["contact_name"] as string}`,
          subtitle: labelOf(RESERVATION_STATUSES, row["status"]),
        })),
        source(DEAL, "code", (row) => ({
          title: `${row["code"] as string} · ${row["buyer_name"] as string}`,
          subtitle: `${row["plate"] as string} · ${labelOf(DEAL_STAGES, row["stage"])}`,
        })),
      ],
    }),
  };
};

export { shellModule };
