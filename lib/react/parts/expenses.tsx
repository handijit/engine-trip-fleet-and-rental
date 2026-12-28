import {
  Reference,
  TableCard,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import {
  readAll,
  useEngine,
  useFormSave,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { formatDay, formatMoney, todayIso } from "@handijitcom/app-kit";
import {
  EXPENSE,
  EXPENSE_KINDS,
  FORM_FIELDS,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { Alert, DataTable, toast, UISize, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { AskFirst } from "../dialogs/confirm";
import { labelIn, useOpen } from "../kit";
import { useExpenseEnd } from "./expense-end";
import { isBlank, RecordFields } from "./fields";
import type { Values } from "./fields";
import { readOnlyAs } from "./record-table";

type ExpenseRow = {
  readonly id: string;
  readonly spent_on: string;
  readonly expense_kind: string;
  readonly supplier: string | null;
  readonly supplier_name?: string | null;
  readonly note: string | null;
  readonly km: number | null;
  readonly amount: number;
  readonly total: number;
};

/** What is asked before the amount and its VAT. */
const FIRST_FIELDS = FORM_FIELDS.vehicleExpense.filter(
  (name) => name !== "amount" && name !== "vat_amount"
);

/** Masraf ekle: what was spent on this vehicle; the amount and its VAT stand at the end. */
const ExpenseDialog = ({
  vehicle,
  plate,
  onClose,
  onSaved,
}: {
  readonly vehicle: string;
  readonly plate: string;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [values, setValues] = useState<Values>({ spent_on: todayIso() });
  const [isDirty, setIsDirty] = useState(false);
  const save = useFormSave(FORM_FIELDS.vehicleExpense);
  const end = useExpenseEnd({
    kind: (values["expense_kind"] ?? null) as string | null,
    isRequired: true,
    errorOf: (field) =>
      save.fieldError(field === "vat" ? "vat_amount" : "amount"),
    save: async (amount, vat) => {
      const isDone = await save.run(() =>
        call(`${EXPENSE.channel}:save`, {
          ...values,
          vehicle,
          amount,
          vat_amount: vat,
        })
      );
      if (!isDone) return;
      toast.success("Masraf eklendi.");
      onSaved();
    },
  });
  return (
    <>
      <WriteFormDialog
        isOpen
        onClose={onClose}
        title={`Masraf ekle · ${plate}`}
        submitLabel="Kaydet"
        isSubmitting={save.isSaving}
        isDirty={isDirty || end.amount !== null}
        reads={end.reads}
        error={save.error}
        onSubmit={end.submit}
        size="standard"
        testId="record-dialog-vehicle_expense"
      >
        <RecordFields
          record={EXPENSE}
          names={FIRST_FIELDS}
          values={values}
          onChange={(next) => {
            setIsDirty(true);
            setValues(next);
          }}
          errors={Object.fromEntries(
            FIRST_FIELDS.map((name) => [name, save.fieldError(name)])
          )}
        />
        {end.fields}
        {end.amount !== null &&
          isBlank(values["paid_from"]) &&
          isBlank(values["supplier"]) && (
            <Alert tone="info">
              Yalnız aracın maliyetine eklenir. Para kasadan ya da bankadan
              çıktıysa Ödeme&apos;yi, sonra ödenecekse Tedarikçi&apos;yi seçin.
            </Alert>
          )}
      </WriteFormDialog>
      {end.question}
    </>
  );
};

/** Masraflar: what a vehicle cost since it came, each row taken back by its own act. */
const ExpensesTab = ({
  vehicle,
  round,
  onAdd,
  onChanged,
}: {
  readonly vehicle: string;
  /** Changes when something was saved: the rows are read again. */
  readonly round: number;
  readonly onAdd: () => void;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const open = useOpen();
  const [undoing, setUndoing] = useState<ExpenseRow | null>(null);
  const page = useLoad(
    () =>
      readAll<ExpenseRow>(call, "vehicles.expense:list", {
        filters: { vehicle: [vehicle] },
      }),
    [vehicle, round]
  );
  const rows = page.data ?? [];
  const sum = rows.reduce((total, row) => total + row.total, 0);
  return (
    <>
      <TableCard
        title="Masraflar"
        toolbar={
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={onAdd}
          >
            Masraf ekle
          </WriteButton>
        }
        {...(rows.length === 0
          ? {}
          : { footer: `Toplam ${formatMoney(sum as never)} (KDV dahil)` })}
        testId="expenses"
      >
        <DataTable<ExpenseRow>
          label="Masraflar"
          rows={rows}
          getRowKey={(row) => row.id}
          isLoading={page.isLoading && page.data === null}
          error={page.error}
          emptyMessage="Bu araca henüz masraf yazılmadı."
          columns={readOnlyAs("final", [
            {
              key: "day",
              label: "Gün",
              isAlwaysVisible: true,
              render: (row) => formatDay(row.spent_on),
            },
            {
              key: "kind",
              label: "Tür",
              render: (row) => labelIn(EXPENSE_KINDS, row.expense_kind) ?? "–",
            },
            {
              key: "supplier",
              label: "Tedarikçi",
              render: (row) =>
                row.supplier === null ? (
                  "–"
                ) : (
                  <Reference
                    text={row.supplier_name ?? "Kaydı aç"}
                    onOpen={open("customer", row.supplier)}
                  />
                ),
            },
            { key: "note", label: "Not", render: (row) => row.note ?? "–" },
            {
              key: "net",
              label: "KDV hariç",
              isMoney: true,
              render: (row) => formatMoney(row.amount as never),
            },
            {
              key: "total",
              label: "Toplam",
              isMoney: true,
              render: (row) => formatMoney(row.total as never),
            },
            {
              key: "actions",
              srLabel: "İşlemler",
              isPrintHidden: true,
              render: (row) => (
                <WriteButton
                  type="button"
                  variant={UIVariant.SECONDARY}
                  size={UISize.XSMALL}
                  onClick={() => setUndoing(row)}
                >
                  Geri al
                </WriteButton>
              ),
            },
          ])}
        />
      </TableCard>
      {undoing !== null && (
        <AskFirst
          title="Masraf geri alınsın mı?"
          description={`${labelIn(EXPENSE_KINDS, undoing.expense_kind) ?? ""} · ${formatMoney(undoing.total as never)}. Araç maliyetinden${undoing.supplier === null ? "" : " ve tedarikçinin hesabından"} düşer.`}
          confirmLabel="Geri al"
          onClose={() => setUndoing(null)}
          onConfirm={async () => {
            await call("vehicles.expense.reverse", { expense: undoing.id });
            toast.success("Masraf geri alındı.");
            setUndoing(null);
            onChanged();
          }}
        />
      )}
    </>
  );
};

export { ExpenseDialog, ExpensesTab };
