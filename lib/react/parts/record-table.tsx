import { discountCell } from "@handijitcom/app-kit/react";
import {
  useEngine,
  useProgramRecordCells,
} from "@handijitcom/app-kit/program-react";
import { DataTable } from "@handijitcom/ui";
import type { DataTableColumn, DataTableReadOnlyReason } from "@handijitcom/ui";
import type { ComponentProps, ReactElement } from "react";

import { refusedFields, saveCell } from "../kit";
import { DISCOUNT_OF, discountOfRow, isDiscountClosed } from "./discount";
import type { DiscountCells, DiscountedRecord } from "./discount";

type Columns<Row> = readonly DataTableColumn<Row>[];

/** A table wider than its window scrolls sideways; whose or what the row is stays in sight. */
const holdFirst = <Row,>(columns: Columns<Row>): DataTableColumn<Row>[] => {
  const first = columns.findIndex(({ key }) => key !== "picked");
  return columns.map((column, index) =>
    index <= first ? { ...column, sticky: "start" as const } : column
  );
};

/** The columns of a table nobody types into: each one that says nothing says why. */
const readOnlyAs = <Row,>(
  reason: DataTableReadOnlyReason,
  columns: Columns<Row>
): DataTableColumn<Row>[] =>
  holdFirst(columns).map((column) =>
    column.edit !== undefined ||
    column.readOnly !== undefined ||
    column.srLabel !== undefined
      ? column
      : { ...column, readOnly: reason }
  );

/** The `İskonto` cell of a record a whole discount is typed for; null for any other record. */
const useDiscountCell = <Row extends { readonly id: string }>(
  record: string,
  onChanged: () => void
): DataTableColumn<Row>["edit"] | null => {
  const { call } = useEngine();
  if (!(record in DISCOUNT_OF)) return null;
  const { channel, key } = DISCOUNT_OF[record as DiscountedRecord];
  return discountCell<Row>({
    value: (row) =>
      discountOfRow(row as unknown as DiscountCells).discount as never,
    canEdit: (row) =>
      !isDiscountClosed(
        row as unknown as Readonly<Record<string, unknown>>,
        record as DiscountedRecord
      ),
    onSave: async (row, discount) => {
      let isUnderLeast = false;
      const refusal = await saveCell(async () => {
        try {
          await call(channel, { [key]: row.id, discount });
        } catch (cause) {
          isUnderLeast = "belowMinReason" in (refusedFields(cause) ?? {});
          throw cause;
        }
      });
      if (refusal === null) onChanged();
      // A cell has no room for the reason; the sale's own page asks for it.
      return isUnderLeast
        ? `${refusal ?? ""} Satışın sayfasında “İskonto uygula” ile yazılır.`
        : refusal;
    },
  });
};

/**
 * The rows of a record: a column whose key is one of its fields is typed in place, as the record's
 * own form would take it; `isClosed` names the rows, or a row's one column, the engine no longer
 * changes.
 */
const RecordTable = <Row extends { readonly id: string }>({
  record,
  columns,
  isClosed,
  onChanged,
  ...table
}: Omit<ComponentProps<typeof DataTable<Row>>, "columns"> & {
  /** The record's id or its channel (`charges.chargeback`). */
  readonly record: string;
  readonly columns: Columns<Row>;
  readonly isClosed?: ((row: Row, key: string) => boolean) | undefined;
  /** A cell was saved: read the rows again. */
  readonly onChanged: () => void;
}): ReactElement => {
  const cells = useProgramRecordCells<Row & Readonly<Record<string, unknown>>>(
    record,
    { onChanged }
  ) as unknown as (
    key: string
  ) => Pick<DataTableColumn<Row>, "edit" | "readOnly">;
  const discount = useDiscountCell<Row>(record, onChanged);
  const opens =
    table.onRowActivate === undefined
      ? undefined
      : columns.find(({ key }) => key !== "picked")?.key;
  const typed = holdFirst(columns).map((column): DataTableColumn<Row> => {
    if (column.key === "discount_amount" && discount != null)
      return { ...column, edit: discount };
    if (column.edit !== undefined || column.readOnly !== undefined)
      return column;
    // Whose or what the row is opens its page: a press there never starts typing.
    if (column.key === opens) return { ...column, readOnly: "page" };
    const { edit, readOnly } = cells(column.key);
    if (edit === undefined)
      return readOnly === undefined ? column : { ...column, readOnly };
    return {
      ...column,
      edit: {
        draw: (slot) =>
          isClosed?.(slot.row, column.key) === true
            ? slot.render(slot.row)
            : edit.draw(slot),
      },
    };
  });
  return <DataTable<Row> {...table} columns={typed} />;
};

export { readOnlyAs, RecordTable };
