import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { Combobox, ScaledInput } from "@handijitcom/ui";
import type { FieldChildProps } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useEffect, useRef, useState } from "react";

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
  /** Told of the row chosen, for a field that follows it. */
  readonly onPick?: (row: Row | null) => void;
};

/** A field as it stands in its form now. */
type Standing = {
  readonly value: unknown;
  readonly onChange: (kurus: number | null) => void;
};

/**
 * A money field of a record's form that comes from what another field chose: it goes with the
 * choice until it is typed over.
 */
const useFollowing = (
  first: number | null
): {
  readonly box: FieldRenderer;
  readonly follow: (kurus: number | null) => void;
} => {
  const given = useRef(first);
  const now = useRef<Standing | null>(null);
  const stand = (standing: Standing): void => {
    now.current = standing;
  };
  return {
    box: (props) => <FollowingMoney {...props} onDrawn={stand} />,
    follow: (kurus) => {
      if ((now.current?.value ?? null) === given.current)
        now.current?.onChange(kurus);
      given.current = kurus;
    },
  };
};

const FollowingMoney = ({
  control,
  name,
  onChange,
  onDrawn,
  value,
}: Parameters<FieldRenderer>[0] & {
  readonly onDrawn: (standing: Standing) => void;
}): ReactElement => {
  useEffect(() => onDrawn({ value, onChange }));
  return (
    <ScaledInput
      {...control}
      name={name}
      data-testid={`field-${name}`}
      value={typeof value === "number" ? value : null}
      onChange={onChange}
      scaleDigits={2}
      minFractionDigits={2}
      min={0}
      suffix="TL"
    />
  );
};

const PickBox = ({
  channel,
  control: { id, ...aria },
  filters,
  known,
  label,
  labelOf,
  onChange,
  onPick,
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
        onPick?.(
          page.data?.rows.find(({ id: each }) => each === picked) ?? null
        );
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
        emptyMessage: page.error ?? "Bulunamadı.",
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

export type { PickOf };
export { PickBox, pickBox, useFollowing };
