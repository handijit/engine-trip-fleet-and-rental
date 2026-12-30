import { formatDay, formatMoney, todayIso } from "@handijitcom/app-kit";
import { TableCard, WriteFormDialog } from "@handijitcom/app-kit/react";
import { useEngine, useFormSave } from "@handijitcom/app-kit/program-react";
import { addMonths } from "@handijitcom/date";
import {
  installmentsOf,
  installmentsTotal,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  Alert,
  DataTable,
  FormGrid,
  FormGridItem,
  StatusBadge,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { DayField, MoneyField, WholeField } from "../kit";
import { leftColumn, moneyColumn } from "../parts/columns";
import { readOnlyAs } from "../parts/record-table";
import type { DealDetail } from "./deal";

type Part = DealDetail["installments"][number];
type Row = { readonly dueOn: string | null; readonly amount: number | null };

/** The most parts a sale is paid in. */
const MOST = 120;
const FIRST_COUNT = 3;

/** Kalanı taksitle: how many parts from which day; each comes filled and is typed over. */
const InstallmentsDialog = ({
  deal: { id, plate },
  left,
  parts,
  onClose,
  onDone,
}: {
  readonly deal: { readonly id: string; readonly plate: string };
  /** What is left of the sale. */
  readonly left: number;
  /** The parts it has already. */
  readonly parts: readonly Part[];
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const open = parts.filter((part) => part.open > 0);
  const [count, setCount] = useState<number | null>(
    open.length === 0 ? FIRST_COUNT : open.length
  );
  const [firstOn, setFirstOn] = useState<string | null>(
    open[0]?.dueOn ?? addMonths(todayIso(), 1)
  );
  const [rows, setRows] = useState<readonly Row[]>(() =>
    open.length === 0
      ? installmentsOf(left, FIRST_COUNT, addMonths(todayIso(), 1))
      : open.map((part) => ({ dueOn: part.dueOn, amount: part.open }))
  );
  const [isTouched, setTouched] = useState(false);
  const save = useFormSave([
    "installments",
    ...rows.flatMap((_, index) => [
      `installments.${String(index)}.dueOn`,
      `installments.${String(index)}.amount`,
    ]),
  ]);
  const share = (nextCount: number | null, nextFirst: string | null): void => {
    setCount(nextCount);
    setFirstOn(nextFirst);
    setTouched(true);
    if (nextFirst !== null && nextCount !== null && nextCount > 0)
      setRows(installmentsOf(left, Math.min(nextCount, MOST), nextFirst));
  };
  const change = (at: number, patch: Partial<Row>): void => {
    setTouched(true);
    setRows(
      rows.map((row, index) => (index === at ? { ...row, ...patch } : row))
    );
  };
  const rest =
    left -
    installmentsTotal(
      rows.map(({ amount }) => ({ dueOn: "", amount: amount ?? 0 }))
    );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Kalanı taksitle · ${plate}`}
      description={`Kalan ${formatMoney(left as never)}. Günü gelen taksit Bugün'de görünür.`}
      submitLabel="Taksitleri kaydet"
      isSubmitting={save.isSaving}
      isDirty={isTouched}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("deals.installments", {
            deal: id,
            installments: rows.map(({ dueOn, amount }) => ({
              dueOn: dueOn ?? "",
              amount: amount ?? 0,
            })),
          })
        );
        if (!isDone) return;
        toast.success(`${String(rows.length)} taksit yazıldı.`);
        onDone();
      }}
      testId="installments-dialog"
    >
      <FormGrid>
        <FormGridItem span={6}>
          <WholeField
            label="Taksit sayısı"
            isRequired
            value={count}
            onChange={(next) => share(next, firstOn)}
            error={
              count !== null && count > MOST
                ? `En çok ${String(MOST)} taksit yazılır.`
                : save.fieldError("installments")
            }
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <DayField
            label="İlk taksit günü"
            value={firstOn}
            onChange={(next) => share(count, next)}
          />
        </FormGridItem>
        {rows.flatMap(({ dueOn, amount }, index) => [
          <FormGridItem key={`${String(index)}-day`} span={6}>
            <DayField
              label={`${String(index + 1)}. taksit günü`}
              value={dueOn}
              onChange={(next) => change(index, { dueOn: next })}
              error={save.fieldError(`installments.${String(index)}.dueOn`)}
            />
          </FormGridItem>,
          <FormGridItem key={`${String(index)}-amount`} span={6}>
            <MoneyField
              label={`${String(index + 1)}. taksit tutarı`}
              isRequired
              value={amount}
              onChange={(next) => change(index, { amount: next })}
              error={save.fieldError(`installments.${String(index)}.amount`)}
            />
          </FormGridItem>,
        ])}
      </FormGrid>
      {rest !== 0 && (
        <Alert tone={rest < 0 ? "danger" : "info"}>
          {rest < 0
            ? `Taksitler kalanı ${formatMoney(-rest as never)} aşıyor.`
            : `${formatMoney(rest as never)} taksitlerin dışında; teslim günü ödenir.`}
        </Alert>
      )}
    </WriteFormDialog>
  );
};

/** Taksitler: what is to be paid on which day, and what of it is still open. */
const Installments = ({
  parts,
}: {
  readonly parts: readonly Part[];
}): ReactElement | null =>
  parts.length === 0 ? null : (
    <TableCard title="Taksitler">
      <DataTable<Part>
        label="Taksitler"
        rows={[...parts]}
        getRowKey={(row) => row.dueOn}
        columns={readOnlyAs("computed", [
          {
            key: "due_on",
            label: "Vade",
            isAlwaysVisible: true,
            render: (row) =>
              row.isOverdue && row.open > 0 ? (
                <StatusBadge tone="danger">{`${formatDay(row.dueOn)} · geçti`}</StatusBadge>
              ) : (
                formatDay(row.dueOn)
              ),
          },
          moneyColumn("amount", "Tutar", (row) => row.amount),
          moneyColumn("paid", "Ödenen", (row) => row.amount - row.open),
          leftColumn((row) => row.open),
        ])}
      />
    </TableCard>
  );

export { Installments, InstallmentsDialog };
