import { useNavigation, WriteButton } from "@handijitcom/app-kit/react";
import {
  ProgramRecordDialog,
  useEngine,
} from "@handijitcom/app-kit/program-react";
import { formatDay, todayIso } from "@handijitcom/app-kit";
import {
  BAR_FILTERS,
  FORM_FIELDS,
  FUELS,
  GEARS,
  VEHICLE_STATE_TONES,
  VEHICLE_STATES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { StatusBadge, toast, UISize, UIVariant } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { SendDialog } from "../dialogs/upkeep";
import { classBox } from "../dialogs/vehicle-class";
import { useLanding, act, kmText, labelIn, wallText } from "../kit";
import { listTab, TabbedList } from "../parts/list";
import { Rules } from "../parts/panel";
import type { Route, VehiclesTab } from "../routes";
import {
  ClassSettings,
  useChecklistSettings,
  useVehicleSettings,
} from "./settings-sections";

/** A vehicle as the program lists it (`vehicles.vehicle:list`). */
type VehicleRow = {
  readonly id: string;
  readonly plate: string;
  readonly title: string;
  readonly model_year: number | null;
  readonly vehicle_class: string | null;
  readonly vehicle_class_name: string | null;
  readonly state: string;
  readonly status_note: string | null;
  readonly status_until: string | null;
  readonly renter_name: string | null;
  readonly back_at: string | null;
  readonly fuel: string | null;
  readonly transmission: string | null;
  readonly color: string | null;
  readonly km: number | null;
  readonly next_document_on: string | null;
  readonly is_document_due: boolean;
};

type VehicleList = Exclude<VehiclesTab, "checklist" | "classes" | "rules">;

const FILTERS: Readonly<
  Record<VehicleList, Readonly<Record<string, unknown>>>
> = {
  available: BAR_FILTERS.available,
  rented: BAR_FILTERS.rented,
  off: { state: ["maintenance", "damaged", "out_of_service"] },
  documents: { "document-due": true },
  all: {},
};
const LABELS: Readonly<Record<VehicleList, string>> = {
  available: "Müsait",
  rented: "Kirada",
  off: "Bakımda ve hasarlı",
  documents: "Evrakı yaklaşan",
  all: "Tümü",
};
const EMPTY: Readonly<
  Record<Exclude<VehicleList, "all">, { title: string; description: string }>
> = {
  available: {
    title: "Müsait araç yok.",
    description: "Kirada, rezerve ve bakımda olanlar Tümü sekmesindedir.",
  },
  rented: {
    title: "Kirada araç yok.",
    description: "Kiracıya teslim edilen araçlar burada durur.",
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
const TABS = Object.keys(LABELS) as VehicleList[];

const columnsOf = (
  tab: VehicleList,
  isRenting: boolean,
  className: string,
  actions: (row: VehicleRow) => ReactElement
): readonly DataTableColumn<VehicleRow>[] => {
  const today = todayIso();
  return [
    {
      key: "plate",
      label: "Plaka",
      isAlwaysVisible: true,
      render: (row) => row.plate,
    },
    { key: "title", label: "Araç", render: (row) => row.title },
    {
      key: "vehicle_class",
      label: className,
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
            key: "status_note",
            isWrapped: true,
            label: "Durum notu",
            render: (row: VehicleRow) => row.status_note ?? "–",
          },
        ]
      : []),
    ...(tab === "rented" || (tab === "all" && isRenting)
      ? [
          {
            key: "renter_name",
            isWrapped: true,
            label: "Kiracı",
            render: (row: VehicleRow) => row.renter_name ?? "–",
          },
        ]
      : []),
    ...(tab === "available" || (tab !== "off" && !isRenting)
      ? []
      : [
          {
            key: "back_at",
            label: "Dönüş",
            render: (row: VehicleRow) =>
              row.back_at === null ? "–" : wallText(row.back_at),
          },
        ]),
    {
      key: "km",
      label: "Km",
      isNumeric: true,
      render: (row) => kmText(row.km) ?? "–",
    },
    {
      key: "next_document_on",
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
    {
      key: "fuel",
      label: "Yakıt",
      render: (row) => labelIn(FUELS, row.fuel) ?? "–",
    },
    {
      key: "transmission",
      label: "Vites",
      render: (row) => labelIn(GEARS, row.transmission) ?? "–",
    },
    { key: "color", label: "Renk", render: (row) => row.color ?? "–" },
    ...(tab === "off" || tab === "documents"
      ? [
          {
            key: "actions",
            srLabel: "İşlemler",
            isPrintHidden: true,
            render: actions,
          },
        ]
      : []),
  ];
};

const VehicleRules = (): ReactElement => (
  <Rules title="Evrak ve bakım" settings={useVehicleSettings()} />
);
const Checklist = (): ReactElement => (
  <Rules title="Kontrol listesi" settings={useChecklistSettings()} />
);

/** Araçlar: the fleet by what each vehicle is doing, its classes and its rules. */
const VehiclesPage = ({
  tab,
}: {
  readonly tab?: VehiclesTab;
}): ReactElement => {
  const { call, has, term, lower } = useEngine();
  const navigation = useNavigation<Route>();
  const land = useLanding();
  const [isAdding, setAdding] = useState(false);
  const [sending, setSending] = useState<VehicleRow | null>(null);
  const [round, setRound] = useState(0);
  const reload = (): void => setRound((value) => value + 1);
  const add = {
    label: `Yeni ${lower("vehicle")}`,
    onClick: () => setAdding(true),
  };
  const back = (row: VehicleRow): Promise<void> =>
    act(async () => {
      await call("upkeep.back", { vehicle: row.id });
      toast.success(`${row.plate} müsait.`);
      reload();
    });
  return (
    <>
      <TabbedList
        title={term("vehicle.plural")}
        tab={tab}
        round={round}
        onTab={(id) =>
          navigation.replace({ view: "vehicles", tab: id as VehiclesTab })
        }
        primaryAction={add}
        tabs={TABS.map((id) =>
          listTab<VehicleRow>({
            id,
            label: LABELS[id],
            channel: "vehicles.vehicle",
            filters: FILTERS[id],
            ...(id === "documents"
              ? { sort: { field: "next_document_on", direction: "asc" } }
              : {}),
            noun: lower("vehicle"),
            placeholder: "Plaka, marka, model, şasi ya da HGS no",
            columns: columnsOf(
              id,
              has("rental"),
              term("vehicleClass"),
              (row) => (
                <RowAction
                  row={row}
                  onSend={() => setSending(row)}
                  onBack={() => back(row)}
                />
              )
            ),
            onOpen: (row) =>
              navigation.navigate({ view: "vehicle", id: row.id }),
            empty:
              id === "all"
                ? {
                    title: `Henüz ${lower("vehicle")} yok.`,
                    description:
                      "Tek tek ekleyin ya da Ayarlar › İçe ve dışa aktarma'dan Excel listenizi alın.",
                    action: add,
                  }
                : EMPTY[id],
          })
        )}
        panels={[
          ...(has("rates")
            ? [
                {
                  id: "classes",
                  label: term("vehicleClass.plural"),
                  content: <ClassSettings />,
                },
              ]
            : []),
          ...(has("rental")
            ? [
                {
                  id: "checklist",
                  label: "Kontrol listesi",
                  content: <Checklist />,
                },
              ]
            : []),
          { id: "rules", label: "Kurallar", content: <VehicleRules /> },
        ]}
        testId="vehicles"
      />
      {isAdding && (
        <ProgramRecordDialog
          record="vehicle"
          fields={FORM_FIELDS.vehicleNew}
          {...(has("rates")
            ? {
                renderField: { vehicle_class: classBox },
                hints: {
                  vehicle_class:
                    "Seçilmesi gerekir; kira fiyatı sınıftan gelir.",
                },
              }
            : {})}
          title={`Yeni ${lower("vehicle")}`}
          onClose={() => setAdding(false)}
          onSaved={(row) => {
            setAdding(false);
            land({ view: "vehicle", id: String(row.id) });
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
  readonly onBack: () => Promise<void>;
}): ReactElement | null => {
  const isOff = ["maintenance", "damaged", "out_of_service"].includes(
    row.state
  );
  return row.state !== "available" && !isOff ? null : (
    <WriteButton
      type="button"
      variant={UIVariant.SECONDARY}
      size={UISize.XSMALL}
      onClick={(event) => {
        event.stopPropagation();
        if (isOff) return onBack();
        onSend();
        return undefined;
      }}
    >
      {isOff ? "Müsait yap" : "Bakıma al"}
    </WriteButton>
  );
};

export { VehiclesPage };
