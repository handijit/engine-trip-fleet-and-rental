import { todayIso } from "@handijitcom/app-kit";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import { useEngine, useFormSave } from "@handijitcom/app-kit/program-react";
import { INTEREST_SOURCES } from "@handijitcom/engine-trip-fleet-and-rental";
import {
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  Input,
  Select,
  Textarea,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { CustomerField } from "../kit";
import type { Named } from "../kit";

type DialogProps = {
  readonly vehicle: { readonly id: string; readonly plate: string };
  readonly onClose: () => void;
  readonly onSaved: () => void;
};

/** İlgi kaydı: who asked about the vehicle; a customer, or a name and a phone. */
const InterestDialog = ({
  vehicle,
  onClose,
  onSaved,
}: DialogProps): ReactElement => {
  const { call } = useEngine();
  const [customer, setCustomer] = useState<Named | null>(null);
  const [form, setForm] = useState({
    name: "",
    phone: "",
    source: "listing",
    note: "",
  });
  const change = (patch: Partial<typeof form>): void =>
    setForm({ ...form, ...patch });
  const save = useFormSave(["name", "phone", "customer", "source"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`İlgi kaydı · ${vehicle.plate}`}
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={customer !== null || form.name !== "" || form.note !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("stock.interest.add", {
            ...form,
            ...(customer === null ? {} : { name: "", phone: "" }),
            vehicle: vehicle.id,
            customer: customer?.id ?? null,
          })
        );
        if (!isDone) return;
        toast.success("İlgi kaydı eklendi.");
        onSaved();
      }}
      size="standard"
      testId="interest-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <CustomerField
            label="Kayıtlı müşteri"
            hint="Kaydı yoksa adını ve telefonunu yazın."
            value={customer}
            onChange={setCustomer}
            error={save.fieldError("customer")}
          />
        </FormGridItem>
        {customer === null && (
          <>
            <FormGridItem span={6}>
              <Field label="Adı" error={save.fieldError("name")}>
                {(props) => (
                  <Input
                    {...props}
                    value={form.name}
                    onChange={(event) => change({ name: event.target.value })}
                  />
                )}
              </Field>
            </FormGridItem>
            <FormGridItem span={6}>
              <Field label="Telefon" error={save.fieldError("phone")}>
                {(props) => (
                  <Input
                    {...props}
                    type="tel"
                    value={form.phone}
                    onChange={(event) => change({ phone: event.target.value })}
                  />
                )}
              </Field>
            </FormGridItem>
          </>
        )}
        <FormGridItem span={6}>
          <Field label="Nereden sordu?" error={save.fieldError("source")}>
            {(props) => (
              <Select<string>
                {...props}
                label="Nereden sordu?"
                options={[...INTEREST_SOURCES]}
                value={form.source}
                onChange={(source) => change({ source })}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Not">
            {(props) => (
              <Textarea
                {...props}
                rows={2}
                value={form.note}
                onChange={(event) => change({ note: event.target.value })}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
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

export { InterestDialog, ReturnDialog };
