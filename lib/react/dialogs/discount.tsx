import { DiscountField, WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  useEngine,
  useFormSave,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import type { JobDiscount } from "@handijitcom/engine-trip-fleet-and-rental";
import {
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { TextField } from "../kit";
import { DISCOUNT_OF } from "../parts/discount";
import type { DiscountedRecord } from "../parts/discount";

const HINT = "Tutar ya da yüzde yazın: 250 ya da %10. Boşsa iskonto kalkar.";

/** What is left of a total after a discount, as the engine counts it; null while it is not known. */
const useDiscounted = (
  total: number | null,
  discount: JobDiscount | null
): number | null => {
  const { call } = useEngine();
  const after = useLoad(
    () =>
      total === null || discount === null
        ? Promise.resolve(null)
        : call<{ net: number }>("billing.discounted", { total, discount }),
    [total, JSON.stringify(discount)]
  );
  return after.isLoading ? null : (after.data?.net ?? null);
};

/** The box a whole job's discount is typed in, with what is left after it said under it. */
const DiscountBox = ({
  total,
  value,
  onChange,
  error,
}: {
  /** The price before the discount. */
  readonly total: number | null;
  readonly value: JobDiscount | null;
  readonly onChange: (discount: JobDiscount | null) => void;
  readonly error?: string | undefined;
}): ReactElement => {
  const net = useDiscounted(total, value);
  return (
    <Field
      label="İskonto"
      error={error}
      hint={
        net === null ? HINT : `İskontodan sonra ${formatMoney(net as never)}.`
      }
    >
      {(control) => (
        <DiscountField
          {...control}
          value={value as never}
          onChange={onChange}
          testId="discount"
        />
      )}
    </Field>
  );
};

/** İskonto uygula: what is taken off the whole of a reservation, a rental or a sale. */
const DiscountDialog = ({
  record,
  id,
  name,
  total,
  value,
  onClose,
  onDone,
}: {
  readonly record: DiscountedRecord;
  readonly id: string;
  readonly name: string;
  /** The price before the discount. */
  readonly total: number | null;
  readonly value: JobDiscount | null;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [discount, setDiscount] = useState(value);
  const [why, setWhy] = useState("");
  const save = useFormSave(["discount", "belowMinReason"]);
  const asksWhy = save.fieldError("belowMinReason");
  // Asked for only once the price is under the vehicle's least; it stays while it is answered.
  const [isAsked, setAsked] = useState(false);
  if (asksWhy !== undefined && !isAsked) setAsked(true);
  const { channel, key } = DISCOUNT_OF[record];
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`İskonto uygula · ${name}`}
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={JSON.stringify(discount) !== JSON.stringify(value)}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call(channel, {
            [key]: id,
            discount,
            ...(isAsked ? { belowMinReason: why } : {}),
          })
        );
        if (!isDone) return;
        toast.success(
          discount === null ? "İskonto kaldırıldı." : "İskonto uygulandı."
        );
        onDone();
      }}
      size="compact"
      testId="discount-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <DiscountBox
            total={total}
            value={discount}
            onChange={setDiscount}
            error={save.fieldError("discount")}
          />
        </FormGridItem>
        {isAsked && (
          <FormGridItem span={12}>
            <TextField
              label="Neden en düşük fiyatın altında?"
              isRequired
              value={why}
              onChange={setWhy}
              error={asksWhy}
            />
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

export { DiscountBox, DiscountDialog, useDiscounted };
