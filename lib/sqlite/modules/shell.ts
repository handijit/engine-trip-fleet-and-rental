import { firstRunOps, searchOps } from "@handijitcom/engine-kit/sqlite";
import type {
  OperationTable,
  SearchSource,
} from "@handijitcom/engine-kit/sqlite";
import type { RecordServiceRow } from "@handijitcom/engine-kit";
import {
  ALL_RECORDS,
  CUSTOMER,
  STOCK_STATUSES,
  STOCK_VEHICLE,
  VEHICLE,
  VEHICLE_STATES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { formatPhoneInput } from "@handijitcom/tr";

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
      ],
    }),
  };
};

export { shellModule };
