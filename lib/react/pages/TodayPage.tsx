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

import { moneyText } from "../kit";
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
    /** Kuruş. */
    readonly amount?: number;
    readonly state: keyof typeof BADGES;
  }[];
  /** More than the lines answered with when very many wait. */
  readonly total: number;
};

const BADGES = {
  late: { label: "Gecikti", tone: "danger" },
  missing: { label: "Eksik", tone: "danger" },
  near: { label: "Yaklaşıyor", tone: "warning" },
  waiting: { label: "Bekliyor", tone: "info" },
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
    case "installments":
      return { view: "deal", id, tab: "account" };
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
  const load = useLoad(async () => {
    // Without its own answer the page cannot say that nothing waits.
    const [today, start] = await Promise.all([
      call<Today>("dashboard.today"),
      loadTiles({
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
    ]);
    return { today, start };
  }, []);
  const today = load.data?.today;
  const data = load.data?.start ?? null;
  const figures = today?.figures ?? {};
  const items = today?.items ?? [];
  const total = today?.total ?? 0;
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
    // What could not be read is not said to be missing.
    Object.values(data).every((read) => read !== null) &&
    checklistSeen.isSeen === false &&
    checklist.some((item) => !item.isDone);
  return (
    <>
      <HomePage
        {...(today === undefined ? {} : { subtitle: formatDay(today.day) })}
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
                  tab: "returning",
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
                tile("inStock", "Stoktaki araç", "info", {
                  view: "stock",
                  tab: "standing",
                }),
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
        nextUp={items.map((item) => ({
          id: item.id,
          title: item.title,
          meta: item.text,
          status: BADGES[item.state],
          ...(item.amount === undefined
            ? {}
            : { amount: moneyText(item.amount) as string }),
          onOpen: () => navigation.navigate(routeOf(item.group, item.record)),
        }))}
        nextUpTitle={
          total > items.length
            ? `Bekleyenler (toplam ${total.toLocaleString("tr")}, en acil ${String(items.length)})`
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
