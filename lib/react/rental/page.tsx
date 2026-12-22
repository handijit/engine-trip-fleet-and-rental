import { RecordPage, useNavigation } from "@handijitcom/app-kit/react";
import type { RecordAction } from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  CONTRACT_STATE_TONES,
  CONTRACT_STATES,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { Alert, FormGrid, FormGridItem, toast } from "@handijitcom/ui";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import type { ReactElement } from "react";
import { useState } from "react";

import { CollectFor } from "../dialogs/collect";
import { CutDialog, DepositDialog, GiveBackDialog } from "../dialogs/deposit";
import { Message } from "../dialogs/message";
import {
  act,
  labelIn,
  MoneyField,
  moneyText,
  NO_CASH,
  TextField,
  useSave,
  wallText,
} from "../kit";
import { FilesTab } from "../parts/files";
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
  const [reason, setReason] = useState("");
  const [cut, setCut] = useState<number | null>(null);
  const save = useSave(["reason", "cut"]);
  const paid = rental.money.advance;
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Kiralamayı iptal et · ${rental.customer.name}`}
      submitLabel="İptal et"
      isSubmitting={save.isSaving}
      isDirty={reason !== "" || cut !== null}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("rental.contract.cancel", {
            contract: rental.id,
            reason,
            cut: cut ?? 0,
          })
        );
        if (!isDone) return;
        toast.success("Kiralama iptal edildi.");
        onDone();
      }}
      size="compact"
      testId="cancel-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <TextField
            label="Neden"
            rows={2}
            isRequired
            value={reason}
            error={save.fieldError("reason")}
            onChange={setReason}
          />
        </FormGridItem>
        {paid > 0 && (
          <FormGridItem span={12}>
            <MoneyField
              label="Ödenenden kesilecek"
              value={cut}
              onChange={setCut}
              error={save.fieldError("cut")}
              hint={`Ödenen ${moneyText(paid) as string}; kalanı kiracının hesabında durur, sayfasından iade edilir.${rental.isRegulated ? " Tüketicide kesinti yönetmelikle sınırlıdır." : ""}`}
            />
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

type Dialog =
  | "cancel"
  | "collect"
  | "deposit"
  | "extend"
  | "message"
  | "swap"
  | { readonly deposit: RentalDeposit; readonly kind: "back" | "cut" };

const stateOf = ({ isLate, isSettled, status }: Rental): string =>
  isLate ? "overdue" : status === "returned" && isSettled ? "settled" : status;

/** Kiralama: one rental from its contract to its closing, with one next step at a time. */
const RentalPage = ({
  id,
  tab = "summary",
  isNew = false,
  isSettled = false,
}: {
  readonly id: string;
  readonly tab?: string;
  readonly isNew?: boolean;
  readonly isSettled?: boolean;
}): ReactElement => {
  const { call, has, print } = useEngine();
  const navigation = useNavigation<Route>();
  const [asked, setDialog] = useState<Dialog | null>(isNew ? "deposit" : null);
  const [round, setRound] = useState(0);
  const load = useLoad(
    () => call<Rental>("rental.contract.detail", { contract: id }),
    [id, round]
  );
  const rental = load.data;
  const held = rental?.money.deposits.find(({ left }) => left > 0);
  const dialog: Dialog | null =
    asked ??
    (isSettled && held !== undefined && (rental as Rental).money.open > 0
      ? { deposit: held, kind: "cut" }
      : null);
  const close = (): void => {
    setDialog(null);
    // Coming back to the page does not ask again.
    if (isNew || isSettled) navigation.replace({ view: "rental", id, tab });
  };
  const changed = (): void => {
    close();
    setRound((value) => value + 1);
  };
  const go = (route: Route) => (): void => navigation.navigate(route);
  const write = (
    action: string,
    label: string,
    onSelect: () => void
  ): RecordAction => ({ id: action, label, isWrite: true, onSelect });
  const paper = (output: string, label: string, record = id): RecordAction => ({
    id: output,
    label,
    onSelect: () => void print({ output, record }),
  });

  const stepOf = ({
    isSettled,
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
    if (status !== "returned") return null;
    if (!isSettled)
      return { label: "Farkları kapat", onClick: go({ view: "return", id }) };
    const held = money.deposits.find(({ left }) => left > 0);
    if (held !== undefined && money.held > 0)
      return money.open > 0
        ? {
            label: "Teminattan kes",
            onClick: () => setDialog({ deposit: held, kind: "cut" }),
          }
        : {
            label:
              held.deposit_kind === "card_hold"
                ? "Teminatı serbest bırak"
                : "Teminatı iade et",
            onClick: () => setDialog({ deposit: held, kind: "back" }),
          };
    return money.open > 0
      ? { label: "Tahsil et", onClick: () => setDialog("collect") }
      : {
          label: "Kiralamayı kapat",
          onClick: () =>
            void act(async () => {
              await call("rental.contract.close", { contract: id });
              toast.success("Kiralama kapandı.");
              changed();
            }),
        };
  };
  const step = rental === null ? null : stepOf(rental);
  const actionsOf = ({
    customer,
    lines,
    money,
    status,
  }: Rental): RecordAction[] => {
    const isLive = status !== "cancelled";
    return [
      ...(isLive && step?.label !== "Tahsil et"
        ? [write("collect", "Tahsil et", () => setDialog("collect"))]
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
      ...(status === "draft"
        ? [write("edit", "Düzenle", go({ view: "rental-new", contract: id }))]
        : []),
      ...(["open", "returned", "closed"].includes(status)
        ? [
            write(
              "invoice",
              "Fatura hazırla",
              () =>
                void act(async () => {
                  const { id: invoice } = await call<{ id: string }>(
                    "billing.invoice.draft",
                    { source: { type: TRIP_RECORD_TYPES.contract, id } }
                  );
                  navigation.navigate({ view: "invoice", id: invoice });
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
              ...write("cancel", "Kiralamayı iptal et", () =>
                money.held > 0
                  ? toast.error("Önce tutulan teminatı geri verin.")
                  : setDialog("cancel")
              ),
              isDanger: true,
            },
          ]
        : []),
    ];
  };
  const source = { type: TRIP_RECORD_TYPES.contract, id };
  const line = rental?.lines.at(-1);
  const state = rental === null ? "" : stateOf(rental);
  const alerts =
    rental !== null &&
    rental.status === "draft" &&
    rental.companyMissing.length > 0 ? (
      <Alert tone="warning">
        {`Araç teslim edilmeden Ayarlar › Firma'da tamamlayın: ${rental.companyMissing.join(", ")}.`}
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
      {rental === null || dialog === null ? null : typeof dialog ===
        "object" ? (
        dialog.kind === "cut" ? (
          <CutDialog
            deposit={dialog.deposit}
            onClose={close}
            onDone={changed}
          />
        ) : (
          <GiveBackDialog
            deposit={dialog.deposit}
            onClose={close}
            onDone={changed}
          />
        )
      ) : dialog === "collect" ? (
        <CollectFor
          source={source}
          name={rental.customer.name}
          // Before the vehicle is given nothing is owed yet: what is taken waits for the rent.
          suggested={
            rental.status === "draft"
              ? Math.max(0, rental.total - rental.money.advance)
              : rental.money.open
          }
          {...(rental.isRegulated ? { methods: NO_CASH } : {})}
          onClose={close}
          onCollected={changed}
        />
      ) : dialog === "deposit" ? (
        <DepositDialog
          source={source}
          name={rental.customer.name}
          suggested={
            rental.money.depositAsked === 0
              ? null
              : Math.min(
                  rental.money.depositAsked,
                  rental.money.depositMost ?? Infinity
                )
          }
          most={rental.money.depositMost}
          isCardOnly={rental.isRegulated}
          onClose={close}
          onTaken={changed}
        />
      ) : dialog === "extend" ? (
        <ExtendDialog rental={rental} onClose={close} onDone={changed} />
      ) : dialog === "swap" ? (
        <SwapDialog rental={rental} onClose={close} onDone={changed} />
      ) : dialog === "message" ? (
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
      ) : (
        <CancelDialog rental={rental} onClose={close} onDone={changed} />
      )}
    </>
  );
};

export { RentalPage };
