import { formatMoney, todayIso } from "@handijitcom/app-kit";
import { PatternState, WriteButton } from "@handijitcom/app-kit/react";
import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { FORM_FIELDS } from "@handijitcom/engine-trip-fleet-and-rental";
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

import { plusDays } from "../kit";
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

/** Rezervasyon: a place of a class, or a plate, kept for a renter. */
const ReservationDialog = ({
  row = null,
  initial,
  onClose,
  onSaved,
}: {
  readonly row?:
    (Readonly<Record<string, unknown>> & { readonly id: string }) | null;
  readonly initial?: Readonly<Record<string, unknown>>;
  readonly onClose: () => void;
  readonly onSaved: (id: string) => void;
}): ReactElement => (
  <ProgramRecordDialog
    record="reservation"
    row={row}
    fields={row === null ? FORM_FIELDS.reservationNew : FORM_FIELDS.reservation}
    {...(initial === undefined ? {} : { initial })}
    title={row === null ? "Rezervasyon yap" : "Rezervasyonu düzenle"}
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
