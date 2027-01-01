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
import {
  Button,
  ChipGroup,
  formatMoney,
  StatusBadge,
  UIVariant,
} from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { CollectAny, PayDialog } from "../dialogs/collect";
import { PaymentDialog } from "../dialogs/payment";
import { dayText, labelIn, phoneText, useAskedWindow, useOpen } from "../kit";
import { moneyColumn } from "../parts/columns";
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
  readonly account_name: string | null;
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
  readonly captured: number;
  readonly left: number;
  readonly phone: string | null;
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
    ...(isOfCustomer
      ? []
      : [
          {
            // A long text takes a second line: the amounts after it stay in sight at 1280 pixels.
            key: "party",
            isWrapped: true,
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
      key: "description",
      isWrapped: true,
      label: "Açıklama",
      render: (row) => row.description || "–",
    },
    {
      key: "amount",
      label: "Tutar",
      isMoney: true,
      render: (row) => formatMoney(row.amount),
    },
    {
      key: "method",
      label: "Ödeme türü",
      render: (row) => labelIn(PAYMENT_WAYS, row.method) ?? "–",
    },
    {
      key: "account_name",
      label: "Hesap",
      render: (row) => row.account_name ?? "–",
    },
    {
      key: "date",
      label: "Tarih",
      isAlwaysVisible: true,
      render: (row) => formatDay(row.date),
    },
    { key: "number", label: "Makbuz no", render: (row) => row.number ?? "–" },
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

/** The till's money by where it went; each is reached by the name its own list had. */
const FLOWS = [
  {
    id: "collections",
    label: "Giren",
    kinds: ["collection", "down_payment", "income", "deposit"],
  },
  {
    id: "payments",
    label: "Çıkan",
    kinds: ["payment", "expense", "refund", "deposit_refund"],
  },
] as const satisfies readonly {
  id: TillTab;
  label: string;
  kinds: readonly string[];
}[];

/** Kasa ve faturalar: the money that came and went, what is held, the invoices, the day end. */
const TillPage = ({
  tab = "till",
}: {
  readonly tab?: TillTab;
}): ReactElement => {
  const { has } = useEngine();
  const navigation = useNavigation<Route>();
  const open = useOpen();
  const payments = usePaymentColumns();
  const invoices = useInvoiceColumns();
  const [round, setRound] = useState(0);
  const [isCollecting, setCollecting] = useAskedWindow("isAdding");
  const [isPaying, setPaying] = useState(false);
  const [movement, setMovement] = useState<string | null>(null);
  const isGallery = has("deals");
  const isTill = tab === "till" || FLOWS.some(({ id }) => id === tab);
  const toDayEnd = (): void => navigation.navigate({ view: "day-end" });
  const collect = {
    label: "Tahsil et",
    isNew: true,
    onClick: () => setCollecting(true),
  };
  const changed = (): void => {
    setCollecting(false);
    setPaying(false);
    setMovement(null);
    setRound(round + 1);
  };
  const flow = FLOWS.find(({ id }) => id === tab);
  const showFlow = (next: TillTab): void =>
    navigation.replace({ view: "till", tab: next });
  const money = (
    id: TillTab,
    label: string,
    empty: ListTab["empty"],
    more: Pick<ListTab, "filters" | "narrowed"> = {}
  ): ListTab =>
    listTab<PaymentRow>({
      id,
      label,
      channel: "billing.payment",
      ...more,
      noun: "hareket",
      placeholder: "Makbuz no ya da ad",
      columns: payments,
      onOpen: (row) => setMovement(row.id),
      hint: "Satıra tıklayınca makbuzu açılır",
      empty,
    });
  const tabs: readonly ListTab[] = [
    money(
      "till",
      "Kasa",
      {
        title: "Kasada henüz hareket yok.",
        description: "Tahsilat, ödeme ve giderlerin hepsi burada durur.",
        action: collect,
      },
      flow === undefined
        ? {}
        : {
            narrowed: {
              filters: { kind: flow.kinds },
              onClear: () => showFlow("till"),
            },
          }
    ),
    ...(isGallery
      ? [
          money(
            "advances",
            "Kaporalar",
            {
              title: "Henüz kapora yok.",
              description: "Kapora satışın sayfasından alınır.",
            },
            { filters: { kind: ["down_payment"] } }
          ),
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
                // A long text takes a second line: the amounts after it stay in sight at 1280 pixels.
                key: "party",
                isWrapped: true,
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
                isWrapped: true,
                label: "Ne için",
                render: (row) => row.reference,
              },
              {
                key: "amount",
                label: "Tutar",
                isMoney: true,
                render: (row) => formatMoney(row.amount),
              },
              moneyColumn("captured", "Kesilen", (row) => row.captured),
              {
                key: "left",
                label: "Tutulan",
                isMoney: true,
                render: (row) => formatMoney(row.left),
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
                key: "kind",
                label: "Nasıl",
                render: (row) =>
                  labelIn(DEPOSIT_KIND_OPTIONS, row.deposit_kind),
              },
              {
                key: "taken_on",
                label: "Alındı",
                isAlwaysVisible: true,
                render: (row) => formatDay(row.taken_on),
              },
              {
                key: "hold_expires_on",
                label: "Provizyon bitişi",
                render: (row) => dayText(row.hold_expires_on) ?? "–",
              },
              {
                key: "phone",
                label: "Telefon",
                render: (row) => phoneText(row.phone) ?? "–",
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
  ];
  return (
    <>
      <TabbedList
        title="Kasa ve faturalar"
        tabs={tabs}
        tab={isTill ? "till" : tab}
        onTab={(id) => navigation.replace({ view: "till", tab: id as TillTab })}
        round={round}
        primaryAction={collect}
        {...(isTill
          ? {
              actions: (
                <>
                  <ChipGroup<TillTab>
                    label="Kasa hareketleri"
                    options={[
                      { value: "till", label: "Hepsi" },
                      ...FLOWS.map(({ id, label }) => ({ value: id, label })),
                    ]}
                    value={flow?.id ?? "till"}
                    onChange={(next) => showFlow(next ?? "till")}
                  />
                  <Button
                    type="button"
                    variant={UIVariant.SECONDARY}
                    onClick={toDayEnd}
                  >
                    Gün sonu
                  </Button>
                </>
              ),
            }
          : {})}
        moreActions={[
          {
            id: "pay",
            label: "Ödeme yap",
            isWrite: true,
            onSelect: () => setPaying(true),
          },
          // On the till itself it is a button.
          ...(isTill
            ? []
            : [{ id: "day-end", label: "Gün sonu", onSelect: toDayEnd }]),
          {
            id: "day-ends",
            label: "Geçmiş gün sonları",
            onSelect: () => navigation.navigate({ view: "day-ends" }),
          },
        ]}
        testId="till"
      />
      {isCollecting && (
        <CollectAny
          onClose={() => setCollecting(false)}
          onCollected={changed}
        />
      )}
      {isPaying && (
        <PayDialog onClose={() => setPaying(false)} onPaid={changed} />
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
