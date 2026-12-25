import { formatDay } from "@handijitcom/app-kit";
import { Reference, useNavigation } from "@handijitcom/app-kit/react";
import { useEngine } from "@handijitcom/app-kit/program-react";
import { invoiceColumns } from "@handijitcom/domain-commercial-document/react";
import type { SalesInvoiceRow } from "@handijitcom/domain-commercial-document/react";
import {
  DEPOSIT_KIND_OPTIONS,
  DEPOSIT_STATE_TONES,
  DEPOSIT_STATES,
  MOVEMENT_KINDS,
  PAYMENT_WAYS,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { formatMoney, StatusBadge } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { CollectAny, PayDialog } from "../dialogs/collect";
import { PaymentDialog } from "../dialogs/payment";
import { dayText, labelIn, useOpen } from "../kit";
import { listTab, TabbedList } from "../parts/list";
import type { ListTab } from "../parts/list";
import type { Route, TillTab } from "../routes";

type PaymentRow = {
  readonly id: string;
  readonly number: string | null;
  readonly date: string;
  readonly customer: string | null;
  readonly party_name: string | null;
  readonly movement_kind: string;
  readonly method: string | null;
  readonly description: string | null;
  readonly amount: number;
  readonly is_taken_back: boolean;
};
type DepositRow = {
  readonly id: string;
  readonly customer: string;
  readonly party_name: string;
  readonly reference: string;
  readonly source_type: string;
  readonly source_id: string;
  readonly taken_on: string;
  readonly deposit_kind: string;
  readonly hold_expires_on: string | null;
  readonly amount: number;
  readonly left: number;
  readonly state: string;
};
type InvoiceRow = SalesInvoiceRow & {
  readonly customer: string | null;
  readonly reference: string | null;
};

/** The columns of money that moved; a customer's own list leaves the name out. */
const usePaymentColumns = (
  isOfCustomer = false
): DataTableColumn<PaymentRow>[] => {
  const open = useOpen();
  return [
    {
      key: "date",
      label: "Tarih",
      isAlwaysVisible: true,
      render: (row) => formatDay(row.date),
    },
    { key: "number", label: "Makbuz no", render: (row) => row.number ?? "–" },
    ...(isOfCustomer
      ? []
      : [
          {
            key: "party",
            label: "Kim",
            isAlwaysVisible: true,
            render: (row: PaymentRow) =>
              row.party_name === null ? (
                "–"
              ) : (
                <Reference
                  text={row.party_name}
                  onOpen={open("customer", row.customer)}
                />
              ),
          },
        ]),
    {
      key: "movement_kind",
      label: "Tür",
      render: (row) =>
        row.is_taken_back ? (
          <StatusBadge tone="neutral">Geri alındı</StatusBadge>
        ) : (
          (labelIn(MOVEMENT_KINDS, row.movement_kind) ?? "–")
        ),
    },
    {
      key: "method",
      label: "Ödeme türü",
      render: (row) => labelIn(PAYMENT_WAYS, row.method) ?? "–",
    },
    {
      key: "description",
      label: "Açıklama",
      render: (row) => row.description || "–",
    },
    {
      key: "amount",
      label: "Tutar",
      isMoney: true,
      render: (row) => formatMoney(row.amount),
    },
  ];
};

/** The invoices' columns: the package's, the name opening the customer's page. */
const useInvoiceColumns = (): DataTableColumn<InvoiceRow>[] => {
  const open = useOpen();
  return invoiceColumns<InvoiceRow>().map((column) => ({
    ...column,
    // The list comes in its own order; no heading sorts it.
    isSortable: false,
    ...(column.key === "party_name"
      ? {
          render: (row: InvoiceRow) => (
            <Reference
              text={row.party_name}
              onOpen={open("customer", row.customer)}
            />
          ),
        }
      : {}),
  }));
};

/** The record a deposit is held for. */
const depositRoute = (row: DepositRow): Route =>
  row.source_type === TRIP_RECORD_TYPES.contract
    ? { view: "rental", id: row.source_id, tab: "account" }
    : { view: "customer", id: row.customer, tab: "account" };

/** Kasa ve faturalar: the money that came and went, what is held, the invoices, the day end. */
const TillPage = ({
  tab,
  isAdding = false,
}: {
  readonly tab?: TillTab;
  readonly isAdding?: boolean;
}): ReactElement => {
  const { has } = useEngine();
  const navigation = useNavigation<Route>();
  const open = useOpen();
  const payments = usePaymentColumns();
  const invoices = useInvoiceColumns();
  const [round, setRound] = useState(0);
  const [dialog, setDialog] = useState<"collect" | "pay" | null>(
    isAdding ? "collect" : null
  );
  const [movement, setMovement] = useState<string | null>(null);
  const isGallery = has("deals");
  const collect = {
    label: "Tahsil et",
    isNew: true,
    onClick: () => setDialog("collect"),
  };
  const changed = (): void => {
    setDialog(null);
    setMovement(null);
    setRound(round + 1);
  };
  const money = (
    id: TillTab,
    label: string,
    kinds: readonly string[] | null,
    empty: ListTab["empty"]
  ): ListTab =>
    listTab<PaymentRow>({
      id,
      label,
      channel: "billing.payment",
      ...(kinds === null ? {} : { filters: { kind: kinds } }),
      noun: "hareket",
      placeholder: "Makbuz no ya da ad",
      columns: payments,
      onOpen: (row) => setMovement(row.id),
      hint: "Satıra tıklayınca makbuzu açılır",
      empty,
    });
  const tabs: readonly ListTab[] = [
    money(
      "collections",
      "Tahsilatlar",
      isGallery
        ? ["collection", "refund"]
        : ["collection", "down_payment", "refund"],
      {
        title: "Henüz tahsilat yok.",
        description: "Müşteriden aldığınız parayı buradan yazın.",
        action: collect,
      }
    ),
    ...(isGallery
      ? [
          money("payments", "Ödemeler", ["payment"], {
            title: "Henüz ödeme yok.",
            description:
              "Araç satana, ortağa ya da tedarikçiye olan borcunuzu buradan ödersiniz.",
            action: { label: "Ödeme yap", onClick: () => setDialog("pay") },
          }),
          money("advances", "Kaporalar", ["down_payment"], {
            title: "Henüz kapora yok.",
            description: "Kapora satışın sayfasından alınır.",
          }),
        ]
      : []),
    ...(has("rental")
      ? [
          listTab<DepositRow>({
            id: "deposits",
            label: "Teminatlar",
            channel: "billing.deposit",
            noun: "teminat",
            placeholder: "Müşteri adı",
            onOpen: (row) => navigation.navigate(depositRoute(row)),
            hint: "Satıra tıklayınca kiralama açılır",
            empty: {
              title: "Henüz teminat yok.",
              description: "Teminat kiralamanın sayfasından alınır.",
            },
            columns: [
              {
                key: "taken_on",
                label: "Alındı",
                isAlwaysVisible: true,
                render: (row) => formatDay(row.taken_on),
              },
              {
                key: "party",
                label: "Kim",
                isAlwaysVisible: true,
                render: (row) => (
                  <Reference
                    text={row.party_name}
                    onOpen={open("customer", row.customer)}
                  />
                ),
              },
              {
                key: "reference",
                label: "Ne için",
                render: (row) => row.reference,
              },
              {
                key: "kind",
                label: "Nasıl",
                render: (row) =>
                  labelIn(DEPOSIT_KIND_OPTIONS, row.deposit_kind),
              },
              {
                key: "hold_expires_on",
                label: "Provizyon bitişi",
                render: (row) => dayText(row.hold_expires_on) ?? "–",
              },
              {
                key: "state",
                label: "Durum",
                render: (row) => (
                  <StatusBadge
                    tone={DEPOSIT_STATE_TONES[row.state] ?? "neutral"}
                  >
                    {labelIn(DEPOSIT_STATES, row.state)}
                  </StatusBadge>
                ),
              },
              {
                key: "amount",
                label: "Tutar",
                isMoney: true,
                render: (row) => formatMoney(row.amount),
              },
              {
                key: "left",
                label: "Tutulan",
                isMoney: true,
                render: (row) => formatMoney(row.left),
              },
            ],
          }),
        ]
      : []),
    listTab<InvoiceRow>({
      id: "invoices",
      label: "Faturalar",
      channel: "billing.invoice",
      noun: "fatura",
      placeholder: "Fatura no ya da ad",
      columns: invoices,
      onOpen: (row) => navigation.navigate({ view: "invoice", id: row.id }),
      empty: {
        title: "Henüz fatura yok.",
        description: isGallery
          ? "Araç teslim edilince faturasının taslağı hazırlanır."
          : "Hesabı kapatılan kiralamanın fatura taslağı hazırlanır.",
      },
    }),
    money("till", "Kasa", null, {
      title: "Kasada henüz hareket yok.",
      description: "Tahsilat, ödeme ve giderlerin hepsi burada durur.",
      action: collect,
    }),
  ];
  return (
    <>
      <TabbedList
        title="Kasa ve faturalar"
        tabs={tabs}
        tab={tab}
        onTab={(id) => navigation.replace({ view: "till", tab: id as TillTab })}
        round={round}
        primaryAction={
          tab === "till"
            ? {
                label: "Gün sonu",
                onClick: () => navigation.navigate({ view: "day-end" }),
              }
            : collect
        }
        moreActions={[
          {
            id: "pay",
            label: "Ödeme yap",
            isWrite: true,
            onSelect: () => setDialog("pay"),
          },
          {
            id: "day-end",
            label: "Gün sonu",
            onSelect: () => navigation.navigate({ view: "day-end" }),
          },
          {
            id: "day-ends",
            label: "Geçmiş gün sonları",
            onSelect: () => navigation.navigate({ view: "day-ends" }),
          },
        ]}
        testId="till"
      />
      {dialog === "collect" && (
        <CollectAny onClose={() => setDialog(null)} onCollected={changed} />
      )}
      {dialog === "pay" && (
        <PayDialog onClose={() => setDialog(null)} onPaid={changed} />
      )}
      {movement !== null && (
        <PaymentDialog
          movement={movement}
          onClose={() => setMovement(null)}
          onChanged={changed}
        />
      )}
    </>
  );
};

export type { PaymentRow };
export { TillPage, usePaymentColumns };
