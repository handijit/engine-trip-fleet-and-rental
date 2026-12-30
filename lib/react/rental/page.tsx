import {
  RecordPage,
  useNavigation,
  useTabTitle,
} from "@handijitcom/app-kit/react";
import type { RecordAction } from "@handijitcom/app-kit/react";
import {
  useEngine,
  useKeptPrintouts,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  CONTRACT_STATE_TONES,
  CONTRACT_STATES,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { Alert, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { CollectFor } from "../dialogs/collect";
import { AskFirst } from "../dialogs/confirm";
import {
  CutDialog,
  DepositDialog,
  GiveBackDialog,
  UndoDepositDialog,
} from "../dialogs/deposit";
import { DiscountDialog } from "../dialogs/discount";
import { EndingDialog } from "../dialogs/ending";
import { Message } from "../dialogs/message";
import {
  amountMeta,
  useLanding,
  act,
  labelIn,
  NO_CASH,
  wallText,
} from "../kit";
import { FilesTab } from "../parts/files";
import { useAsked } from "../parts/reads";
import type { Route } from "../routes";
import { ExtendDialog, SwapDialog } from "./change";
import {
  AccountTab,
  DriversTab,
  HandoverTab,
  HistoryTab,
  NoticeTab,
  SummaryTab,
} from "./tabs";
import type { Line, Rental, RentalDeposit } from "./types";

/** İptal et: a rental whose vehicle was never given, with what may be kept of what was paid. */
const CancelDialog = ({
  rental,
  onClose,
  onDone,
}: {
  readonly rental: Rental;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  return (
    <EndingDialog
      title={`Kiralamayı iptal et · ${rental.customer.name}`}
      submitLabel="İptal et"
      paid={rental.money.advance}
      cut={{
        field: "cut",
        label: "Ödenenden kesilecek",
        hint: rental.isRegulated
          ? "Tüketicide kesinti yönetmelikle sınırlıdır."
          : undefined,
      }}
      onClose={onClose}
      onEnd={async (ended) => {
        await call("rental.contract.cancel", { contract: rental.id, ...ended });
        toast.success("Kiralama iptal edildi.");
        onDone();
      }}
      testId="cancel-dialog"
    />
  );
};

type Dialog =
  | "cancel"
  | "collect"
  | "deposit"
  | "discount"
  | "extend"
  | "message"
  | "reopen"
  | "swap"
  | "undoIn"
  | "undoOut"
  | { readonly deposit: RentalDeposit; readonly kind: "back" | "cut" | "undo" };

const stateOf = ({ isLate, isSettled, status }: Rental): string =>
  isLate ? "overdue" : status === "returned" && isSettled ? "settled" : status;

/** Kiralama: one rental from its contract to its closing, with one next step at a time. */
const RentalPage = ({
  id,
  tab = "summary",
  isNew = false,
}: {
  readonly id: string;
  readonly tab?: string;
  readonly isNew?: boolean;
}): ReactElement => {
  const { call, has, print } = useEngine();
  const navigation = useNavigation<Route>();
  const land = useLanding();
  const [dialog, setDialog] = useState<Dialog | null>(isNew ? "deposit" : null);
  const [round, setRound] = useState(0);
  // A slip printed here is given to the renter: the page says so at once.
  const kept = useKeptPrintouts();
  const load = useLoad(
    () => call<Rental>("rental.contract.detail", { contract: id }),
    [id, round, kept]
  );
  const rental = load.data;
  useTabTitle(
    rental === null
      ? null
      : [rental.lines[0]?.plate, rental.customer.name]
          .filter(Boolean)
          .join(" · ")
  );
  const shown = useAsked(dialog, load.isLoading);
  const close = (): void => {
    setDialog(null);
    // Coming back to the page does not ask again.
    if (isNew) navigation.replace({ view: "rental", id, tab });
  };
  const changed = (): void => {
    close();
    setRound((value) => value + 1);
  };
  const go = (route: Route) => (): void => navigation.navigate(route);
  const write = (
    action: string,
    label: string,
    onSelect: () => void | Promise<void>
  ): RecordAction => ({ id: action, label, isWrite: true, onSelect });
  const paper = (output: string, label: string, record = id): RecordAction => ({
    id: output,
    label,
    onSelect: () => print({ output, record }),
  });

  const stepOf = ({
    money,
    status,
  }: Rental): { label: string; onClick: () => void } | null => {
    if (status === "draft")
      return money.depositAsked > 0 && money.held === 0
        ? { label: "Teminat al", onClick: () => setDialog("deposit") }
        : {
            label: "Teslim et",
            onClick: go({ view: "handover", id, kind: "out" }),
          };
    if (status === "open")
      return {
        label: "İade al",
        onClick: go({ view: "handover", id, kind: "in" }),
      };
    return status === "returned"
      ? { label: "Hesabı kapat", onClick: go({ view: "return", id }) }
      : null;
  };
  const step = rental === null ? null : stepOf(rental);
  const actionsOf = ({
    customer,
    discountStays,
    lines,
    money,
    status,
  }: Rental): RecordAction[] => {
    const isLive = status !== "cancelled";
    return [
      ...(isLive
        ? [write("collect", "Tahsil et", () => setDialog("collect"))]
        : []),
      ...(discountStays === null
        ? [write("discount", "İskonto uygula", () => setDialog("discount"))]
        : []),
      ...(status === "open"
        ? [
            write("extend", "Uzat", () => setDialog("extend")),
            write("swap", "Araç değiştir", () => setDialog("swap")),
          ]
        : []),
      ...(["draft", "open"].includes(status) && step?.label !== "Teminat al"
        ? [write("deposit", "Teminat al", () => setDialog("deposit"))]
        : []),
      ...(step?.label === "Teminat al"
        ? [
            write(
              "give",
              "Teslim et",
              go({ view: "handover", id, kind: "out" })
            ),
          ]
        : []),
      ...(status === "draft"
        ? [write("edit", "Düzenle", go({ view: "rental-new", contract: id }))]
        : []),
      ...(["open", "returned", "closed"].includes(status)
        ? [
            write("invoice", "Fatura hazırla", () =>
              act(async () => {
                const { id: invoice } = await call<{ id: string }>(
                  "billing.invoice.draft",
                  { source: { type: TRIP_RECORD_TYPES.contract, id } }
                );
                land({ view: "invoice", id: invoice });
              })
            ),
          ]
        : []),
      ...(isLive
        ? [
            paper("rental-contract", "Sözleşmeyi yazdır"),
            paper("pre-information", "Ön bilgilendirme formunu yazdır"),
            paper("privacy-notice", "Aydınlatma metnini yazdır", customer.id),
          ]
        : []),
      ...lines.flatMap((line) => {
        const slip = line.in ?? line.out;
        return slip === null || line !== (lines.at(-1) as Line)
          ? []
          : [
              {
                ...paper(
                  "handover-slip",
                  line.in === null
                    ? "Teslim belgesini yazdır"
                    : "İade belgesini yazdır",
                  slip.id
                ),
              },
            ];
      }),
      ...(status === "draft"
        ? [
            {
              ...write("cancel", "Kiralamayı iptal et", () => {
                if (money.held > 0)
                  toast.error("Önce tutulan teminatı geri verin.");
                else setDialog("cancel");
              }),
              isDanger: true,
            },
          ]
        : []),
      // Written by mistake: the last step goes back, one at a time.
      ...(status === "open"
        ? [
            {
              ...write("undoOut", "Teslimi geri al", () =>
                setDialog("undoOut")
              ),
              isDanger: true,
            },
          ]
        : []),
      ...(["returned", "closed"].includes(status)
        ? [
            {
              ...write("undoIn", "İadeyi geri al", () => setDialog("undoIn")),
              isDanger: true,
            },
          ]
        : []),
      ...(isLive
        ? []
        : [write("reopen", "İptali geri al", () => setDialog("reopen"))]),
    ];
  };
  const takeBack = async (kind: "in" | "out"): Promise<void> => {
    await call("rental.handover.reverse", { contract: id, kind });
    toast.success(kind === "out" ? "Teslim geri alındı." : "İade geri alındı.");
    changed();
  };
  const source = { type: TRIP_RECORD_TYPES.contract, id };
  const line = rental?.lines.at(-1);
  const state = rental === null ? "" : stateOf(rental);
  const alerts =
    rental !== null &&
    rental.status === "draft" &&
    rental.companyMissing.length > 0 ? (
      <Alert tone="warning">
        {`Sözleşme için firma bilgisi eksik: ${rental.companyMissing.join(", ")}. Teslim ederken de yazabilirsiniz.`}
      </Alert>
    ) : null;
  return (
    <>
      <RecordPage
        title={rental?.customer.name ?? "Kiralama"}
        {...(rental === null
          ? {}
          : {
              reference: rental.code,
              status: {
                label: labelIn(CONTRACT_STATES, state) ?? "",
                tone: CONTRACT_STATE_TONES[state] ?? "neutral",
              },
              // Its number is in the path above, the hours and the model in Özet.
              meta: [
                line === undefined ? null : line.plate,
                `${wallText(rental.startsAt).slice(0, 10)} – ${wallText(rental.endsAt).slice(0, 10)}`,
                rental.status === "cancelled"
                  ? null
                  : amountMeta(rental.money.own.total, rental.money.own.left),
              ]
                .filter(Boolean)
                .join(" · "),
              actions: actionsOf(rental),
            })}
        {...(step === null ? {} : { nextStep: { ...step, isWrite: true } })}
        back={{ label: "Kiralamalar", onClick: go({ view: "rentals" }) }}
        isLoading={load.isLoading && rental === null}
        error={load.error}
        onRetry={load.reload}
        activeTabId={tab}
        onTabChange={(next) =>
          navigation.replace({ view: "rental", id, tab: next })
        }
        testId="rental"
        tabs={
          rental === null
            ? []
            : [
                {
                  id: "summary",
                  label: "Özet",
                  frame: "cards",
                  content: (
                    <>
                      {alerts}
                      <SummaryTab
                        rental={rental}
                        onWrite={() => setDialog("message")}
                        onExtend={() => setDialog("extend")}
                      />
                    </>
                  ),
                },
                {
                  id: "drivers",
                  label: "Sürücüler",
                  count: rental.drivers.length,
                  frame: "cards",
                  content: <DriversTab rental={rental} />,
                },
                {
                  id: "handover",
                  label: "Teslim ve iade",
                  frame: "cards",
                  content: <HandoverTab rental={rental} onChanged={changed} />,
                },
                {
                  id: "account",
                  label: "Hesap",
                  frame: "cards",
                  content: (
                    <AccountTab
                      rental={rental}
                      onCut={(deposit) => setDialog({ deposit, kind: "cut" })}
                      onGiveBack={(deposit) =>
                        setDialog({ deposit, kind: "back" })
                      }
                      onUndo={(deposit) => setDialog({ deposit, kind: "undo" })}
                    />
                  ),
                },
                {
                  id: "notice",
                  label: "Bildirim",
                  frame: "cards",
                  content: <NoticeTab rental={rental} onChanged={changed} />,
                },
                ...(has("attachments")
                  ? [
                      {
                        id: "files",
                        label: "Belgeler",
                        content: <FilesTab type={source.type} id={id} />,
                      },
                    ]
                  : []),
                {
                  id: "history",
                  label: "Geçmiş",
                  content: <HistoryTab rental={rental} />,
                },
              ]
        }
      />
      {rental === null || shown === null ? null : typeof shown === "object" ? (
        shown.kind === "cut" ? (
          <CutDialog deposit={shown.deposit} onClose={close} onDone={changed} />
        ) : shown.kind === "undo" ? (
          <UndoDepositDialog
            deposit={shown.deposit}
            onClose={close}
            onDone={changed}
          />
        ) : (
          <GiveBackDialog
            deposit={shown.deposit}
            onClose={close}
            onDone={changed}
          />
        )
      ) : shown === "collect" ? (
        <CollectFor
          source={source}
          name={rental.customer.name}
          // Before the vehicle is given nothing is owed yet: what is taken waits for the rent.
          suggested={rental.money.own.left}
          {...(rental.isRegulated ? { methods: NO_CASH } : {})}
          onClose={close}
          onCollected={changed}
        />
      ) : shown === "deposit" ? (
        <DepositDialog
          source={source}
          name={rental.customer.name}
          suggested={
            rental.money.depositAsked === 0 ? null : rental.money.depositAsked
          }
          most={rental.money.depositMost}
          isCardOnly={rental.isRegulated}
          onClose={close}
          onTaken={changed}
        />
      ) : shown === "discount" ? (
        <DiscountDialog
          record="rental.contract"
          id={id}
          name={rental.customer.name}
          total={rental.gross}
          value={rental.discount}
          onClose={close}
          onDone={changed}
        />
      ) : shown === "extend" ? (
        <ExtendDialog rental={rental} onClose={close} onDone={changed} />
      ) : shown === "swap" ? (
        <SwapDialog rental={rental} onClose={close} onDone={changed} />
      ) : shown === "message" ? (
        <Message
          to={{
            name: rental.customer.name,
            phone: rental.customer.phone,
            asks: [
              {
                kind: "returnReminder",
                values: {
                  plaka: line?.plate ?? "",
                  dönüş: wallText(rental.endsAt),
                  yer: rental.returnPlace,
                },
              },
            ],
          }}
          onClose={close}
        />
      ) : shown === "undoOut" ? (
        <AskFirst
          title="Teslim geri alınsın mı?"
          description="Araç yeniden teslim bekler; kira borcu, yazılan km ve hasar kalkar. Alınan para bu kiralamada kalır."
          confirmLabel="Teslimi geri al"
          onClose={close}
          onConfirm={() => takeBack("out")}
        />
      ) : shown === "undoIn" ? (
        <AskFirst
          title="İade geri alınsın mı?"
          description="Araç yeniden kirada sayılır; iadede yazılan km, hasar ve farklar kalkar. Alınan para bu kiralamada kalır."
          confirmLabel="İadeyi geri al"
          onClose={close}
          onConfirm={() => takeBack("in")}
        />
      ) : shown === "reopen" ? (
        <AskFirst
          title="İptal geri alınsın mı?"
          description="Kiralama yeniden teslim bekler. Geri verdiğiniz para varsa verilmiş sayılır."
          confirmLabel="İptali geri al"
          isDanger={false}
          onClose={close}
          onConfirm={async () => {
            await call("rental.contract.reopen", { contract: id });
            toast.success("İptal geri alındı.");
            changed();
          }}
        />
      ) : (
        <CancelDialog rental={rental} onClose={close} onDone={changed} />
      )}
    </>
  );
};

export { RentalPage };
