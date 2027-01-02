import {
  clearFields,
  fillFields,
  formatMoney,
  todayIso,
} from "@handijitcom/app-kit";
import {
  PatternState,
  SuggestField,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import {
  ProgramRecordDialog,
  useEngine,
  useFormSave,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  FORM_FIELDS,
  RESERVATION,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  DataTable,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  Modal,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { phoneText, plusDays } from "../kit";
import type { Page } from "../kit";
import { RecordFields } from "../parts/fields";
import type { FieldRenderer, Values } from "../parts/fields";
import type { RentalStart } from "../routes";
import { readOnlyAs } from "../parts/record-table";

type ClassPlace = {
  readonly id: string;
  readonly name: string;
  readonly vehicleCount: number;
  readonly free: number;
  readonly days: number | null;
  readonly total: number | null;
};

/** A range typed as two wall times. */
type Range = { readonly startsAt: string; readonly endsAt: string };
const firstRange = (): Range => ({
  startsAt: `${todayIso()}T10:00`,
  endsAt: `${plusDays(todayIso(), 3)}T10:00`,
});

/** The two moments of a rental, side by side. */
const RangeFields = ({
  range,
  onChange,
  errorOf = () => undefined,
}: {
  readonly range: Range;
  readonly onChange: (range: Range) => void;
  readonly errorOf?: (field: string) => string | undefined;
}): ReactElement => (
  <>
    {(["startsAt", "endsAt"] as const).map((field) => (
      <FormGridItem key={field} span={6}>
        <Field
          label={field === "startsAt" ? "Alış" : "Dönüş"}
          isRequired
          error={errorOf(field)}
        >
          {(props) => (
            <DateField
              {...props}
              type="datetime-local"
              value={range[field]}
              onChange={(event) =>
                onChange({ ...range, [field]: event.target.value })
              }
            />
          )}
        </Field>
      </FormGridItem>
    ))}
  </>
);

type Contact = {
  readonly contact_name: string;
  readonly phone: string;
};
type ContactOption = {
  readonly value: string;
  readonly label: string;
  readonly description?: string;
  readonly contact: Contact;
};
const contactOf = (values: Values): Contact => ({
  contact_name: (values["contact_name"] ?? "") as string,
  phone: (values["phone"] ?? "") as string,
});

/**
 * Rezervasyon yap: the caller's name and phone are typed, or taken from a registered customer
 * found while either is typed; what is typed and not taken is a new caller's.
 */
const NewReservation = ({
  initial,
  onClose,
  onSaved,
}: {
  readonly initial: Values;
  readonly onClose: () => void;
  readonly onSaved: (id: string) => void;
}): ReactElement => {
  const { call } = useEngine();
  const [values, setValues] = useState<Values>({
    channel: "phone",
    ...initial,
  });
  const [isDirty, setDirty] = useState(false);
  /** What the pick wrote, to be taken back with it. */
  const [filled, setFilled] = useState<Partial<Contact>>({});
  const save = useFormSave(FORM_FIELDS.reservationNew);
  const change = (next: Values): void => {
    setDirty(true);
    setValues((current) => ({ ...current, ...next }));
  };
  const search = async (text: string): Promise<readonly ContactOption[]> => {
    const { rows } = await call<
      Page<{ id: string; name: string; phone: string | null }>
    >("party.account:list", {
      limit: 8,
      ...(text === ""
        ? { sort: { field: "last_movement", direction: "desc" } }
        : { search: text }),
    });
    return rows.map(({ id, name, phone }) => ({
      value: id,
      label: name,
      ...(phone === null ? {} : { description: phoneText(phone) as string }),
      contact: { contact_name: name, phone: phoneText(phone) ?? "" },
    }));
  };
  const contactField =
    (field: keyof Contact): FieldRenderer =>
    ({ control, label }) => (
      <SuggestField<ContactOption>
        {...control}
        label={label}
        type={field === "phone" ? "tel" : "text"}
        value={contactOf(values)[field]}
        // Another name is another caller; a corrected number is still theirs.
        onChange={(text) =>
          change({
            [field]: text,
            ...(field === "contact_name" ? { customer: null } : {}),
          })
        }
        search={search}
        newLabel={(text) => `Yeni müşteri: ${text}`}
        onPick={({ value, contact }) => {
          const next = fillFields<Contact>(contactOf(values), contact, {
            filled,
            field,
          });
          setFilled(next.filled);
          change({ ...next.values, customer: value });
        }}
        onClear={
          values["customer"] == null
            ? undefined
            : () => {
                setFilled({});
                change({
                  ...clearFields<Contact>(contactOf(values), filled),
                  customer: null,
                });
              }
        }
        testId={`field-${field}`}
      />
    );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Rezervasyon yap"
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={isDirty}
      error={save.error}
      onSubmit={async () => {
        let id = "";
        const isDone = await save.run(async () => {
          const saved = await call<{ id: string }>(
            `${RESERVATION.channel}:save`,
            values
          );
          ({ id } = saved);
        });
        if (!isDone) return;
        toast.success("Rezervasyon kaydedildi.");
        onSaved(id);
      }}
      size="standard"
      testId="record-dialog-reservation"
    >
      <RecordFields
        record={RESERVATION}
        names={FORM_FIELDS.reservationNew}
        values={values}
        onChange={change}
        renderers={{
          contact_name: contactField("contact_name"),
          phone: contactField("phone"),
        }}
        errors={Object.fromEntries(
          FORM_FIELDS.reservationNew.map((name) => [
            name,
            save.fieldError(name),
          ])
        )}
      />
    </WriteFormDialog>
  );
};

/** Rezervasyon: a place of a class, or a plate, kept for a renter. */
const ReservationDialog = ({
  row = null,
  initial = {},
  onClose,
  onSaved,
}: {
  readonly row?:
    (Readonly<Record<string, unknown>> & { readonly id: string }) | null;
  readonly initial?: Values;
  readonly onClose: () => void;
  readonly onSaved: (id: string) => void;
}): ReactElement =>
  row === null ? (
    <NewReservation initial={initial} onClose={onClose} onSaved={onSaved} />
  ) : (
    <ProgramRecordDialog
      record="reservation"
      row={row}
      fields={FORM_FIELDS.reservation}
      title="Rezervasyonu düzenle"
      onClose={onClose}
      onSaved={(saved) => {
        toast.success("Rezervasyon kaydedildi.");
        onSaved(String(saved.id));
      }}
    />
  );

/** Müsaitlik sor: what a caller asks on the phone, every class with its place and its price. */
const AskDialog = ({
  onClose,
  onReserved,
  onRent,
}: {
  readonly onClose: () => void;
  readonly onReserved: (id: string) => void;
  readonly onRent: (start: RentalStart) => void;
}): ReactElement => {
  const { call } = useEngine();
  const [range, setRange] = useState<Range>(firstRange);
  const [reserving, setReserving] = useState<ClassPlace | null>(null);
  const [isAnswered, setAnswered] = useState(false);
  const isWhole = range.startsAt !== "" && range.endsAt > range.startsAt;
  const answer = useLoad(
    () =>
      isWhole
        ? call<readonly ClassPlace[]>("rental.availability.ask", range)
        : Promise.resolve([]),
    [range.startsAt, range.endsAt]
  );
  if (reserving !== null)
    return (
      <ReservationDialog
        initial={{
          vehicle_class: reserving.id,
          pickup_at: range.startsAt,
          return_at: range.endsAt,
        }}
        onClose={() => setReserving(null)}
        onSaved={onReserved}
      />
    );
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Müsaitlik sor"
      size="standard"
      testId="ask-dialog"
    >
      <div
        // Enter in a day goes on to the answer: said in a line, its first button in hand.
        onKeyDown={(event) => {
          if (
            event.key !== "Enter" ||
            !(event.target instanceof HTMLInputElement)
          )
            return;
          event.preventDefault();
          setAnswered(true);
          event.currentTarget
            .querySelector<HTMLElement>("table button")
            ?.focus();
        }}
      >
        <FormGrid>
          <RangeFields
            range={range}
            onChange={setRange}
            errorOf={(field) =>
              field === "endsAt" && !isWhole
                ? "Dönüş alıştan sonra olmalı."
                : undefined
            }
          />
          {isAnswered &&
            isWhole &&
            !answer.isLoading &&
            answer.data !== null && (
              <FormGridItem span={12}>
                <p role="status">
                  {`${String(answer.data.filter(({ free }) => free > 0).length)} sınıfta boş araç var.`}
                </p>
              </FormGridItem>
            )}
          <FormGridItem span={12}>
            <PatternState
              isLoading={answer.data === null}
              error={answer.error}
              onRetry={answer.reload}
            >
              <DataTable<ClassPlace>
                label="Sınıflar"
                rows={isWhole ? (answer.data ?? []) : []}
                getRowKey={(row) => row.id}
                emptyMessage={
                  isWhole
                    ? "Henüz araç sınıfı yok; Araçlar › Araç sınıfları'ndan ekleyin."
                    : "Alış ve dönüşü yazın."
                }
                columns={readOnlyAs("computed", [
                  {
                    key: "name",
                    isWrapped: true,
                    label: "Sınıf",
                    isAlwaysVisible: true,
                    render: (row) => row.name,
                  },
                  {
                    key: "free",
                    label: "Boş",
                    isAlwaysVisible: true,
                    render: (row) =>
                      row.free === 0
                        ? "Yok"
                        : `${String(row.free)} / ${String(row.vehicleCount)}`,
                  },
                  {
                    key: "total",
                    label: "Tutar",
                    isMoney: true,
                    render: (row) =>
                      row.total === null
                        ? "–"
                        : formatMoney(row.total as never),
                  },
                  {
                    key: "days",
                    label: "Süre",
                    render: (row) =>
                      row.total === null
                        ? "Fiyatı yok"
                        : `${String(row.days)} gün`,
                  },
                  {
                    key: "actions",
                    srLabel: "İşlemler",
                    isAlwaysVisible: true,
                    render: (row) =>
                      row.free === 0 ? null : (
                        <span className="trip-row-actions">
                          <WriteButton
                            type="button"
                            variant={UIVariant.SECONDARY}
                            size={UISize.XSMALL}
                            aria-label={`${row.name}: rezervasyon yap`}
                            onClick={() => setReserving(row)}
                          >
                            Rezervasyon yap
                          </WriteButton>
                          <WriteButton
                            type="button"
                            variant={UIVariant.SECONDARY}
                            size={UISize.XSMALL}
                            aria-label={`${row.name}: kirala`}
                            onClick={() =>
                              onRent({ ...range, vehicleClass: row.id })
                            }
                          >
                            Kirala
                          </WriteButton>
                        </span>
                      ),
                  },
                ])}
              />
            </PatternState>
          </FormGridItem>
        </FormGrid>
      </div>
    </Modal>
  );
};

export type { Range };
export { AskDialog, firstRange, RangeFields, ReservationDialog };
