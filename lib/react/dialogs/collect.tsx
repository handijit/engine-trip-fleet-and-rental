import { CollectDialog, WriteFormDialog } from "@handijitcom/app-kit/react";
import type { PaymentMethod } from "@handijitcom/app-kit/react";
import {
  useEngine,
  useFormSave,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import type { SourceRef } from "@handijitcom/engine-trip-fleet-and-rental";
import {
  ChipGroup,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  Input,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { CustomerField, METHOD_OF, MoneyField, NO_CASH } from "../kit";
import type { Named } from "../kit";

const METHODS: readonly { value: PaymentMethod; label: string }[] = [
  { value: "cash", label: "Nakit" },
  { value: "card", label: "Kart" },
  { value: "transfer", label: "Havale" },
];

/** The paper of money taken or given, as an operation answers it. */
type Paper = {
  readonly id: string;
  readonly number: string | null;
  readonly output: string;
};
/** What a message offers after money moved: its paper to print. */
const usePaper = (): ((text: string, paper: Paper | null) => void) => {
  const { print } = useEngine();
  return (text, paper) =>
    void toast.success(
      text,
      paper === null
        ? {}
        : {
            action: {
              label: "Makbuzu yazdır",
              onClick: () =>
                void print({ output: paper.output, record: paper.id }),
            },
          }
    );
};

/** How it is paid, as chips: one press. */
const MethodField = ({
  value,
  onChange,
  methods = ["cash", "card", "transfer"],
  label = "Ödeme türü",
  error,
}: {
  readonly value: PaymentMethod;
  readonly onChange: (method: PaymentMethod) => void;
  readonly methods?: readonly PaymentMethod[];
  readonly label?: string;
  readonly error?: string | undefined;
}): ReactElement => (
  <Field label={label} error={error}>
    {({ id }) => (
      <ChipGroup<PaymentMethod>
        id={id}
        label={label}
        options={METHODS.filter(({ value: way }) => methods.includes(way))}
        value={value}
        onChange={(method) => {
          if (method !== null) onChange(method);
        }}
      />
    )}
  </Field>
);

/** What an account says before money is taken from it (`party.account.state`). */
type Owing = { readonly balance: number; readonly isCashTaken: boolean };

/** Tahsil et: for a record its own debt closes first, for a customer the oldest. */
const CollectFor = ({
  customer = null,
  source = null,
  name,
  suggested,
  methods,
  verb = "Tahsil et",
  onClose,
  onCollected,
}: {
  readonly customer?: string | null;
  /** The rental, the sale or the charge it is taken for. */
  readonly source?: SourceRef | null;
  readonly name: string;
  /** What is owed. */
  readonly suggested: number;
  readonly methods?: readonly PaymentMethod[];
  readonly verb?: "Kapora al" | "Tahsil et";
  readonly onClose: () => void;
  readonly onCollected: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const say = usePaper();
  // Cash is not offered where it would be refused; the dialog waits for the answer.
  const account = useLoad(
    async () =>
      customer === null || methods !== undefined
        ? null
        : await call<Owing>("party.account.state", { customer }),
    [customer]
  );
  if (account.isLoading) return <></>;
  const ways =
    methods ?? (account.data?.isCashTaken === false ? NO_CASH : null);
  return (
    <CollectDialog
      isOpen
      onClose={onClose}
      suggested={suggested}
      title={`${verb} · ${name}`}
      {...(ways === null ? {} : { methods: ways })}
      onCollect={async ({ amount, method }) => {
        const paper = await call<Paper>("billing.collect", {
          customer,
          source,
          amount,
          method: METHOD_OF[method],
        });
        say(
          `${formatMoney(amount)} ${verb === "Kapora al" ? "kapora alındı" : "tahsil edildi"}.`,
          paper
        );
        onCollected();
      }}
      testId="collect-dialog"
    />
  );
};

/** "Tahsil et" with no record open: whose debt is asked for first. */
const CollectAny = ({
  onClose,
  onCollected,
}: {
  readonly onClose: () => void;
  readonly onCollected: () => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const say = usePaper();
  const [customer, setCustomer] = useState<Named | null>(null);
  const [amount, setAmount] = useState<number | null>(null);
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [isCashTaken, setCashTaken] = useState(true);
  const save = useFormSave(["customer", "amount", "method"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Tahsil et"
      submitLabel="Tahsil et"
      isSubmitting={save.isSaving}
      isDirty={customer !== null || amount !== null}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(async () => {
          const paper = await call<Paper>("billing.collect", {
            customer: customer?.id ?? null,
            amount: amount ?? 0,
            method: METHOD_OF[method],
          });
          say(`${formatMoney(amount ?? 0)} tahsil edildi.`, paper);
        });
        if (isDone) onCollected();
      }}
      size="compact"
      testId="collect-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <CustomerField
            label={term("customer")}
            isRequired
            value={customer}
            error={save.fieldError("customer")}
            onChange={(chosen) => {
              setCustomer(chosen);
              if (chosen !== null)
                void call<Owing>("party.account.state", {
                  customer: chosen.id,
                }).then(
                  ({ balance, isCashTaken: isTaken }) => {
                    setAmount(balance > 0 ? balance : null);
                    setCashTaken(isTaken);
                    if (!isTaken)
                      setMethod((way) => (way === "cash" ? "card" : way));
                  },
                  () => undefined
                );
            }}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <MoneyField
            label="Tutar"
            isRequired
            value={amount}
            onChange={setAmount}
            error={save.fieldError("amount")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <MethodField
            {...(isCashTaken ? {} : { methods: NO_CASH })}
            value={method}
            onChange={setMethod}
            error={save.fieldError("method")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Ödeme yap: what we owe, to a supplier, a seller, a partner, or a customer's money back. */
const PayDialog = ({
  customer: given = null,
  suggested = null,
  onClose,
  onPaid,
}: {
  readonly customer?: Named | null;
  readonly suggested?: number | null;
  readonly onClose: () => void;
  readonly onPaid: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const say = usePaper();
  const [customer, setCustomer] = useState<Named | null>(given);
  const [amount, setAmount] = useState<number | null>(suggested);
  const [method, setMethod] = useState<PaymentMethod>("transfer");
  const [note, setNote] = useState("");
  const save = useFormSave(["customer", "amount", "method", "note"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={given === null ? "Ödeme yap" : `Ödeme yap · ${given.name}`}
      submitLabel="Ödemeyi yaz"
      isSubmitting={save.isSaving}
      isDirty={customer !== given || amount !== suggested || note !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(async () => {
          const paper = await call<Paper>("billing.pay", {
            customer: customer?.id ?? "",
            amount: amount ?? 0,
            method: METHOD_OF[method],
            note,
          });
          say(`${formatMoney(amount ?? 0)} ödeme yazıldı.`, paper);
        });
        if (isDone) onPaid();
      }}
      size="compact"
      testId="pay-dialog"
    >
      <FormGrid>
        {given === null && (
          <FormGridItem span={12}>
            <CustomerField
              label="Kime"
              isRequired
              hint="Yalnız borcunuz olan kişiye ödeme yazılır."
              value={customer}
              error={save.fieldError("customer")}
              onChange={(chosen) => {
                setCustomer(chosen);
                if (chosen !== null)
                  void call<{ balance: number }>("party.account.state", {
                    customer: chosen.id,
                  }).then(
                    ({ balance }) => setAmount(balance < 0 ? -balance : null),
                    () => undefined
                  );
              }}
            />
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <MoneyField
            label="Tutar"
            isRequired
            value={amount}
            onChange={setAmount}
            error={save.fieldError("amount")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <MethodField
            value={method}
            methods={["cash", "transfer"]}
            onChange={setMethod}
            error={save.fieldError("method")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Açıklama" error={save.fieldError("note")}>
            {(props) => (
              <Input
                {...props}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export type { Paper };
export { CollectAny, CollectFor, MethodField, PayDialog, usePaper };
