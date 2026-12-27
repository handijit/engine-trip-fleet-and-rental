import { formatMoney } from "@handijitcom/app-kit";
import { VAT_RATE_SETTING } from "@handijitcom/app-kit";
import type { FormRead } from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  expenseVat,
  isVatFar,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { FormGrid, FormGridItem, TotalsList } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { AskFirst } from "../dialogs/confirm";
import { MoneyField } from "../kit";

type ExpenseEnd = {
  /** Before VAT; null while it is not written. */
  readonly amount: number | null;
  /** The amount, its VAT and their total, for the end of a dialog. */
  readonly fields: ReactElement;
  /** Saves; asks first when the VAT written is far from the calculated one. */
  readonly submit: () => Promise<void>;
  /** That question, beside the dialog. */
  readonly question: ReactElement | null;
  /** What the VAT is calculated from, for the dialog's `reads`. */
  readonly reads: readonly FormRead[];
};

/**
 * The end of an expense: the amount, and beside the total its VAT, calculated and put right when
 * the supplier's paper has another.
 */
const useExpenseEnd = ({
  kind,
  hint,
  isRequired = false,
  errorOf,
  save,
}: {
  readonly kind: string | null;
  readonly hint?: string;
  readonly isRequired?: boolean;
  readonly errorOf: (field: "amount" | "vat") => string | undefined;
  readonly save: (amount: number | null, vat: number) => Promise<void>;
}): ExpenseEnd => {
  const [amount, setAmount] = useState<number | null>(null);
  /** The VAT of the supplier's paper, null when emptied; without it the calculated one stands. */
  const [written, setWritten] = useState<number | null | undefined>();
  const [isAsking, setIsAsking] = useState(false);
  const { call } = useEngine();
  const rate = useLoad(
    () =>
      call<Record<string, { value: number }>>("core.settings.get", {
        keys: [VAT_RATE_SETTING],
      }),
    []
  );
  const calculated = expenseVat(
    kind,
    amount ?? 0,
    rate.data?.[VAT_RATE_SETTING]?.value ?? 0
  );
  const shown = written === undefined ? calculated : written;
  const vat = amount === null ? 0 : (shown ?? 0);
  return {
    amount,
    reads: [rate],
    fields: (
      <FormGrid>
        <FormGridItem span={6}>
          <MoneyField
            label="Tutar (KDV hariç)"
            isRequired={isRequired}
            {...(hint === undefined ? {} : { hint })}
            value={amount}
            onChange={(next) => {
              setAmount(next);
              setWritten(undefined);
            }}
            error={errorOf("amount")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <MoneyField
            label="KDV"
            hint="Kendiliğinden hesaplanır; faturada farklıysa düzeltin."
            value={amount === null || rate.data === null ? null : shown}
            onChange={setWritten}
            error={errorOf("vat")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <TotalsList
            items={[
              {
                term: "Toplam",
                description: formatMoney(((amount ?? 0) + vat) as never),
                isTotal: true,
              },
            ]}
          />
        </FormGridItem>
      </FormGrid>
    ),
    submit: async () => {
      if (amount !== null && isVatFar(calculated, vat)) setIsAsking(true);
      else await save(amount, vat);
    },
    question: isAsking ? (
      <AskFirst
        isDanger={false}
        title="KDV farklı, kaydedilsin mi?"
        description={`Hesaplanan KDV ${formatMoney(calculated as never)}, yazdığınız ${formatMoney(vat as never)}.`}
        confirmLabel="Kaydet"
        onClose={() => setIsAsking(false)}
        onConfirm={async () => {
          setIsAsking(false);
          await save(amount, vat);
        }}
      />
    ) : null,
  };
};

export { useExpenseEnd };
