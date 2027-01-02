import { useNavigation } from "@handijitcom/app-kit/react";
import { useEngine } from "@handijitcom/app-kit/program-react";
import {
  BAR_FILTERS,
  CONTRACT_STATE_TONES,
  CONTRACT_STATES,
  RESERVATION_STATUS_TONES,
  RESERVATION_STATUSES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { StatusBadge } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { useLanding, labelIn, phoneText, wallText } from "../kit";
import { discountColumn, leftColumn, moneyColumn } from "../parts/columns";
import { listTab, TabbedList } from "../parts/list";
import type { ListTab } from "../parts/list";
import { Rules } from "../parts/panel";
import { useRentalSettings } from "../pages/settings-sections";
import type { RentalsTab, Route } from "../routes";
import { AskDialog, ReservationDialog } from "./ask";

type ContractRow = {
  readonly id: string;
  readonly code: string;
  readonly party_name: string;
  readonly phone: string | null;
  readonly plate: string | null;
  readonly vehicle_name: string | null;
  readonly starts_at: string;
  readonly ends_at: string;
  readonly state: string;
  readonly discount_amount: number;
  readonly billed: number;
  readonly paid: number;
  readonly left: number;
};
type ReservationRow = {
  readonly id: string;
  readonly code: string;
  readonly contact_name: string;
  readonly phone: string | null;
  readonly vehicle_name: string | null;
  readonly vehicle_title: string | null;
  readonly pickup_place: string | null;
  readonly pickup_at: string;
  readonly return_at: string;
  readonly status: string;
  readonly discount_amount: number;
  readonly quoted_total: number | null;
  readonly paid: number;
  readonly left: number | null;
};

const stateBadge = (state: string): ReactElement => (
  <StatusBadge tone={CONTRACT_STATE_TONES[state] ?? "neutral"}>
    {labelIn(CONTRACT_STATES, state)}
  </StatusBadge>
);
/** The rentals' columns; on a vehicle's or a customer's own page what is known is left out. */
const contractColumns = (
  known: "customer" | "vehicle" | null = null
): readonly DataTableColumn<ContractRow>[] => [
  ...(known === "vehicle"
    ? []
    : [
        {
          key: "plate",
          label: "Plaka",
          isAlwaysVisible: true,
          render: (row: ContractRow) => row.plate ?? "–",
        },
        {
          key: "vehicle_name",
          isWrapped: true,
          label: "Marka ve model",
          isAlwaysVisible: true,
          render: (row: ContractRow) => row.vehicle_name || "–",
        },
      ]),
  ...(known === "customer"
    ? []
    : [
        {
          key: "party_name",
          isWrapped: true,
          label: "Kiracı",
          isAlwaysVisible: true,
          render: (row: ContractRow) => row.party_name,
        },
      ]),
  discountColumn((row) => row.discount_amount),
  moneyColumn("billed", "Tutar", (row) => row.billed),
  moneyColumn("paid", "Ödenen", (row) => row.paid),
  leftColumn((row) => row.left),
  {
    key: "state",
    label: "Durum",
    isAlwaysVisible: true,
    render: (row) => stateBadge(row.state),
  },
  { key: "starts_at", label: "Alış", render: (row) => wallText(row.starts_at) },
  { key: "ends_at", label: "Dönüş", render: (row) => wallText(row.ends_at) },
  ...(known === "customer"
    ? []
    : [
        {
          key: "phone",
          label: "Telefon",
          render: (row: ContractRow) => phoneText(row.phone) ?? "–",
        },
      ]),
  { key: "code", label: "Sözleşme no", render: (row) => row.code },
];
const RESERVATION_COLUMNS: readonly DataTableColumn<ReservationRow>[] = [
  {
    key: "contact_name",
    isWrapped: true,
    label: "Ad soyad",
    readOnly: "page",
    isAlwaysVisible: true,
    render: (row) => row.contact_name,
  },
  {
    key: "vehicle",
    isWrapped: true,
    label: "Araç",
    isAlwaysVisible: true,
    render: (row) => row.vehicle_name ?? "–",
  },
  {
    key: "vehicle_title",
    isWrapped: true,
    label: "Marka ve model",
    render: (row) => row.vehicle_title ?? "–",
  },
  discountColumn((row) => row.discount_amount),
  moneyColumn("quoted_total", "Tutar", (row) => row.quoted_total),
  moneyColumn("paid", "Ödenen", (row) => row.paid),
  leftColumn((row) => row.left),
  {
    key: "status",
    label: "Durum",
    isAlwaysVisible: true,
    render: (row) => (
      <StatusBadge tone={RESERVATION_STATUS_TONES[row.status] ?? "neutral"}>
        {labelIn(RESERVATION_STATUSES, row.status)}
      </StatusBadge>
    ),
  },
  { key: "pickup_at", label: "Alış", render: (row) => wallText(row.pickup_at) },
  {
    key: "return_at",
    label: "Dönüş",
    render: (row) => wallText(row.return_at),
  },
  {
    key: "phone",
    label: "Telefon",
    render: (row) => phoneText(row.phone) ?? "–",
  },
  {
    key: "pickup_place",
    label: "Teslim yeri",
    render: (row) => row.pickup_place ?? "–",
  },
  { key: "code", label: "No", render: (row) => row.code },
];

/** Each tab of rentals: what it lists and what an empty one says. */
const RENTALS: readonly {
  readonly id: RentalsTab;
  readonly label: string;
  readonly filters?: Readonly<Record<string, unknown>>;
  readonly empty: string;
  readonly text: string;
}[] = [
  {
    id: "draft",
    label: "Teslim bekleyen",
    filters: { state: ["draft"] },
    empty: "Teslim bekleyen kiralama yok.",
    text: "Sözleşmesi yapılıp aracı verilmeyen kiralamalar burada bekler.",
  },
  {
    id: "open",
    label: "Kirada",
    filters: { state: ["open", "overdue"] },
    empty: "Kirada araç yok.",
    text: "Araç teslim edilince kiralama buraya geçer.",
  },
  {
    id: "overdue",
    label: "Dönüşü geçen",
    filters: { state: ["overdue"] },
    empty: "Dönüşü geçen kiralama yok.",
    text: "Dönüş saati geçip aracı gelmeyen kiralamalar burada görünür.",
  },
  {
    id: "closing",
    label: "Kapanacak",
    filters: { state: ["returned", "settled"] },
    empty: "Kapanacak kiralama yok.",
    text: "İadesi alınıp farkları, borcu ya da teminatı bekleyenler burada görünür.",
  },
  {
    id: "returning",
    label: "Bugün dönecek",
    filters: BAR_FILTERS.returning,
    empty: "Bugün dönecek araç yok.",
    text: "Bugün dönecek olup saati geçmemiş kiralamalar burada görünür.",
  },
  {
    id: "papers",
    label: "Belgesi verilmeyen",
    filters: { "copy-missing": true },
    empty: "Belgesi verilmeyen kiralama yok.",
    text: "Teslim ya da iade belgesi kiracıya verilmeyen, kapanmamış kiralamalar burada görünür.",
  },
  {
    id: "all",
    label: "Tümü",
    empty: "Henüz kiralama yok.",
    text: "Yeni kiralama ile başlayın.",
  },
];

/** The tabs that are opened from elsewhere only. */
const ASKED_FOR: readonly RentalsTab[] = ["papers", "returning"];

const RentalRules = (): ReactElement => (
  <Rules title="Kiralama kuralları" settings={useRentalSettings()} />
);

/** Kiralamalar: reservations and rentals, by where each stands. */
const RentalsPage = ({ tab }: { readonly tab?: RentalsTab }): ReactElement => {
  const { term } = useEngine();
  const navigation = useNavigation<Route>();
  const land = useLanding();
  const [dialog, setDialog] = useState<"ask" | "reserve" | null>(null);
  const openReservation = (id: string): void =>
    land({ view: "reservation", id });
  // The page is kept as it is left: the window would stand there, filled in, on the way back.
  const openReserved = (id: string): void => {
    setDialog(null);
    openReservation(id);
  };
  const reserve = {
    label: "Rezervasyon yap",
    onClick: () => setDialog("reserve"),
  };
  const tabs: readonly ListTab[] = [
    listTab<ReservationRow>({
      id: "reservations",
      label: term("reservation"),
      channel: "rental.reservation",
      filters: { open: true },
      noun: "rezervasyon",
      placeholder: "Ad, telefon ya da numara",
      columns: RESERVATION_COLUMNS,
      onOpen: ({ id }) => openReservation(id),
      empty: {
        title: "Bekleyen rezervasyon yok.",
        description: "Sözleşmesi yapılmamış rezervasyonlar burada görünür.",
        action: reserve,
      },
    }),
    // What Bugün and the bottom bar open beside the usual tabs: such a tab stands while it is open.
    ...RENTALS.filter(({ id }) => !ASKED_FOR.includes(id) || tab === id).map(
      ({ id, label, filters, empty, text }) =>
        listTab<ContractRow>({
          id,
          label,
          channel: "rental.contract",
          ...(filters === undefined ? {} : { filters }),
          ...(id === "all"
            ? {}
            : { sort: { field: "ends_at", direction: "asc" } as const }),
          noun: "kiralama",
          placeholder: "Sözleşme no, kiracı ya da plaka",
          columns: contractColumns(),
          onOpen: (row) => navigation.navigate({ view: "rental", id: row.id }),
          empty: { title: empty, description: text },
        })
    ),
  ];
  return (
    <>
      <TabbedList
        title={term("contract.plural")}
        tabs={tabs}
        tab={tab}
        onTab={(id) =>
          navigation.replace({ view: "rentals", tab: id as RentalsTab })
        }
        primaryAction={{
          label: "Yeni kiralama",
          onClick: () => navigation.navigate({ view: "rental-new" }),
        }}
        moreActions={[
          {
            id: "reserve",
            label: reserve.label,
            isWrite: true,
            onSelect: reserve.onClick,
          },
          {
            id: "ask",
            label: "Müsaitlik sor",
            onSelect: () => setDialog("ask"),
          },
        ]}
        panels={[{ id: "rules", label: "Kurallar", content: <RentalRules /> }]}
        testId="rentals"
      />
      {dialog === "reserve" && (
        <ReservationDialog
          onClose={() => setDialog(null)}
          onSaved={openReserved}
        />
      )}
      {dialog === "ask" && (
        <AskDialog
          onClose={() => setDialog(null)}
          onReserved={openReserved}
          onRent={(start) => {
            setDialog(null);
            navigation.navigate({ view: "rental-new", start });
          }}
        />
      )}
    </>
  );
};

export type { ContractRow };
export { contractColumns, RentalsPage };
