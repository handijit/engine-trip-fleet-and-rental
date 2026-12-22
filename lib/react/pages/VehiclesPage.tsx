import {
  ListPage,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  loadTiles,
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { formatDay, todayIso } from "@handijitcom/app-kit";
import {
  VEHICLE_STATE_TONES,
  VEHICLE_STATES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  DataTable,
  StatusBadge,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { SendDialog } from "../dialogs/upkeep";
import { act, countText, kmText, labelIn, LIST_LIMIT, wallText } from "../kit";
import type { Page } from "../kit";
import type { Route, VehiclesTab } from "../routes";

/** A vehicle as the program lists it (`vehicles.vehicle:list`). */
type VehicleRow = {
  readonly id: string;
  readonly plate: string;
  readonly title: string;
  readonly model_year: number | null;
  readonly vehicle_class_name: string | null;
  readonly state: string;
  readonly status_note: string | null;
  readonly status_until: string | null;
  readonly km: number | null;
  readonly next_document_on: string | null;
  readonly is_document_due: boolean;
};

const FILTERS: Readonly<
  Record<VehiclesTab, Readonly<Record<string, unknown>>>
> = {
  available: { state: ["available"] },
  rented: { state: ["rented", "reserved"] },
  off: { state: ["maintenance", "damaged", "out_of_service"] },
  documents: { "document-due": true },
  all: {},
};
const LABELS: Readonly<Record<VehiclesTab, string>> = {
  available: "Müsait",
  rented: "Kirada",
  off: "Bakımda ve hasarlı",
  documents: "Evrakı yaklaşan",
  all: "Tümü",
};
const EMPTY: Readonly<
  Record<Exclude<VehiclesTab, "all">, { title: string; description: string }>
> = {
  available: {
    title: "Müsait araç yok.",
    description: "Kirada ve bakımda olanlar öteki sekmelerdedir.",
  },
  rented: {
    title: "Kirada araç yok.",
    description: "Kiracıya verilen ve bugün için ayrılan araçlar burada durur.",
  },
  off: {
    title: "Bakımda araç yok.",
    description: "Bakıma aldığınız araç burada durur; dönünce müsait yapın.",
  },
  documents: {
    title: "Evrakı yaklaşan araç yok.",
    description:
      "Muayenesi, trafik sigortası ya da kaskosu bitmek üzere olanlar burada listelenir.",
  },
};
const TABS = Object.keys(LABELS) as VehiclesTab[];

/** What a new vehicle is asked for; the rest of the card waits on its page. */
const NEW_FIELDS = [
  "plate",
  "vehicle_class",
  "make",
  "model",
  "model_year",
  "body",
  "km",
] as const;

/** Araçlar: the fleet by what each vehicle is doing. */
const VehiclesPage = ({
  tab = "available",
}: {
  readonly tab?: VehiclesTab;
}): ReactElement => {
  const { call, term, lower } = useEngine();
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useState("");
  const [isAdding, setAdding] = useState(false);
  const [sending, setSending] = useState<VehicleRow | null>(null);
  const [round, setRound] = useState(0);
  const counts = useLoad(
    () =>
      loadTiles(
        Object.fromEntries(
          TABS.map((id) => [
            id,
            async () =>
              (
                await call<Page<unknown>>("vehicles.vehicle:list", {
                  filters: FILTERS[id],
                  limit: 1,
                })
              ).total,
          ])
        ) as Record<VehiclesTab, () => Promise<number>>
      ),
    [round]
  );
  const page = useLoad(
    () =>
      call<Page<VehicleRow>>("vehicles.vehicle:list", {
        ...(search === "" ? {} : { search }),
        filters: FILTERS[tab],
        ...(tab === "documents"
          ? { sort: { field: "next_document_on", direction: "asc" } }
          : {}),
        limit: LIST_LIMIT,
      }),
    [tab, search, round]
  );
  const today = todayIso();
  const reload = (): void => setRound((value) => value + 1);
  const add = {
    label: `Yeni ${lower("vehicle")}`,
    onClick: () => setAdding(true),
  };
  const back = (row: VehicleRow): void =>
    void act(async () => {
      await call("upkeep.back", { vehicle: row.id });
      toast.success(`${row.plate} müsait.`);
      reload();
    });
  return (
    <>
      <ListPage
        title={term("vehicle.plural")}
        primaryAction={add}
        tabs={{
          items: TABS.map((id) => ({
            id,
            label: LABELS[id],
            count: counts.data?.[id] ?? null,
          })),
          activeId: tab,
          onChange: (id) => {
            setSearch("");
            navigation.replace({ view: "vehicles", tab: id as VehiclesTab });
          },
        }}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Plaka, marka, model, şasi ya da HGS no",
        }}
        footer={{ count: countText(page.data, lower("vehicle")) }}
        isLoading={page.isLoading && page.data === null}
        error={page.error}
        onRetry={page.reload}
        isEmpty={page.data?.rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={
          tab === "all"
            ? {
                title: `Henüz ${lower("vehicle")} yok.`,
                description:
                  "Tek tek ekleyin ya da Ayarlar › İçe ve dışa aktarma'dan Excel listenizi alın.",
                action: add,
              }
            : EMPTY[tab]
        }
        testId="vehicles"
      >
        <DataTable<VehicleRow>
          label={term("vehicle.plural")}
          rows={page.data?.rows ?? []}
          getRowKey={(row) => row.id}
          onRowActivate={(row) =>
            navigation.navigate({ view: "vehicle", id: row.id })
          }
          columns={[
            {
              key: "plate",
              label: "Plaka",
              isAlwaysVisible: true,
              render: (row) => row.plate,
            },
            {
              key: "title",
              label: "Araç",
              render: (row) => row.title,
            },
            {
              key: "class",
              label: "Sınıf",
              render: (row) => row.vehicle_class_name ?? "–",
            },
            {
              key: "state",
              label: "Durum",
              render: (row) => (
                <StatusBadge tone={VEHICLE_STATE_TONES[row.state] ?? "neutral"}>
                  {labelIn(VEHICLE_STATES, row.state) ?? ""}
                </StatusBadge>
              ),
            },
            ...(tab === "off"
              ? [
                  {
                    key: "why",
                    label: "Neden",
                    render: (row: VehicleRow) =>
                      [
                        row.status_note,
                        row.status_until === null
                          ? null
                          : `dönüş ${wallText(row.status_until)}`,
                      ]
                        .filter(Boolean)
                        .join(" · ") || "–",
                  },
                ]
              : []),
            {
              key: "km",
              label: "Km",
              isNumeric: true,
              render: (row) => kmText(row.km) ?? "–",
            },
            {
              key: "documents",
              label: "En yakın evrak bitişi",
              render: (row) =>
                row.next_document_on === null ? (
                  "–"
                ) : row.is_document_due ? (
                  <StatusBadge
                    tone={row.next_document_on < today ? "danger" : "warning"}
                  >
                    {formatDay(row.next_document_on)}
                  </StatusBadge>
                ) : (
                  formatDay(row.next_document_on)
                ),
            },
            ...(tab === "off" || tab === "documents"
              ? [
                  {
                    key: "actions",
                    srLabel: "İşlemler",
                    isPrintHidden: true,
                    render: (row: VehicleRow) => (
                      <RowAction
                        row={row}
                        onSend={() => setSending(row)}
                        onBack={() => back(row)}
                      />
                    ),
                  },
                ]
              : []),
          ]}
        />
      </ListPage>
      {isAdding && (
        <ProgramRecordDialog
          record="vehicle"
          fields={NEW_FIELDS}
          title={`Yeni ${lower("vehicle")}`}
          onClose={() => setAdding(false)}
          onSaved={(row) => {
            setAdding(false);
            navigation.navigate({ view: "vehicle", id: String(row.id) });
          }}
        />
      )}
      {sending !== null && (
        <SendDialog
          vehicle={sending}
          onClose={() => setSending(null)}
          onSaved={() => {
            setSending(null);
            reload();
          }}
        />
      )}
    </>
  );
};

/** What the row is one press away from: the workshop, or back from it. */
const RowAction = ({
  row,
  onSend,
  onBack,
}: {
  readonly row: VehicleRow;
  readonly onSend: () => void;
  readonly onBack: () => void;
}): ReactElement | null => {
  const isOff = ["maintenance", "damaged", "out_of_service"].includes(
    row.state
  );
  return row.state !== "available" && !isOff ? null : (
    <WriteButton
      variant={UIVariant.SECONDARY}
      size={UISize.XSMALL}
      onClick={(event) => {
        event.stopPropagation();
        (isOff ? onBack : onSend)();
      }}
    >
      {isOff ? "Müsait yap" : "Bakıma al"}
    </WriteButton>
  );
};

export { VehiclesPage };
