import { todayIso } from "@handijitcom/app-kit";
import { WholeNumberInput, WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  useEngine,
  useLoad,
  useFormSave,
} from "@handijitcom/app-kit/program-react";
import {
  MAINTENANCE_PLAN,
  SETTING_DEFAULTS,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  Checkbox,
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

import { CustomerField, MoneyField } from "../kit";
import type { Named } from "../kit";

/** A maintenance plan as `upkeep.plan.list` answers it. */
type Plan = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly everyMonths: number | null;
  readonly everyKm: number | null;
  readonly lastOn: string | null;
  readonly lastKm: number | null;
  readonly startOn: string | null;
  readonly startKm: number | null;
  readonly nextOn: string | null;
  readonly nextKm: number | null;
  readonly dueOn: string | null;
  readonly isKmDue: boolean;
};

/** The vehicle a dialog is about. */
type Vehicle = {
  readonly id: string;
  readonly plate: string;
  readonly km: number | null;
  readonly classId?: string | null;
};

type DialogProps = {
  readonly vehicle: Vehicle;
  readonly onClose: () => void;
  readonly onSaved: () => void;
};

/** A whole number field's text as a number; nothing when it is empty. */
const numberOf = (text: string): number | null =>
  text === "" ? null : Number(text);
const textOf = (value: number | null | undefined): string =>
  value === null || value === undefined ? "" : String(value);

/** Bakıma al: why, and when it comes back; until then no rental is offered it. */
const SendDialog = ({
  vehicle,
  onClose,
  onSaved,
}: DialogProps): ReactElement => {
  const { call } = useEngine();
  const [note, setNote] = useState("");
  const [until, setUntil] = useState("");
  const save = useFormSave(["note", "until"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Bakıma al · ${vehicle.plate}`}
      submitLabel="Bakıma al"
      isSubmitting={save.isSaving}
      isDirty={note !== "" || until !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("upkeep.send", {
            vehicle: vehicle.id,
            note,
            until: until === "" ? null : until,
          })
        );
        if (!isDone) return;
        toast.success(`${vehicle.plate} bakıma alındı.`);
        onSaved();
      }}
      size="compact"
      testId="send-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field label="Neden" isRequired error={save.fieldError("note")}>
            {(props) => (
              <Input
                {...props}
                value={note}
                placeholder="Periyodik bakım, ön tampon onarımı…"
                onChange={(event) => setNote(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Field
            label="Ne zaman döner?"
            hint="Boş bırakılırsa siz müsait yapana kadar bakımda kalır."
            error={save.fieldError("until")}
          >
            {(props) => (
              <DateField
                {...props}
                type="datetime-local"
                value={until}
                onChange={(event) => setUntil(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Bakım planı: every so many months or km, for this vehicle or its whole class. */
const PlanDialog = ({
  vehicle,
  plan,
  onClose,
  onSaved,
}: DialogProps & { readonly plan: Plan | null }): ReactElement => {
  const { call, term, lower } = useEngine();
  const defaults = useLoad(
    () =>
      call<Record<string, { value: number }>>("core.settings.get", {
        keys: ["upkeep.intervalMonths", "upkeep.intervalKm"],
      }),
    []
  );
  const kept = (key: "upkeep.intervalMonths" | "upkeep.intervalKm"): number =>
    defaults.data?.[key]?.value ?? SETTING_DEFAULTS[key];
  const [form, setForm] = useState<{
    name: string;
    months: string | null;
    km: string | null;
    startOn: string;
    startKm: string;
    isForClass: boolean;
  }>({
    name: plan?.name ?? String(MAINTENANCE_PLAN),
    // Until they are touched a new plan shows the intervals of Araçlar › Kurallar.
    months: plan === null ? null : textOf(plan.everyMonths),
    km: plan === null ? null : textOf(plan.everyKm),
    startOn: plan?.startOn ?? todayIso(),
    startKm: textOf(plan === null ? vehicle.km : plan.startKm),
    isForClass: false,
  });
  const change = (patch: Partial<typeof form>): void =>
    setForm({ ...form, ...patch });
  const months = form.months ?? textOf(kept("upkeep.intervalMonths"));
  const km = form.km ?? textOf(kept("upkeep.intervalKm"));
  const save = useFormSave(["name", "everyMonths", "everyKm", "startOn"]);
  const hasClass = plan === null && (vehicle.classId ?? null) !== null;
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={
        plan === null
          ? `Bakım planı · ${vehicle.plate}`
          : `${plan.name} · ${vehicle.plate}`
      }
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(async () => {
          const { vehicles } = await call<{ vehicles: number }>(
            "upkeep.plan.set",
            {
              ...(form.isForClass
                ? { vehicleClass: vehicle.classId }
                : { vehicle: vehicle.id }),
              plan:
                plan === null ? null : { id: plan.id, version: plan.version },
              name: form.name,
              everyMonths: numberOf(months),
              everyKm: numberOf(km),
              startOn: form.startOn === "" ? todayIso() : form.startOn,
              // Each vehicle of a class counts from its own km.
              ...(form.isForClass ? {} : { startKm: numberOf(form.startKm) }),
            }
          );
          toast.success(
            form.isForClass
              ? `Bakım planı ${String(vehicles)} araca yazıldı.`
              : "Bakım planı kaydedildi."
          );
        });
        if (isDone) onSaved();
      }}
      size="standard"
      testId="plan-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field label="Bakımın adı" isRequired error={save.fieldError("name")}>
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
          <Field
            label="Kaç ayda bir"
            hint="Km ile birlikte yazılırsa önce gelen geçerlidir."
            error={save.fieldError("everyMonths")}
          >
            {(props) => (
              <WholeNumberInput
                {...props}
                unit="ay"
                value={months}
                onChange={(value) => change({ months: value })}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <Field label="Kaç km'de bir" error={save.fieldError("everyKm")}>
            {(props) => (
              <WholeNumberInput
                {...props}
                unit="km"
                value={km}
                onChange={(value) => change({ km: value })}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <Field label="Son yapıldığı gün" error={save.fieldError("startOn")}>
            {(props) => (
              <DateField
                {...props}
                max={todayIso()}
                value={form.startOn}
                onChange={(event) => change({ startOn: event.target.value })}
              />
            )}
          </Field>
        </FormGridItem>
        {!form.isForClass && (
          <FormGridItem span={6}>
            <Field label="Son yapıldığı km" error={save.fieldError("startKm")}>
              {(props) => (
                <WholeNumberInput
                  {...props}
                  unit="km"
                  value={form.startKm}
                  onChange={(value) => change({ startKm: value })}
                />
              )}
            </Field>
          </FormGridItem>
        )}
        {hasClass && (
          <FormGridItem span={12}>
            <Checkbox
              label={`Bu ${lower("vehicleClass")}ndaki bütün araçlara yaz`}
              hint={`${term("vehicleClass")} aynı olan her araç kendi km'sinden sayar.`}
              checked={form.isForClass}
              onChange={(event) => change({ isForClass: event.target.checked })}
            />
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

const NO_PLAN = "none";

/** Bakımı kaydet: the day, the km and the cost; the plan counts from here. */
const UpkeepDialog = ({
  vehicle,
  plans,
  plan,
  onClose,
  onSaved,
}: DialogProps & {
  readonly plans: readonly Plan[];
  readonly plan: string | null;
}): ReactElement => {
  const { call } = useEngine();
  const [form, setForm] = useState<{
    plan: string;
    doneOn: string;
    km: string;
    amount: number | null;
    vat: number | null;
    supplier: Named | null;
    note: string;
  }>({
    plan: plan ?? plans[0]?.id ?? NO_PLAN,
    doneOn: todayIso(),
    km: textOf(vehicle.km),
    amount: null,
    vat: null,
    supplier: null,
    note: "",
  });
  const change = (patch: Partial<typeof form>): void =>
    setForm({ ...form, ...patch });
  const save = useFormSave(["doneOn", "km", "amount", "vat"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Bakımı kaydet · ${vehicle.plate}`}
      submitLabel="Bakımı kaydet"
      isSubmitting={save.isSaving}
      isDirty={form.amount !== null || form.note !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("upkeep.record", {
            vehicle: vehicle.id,
            plan: form.plan === NO_PLAN ? null : form.plan,
            doneOn: form.doneOn,
            km: numberOf(form.km),
            amount: form.amount ?? 0,
            vat: form.vat ?? 0,
            supplier: form.supplier?.id ?? null,
            note: form.note,
          })
        );
        if (!isDone) return;
        toast.success("Bakım kaydedildi.");
        onSaved();
      }}
      size="standard"
      testId="upkeep-dialog"
    >
      <FormGrid>
        {plans.length > 0 && (
          <FormGridItem span={12}>
            <Field label="Bakım">
              {(props) => (
                <Select
                  {...props}
                  label="Bakım"
                  options={[
                    ...plans.map(({ id, name }) => ({
                      value: id,
                      label: name,
                    })),
                    { value: NO_PLAN, label: "Plan dışı" },
                  ]}
                  value={form.plan}
                  onChange={(value) => change({ plan: value })}
                />
              )}
            </Field>
          </FormGridItem>
        )}
        <FormGridItem span={6}>
          <Field
            label="Yapıldığı gün"
            isRequired
            error={save.fieldError("doneOn")}
          >
            {(props) => (
              <DateField
                {...props}
                max={todayIso()}
                value={form.doneOn}
                onChange={(event) => change({ doneOn: event.target.value })}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <Field label="Km" error={save.fieldError("km")}>
            {(props) => (
              <WholeNumberInput
                {...props}
                unit="km"
                value={form.km}
                onChange={(value) => change({ km: value })}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <MoneyField
            label="Tutar (KDV hariç)"
            hint="Yazılırsa araca masraf olarak eklenir."
            value={form.amount}
            onChange={(amount) => change({ amount })}
            error={save.fieldError("amount")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <MoneyField
            label="KDV"
            value={form.vat}
            onChange={(vat) => change({ vat })}
            error={save.fieldError("vat")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <CustomerField
            label="Servis ya da tedarikçi"
            hint="Seçilirse tutar hesabına borcumuz olarak yazılır."
            value={form.supplier}
            onChange={(supplier) => change({ supplier })}
          />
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

/** Km yaz: a reading of the odometer; one that cannot be is kept in doubt. */
const MeterDialog = ({
  vehicle,
  onClose,
  onSaved,
}: DialogProps): ReactElement => {
  const { call } = useEngine();
  const [km, setKm] = useState("");
  const [isMissing, setMissing] = useState(false);
  const save = useFormSave(["km"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Km yaz · ${vehicle.plate}`}
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={km !== ""}
      error={save.error}
      onSubmit={async () => {
        setMissing(km === "");
        if (km === "") return;
        const isDone = await save.run(async () => {
          const { suspicious } = await call<{ suspicious: boolean }>(
            "vehicles.meter.record",
            { vehicle: vehicle.id, km: Number(km) }
          );
          if (suspicious)
            toast.warning("Bu km öncekilerle uyuşmuyor.", {
              description:
                "Şüpheli olarak kaydedildi; doğruysa Bakım sekmesinde onaylayın.",
            });
          else toast.success("Km kaydedildi.");
        });
        if (isDone) onSaved();
      }}
      size="compact"
      testId="meter-dialog"
    >
      <Field
        label="Km"
        isRequired
        error={isMissing && km === "" ? "Km'yi yazın." : save.fieldError("km")}
        hint={
          vehicle.km === null
            ? "Göstergede yazan km."
            : `Son km ${vehicle.km.toLocaleString("tr")}.`
        }
      >
        {(props) => (
          <WholeNumberInput {...props} unit="km" value={km} onChange={setKm} />
        )}
      </Field>
    </WriteFormDialog>
  );
};

export type { Plan, Vehicle };
export { MeterDialog, PlanDialog, SendDialog, UpkeepDialog };
