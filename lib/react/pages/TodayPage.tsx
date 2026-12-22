import { FORM_FIELDS } from "@handijitcom/engine-trip-fleet-and-rental";
import { COMPANY_CHANNELS } from "@handijitcom/engine-kit";
import { formatDay } from "@handijitcom/app-kit";
import {
  HomePage,
  StartChecklist,
  useNavigation,
} from "@handijitcom/app-kit/react";
import type { HomeTile } from "@handijitcom/app-kit/react";
import {
  loadTiles,
  ProgramRecordDialog,
  useEngine,
  useLoad,
  useSeen,
} from "@handijitcom/app-kit/program-react";
import type { ReactElement } from "react";
import { useState } from "react";

import type { Page } from "../kit";
import type { Route } from "../routes";

/** `dashboard.today`. */
type Today = {
  readonly day: string;
  readonly figures: Readonly<Record<string, number>>;
  readonly items: readonly {
    readonly group: string;
    readonly id: string;
    readonly record: string;
    readonly title: string;
    readonly text: string;
    readonly tone: "danger" | "warning" | "info";
  }[];
};

/** How many waiting lines Bugün draws; the most pressing stand first. */
const WAITING = 8;

const BADGES = {
  danger: { label: "Gecikti", tone: "danger" },
  warning: { label: "Yaklaşıyor", tone: "warning" },
  info: { label: "Bekliyor", tone: "info" },
} as const;

/** Where a waiting line opens. */
const routeOf = (group: string, id: string): Route =>
  group === "stock-file"
    ? { view: "stock-vehicle", id, tab: "files" }
    : { view: "vehicle", id, tab: group === "upkeep" ? "upkeep" : "summary" };

/** Bugün: the vehicles by what they are doing, and what waits: papers, maintenance, files. */
const TodayPage = (): ReactElement => {
  const { call, has, lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  const checklistSeen = useSeen("checklist");
  const [isAdding, setAdding] = useState(false);
  const hasRental = has("rates");
  const hasStock = has("stock");
  const load = useLoad(
    () =>
      loadTiles({
        today: () => call<Today>("dashboard.today"),
        vehicles: () =>
          call<Page<unknown>>("vehicles.vehicle:list", { limit: 1 }),
        ...(hasStock
          ? {
              stock: () =>
                call<Page<unknown>>("stock.vehicle:list", { limit: 1 }),
            }
          : {}),
        ...(hasRental
          ? {
              prices: () =>
                call<{ current: unknown; draft: unknown }>("rates.tariff.read"),
            }
          : {}),
        company: () =>
          call<{ address: string | null; phone: string | null }>(
            COMPANY_CHANNELS.get
          ),
      }),
    []
  );
  const data = load.data;
  const figures = data?.today?.figures ?? {};
  const items = data?.today?.items ?? [];
  const tile = (
    id: string,
    label: string,
    tone: NonNullable<HomeTile["tone"]>,
    route: Route
  ): HomeTile => ({
    id,
    label,
    tone,
    count: figures[id] ?? 0,
    onOpen: () => navigation.navigate(route),
  });
  const buy = (): void => navigation.navigate({ view: "stock-new" });
  const checklist = [
    {
      id: "company",
      label: "Firma bilgilerinizi girin",
      hint: "Çıktılarda adınız, adresiniz ve yetki belgesi numaranız yazar.",
      isDone: data?.company?.address != null || data?.company?.phone != null,
      onSelect: () =>
        navigation.navigate({ view: "settings", section: "company" }),
    },
    ...(hasRental
      ? [
          {
            id: "prices",
            label: "Araç sınıflarını ve fiyatları yazın",
            hint: "Ayarlar › Araç sınıfları'nda hazır listeyi ekleyebilirsiniz.",
            isDone: data?.prices?.current != null,
            onSelect: () =>
              navigation.navigate({ view: "settings", section: "classes" }),
          },
          {
            id: "vehicle",
            label: "Araçlarınızı ekleyin",
            hint: "Tek tek ya da Excel listesinden.",
            isDone: (data?.vehicles?.total ?? 0) > 0,
            onSelect: () => navigation.navigate({ view: "vehicles" }),
          },
        ]
      : []),
    ...(hasStock
      ? [
          {
            id: "stock",
            label: "Satıştaki araçlarınızı stoğa alın",
            hint: "Araç al düğmesiyle; Excel listeniz varsa içe aktarın.",
            isDone: (data?.stock?.total ?? 0) > 0,
            onSelect: buy,
          },
        ]
      : []),
  ];
  const isStarting =
    data !== null &&
    checklistSeen.isSeen === false &&
    checklist.some((item) => !item.isDone);
  return (
    <>
      <HomePage
        {...(data?.today == null
          ? {}
          : { subtitle: formatDay(data.today.day) })}
        primaryAction={
          hasStock
            ? { label: "Araç al", onClick: buy }
            : {
                label: `Yeni ${lower("vehicle")}`,
                onClick: () => setAdding(true),
              }
        }
        tiles={[
          ...(hasRental
            ? [
                tile("available", "Müsait araç", "success", {
                  view: "vehicles",
                  tab: "available",
                }),
                tile("rented", "Kirada", "info", {
                  view: "vehicles",
                  tab: "rented",
                }),
                tile("off", "Bakımda ve hasarlı", "warning", {
                  view: "vehicles",
                  tab: "off",
                }),
              ]
            : []),
          ...(hasStock
            ? [
                tile("inStock", "Stoktaki araç", "info", { view: "stock" }),
                tile("aging", "Stok günü eşiği aşan", "danger", {
                  view: "stock",
                }),
              ]
            : []),
        ]}
        nextUp={items.slice(0, WAITING).map((item) => ({
          id: item.id,
          title: item.title,
          meta: item.text,
          status:
            item.group === "stock-file"
              ? { label: "Eksik", tone: "danger" }
              : BADGES[item.tone],
          onOpen: () => navigation.navigate(routeOf(item.group, item.record)),
        }))}
        nextUpTitle={
          items.length > WAITING
            ? `Bekleyenler (${String(items.length)}, ilk ${String(WAITING)})`
            : "Bekleyenler"
        }
        emptyNextUp={{
          text: "Bekleyen iş yok.",
          tip: "Evrakı ya da bakımı yaklaşan ve belgesi eksik araçlar burada görünür.",
        }}
        {...(isStarting
          ? {
              checklist: (
                <StartChecklist
                  items={checklist}
                  onDismiss={() => void checklistSeen.markSeen()}
                />
              ),
            }
          : {})}
        isLoading={load.isLoading && data === null}
        error={load.error}
        onRetry={load.reload}
        testId="today"
      />
      {isAdding && (
        <ProgramRecordDialog
          record="vehicle"
          fields={FORM_FIELDS.vehicleFirst}
          title={`Yeni ${term("vehicle").toLocaleLowerCase("tr-TR")}`}
          onClose={() => setAdding(false)}
          onSaved={(row) => {
            setAdding(false);
            navigation.navigate({ view: "vehicle", id: String(row.id) });
          }}
        />
      )}
    </>
  );
};

export { TodayPage };
