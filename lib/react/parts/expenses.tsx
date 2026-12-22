import { Reference, TableCard, WriteButton } from "@handijitcom/app-kit/react";
import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { formatDay, formatMoney, todayIso } from "@handijitcom/app-kit";
import {
  FORM_FIELDS,
  EXPENSE_KINDS,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { DataTable, toast, UISize, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { AskFirst } from "../dialogs/confirm";
import { labelIn, LIST_LIMIT, useOpen } from "../kit";
import type { Page } from "../kit";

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

/** Masraf ekle: what was spent on this vehicle. */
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
}): ReactElement => (
  <ProgramRecordDialog
    record="vehicle_expense"
    fields={FORM_FIELDS.vehicleExpense}
    initial={{ vehicle, spent_on: todayIso() }}
    title={`Masraf ekle · ${plate}`}
    onClose={onClose}
    onSaved={() => {
      toast.success("Masraf eklendi.");
      onSaved();
    }}
  />
);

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
      call<Page<ExpenseRow>>("vehicles.expense:list", {
        filters: { vehicle: [vehicle] },
        limit: LIST_LIMIT,
      }),
    [vehicle, round]
  );
  const rows = page.data?.rows ?? [];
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
          columns={[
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
          ]}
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
