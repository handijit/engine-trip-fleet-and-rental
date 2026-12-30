import { WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  useEngine,
  useLoad,
  useFormSave,
} from "@handijitcom/app-kit/program-react";
import { DEPOSIT_KIND_OPTIONS } from "@handijitcom/engine-trip-fleet-and-rental";
import type { SourceRef } from "@handijitcom/engine-trip-fleet-and-rental";
import {
  Checkbox,
  ChipGroup,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  Input,
  Textarea,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { AskFirst } from "./confirm";
import { MethodField, usePaper } from "./collect";
import type { Paper } from "./collect";
import { EndingDialog } from "./ending";
import { METHOD_OF, MoneyField, moneyText, useAskedSave } from "../kit";

type DepositKind = (typeof DEPOSIT_KIND_OPTIONS)[number]["value"];
/** A deposit as its list and its rental's page show it. */
type HeldDeposit = {
  readonly id: string;
  readonly deposit_kind: string;
  readonly left: number;
  readonly status: string;
  readonly party_name: string;
};

/** Teminat al: a hold on the renter's card; of a company also money. */
const DepositDialog = ({
  source,
  name,
  suggested,
  most,
  isCardOnly,
  onClose,
  onTaken,
}: {
  readonly source: SourceRef;
  readonly name: string;
  readonly suggested: number | null;
  /** The most the regulation lets be held; null: no limit. */
  readonly most: number | null;
  /** A consumer's: only a hold on a card. */
  readonly isCardOnly: boolean;
  readonly onClose: () => void;
  readonly onTaken: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const say = usePaper();
  const [kind, setKind] = useState<DepositKind>("card_hold");
  const [amount, setAmount] = useState<number | null>(suggested);
  const [holdRef, setHoldRef] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const save = useFormSave(["kind", "amount", "holdRef", "holdExpiresOn"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Teminat al · ${name}`}
      submitLabel="Teminatı yaz"
      isSubmitting={save.isSaving}
      isDirty={amount !== suggested || holdRef !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(async () => {
          const { paper } = await call<{ paper: Paper | null }>(
            "billing.deposit.take",
            {
              source,
              kind,
              amount: amount ?? 0,
              holdRef,
              holdExpiresOn: expiresOn === "" ? null : expiresOn,
            }
          );
          say(`${formatMoney(amount ?? 0)} teminat yazıldı.`, paper);
        });
        if (isDone) onTaken();
      }}
      size="compact"
      testId="deposit-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field
            label="Nasıl"
            error={save.fieldError("kind")}
            {...(isCardOnly
              ? { hint: "Tüketiciden yalnız kart provizyonu alınır." }
              : {})}
          >
            {({ id }) => (
              <ChipGroup<DepositKind>
                id={id}
                label="Nasıl"
                options={DEPOSIT_KIND_OPTIONS.filter(
                  ({ value }) => !isCardOnly || value === "card_hold"
                )}
                value={kind}
                onChange={(chosen) => {
                  if (chosen !== null) setKind(chosen);
                }}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <MoneyField
            label="Tutar"
            isRequired
            value={amount}
            onChange={setAmount}
            error={save.fieldError("amount")}
            {...(most === null
              ? {}
              : { hint: `En çok ${moneyText(most) as string}` })}
          />
        </FormGridItem>
        {kind === "card_hold" && (
          <>
            <FormGridItem span={6}>
              <Field label="Provizyon no" error={save.fieldError("holdRef")}>
                {(props) => (
                  <Input
                    {...props}
                    value={holdRef}
                    onChange={(event) => setHoldRef(event.target.value)}
                  />
                )}
              </Field>
            </FormGridItem>
            <FormGridItem span={6}>
              <Field
                label="Provizyon bitişi"
                error={save.fieldError("holdExpiresOn")}
              >
                {(props) => (
                  <DateField
                    {...props}
                    value={expiresOn}
                    onChange={(event) => setExpiresOn(event.target.value)}
                  />
                )}
              </Field>
            </FormGridItem>
          </>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Teminattan kes: what the renter owes, taken from what is held. */
const CutDialog = ({
  deposit,
  onClose,
  onDone,
}: {
  readonly deposit: HeldDeposit;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const say = usePaper();
  const detail = useLoad(
    () =>
      call<{ left: number; owed: number }>("billing.deposit.detail", {
        deposit: deposit.id,
      }),
    [deposit.id]
  );
  const [typed, setTyped] = useState<number | null | undefined>(undefined);
  const [reason, setReason] = useState("");
  const [isTold, setTold] = useState(false);
  const save = useFormSave(["amount", "reason", "isTold"]);
  const offered =
    detail.data === null
      ? null
      : Math.min(detail.data.left, detail.data.owed) || null;
  const amount = typed === undefined ? offered : typed;
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Teminattan kes · ${deposit.party_name}`}
      submitLabel="Kes"
      isSubmitting={save.isSaving}
      isDirty={typed !== undefined || reason !== ""}
      reads={[detail]}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(async () => {
          const { paper } = await call<{ paper: Paper | null }>(
            "billing.deposit.capture",
            { deposit: deposit.id, amount: amount ?? 0, reason, isTold }
          );
          say(`${formatMoney(amount ?? 0)} teminattan kesildi.`, paper);
        });
        if (isDone) onDone();
      }}
      size="compact"
      testId="cut-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <MoneyField
            label="Kesilecek tutar"
            isRequired
            value={amount}
            onChange={setTyped}
            error={save.fieldError("amount")}
            {...(detail.data === null
              ? {}
              : {
                  hint: `Tutulan ${moneyText(detail.data.left) as string}, kiracının borcu ${moneyText(detail.data.owed) as string}`,
                })}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Neden" isRequired error={save.fieldError("reason")}>
            {(props) => (
              <Textarea
                {...props}
                rows={2}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Checkbox
            label="Kesilen tutar ve nedeni kiracıya bildirildi"
            checked={isTold}
            onChange={(event) => setTold(event.target.checked)}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** What is left goes back: a card's hold is let go at the POS, money is handed over. */
const GiveBackDialog = ({
  deposit,
  onClose,
  onDone,
}: {
  readonly deposit: HeldDeposit;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const say = usePaper();
  const [method, setMethod] = useState<"cash" | "transfer">(
    deposit.deposit_kind === "cash" ? "cash" : "transfer"
  );
  const save = useAskedSave(["method"]);
  if (deposit.deposit_kind === "card_hold")
    return (
      <AskFirst
        title="Kart provizyonu serbest bırakılsın mı?"
        description={`${moneyText(deposit.left) as string}. Önce POS'tan provizyonu iptal edin; program yalnız kaydını kapatır.`}
        confirmLabel="Serbest bırak"
        isDanger={false}
        onClose={onClose}
        onConfirm={async () => {
          await call("billing.deposit.release", { deposit: deposit.id });
          toast.success("Teminat serbest bırakıldı.");
          onDone();
        }}
      />
    );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Teminatı iade et · ${deposit.party_name}`}
      description={`${moneyText(deposit.left) as string} kiracıya geri verilir.`}
      submitLabel="İade et"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(async (yes) => {
          const { paper } = await call<{ paper: Paper }>(
            "billing.deposit.refund",
            { deposit: deposit.id, method: METHOD_OF[method], ...yes }
          );
          say("Teminat iade edildi.", paper);
        });
        if (isDone) onDone();
      }}
      size="compact"
      testId="refund-dialog"
    >
      <MethodField
        value={method}
        methods={["cash", "transfer"]}
        onChange={(chosen) => {
          if (chosen !== "card") setMethod(chosen);
        }}
        error={save.fieldError("method")}
      />
    </WriteFormDialog>
  );
};

/** What "Geri al" takes back: the last thing done to the deposit. */
const LAST_ACT: Readonly<Record<string, string>> = {
  partly_captured: "Son kesinti",
  captured: "Son kesinti",
  refunded: "Teminatın iadesi",
  released: "Provizyonun serbest bırakılması",
};

/** Geri al: a deposit written wrong, or its last cut or return, with why. */
const UndoDepositDialog = ({
  deposit,
  onClose,
  onDone,
}: {
  readonly deposit: HeldDeposit;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  return (
    <EndingDialog
      title="Teminat geri alınsın mı?"
      note={`${LAST_ACT[deposit.status] ?? "Alınan teminatın kendisi"} geri alınır.${
        deposit.deposit_kind === "card_hold"
          ? ""
          : " Kasa günü kapandıysa düzeltme bugüne yazılır."
      }`}
      submitLabel="Geri al"
      onClose={onClose}
      onEnd={async ({ reason }) => {
        await call("billing.deposit.reverse", { deposit: deposit.id, reason });
        toast.success("Geri alındı.");
        onDone();
      }}
      testId="deposit-undo-dialog"
    />
  );
};

export type { HeldDeposit };
export { CutDialog, DepositDialog, GiveBackDialog, UndoDepositDialog };
