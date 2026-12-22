import {
  fieldError,
  formatDay,
  formatMoney,
  ProgramRefusalError,
} from "@handijitcom/app-kit";
import { useOpen as useOpenRoute } from "@handijitcom/app-kit/react";
import {
  sayError,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import type { AttachmentApi } from "@handijitcom/domain-attachment";
import {
  Combobox,
  Field,
  FormGridItem,
  MoneyInput,
  ReadOnlyValue,
  toast,
} from "@handijitcom/ui";
import type { FormGridSpan } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { createContext, useContext, useState } from "react";

import type { Route } from "./routes";

/** A record list's page as `<record>:list` answers it. */
type Page<Row> = { readonly rows: readonly Row[]; readonly total: number };
type Named = { readonly id: string; readonly name: string };
type Option = { readonly value: string; readonly label: string };

/** The most rows a list draws; past it the search narrows. */
const LIST_LIMIT = 200;

/** The files kept beside a record; null in a program without them. */
const AttachmentsContext = createContext<AttachmentApi | null>(null);
const useAttachments = (): AttachmentApi | null =>
  useContext(AttachmentsContext);

/** What opens a record's page, for a `Reference`; nothing without an id. */
const useOpen = (): ReturnType<typeof useOpenRoute<Route>> =>
  useOpenRoute<Route>();

/** The label of a choice's value. */
const labelIn = (
  options: readonly Option[],
  value: string | null | undefined
): string | null =>
  options.find((option) => option.value === value)?.label ?? null;

/** A wall time (`2026-12-22T14:30`) as people write it. */
const wallText = (time: string): string =>
  `${formatDay(time.slice(0, 10))} ${time.slice(11, 16)}`;
const kmText = (km: number | null | undefined): string | null =>
  km === null || km === undefined ? null : `${km.toLocaleString("tr")} km`;
const dayText = (day: string | null | undefined): string | null =>
  day === null || day === undefined ? null : formatDay(day);
const moneyText = (kurus: number | null | undefined): string | null =>
  kurus === null || kurus === undefined ? null : formatMoney(kurus as never);

/** The tabs whose own act is the view's main one: a sketch being drawn is saved there. */
const OWN_ACT_TABS: readonly string[] = ["damage"];
type Step = {
  readonly label: string;
  readonly isWrite: boolean;
  readonly onClick: () => void;
};
/** A record's next step: its main button, or first in its menu where the tab has a main act. */
const nextStepOn = (
  tab: string,
  step: Step
): {
  readonly button?: { readonly nextStep: Step };
  readonly menu: readonly (Omit<Step, "onClick"> & {
    readonly id: string;
    readonly onSelect: () => void;
  })[];
} =>
  OWN_ACT_TABS.includes(tab)
    ? {
        menu: [
          {
            id: "next-step",
            label: step.label,
            isWrite: step.isWrite,
            onSelect: step.onClick,
          },
        ],
      }
    : { button: { nextStep: step }, menu: [] };

/**
 * A form's save: busy while it runs, a refusal said on its field (`fields`, those the form
 * draws) or else over the buttons; `run` answers whether it was saved.
 */
const useSave = (
  fields: readonly string[] = []
): {
  readonly isSaving: boolean;
  readonly error: string | null;
  readonly fieldError: (field: string) => string | undefined;
  readonly run: (work: () => Promise<unknown>) => Promise<boolean>;
} => {
  const [isSaving, setSaving] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const isOnField =
    failure instanceof ProgramRefusalError &&
    failure.fields.some((issue) => fields.includes(issue.field));
  return {
    isSaving,
    error: failure === null || isOnField ? null : sayError(failure),
    fieldError: (field) =>
      failure === null ? undefined : fieldError(failure, field),
    run: async (work) => {
      setSaving(true);
      setFailure(null);
      try {
        await work();
        return true;
      } catch (cause) {
        setFailure(cause);
        return false;
      } finally {
        setSaving(false);
      }
    },
  };
};

/** An act outside a form: what it is refused for is said in a message. */
const act = async (work: () => Promise<unknown>): Promise<void> => {
  try {
    await work();
  } catch (cause) {
    toast.error(sayError(cause));
  }
};

type CustomerChoice = Named & { readonly phone: string | null };

/** A customer picked by searching name or phone. */
const CustomerField = ({
  label,
  value,
  onChange,
  error,
  hint,
  exclude,
  isRequired = false,
}: {
  readonly label: string;
  readonly value: Named | null;
  readonly onChange: (customer: Named | null) => void;
  readonly error?: string | undefined;
  readonly hint?: string;
  /** A customer that is not offered (the one already kept). */
  readonly exclude?: string;
  readonly isRequired?: boolean;
}): ReactElement => {
  const { call } = useEngine();
  const [search, setSearch] = useState("");
  const page = useLoad(
    () =>
      call<Page<CustomerChoice>>("party.account:list", {
        ...(search === "" ? {} : { search }),
        limit: 20,
      }),
    [search]
  );
  const rows = (page.data?.rows ?? []).filter((row) => row.id !== exclude);
  const options = rows.map((row) => ({
    value: row.id,
    label:
      row.phone === null ? row.name : `${row.name} · ${row.phone.slice(-4)}`,
  }));
  const chosen =
    value === null || options.some((option) => option.value === value.id)
      ? options
      : [{ value: value.id, label: value.name }, ...options];
  return (
    <Field
      label={label}
      isRequired={isRequired}
      error={error}
      {...(hint === undefined ? {} : { hint })}
    >
      {({ id, ...aria }) => (
        <Combobox<string>
          {...aria}
          id={id}
          label={label}
          options={chosen}
          value={value?.id ?? null}
          onChange={(picked) => {
            const row = rows.find((each) => each.id === picked);
            onChange(row === undefined ? null : { id: row.id, name: row.name });
          }}
          onSearch={setSearch}
          isLoading={page.isLoading}
          labels={{
            placeholder: "Seçin",
            searchPlaceholder: "Ad ya da telefon",
            emptyMessage: "Bulunamadı.",
            clearLabel: "Seçimi kaldır",
          }}
        />
      )}
    </Field>
  );
};

/** An amount in lira, kept in kuruş. */
const MoneyField = ({
  label,
  value,
  onChange,
  error,
  hint,
  isRequired = false,
}: {
  readonly label: string;
  readonly value: number | null;
  readonly onChange: (kurus: number | null) => void;
  readonly error?: string | undefined;
  readonly hint?: string;
  readonly isRequired?: boolean;
}): ReactElement => (
  <Field
    label={label}
    error={error}
    isRequired={isRequired}
    {...(hint === undefined ? {} : { hint })}
  >
    {(props) => (
      <MoneyInput
        {...props}
        minorDigits={2}
        currency="TL"
        value={value}
        onChange={onChange}
      />
    )}
  </Field>
);

/** A fact of a card: its name over its value, "–" when there is none. */
const Fact = ({
  label,
  children,
  span = 4,
}: {
  readonly label: string;
  readonly children: ReactNode;
  readonly span?: FormGridSpan;
}): ReactElement => (
  <FormGridItem span={span}>
    <ReadOnlyValue label={label} value={children} />
  </FormGridItem>
);

/** "12 araç", or how many of them are drawn when the list is longer. */
const countText = (page: Page<unknown> | null, noun: string): string =>
  page === null
    ? ""
    : page.total > page.rows.length
      ? `${String(page.total)} ${noun}; ilk ${String(page.rows.length)} gösteriliyor, aramayla daraltın`
      : `${String(page.total)} ${noun}`;

export type { Named, Option, Page };
export {
  nextStepOn,
  act,
  AttachmentsContext,
  countText,
  CustomerField,
  dayText,
  Fact,
  kmText,
  labelIn,
  LIST_LIMIT,
  MoneyField,
  moneyText,
  useAttachments,
  useOpen,
  useSave,
  wallText,
};
