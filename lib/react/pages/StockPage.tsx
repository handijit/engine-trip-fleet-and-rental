import { formatMoney } from "@handijitcom/app-kit";
import { ListPage, useNavigation } from "@handijitcom/app-kit/react";
import {
  loadTiles,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  STOCK_STATUS_TONES,
  STOCK_STATUSES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { DataTable, StatusBadge } from "@handijitcom/ui";
import type { StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { countText, kmText, labelIn, LIST_LIMIT, moneyText } from "../kit";
import type { Page } from "../kit";
import type { Route, StockTab } from "../routes";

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
  readonly is_aging: boolean;
  readonly is_file_missing: boolean;
};

const ACTIVE = ["in_stock", "reserved"];
const FILTERS: Readonly<Record<StockTab, Readonly<Record<string, unknown>>>> = {
  in_stock: { status: ["in_stock"] },
  reserved: { status: ["reserved"] },
  consignment: { ownership: ["consignment"], status: ACTIVE },
  partnership: { ownership: ["partnership"], status: ACTIVE },
  sold: { status: ["sold", "returned_to_owner"] },
  all: {},
};
const LABELS: Readonly<Record<StockTab, string>> = {
  in_stock: "Satışta",
  reserved: "Kaporalı",
  consignment: "Konsinye",
  partnership: "Ortaklı",
  sold: "Satılan",
  all: "Tümü",
};
const TABS = Object.keys(LABELS) as StockTab[];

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

/** Stok araçlar: the vehicles for sale, the one that has waited longest first. */
const StockPage = ({
  tab = "in_stock",
}: {
  readonly tab?: StockTab;
}): ReactElement => {
  const { call, saveFile, term, lower } = useEngine();
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useState("");
  const counts = useLoad(
    () =>
      loadTiles(
        Object.fromEntries(
          TABS.map((id) => [
            id,
            async () =>
              (
                await call<Page<unknown>>("stock.vehicle:list", {
                  filters: FILTERS[id],
                  limit: 1,
                })
              ).total,
          ])
        ) as Record<StockTab, () => Promise<number>>
      ),
    []
  );
  const page = useLoad(
    () =>
      call<Page<StockRow>>("stock.vehicle:list", {
        ...(search === "" ? {} : { search }),
        filters: FILTERS[tab],
        limit: LIST_LIMIT,
      }),
    [tab, search]
  );
  const add = {
    label: "Araç al",
    onClick: () => navigation.navigate({ view: "stock-new" }),
  };
  const feed = (format: "csv" | "xml", label: string) => ({
    id: `feed-${format}`,
    label,
    onSelect: () =>
      void saveFile({
        channel: "stock.feed.export",
        input: { format },
        title: "Stok listesi",
      }),
  });
  return (
    <ListPage
      title={term("stockVehicle.plural")}
      primaryAction={add}
      moreActions={[
        feed("csv", "Stok listesini kaydet (Excel, CSV)"),
        feed("xml", "Stok listesini kaydet (XML)"),
      ]}
      tabs={{
        items: TABS.map((id) => ({
          id,
          label: LABELS[id],
          count: counts.data?.[id] ?? null,
        })),
        activeId: tab,
        onChange: (id) => {
          setSearch("");
          navigation.replace({ view: "stock", tab: id as StockTab });
        },
      }}
      search={{
        value: search,
        onChange: setSearch,
        placeholder: "Plaka, marka, model, şasi, ilan no ya da yer",
      }}
      footer={{ count: countText(page.data, "araç") }}
      isLoading={page.isLoading && page.data === null}
      error={page.error}
      onRetry={page.reload}
      isEmpty={page.data?.rows.length === 0}
      isFiltered={search !== ""}
      onClearFilter={() => setSearch("")}
      empty={
        tab === "in_stock" || tab === "all"
          ? {
              title: `Henüz ${lower("stockVehicle")} yok.`,
              description:
                "Araç al'dan ekleyin ya da Ayarlar › İçe ve dışa aktarma'dan Excel listenizi alın.",
              action: add,
            }
          : {
              title: `${LABELS[tab]} araç yok.`,
              description: "Öteki araçlar Tümü sekmesindedir.",
            }
      }
      testId="stock"
    >
      <DataTable<StockRow>
        label={term("stockVehicle.plural")}
        rows={page.data?.rows ?? []}
        getRowKey={(row) => row.id}
        onRowActivate={(row) =>
          navigation.navigate({ view: "stock-vehicle", id: row.id })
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
            key: "km",
            label: "Km",
            isNumeric: true,
            render: (row) => kmText(row.km) ?? "–",
          },
          {
            key: "days",
            label: "Stok günü",
            isNumeric: true,
            render: (row) => row.stock_days,
          },
          {
            key: "cost",
            label: "Maliyet",
            isMoney: true,
            render: (row) => formatMoney(row.cost as never),
          },
          {
            key: "price",
            label: "Liste fiyatı",
            isMoney: true,
            render: (row) => moneyText(row.list_price) ?? "–",
          },
          {
            key: "status",
            label: "Durum",
            render: (row) => {
              const { label, tone } = stockBadge(row);
              return <StatusBadge tone={tone}>{label}</StatusBadge>;
            },
          },
        ]}
      />
    </ListPage>
  );
};

export type { StockRow };
export { stockBadge, StockPage };
