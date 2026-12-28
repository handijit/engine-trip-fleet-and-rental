import { ListPage, WriteButton } from "@handijitcom/app-kit/react";
import type { ListPageProps } from "@handijitcom/app-kit/react";
import {
  useEngine,
  useLoad,
  useMoreList,
} from "@handijitcom/app-kit/program-react";
import { LIST_COUNT_LIMIT } from "@handijitcom/engine-kit";
import { TableCheckbox, UISize, UIVariant } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { countText, LIST_LIMIT } from "../kit";
import type { Page } from "../kit";
import type { Panel } from "./panel";
import { RecordTable } from "./record-table";

/** One tab of a list: the record it lists, by which filters, and how a row is drawn and opened. */
type TabOf<Row> = {
  readonly id: string;
  readonly label: string;
  /** The record's channel (`charges.chargeback`). */
  readonly channel: string;
  readonly filters?: Readonly<Record<string, unknown>>;
  /** The channel is an operation of its own, not a record's list; its rows get their id here. */
  readonly idOf?: (row: Row) => string;
  readonly sort?: {
    readonly field: string;
    readonly direction: "asc" | "desc";
  };
  /** What is counted under the table ("kayıt"). */
  readonly noun: string;
  readonly placeholder: string;
  /** A column whose key is a field of the record is typed in place. */
  readonly columns: readonly DataTableColumn<Row>[];
  /** The rows that no longer change: their cells are only read. */
  readonly isClosed?: (row: Row, key: string) => boolean;
  readonly onOpen?: (row: Row) => void;
  readonly hint?: string;
  /** What is done with several rows at once: rows are then ticked, and these stand over them. */
  readonly bulk?: readonly {
    readonly label: string;
    readonly onSelect: (rows: readonly Row[]) => void;
  }[];
  /** How the rows are drawn where it is not a table (a board). */
  readonly body?: (rows: readonly Row[]) => ReactElement;
  readonly empty: NonNullable<ListPageProps["empty"]>;
};
type AnyRow = { readonly id: string };
type ListTab = TabOf<AnyRow>;

/** A tab with its row's type let go: tabs of several records stand in one list. */
const listTab = <Row extends AnyRow>(tab: TabOf<Row>): ListTab =>
  tab as unknown as ListTab;

const channelOf = ({ channel, idOf }: ListTab): string =>
  idOf === undefined ? `${channel}:list` : channel;
/** What a tab asks for: an operation of its own takes the search alone. */
const askedOf = (
  { filters = {}, idOf, sort }: ListTab,
  search = ""
): Readonly<Record<string, unknown>> => ({
  // Only a search stops counting; a tab's own number stays exact.
  ...(search === "" ? {} : { search }),
  ...(idOf === undefined
    ? {
        ...(search === "" ? {} : { countLimit: LIST_COUNT_LIMIT }),
        ...(sort === undefined ? {} : { sort }),
        filters,
      }
    : {}),
});

/** A list by tabs, each counted, with one search box over the tab on screen. */
const TabbedList = ({
  title,
  tabs,
  tab,
  onTab,
  round = 0,
  panels = [],
  ...page
}: {
  readonly title: string;
  readonly tabs: readonly ListTab[];
  /** The tab on screen; none is the first that has rows. */
  readonly tab: string | undefined;
  readonly onTab: (id: string) => void;
  /** Changes when something was saved: the rows are read again. */
  readonly round?: number;
  /** The small lists and the rules after the lists. */
  readonly panels?: readonly Panel[];
  readonly testId: string;
} & Pick<
  ListPageProps,
  "actions" | "moreActions" | "primaryAction"
>): ReactElement => {
  const { call } = useEngine();
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const counts = useLoad(
    async () =>
      Object.fromEntries(
        await Promise.all(
          tabs.map(async (each) => {
            const { total } = await call<Page<AnyRow>>(channelOf(each), {
              ...askedOf(each),
              limit: 1,
            });
            return [each.id, total];
          })
        )
      ) as Readonly<Record<string, number>>,
    [round]
  );
  // Opened without a tab, it stands on the first one that has something, and stays there.
  const [landed, setLanded] = useState<string | null>(null);
  const isLanding = tab === undefined && counts.error === null;
  if (isLanding && !counts.isLoading && counts.data !== null) {
    const { data } = counts;
    if (landed === null || (data[landed] ?? 0) === 0) {
      const next = tabs.find(({ id }) => (data[id] ?? 0) > 0) ?? tabs[0];
      if (next !== undefined && next.id !== landed) setLanded(next.id);
    }
  }
  const current =
    tabs.find(({ id }) => id === (tab ?? landed)) ?? (tabs[0] as ListTab);
  // A row whose cell was written stays in its place until the tab or the search changes.
  const list = useMoreList<AnyRow>(
    channelOf(current),
    askedOf(current, search),
    [round],
    { pageSize: LIST_LIMIT }
  );
  const shown = list.data;
  const { idOf } = current;
  const rows = (shown?.rows ?? []).map((row) =>
    idOf === undefined ? row : { ...row, id: idOf(row) }
  );
  // What left the list (paid, given up) is no longer ticked.
  const chosen = rows.filter(({ id }) => picked.has(id));
  const { bulk } = current;
  const ticks: DataTableColumn<AnyRow> = {
    key: "picked",
    title: "Seçim",
    isAlwaysVisible: true,
    label: (
      <TableCheckbox
        label="Hepsini seç"
        checked={rows.length > 0 && chosen.length === rows.length}
        isIndeterminate={chosen.length > 0 && chosen.length < rows.length}
        onChange={(event) =>
          setPicked(
            new Set(event.target.checked ? rows.map(({ id }) => id) : [])
          )
        }
      />
    ),
    render: (row) => (
      <TableCheckbox
        label="Satırı seç"
        checked={picked.has(row.id)}
        onChange={(event) => {
          const next = new Set(picked);
          if (event.target.checked) next.add(row.id);
          else next.delete(row.id);
          setPicked(next);
        }}
      />
    ),
  };
  const items = [
    ...tabs.map(({ id, label }) => ({
      id,
      label,
      count: counts.data?.[id] ?? null,
    })),
    ...panels.map(({ id, label }) => ({ id, label })),
  ];
  const change = (id: string): void => {
    setSearch("");
    setPicked(new Set());
    onTab(id);
  };
  const panel = panels.find(({ id }) => id === tab);
  if (panel !== undefined)
    return (
      <ListPage
        title={title}
        tabs={{ items, activeId: panel.id, onChange: change }}
        panel={panel.content}
        testId={page.testId}
      />
    );
  return (
    <ListPage
      {...page}
      title={title}
      tabs={{ items, activeId: current.id, onChange: change }}
      search={{
        value: search,
        onChange: setSearch,
        placeholder: current.placeholder,
      }}
      footer={{
        count: countText(shown, current.noun),
        ...(current.hint === undefined ? {} : { hint: current.hint }),
      }}
      isLoading={
        (isLanding && landed === null) ||
        (shown === null && list.error === null)
      }
      error={list.error}
      onRetry={list.reload}
      isEmpty={shown !== null && rows.length === 0}
      isFiltered={search !== ""}
      onClearFilter={() => setSearch("")}
      empty={current.empty}
    >
      {current.body === undefined ? (
        <RecordTable<AnyRow>
          key={current.id}
          record={current.channel}
          isClosed={current.isClosed}
          onChanged={() => {
            list.reload();
            counts.reload();
          }}
          label={current.label}
          rows={rows}
          getRowKey={(row) => row.id}
          {...(current.onOpen === undefined
            ? {}
            : { onRowActivate: current.onOpen })}
          columns={
            bulk === undefined
              ? [...current.columns]
              : [ticks, ...current.columns]
          }
          {...(bulk === undefined || chosen.length === 0
            ? {}
            : {
                bulkBar: (
                  <span className="trip-row-actions">
                    <span>{`${String(chosen.length)} seçili`}</span>
                    {bulk.map(({ label, onSelect }) => (
                      <WriteButton
                        type="button"
                        key={label}
                        variant={UIVariant.SECONDARY}
                        size={UISize.SMALL}
                        onClick={() => onSelect(chosen)}
                      >
                        {label}
                      </WriteButton>
                    ))}
                  </span>
                ),
              })}
        />
      ) : (
        current.body(rows)
      )}
    </ListPage>
  );
};

export type { ListTab };
export { listTab, TabbedList };
