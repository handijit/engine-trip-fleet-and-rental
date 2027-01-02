import { formatMoney } from "@handijitcom/app-kit";
import { KanbanBoard, useNavigation } from "@handijitcom/app-kit/react";
import { useEngine } from "@handijitcom/app-kit/program-react";
import {
  DEAL_PAYMENT_WAYS,
  DEAL_STAGE_TONES,
  DEAL_STAGES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { StatusBadge, toast } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  useAskedWindow,
  useLanding,
  act,
  dayText,
  labelIn,
  phoneText,
} from "../kit";
import { discountColumn, leftColumn, moneyColumn } from "../parts/columns";
import { listTab, TabbedList } from "../parts/list";
import type { DealsTab, Route } from "../routes";
import type { Deal } from "./deal";
import {
  CreditDialog,
  DeliverDialog,
  NewDealDialog,
  stepTo,
} from "./deal-dialogs";

/** The delivered ones the board keeps in sight; the rest are in the list. */
const LAST_DELIVERED = 20;

const VEHICLE: DataTableColumn<Deal> = {
  key: "title",
  isWrapped: true,
  label: "Araç",
  isAlwaysVisible: true,
  render: (row) => row.title,
};
/** A sale's columns; its buyer's or its vehicle's page leaves its own out. */
const dealColumns = (
  known: "buyer" | null = null
): readonly DataTableColumn<Deal>[] => [
  {
    key: "plate",
    label: "Plaka",
    isAlwaysVisible: true,
    render: (row) => row.plate,
  },
  ...(known === "buyer"
    ? [VEHICLE]
    : [
        {
          key: "buyer_name",
          isWrapped: true,
          label: "Alıcı",
          isAlwaysVisible: true,
          render: (row: Deal) => row.buyer_name,
        },
      ]),
  moneyColumn("price", "Satış fiyatı", (row) => row.price),
  discountColumn((row) => row.discount_amount),
  moneyColumn("net", "Tutar", (row) => row.net),
  moneyColumn("tradein_value", "Takas değeri", (row) => row.tradein_value),
  moneyColumn("paid", "Ödenen", (row) => row.paid),
  leftColumn((row) => row.left),
  // After the money: beside the buyer it pushed what is left out of a small window.
  ...(known === "buyer" ? [] : [VEHICLE]),
  {
    key: "stage",
    label: "Aşama",
    render: (row) => (
      <StatusBadge tone={DEAL_STAGE_TONES[row.stage] ?? "neutral"}>
        {labelIn(DEAL_STAGES, row.stage)}
      </StatusBadge>
    ),
  },
  {
    key: "opened_on",
    label: "Açıldığı gün",
    render: (row) => dayText(row.opened_on) ?? "–",
  },
  {
    key: "notary_on",
    label: "Noter günü",
    render: (row) => dayText(row.notary_on) ?? "–",
  },
  {
    key: "delivered_on",
    label: "Teslim günü",
    render: (row) => dayText(row.delivered_on) ?? "–",
  },
  ...(known === "buyer"
    ? []
    : [
        {
          key: "buyer_phone",
          label: "Telefon",
          render: (row: Deal) => phoneText(row.buyer_phone) ?? "–",
        },
      ]),
  {
    key: "payment_way",
    label: "Ödeme yolu",
    render: (row) => labelIn(DEAL_PAYMENT_WAYS, row.payment_way) ?? "–",
  },
  { key: "code", label: "No", render: (row) => row.code },
];

/** A sale given at the notary or called off no longer changes. */
const isClosed = ({ stage }: Deal): boolean =>
  stage === "delivered" || stage === "cancelled";

const COLUMNS = DEAL_STAGES.filter(({ value }) => value !== "cancelled").map(
  ({ value, label }) => ({
    id: value,
    title: label,
    emptyText: "Bu aşamada satış yok",
  })
);

const waits = ({ credit_status, notary_on, stage }: Deal): string | null =>
  credit_status === "rejected" && stage !== "delivered"
    ? "Kredi reddedildi"
    : stage === "delivered" || notary_on === null
      ? null
      : `Noter ${dayText(notary_on) as string}`;

/** Satışlar: the open sales by their stage, moved by hand, and every sale in a list. */
const DealsPage = ({
  tab = "board",
}: {
  readonly tab?: DealsTab;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const land = useLanding();
  const [isAdding, setAdding] = useAskedWindow("isAdding");
  const [asked, setAsked] = useState<{
    readonly deal: Deal;
    readonly step: "credit" | "deliver";
  } | null>(null);
  const [round, setRound] = useState(0);
  const close = (): void => setAsked(null);
  const changed = (): void => {
    close();
    setRound(round + 1);
  };
  const open = (id: string): void => navigation.navigate({ view: "deal", id });
  const add = {
    label: "Satış aç",
    isNew: true,
    onClick: () => setAdding(true),
  };
  const board = (rows: readonly Deal[]): ReactElement => {
    const shown = [
      ...rows.filter(({ stage }) => stage !== "delivered"),
      ...rows
        .filter(({ stage }) => stage === "delivered")
        .slice(0, LAST_DELIVERED),
    ];
    const byId = new Map(shown.map((row) => [row.id, row]));
    return (
      <KanbanBoard
        label="Satış panosu"
        columns={COLUMNS}
        cards={shown.map((row) => ({
          id: row.id,
          columnId: row.stage,
          title: `${row.plate} · ${row.buyer_name}`,
          subtitle: row.title,
          meta: [formatMoney(row.net as never), waits(row)]
            .filter(Boolean)
            .join(" · "),
          ...(row.credit_status === "rejected" && row.stage !== "delivered"
            ? { tone: "danger" as const }
            : {}),
          isLocked: row.stage === "delivered",
        }))}
        canMove={({ id }, stage) => {
          const step = stepTo(byId.get(id) as Deal, stage);
          return typeof step === "object" ? step.why : null;
        }}
        onMove={(id, stage) => {
          const deal = byId.get(id) as Deal;
          if (deal.stage === stage) return;
          const step = stepTo(deal, stage);
          if (typeof step === "object") toast.error(step.why);
          else if (step !== "stage") setAsked({ deal, step });
          else
            void act(async () => {
              await call("deals.stage", { deal: id, stage });
              changed();
            });
        }}
        onOpen={open}
        testId="deals-board"
      />
    );
  };
  return (
    <>
      <TabbedList
        title="Satışlar"
        tab={tab}
        round={round}
        onTab={(id) =>
          navigation.replace({ view: "deals", tab: id as DealsTab })
        }
        primaryAction={add}
        tabs={[
          listTab<Deal>({
            id: "board",
            label: "Pano",
            channel: "deals.deal",
            filters: { stage: COLUMNS.map(({ id }) => id) },
            noun: "satış",
            hint: `Teslim edilenlerin son ${String(LAST_DELIVERED)} tanesi panodadır; hepsi Liste sekmesinde.`,
            placeholder: "Satış no, plaka ya da alıcı",
            columns: [],
            body: board,
            empty: {
              title: "Açık satış yok.",
              description:
                "Stoktaki bir araç için satış açın; kaporadan teslime kadar burada izlenir.",
              action: add,
            },
          }),
          listTab<Deal>({
            id: "all",
            label: "Liste",
            channel: "deals.deal",
            noun: "satış",
            placeholder: "Satış no, plaka ya da alıcı",
            columns: dealColumns(),
            isClosed,
            onOpen: ({ id }) => open(id),
            empty: {
              title: "Henüz satış yok.",
              description: "Açtığınız her satış burada durur.",
              action: add,
            },
          }),
        ]}
        testId="deals"
      />
      {isAdding && (
        <NewDealDialog
          onClose={() => setAdding(false)}
          onSaved={(id) => {
            setAdding(false);
            land({ view: "deal", id, isNew: true });
          }}
        />
      )}
      {asked === null ? null : asked.step === "credit" ? (
        <CreditDialog deal={asked.deal} onClose={close} onDone={changed} />
      ) : (
        <DeliverDialog deal={asked.deal} onClose={close} onDone={changed} />
      )}
    </>
  );
};

export { dealColumns, isClosed as isDealClosed, DealsPage };
