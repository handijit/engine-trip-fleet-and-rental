import { formatMoney } from "@handijitcom/app-kit";
import { KanbanBoard, useNavigation } from "@handijitcom/app-kit/react";
import { useEngine } from "@handijitcom/app-kit/program-react";
import {
  DEAL_STAGE_TONES,
  DEAL_STAGES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { StatusBadge, toast } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { useLanding, act, dayText, labelIn, moneyText } from "../kit";
import { listTab, TabbedList } from "../parts/list";
import type { DealsTab, Route } from "../routes";
import type { Deal } from "./deal";
import {
  CreditDialog,
  DeliverDialog,
  NewDealDialog,
  NotaryDialog,
  stepTo,
} from "./deal-dialogs";

/** The delivered ones the board keeps in sight; the rest are in the list. */
const LAST_DELIVERED = 20;

/** A sale's columns; its buyer's or its vehicle's page leaves its own out. */
const dealColumns = (
  known: "buyer" | null = null
): readonly DataTableColumn<Deal>[] => [
  { key: "code", label: "No", render: (row) => row.code },
  {
    key: "vehicle",
    label: "Araç",
    isAlwaysVisible: true,
    readOnly: "page",
    render: (row) => `${row.plate} · ${row.title}`,
  },
  ...(known === "buyer"
    ? []
    : [
        {
          key: "buyer_name",
          label: "Alıcı",
          isAlwaysVisible: true,
          render: (row: Deal) => row.buyer_name,
        },
      ]),
  {
    key: "notary_on",
    label: "Noter günü",
    render: (row) => dayText(row.notary_on) ?? "–",
  },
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
    key: "price",
    label: "Fiyat",
    isMoney: true,
    isAlwaysVisible: true,
    render: (row) => moneyText(row.price),
  },
  {
    key: "left",
    label: "Kalan",
    isMoney: true,
    render: (row) => moneyText(row.left),
  },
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
  isAdding: isAsked = false,
}: {
  readonly tab?: DealsTab;
  readonly isAdding?: boolean;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const land = useLanding();
  const [isAdding, setAdding] = useState(isAsked);
  const [asked, setAsked] = useState<{
    readonly deal: Deal;
    readonly step: "credit" | "deliver" | "notary";
  } | null>(null);
  const [round, setRound] = useState(0);
  const close = (): void => setAsked(null);
  const changed = (): void => {
    close();
    setRound(round + 1);
  };
  const open = (id: string): void => navigation.navigate({ view: "deal", id });
  const add = { label: "Satış aç", onClick: () => setAdding(true) };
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
          meta: [formatMoney(row.price as never), waits(row)]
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
          onSaved={(id) => land({ view: "deal", id, isNew: true })}
        />
      )}
      {asked === null ? null : asked.step === "credit" ? (
        <CreditDialog deal={asked.deal} onClose={close} onDone={changed} />
      ) : asked.step === "notary" ? (
        <NotaryDialog deal={asked.deal} onClose={close} onDone={changed} />
      ) : (
        <DeliverDialog
          deal={asked.deal}
          km={null}
          onClose={close}
          onDone={changed}
        />
      )}
    </>
  );
};

export { dealColumns, isClosed as isDealClosed, DealsPage };
