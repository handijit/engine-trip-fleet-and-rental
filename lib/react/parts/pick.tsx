import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { Combobox } from "@handijitcom/ui";
import type { FieldChildProps } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import type { Named, Page } from "../kit";
import type { FieldRenderer } from "./fields";

type Row = Readonly<Record<string, unknown>> & { readonly id: string };
type PickOf = {
  /** The record's channel (`stock.vehicle`). */
  readonly channel: string;
  /** Which of its rows may be chosen here. */
  readonly filters: Readonly<Record<string, unknown>>;
  readonly labelOf: (row: Row) => string;
  /** The row already chosen, by its name: it may no longer be among those offered. */
  readonly known: Named | null;
};

const PickBox = ({
  channel,
  control: { id, ...aria },
  filters,
  known,
  label,
  labelOf,
  onChange,
  value,
}: PickOf & {
  readonly control: FieldChildProps;
  readonly label: string;
  readonly value: unknown;
  readonly onChange: (id: string | null) => void;
}): ReactElement => {
  const { call } = useEngine();
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState<Named | null>(known);
  const page = useLoad(
    () =>
      call<Page<Row>>(`${channel}:list`, {
        ...(search === "" ? {} : { search }),
        filters,
        limit: 20,
      }),
    [channel, search]
  );
  const rows = (page.data?.rows ?? []).map((row) => ({
    value: row.id,
    label: labelOf(row),
  }));
  const current = chosen !== null && chosen.id === value ? chosen : null;
  return (
    <Combobox<string>
      {...aria}
      id={id}
      label={label}
      options={
        current === null || rows.some((row) => row.value === current.id)
          ? rows
          : [{ value: current.id, label: current.name }, ...rows]
      }
      value={current?.id ?? null}
      onChange={(picked) => {
        const row = rows.find((each) => each.value === picked);
        setChosen(
          row === undefined ? null : { id: row.value, name: row.label }
        );
        onChange(row?.value ?? null);
      }}
      onSearch={setSearch}
      isLoading={page.isLoading}
      labels={{
        placeholder: "Seçin",
        searchPlaceholder: "Ara",
        emptyMessage: "Bulunamadı.",
        clearLabel: "Seçimi kaldır",
      }}
    />
  );
};

/** How a form draws a reference of which only some rows may be chosen. */
const pickBox =
  (pick: PickOf): FieldRenderer =>
  ({ control, label, onChange, value }) => (
    <PickBox
      {...pick}
      control={control}
      label={label}
      value={value}
      onChange={onChange}
    />
  );

export { pickBox };
