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
  useEngine,
  useLoad,
  useSeen,
} from "@handijitcom/app-kit/program-react";
import type { ReactElement } from "react";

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
const WAITING = 10;

const BADGES = {
  danger: { label: "Gecikti", tone: "danger" },
  warning: { label: "Yaklaşıyor", tone: "warning" },
  info: { label: "Bekliyor", tone: "info" },
} as const;

/** Where a waiting line opens. */
const routeOf = (group: string, id: string): Route => {
  switch (group) {
    case "overdue":
    case "returning":
    case "leaving":
      return { view: "rental", id };
    case "papers":
      return id === "all"
        ? { view: "rentals", tab: "papers" }
        : { view: "rental", id, tab: "handover" };
    case "notices":
      return { view: "rental", id, tab: "notice" };
    case "deposits":
      return { view: "rental", id, tab: "account" };
    case "reservations":
    case "plates":
      return { view: "reservation", id };
    case "refunds":
      return { view: "customer", id, tab: "account" };
    case "charges":
      return id === "matched" || id === "unmatched"
        ? { view: "charges", tab: id }
        : { view: "charges", tab: "all", charge: id };
    case "stock-file":
      return { view: "stock-vehicle", id, tab: "files" };
    case "appraisals":
      return { view: "appraisal", id };
    case "wanted":
      return { view: "wanted", tab: "matched" };
    case "deals":
      return { view: "deal", id };
    default:
      return {
        view: "vehicle",
        id,
        tab: group === "upkeep" ? "upkeep" : "summary",
      };
  }
};

/** Bugün: what is done today and what waits, the most pressing first. */
const TodayPage = (): ReactElement => {
  const { call, has } = useEngine();
  const navigation = useNavigation<Route>();
  const checklistSeen = useSeen("checklist");
  const hasStock = has("stock");
  const hasRental = has("rental");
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
            hint: "Araçlar › Araç sınıfları'nda hazır listeyi ekleyebilirsiniz.",
            isDone: data?.prices?.current != null,
            onSelect: () =>
              navigation.navigate({ view: "vehicles", tab: "classes" }),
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
          hasRental
            ? {
                label: "Yeni kiralama",
                onClick: () => navigation.navigate({ view: "rental-new" }),
              }
            : { label: "Araç al", isNew: true, onClick: buy }
        }
        tiles={[
          ...(hasRental
            ? [
                tile("leavingToday", "Bugün teslim edilecek", "warning", {
                  view: "rentals",
                  tab: "draft",
                }),
                tile("returningToday", "Bugün dönecek", "info", {
                  view: "rentals",
                  tab: "open",
                }),
                tile("overdue", "Geciken", "danger", {
                  view: "rentals",
                  tab: "overdue",
                }),
                tile("pendingNotices", "Bekleyen bildirim", "warning", {
                  view: "rentals",
                  tab: "open",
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
          ...(has("deals")
            ? [
                tile("openDeals", "Açık satış", "warning", {
                  view: "deals",
                }),
              ]
            : []),
          ...(has("wanted")
            ? [
                tile("wantedToTell", "Haber verilecek arayış", "success", {
                  view: "wanted",
                  tab: "matched",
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
          tip: hasRental
            ? "Geciken kiralama, evrakı ya da bakımı yaklaşan araç ve eşleşmeyen ceza burada görünür."
            : "Noter günü yaklaşan satış, belgesi eksik araç ve haber verilecek müşteri burada görünür.",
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
    </>
  );
};

export { TodayPage };
