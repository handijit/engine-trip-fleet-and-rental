import {
  formatDay,
  formatMoney,
  ProgramRefusalError,
  todayIso,
  totalText,
} from "@handijitcom/app-kit";
import {
  useOpen as useOpenRoute,
  useLanding as useLandingRoute,
  useAcceptQuestion,
  useNavigation,
} from "@handijitcom/app-kit/react";
import type {
  AcceptedAnswers,
  PaymentMethod,
  PhotoItem,
} from "@handijitcom/app-kit/react";
import {
  sayError,
  useEngine,
  useLoad,
  useFormSave,
} from "@handijitcom/app-kit/program-react";
import type {
  FieldProblem,
  FormSave,
} from "@handijitcom/app-kit/program-react";
import type { AttachmentApi } from "@handijitcom/domain-attachment";
import { omit } from "@handijitcom/engine-trip-fleet-and-rental";
import {
  DateField,
  Combobox,
  formatPhone,
  Field,
  FormGridItem,
  Input,
  MoneyInput,
  ReadOnlyValue,
  ScaledInput,
  Select,
  StatusBadge,
  Textarea,
  toast,
} from "@handijitcom/ui";
import type { FieldChildProps, FormGridSpan } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { createContext, useContext, useState } from "react";

import type { Route } from "./routes";

/** A record list's page as `<record>:list` answers it. */
type Page<Row> = {
  readonly rows: readonly Row[];
  readonly total: number;
  /** The count of a search stopped at its limit: there are more than `total`. */
  readonly isTotalCapped?: boolean;
  /** How many of the rows only stay where a cell of theirs was written; `total` has them not. */
  readonly kept?: number;
};
type Named = { readonly id: string; readonly name: string };
type Option = { readonly value: string; readonly label: string };

/** The most rows a list draws; past it the search narrows. */
const LIST_LIMIT = 200;

/** The files kept beside a record; null in a program without them. */
const AttachmentsContext = createContext<AttachmentApi | null>(null);
const useAttachments = (): AttachmentApi | null =>
  useContext(AttachmentsContext);

/** A `data:` URL's bytes. */
const bytesOf = (dataUrl: string): Uint8Array => {
  const binary = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1)
    bytes[index] = binary.charCodeAt(index);
  return bytes;
};
/** Files the photos of a step beside its record; what is refused is said, the record stands. */
const attachPhotos = async (
  files: AttachmentApi | null,
  entity: { readonly type: string; readonly id: string },
  photos: readonly PhotoItem[]
): Promise<void> => {
  if (files === null || photos.length === 0) return;
  const outcomes = await files.attachBytes({
    entity,
    source: "file",
    files: photos.map(({ name, dataUrl }) => ({
      name,
      bytes: bytesOf(dataUrl),
    })),
  });
  for (const outcome of outcomes)
    if (outcome.status === "rejected")
      toast.error(`${outcome.fileName}: ${outcome.message}`);
};

/** Where a screen goes once a save is answered: whoever opened another page meanwhile stays there. */
const useLanding = (): ReturnType<typeof useLandingRoute<Route>> =>
  useLandingRoute<Route>();

/**
 * A window the route opens too: `isAdding` of Ctrl+N, `isAsking` of F2. Closed, the route no longer
 * asks for it, so the same key opens it again. Close it before the screen goes on to another page.
 */
const useAskedWindow = (
  name: "isAdding" | "isAsking"
): [boolean, (isOpen: boolean) => void] => {
  const { replace, route } = useNavigation<Route>();
  const [isOpened, setOpened] = useState(false);
  const isAsked = (route as { readonly [key in typeof name]?: boolean })[name];
  return [
    isOpened || isAsked === true,
    (isOpen) => {
      setOpened(isOpen);
      if (!isOpen && isAsked === true)
        replace(omit(route as Record<string, unknown>, name) as Route);
    },
  ];
};

/** What opens a record's page, for a `Reference`; nothing without an id. */
const useOpen = (): ReturnType<typeof useOpenRoute<Route>> =>
  useOpenRoute<Route>();

/** How the dialogs' ways to pay are named by the engine. */
const METHOD_OF: Readonly<
  Record<PaymentMethod, "card" | "cash" | "wire_transfer">
> = { cash: "cash", card: "card", transfer: "wire_transfer" };
/** The ways a consumer's rent is paid: never in cash (Kiralama Yön. md. 14). */
const NO_CASH: readonly PaymentMethod[] = ["card", "transfer"];

/** Days from a day: `2026-12-30` moved by 3. */
/** The days an offer stands unless the user says otherwise. */
const OFFER_DAYS = 7;
const plusDays = (day: string, count: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + count * 86_400_000)
    .toISOString()
    .slice(0, 10);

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
/** The day a vehicle's paper ends, in red once it has passed. */
const paperDay = (day: string | null): ReactElement | string | null =>
  day !== null && day < todayIso() ? (
    <StatusBadge tone="danger">{`${formatDay(day)} · geçti`}</StatusBadge>
  ) : (
    dayText(day)
  );
const phoneText = (phone: string | null | undefined): string | null =>
  phone === null || phone === undefined ? null : formatPhone(phone);
const moneyText = (kurus: number | null | undefined): string | null =>
  kurus === null || kurus === undefined ? null : formatMoney(kurus as never);

/** A record's amount in its header, with what is still to be paid of it; nothing without one. */
const amountMeta = (
  total: number | null | undefined,
  left: number | null | undefined
): string | null =>
  total === null || total === undefined || total === 0
    ? null
    : [
        moneyText(total),
        (left ?? 0) > 0 ? `kalan ${moneyText(left) as string}` : null,
      ]
        .filter(Boolean)
        .join(", ");

/**
 * Whether the damage sketch of a record's page is being drawn. The page keeps it, since its header
 * then leaves the main button to the sketch's save; another tab ends it.
 */
const useDrawing = (
  tab: string
): {
  readonly isDrawing: boolean;
  readonly onDrawing: (isDrawing: boolean) => void;
} => {
  const [isDrawing, onDrawing] = useState(false);
  const isHere = tab === "damage";
  if (isDrawing && !isHere) onDrawing(false);
  return { isDrawing: isDrawing && isHere, onDrawing };
};
type Step = {
  readonly label: string;
  readonly isWrite: boolean;
  readonly onClick: () => void | Promise<void>;
};
/**
 * A record's next step: its main button, or first in its menu while the tab's own form has the main
 * act. Looking at a tab changes no button: the header would grow or shrink over the tabs.
 */
const nextStepOn = (
  hasOwnAct: boolean,
  step: Step
): {
  readonly button?: { readonly nextStep: Step };
  readonly menu: readonly (Omit<Step, "onClick"> & {
    readonly id: string;
    readonly onSelect: () => void | Promise<void>;
  })[];
} =>
  hasOwnAct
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

/** An act outside a form: what it is refused for is said in a message. */
const act = async (work: () => Promise<unknown>): Promise<void> => {
  try {
    await work();
  } catch (cause) {
    toast.error(sayError(cause));
  }
};

/** One cell's save: nothing when it is kept, else the sentence that says why not, a field's first. */
const saveCell = async (
  save: () => Promise<unknown>
): Promise<string | null> => {
  try {
    await save();
    return null;
  } catch (cause) {
    return Object.values(refusedFields(cause) ?? {})[0] ?? sayError(cause);
  }
};

type CustomerChoice = Named & { readonly phone: string | null };

/** The box a customer is searched in by name or phone. */
const CustomerSelect = ({
  control: { id, ...aria },
  label,
  value,
  onChange,
  exclude,
}: {
  readonly control: FieldChildProps;
  readonly label: string;
  readonly value: Named | null;
  readonly onChange: (customer: Named | null) => void;
  /** A customer that is not offered (the one already kept). */
  readonly exclude?: string | undefined;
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
        emptyMessage: page.error ?? "Bulunamadı.",
        clearLabel: "Seçimi kaldır",
      }}
    />
  );
};

/** A customer picked by searching name or phone. */
const CustomerField = ({
  label,
  error,
  hint,
  isRequired = false,
  ...select
}: {
  readonly label: string;
  readonly value: Named | null;
  readonly onChange: (customer: Named | null) => void;
  readonly error?: string | undefined;
  readonly hint?: string;
  readonly exclude?: string;
  readonly isRequired?: boolean;
}): ReactElement => (
  <Field
    label={label}
    isRequired={isRequired}
    error={error}
    {...(hint === undefined ? {} : { hint })}
  >
    {(control) => (
      <CustomerSelect {...select} label={label} control={control} />
    )}
  </Field>
);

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

/** One of a few choices, from a list. */
const ChoiceField = <Value extends string>({
  label,
  options,
  value,
  onChange,
  error,
  hint,
  isRequired = false,
}: {
  readonly label: string;
  readonly options: readonly {
    readonly value: Value;
    readonly label: string;
  }[];
  readonly value: Value | null;
  readonly onChange: (value: Value) => void;
  readonly error?: string | undefined;
  readonly hint?: string | undefined;
  readonly isRequired?: boolean;
}): ReactElement => (
  <Field
    label={label}
    error={error}
    isRequired={isRequired}
    {...(hint === undefined ? {} : { hint })}
  >
    {(props) => (
      <Select<Value>
        {...props}
        label={label}
        options={[...options]}
        value={value}
        onChange={onChange}
        placeholder="Seçin"
        // A list with nothing in it does not open: it says so before it is pressed.
        isDisabled={options.length === 0}
      />
    )}
  </Field>
);

/** A day of a dialog that must be given. */
const DayField = ({
  label,
  value,
  onChange,
  error,
}: {
  readonly label: string;
  readonly value: string | null;
  readonly onChange: (day: string | null) => void;
  readonly error?: string | undefined;
}): ReactElement => (
  <Field label={label} isRequired error={error}>
    {(props) => (
      <DateField
        {...props}
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value || null)}
      />
    )}
  </Field>
);

/** A whole number (km, days), with its unit beside it. */
const WholeField = ({
  label,
  value,
  onChange,
  suffix,
  error,
  hint,
  isRequired = false,
}: {
  readonly label: string;
  readonly value: number | null;
  readonly onChange: (value: number | null) => void;
  readonly suffix?: string;
  readonly error?: string | undefined;
  readonly hint?: string | undefined;
  readonly isRequired?: boolean;
}): ReactElement => (
  <Field
    label={label}
    error={error}
    isRequired={isRequired}
    {...(hint === undefined ? {} : { hint })}
  >
    {(props) => (
      <ScaledInput
        {...props}
        scaleDigits={0}
        min={0}
        value={value}
        onChange={onChange}
        {...(suffix === undefined ? {} : { suffix })}
      />
    )}
  </Field>
);

/** A line or a few lines of text. */
const TextField = ({
  label,
  value,
  onChange,
  rows = 1,
  placeholder,
  error,
  hint,
  isRequired = false,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly rows?: number;
  readonly placeholder?: string;
  readonly error?: string | undefined;
  readonly hint?: string | undefined;
  readonly isRequired?: boolean;
}): ReactElement => (
  <Field
    label={label}
    error={error}
    isRequired={isRequired}
    {...(hint === undefined ? {} : { hint })}
  >
    {(props) =>
      rows === 1 ? (
        <Input
          {...props}
          value={value}
          {...(placeholder === undefined ? {} : { placeholder })}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <Textarea
          {...props}
          rows={rows}
          value={value}
          {...(placeholder === undefined ? {} : { placeholder })}
          onChange={(event) => onChange(event.target.value)}
        />
      )
    }
  </Field>
);

/**
 * A form's save that main may answer with a question (`details.accept`): "Evet, yine de" runs it
 * again with the yes, which `work` spreads over what it sends; "Düzelt" is a save not done.
 */
const useAskedSave = (
  fields: readonly string[]
): Omit<FormSave, "run"> & {
  readonly run: (
    work: (yes: AcceptedAnswers) => Promise<unknown>,
    problems?: readonly FieldProblem[]
  ) => Promise<boolean>;
} => {
  const save = useFormSave(fields);
  const ask = useAcceptQuestion();
  return {
    ...save,
    run: async (work, problems) => {
      let isWritten = false;
      const isDone = await save.run(async () => {
        isWritten =
          (await ask(async (yes) => {
            await work(yes);
            return true;
          })) ?? false;
      }, problems);
      return isDone && isWritten;
    },
  };
};

/** The fields a refusal names, by the first of each; null when it names none. */
const refusedFields = (
  cause: unknown
): Readonly<Record<string, string>> | null =>
  cause instanceof ProgramRefusalError && cause.fields.length > 0
    ? Object.fromEntries(
        cause.fields.map(({ field, message }) => [field, message])
      )
    : null;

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

/** "12 araç", or how many of them are drawn when the list is longer; "10.000+" where a count stopped. */
const countText = (page: Page<unknown> | null, noun: string): string => {
  if (page === null) return "";
  const { rows, total, kept = 0 } = page;
  const all = `${totalText(page)} ${noun}`;
  // A row that only stays where it was edited is not of the total.
  const answered = rows.length - kept;
  return total > answered
    ? `${all}; ilk ${String(answered)} gösteriliyor, aramayla daraltın`
    : all;
};

export type { Named, Option, Page };
export {
  amountMeta,
  useAskedSave,
  DayField,
  nextStepOn,
  useDrawing,
  act,
  attachPhotos,
  AttachmentsContext,
  ChoiceField,
  countText,
  CustomerField,
  CustomerSelect,
  dayText,
  Fact,
  kmText,
  labelIn,
  LIST_LIMIT,
  METHOD_OF,
  MoneyField,
  moneyText,
  phoneText,
  NO_CASH,
  paperDay,
  OFFER_DAYS,
  plusDays,
  refusedFields,
  saveCell,
  TextField,
  useAttachments,
  useAskedWindow,
  useLanding,
  useOpen,
  wallText,
  WholeField,
};
