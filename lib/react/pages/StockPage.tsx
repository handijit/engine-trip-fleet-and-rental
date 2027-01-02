import { useNavigation } from "@handijitcom/app-kit/react";
import { useEngine } from "@handijitcom/app-kit/program-react";
import {
  BAR_FILTERS,
  STOCK_OWNERSHIPS,
  STOCK_STATUS_TONES,
  STOCK_STATUSES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { StatusBadge } from "@handijitcom/ui";
import type { DataTableColumn, StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { dayText, kmText, labelIn } from "../kit";
import { moneyColumn } from "../parts/columns";
import { listTab, TabbedList } from "../parts/list";
import { Rules } from "../parts/panel";
import type { Route, StockTab } from "../routes";
import { useStockSettings } from "./settings-sections";

/** A stock vehicle as the program lists it (`stock.vehicle:list`). */
type StockRow = {
  readonly id: string;
  readonly plate: string;
  readonly title: string;
  readonly model_year: number | null;
  readonly km: number | null;
  readonly list_price: number | null;
  readonly cost: number;
  readonly stock_days: number;
  readonly status: string;
  readonly ownership: string;
  readonly acquired_on: string;
  readonly color: string | null;
  readonly location: string | null;
  readonly is_aging: boolean;
  readonly is_file_missing: boolean;
};

type StockList = Exclude<StockTab, "rules">;

const ACTIVE = ["in_stock", "reserved"];
const FILTERS: Readonly<Record<StockList, Readonly<Record<string, unknown>>>> =
  {
    in_stock: { status: ["in_stock"] },
    standing: BAR_FILTERS.inStock,
    reserved: { status: ["reserved"] },
    consignment: { ownership: ["consignment"], status: ACTIVE },
    partnership: { ownership: ["partnership"], status: ACTIVE },
    sold: { status: ["sold", "returned_to_owner"] },
    all: {},
  };
const LABELS: Readonly<Record<StockList, string>> = {
  in_stock: "Satışta",
  standing: "Stoktaki",
  reserved: "Kaporalı",
  consignment: "Konsinye",
  partnership: "Ortaklı",
  sold: "Satılan",
  all: "Tümü",
};
const TABS = Object.keys(LABELS) as StockList[];

/** What a stock vehicle's state is, a red one first: too long here, or its file not whole. */
const stockBadge = (
  row: Pick<StockRow, "status" | "is_aging" | "is_file_missing">
): { readonly label: string; readonly tone: StatusTone } =>
  row.is_aging
    ? { label: "Stok günü aştı", tone: "danger" }
    : row.is_file_missing
      ? { label: "Belgesi eksik", tone: "danger" }
      : {
          label: labelIn(STOCK_STATUSES, row.status) ?? "",
          tone: STOCK_STATUS_TONES[row.status] ?? "neutral",
        };

const COLUMNS: readonly DataTableColumn<StockRow>[] = [
  {
    key: "plate",
    label: "Plaka",
    isAlwaysVisible: true,
    render: (row) => row.plate,
  },
  {
    key: "title",
    isWrapped: true,
    label: "Araç",
    render: (row) => row.title,
  },
  moneyColumn("list_price", "Liste fiyatı", (row) => row.list_price),
  moneyColumn("cost", "Maliyet", (row) => row.cost),
  {
    key: "status",
    label: "Durum",
    render: (row) => {
      const { label, tone } = stockBadge(row);
      return <StatusBadge tone={tone}>{label}</StatusBadge>;
    },
  },
  {
    key: "stock_days",
    label: "Stok günü",
    isNumeric: true,
    render: (row) => row.stock_days,
  },
  {
    key: "km",
    label: "Km",
    isNumeric: true,
    render: (row) => kmText(row.km) ?? "–",
  },
  {
    key: "ownership",
    label: "Sahiplik",
    render: (row) => labelIn(STOCK_OWNERSHIPS, row.ownership) ?? "–",
  },
  {
    key: "acquired_on",
    label: "Alış günü",
    render: (row) => dayText(row.acquired_on) ?? "–",
  },
  { key: "color", label: "Renk", render: (row) => row.color ?? "–" },
  {
    key: "location",
    label: "Sergi yeri",
    render: (row) => row.location ?? "–",
  },
];

const StockRules = (): ReactElement => (
  <Rules title="Kurallar" settings={useStockSettings()} />
);

/** Stok araçlar: the vehicles for sale, the one that has waited longest first. */
const StockPage = ({ tab }: { readonly tab?: StockTab }): ReactElement => {
  const { saveFile, term, lower } = useEngine();
  const navigation = useNavigation<Route>();
  const add = {
    label: "Araç al",
    isNew: true,
    onClick: () => navigation.navigate({ view: "stock-new" }),
  };
  const feed = (format: "csv" | "xml", label: string) => ({
    id: `feed-${format}`,
    label,
    onSelect: () =>
      saveFile({
        channel: "stock.feed.export",
        input: { format },
        title: "Stok listesi",
      }),
  });
  return (
    <TabbedList
      title={term("stockVehicle.plural")}
      tab={tab}
      onTab={(id) => navigation.replace({ view: "stock", tab: id as StockTab })}
      primaryAction={add}
      moreActions={[
        feed("csv", "Stok listesini kaydet (Excel, CSV)"),
        feed("xml", "Stok listesini kaydet (XML)"),
      ]}
      // What Bugün and the bottom bar open beside the usual tabs stands while it is open.
      tabs={TABS.filter((id) => id !== "standing" || tab === id).map((id) =>
        listTab<StockRow>({
          id,
          label: LABELS[id],
          channel: "stock.vehicle",
          filters: FILTERS[id],
          noun: "araç",
          placeholder: "Plaka, marka, model, şasi, ilan no ya da yer",
          columns: COLUMNS,
          isClosed: ({ status }) => !ACTIVE.includes(status),
          onOpen: (row) =>
            navigation.navigate({ view: "stock-vehicle", id: row.id }),
          empty:
            id === "in_stock" || id === "standing" || id === "all"
              ? {
                  title: `Henüz ${lower("stockVehicle")} yok.`,
                  description:
                    "Araç al'dan ekleyin ya da Ayarlar › İçe ve dışa aktarma'dan Excel listenizi alın.",
                  action: add,
                }
              : {
                  title: `${LABELS[id]} araç yok.`,
                  description: "Öteki araçlar Tümü sekmesindedir.",
                },
        })
      )}
      panels={[{ id: "rules", label: "Kurallar", content: <StockRules /> }]}
      testId="stock"
    />
  );
};

export type { StockRow };
export { stockBadge, StockPage };
