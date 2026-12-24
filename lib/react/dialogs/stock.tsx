import { todayIso } from "@handijitcom/app-kit";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import { useEngine, useFormSave } from "@handijitcom/app-kit/program-react";
import { DateField, Field, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

type DialogProps = {
  readonly vehicle: { readonly id: string; readonly plate: string };
  readonly onClose: () => void;
  readonly onSaved: () => void;
};

/** Sahibine geri ver: a consigned vehicle leaves on a day; its slip is final from then on. */
const ReturnDialog = ({
  vehicle,
  onClose,
  onSaved,
}: DialogProps): ReactElement => {
  const { call } = useEngine();
  const [day, setDay] = useState(todayIso());
  const save = useFormSave(["day"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Sahibine geri ver · ${vehicle.plate}`}
      description="Araç stoktan çıkar; kaydı Satılan sekmesinde durur ve bir daha değişmez."
      submitLabel="Geri ver"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("stock.returnToOwner", { vehicle: vehicle.id, day })
        );
        if (!isDone) return;
        toast.success(`${vehicle.plate} sahibine geri verildi.`);
        onSaved();
      }}
      size="compact"
      testId="return-dialog"
    >
      <Field label="Verildiği gün" isRequired error={save.fieldError("day")}>
        {(props) => (
          <DateField
            {...props}
            max={todayIso()}
            value={day}
            onChange={(event) => setDay(event.target.value)}
          />
        )}
      </Field>
    </WriteFormDialog>
  );
};

export { ReturnDialog };
