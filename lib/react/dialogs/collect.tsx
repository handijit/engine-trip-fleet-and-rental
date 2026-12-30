import {
  CollectDialog,
  WriteFormDialog,
  useAcceptQuestion,
} from "@handijitcom/app-kit/react";
import type { FormRead, PaymentMethod } from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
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

import {
  CustomerField,
  METHOD_OF,
  MoneyField,
  NO_CASH,
  useAskedSave,
} from "../kit";
import type { Named } from "../kit";
import { Unread } from "../parts/reads";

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
  <Field
    label={label}
    error={error}
    hint={
      methods === NO_CASH
        ? "Kiracı tüketici: kira nakit alınmaz, kredi kartı ya da havale olur."
        : undefined
    }
  >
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
type Owing = {
  readonly balance: number;
  readonly isCashTaken: boolean;
  /** How their last payment came; null when they made none. */
  readonly lastMethod: string | null;
};

/** What the customer just chosen owes or is owed; nothing while it is read. */
const useAccount = (
  customer: Named | null
): { readonly read: FormRead; readonly said: Owing | null } => {
  const { call } = useEngine();
  const read = useLoad(
    () =>
      customer === null
        ? Promise.resolve(null)
        : call<Owing>("party.account.state", { customer: customer.id }),
    [customer?.id]
  );
  return { read, said: read.isLoading ? null : read.data };
};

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
  const ask = useAcceptQuestion();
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
  if (account.error !== null)
    return (
      <Unread title={`${verb} · ${name}`} read={account} onClose={onClose} />
    );
  const ways =
    methods ?? (account.data?.isCashTaken === false ? NO_CASH : null);
  return (
    <CollectDialog
      isOpen
      onClose={onClose}
      suggested={suggested}
      title={`${verb} · ${name}`}
      {...(ways === null ? {} : { methods: ways })}
      onCollect={async ({ amount, method, accept = [] }) => {
        const paper = await ask((yes) =>
          call<Paper>("billing.collect", {
            customer,
            source,
            amount,
            method: METHOD_OF[method],
            // The excess was asked about in the dialog itself.
            accept: [...accept, ...(yes.accept ?? [])],
          })
        );
        // Gone back to correct it: nothing was written, the dialog stays.
        if (paper === null) return;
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
  // Undefined until it is typed: what the chosen customer owes.
  const [typed, setTyped] = useState<number | null | undefined>();
  const [way, setMethod] = useState<PaymentMethod>("cash");
  const account = useAccount(customer);
  const { balance = 0, isCashTaken = true } = account.said ?? {};
  const amount = typed === undefined ? (balance > 0 ? balance : null) : typed;
  const method = way === "cash" && !isCashTaken ? "card" : way;
  const save = useAskedSave(["customer", "amount", "method"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Tahsil et"
      submitLabel="Tahsil et"
      isSubmitting={save.isSaving}
      isDirty={customer !== null || typed !== undefined}
      reads={[account.read]}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(async (yes) => {
          const paper = await call<Paper>("billing.collect", {
            customer: customer?.id ?? null,
            amount: amount ?? 0,
            method: METHOD_OF[method],
            ...yes,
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
            onChange={setCustomer}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <MoneyField
            label="Tutar"
            isRequired
            value={amount}
            onChange={setTyped}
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
  // Undefined until it is typed: what the chosen one is owed.
  const [typed, setTyped] = useState<number | null | undefined>();
  const account = useAccount(customer);
  const owed = -(account.said?.balance ?? 0);
  const proposed = given === null ? (owed > 0 ? owed : null) : suggested;
  const amount = typed === undefined ? proposed : typed;
  const [way, setMethod] = useState<PaymentMethod | null>(null);
  // Money goes back as it came, until the user says otherwise.
  const method =
    way ?? (account.said?.lastMethod === "cash" ? "cash" : "transfer");
  const [note, setNote] = useState("");
  const save = useAskedSave(["customer", "amount", "method", "note"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={given === null ? "Ödeme yap" : `Ödeme yap · ${given.name}`}
      submitLabel="Ödemeyi yaz"
      isSubmitting={save.isSaving}
      isDirty={customer !== given || typed !== undefined || note !== ""}
      reads={[account.read]}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(async (yes) => {
          const paper = await call<Paper>("billing.pay", {
            customer: customer?.id ?? "",
            amount: amount ?? 0,
            method: METHOD_OF[method],
            note,
            ...yes,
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
              onChange={setCustomer}
            />
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <MoneyField
            label="Tutar"
            isRequired
            value={amount}
            onChange={setTyped}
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
