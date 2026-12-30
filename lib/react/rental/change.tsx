import { WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  readAll,
  useEngine,
  useFormSave,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { discountName } from "@handijitcom/engine-trip-fleet-and-rental";
import {
  Alert,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  ChoiceField,
  kmText,
  MoneyField,
  moneyText,
  plusDays,
  TextField,
  wallText,
} from "../kit";
import { AFTER_RETURN, LookFields, NO_LOOK } from "./look";
import type { AfterReturn } from "./look";
import { DroppedTotal, standingTotal, typedForText } from "./typed-total";
import type { TypedTotal } from "./typed-total";
import type { Line, Rental } from "./types";

type ChangeProps = {
  readonly rental: Rental;
  readonly onClose: () => void;
  readonly onDone: () => void;
};

/** Uzat: another end, with the price the list gives for it; a sooner one takes a wrong one back. */
const ExtendDialog = ({
  rental,
  onClose,
  onDone,
}: ChangeProps): ReactElement => {
  const { call } = useEngine();
  const [endsAt, setEndsAt] = useState(
    () => `${plusDays(rental.endsAt.slice(0, 10), 1)}${rental.endsAt.slice(10)}`
  );
  const [typed, setTyped] = useState<TypedTotal | null>(null);
  const [reason, setReason] = useState("");
  const save = useFormSave(["endsAt", "total", "manualReason"]);
  const preview = useLoad(
    () =>
      endsAt !== rental.endsAt && endsAt > rental.startsAt
        ? call<{
            days: number;
            graceMinutes: number;
            /** Before the rental's discount. Null: the list has no price for these days. */
            gross: number | null;
            /** After it. */
            total: number | null;
            difference: number | null;
          }>("rental.extend.preview", { contract: rental.id, endsAt })
        : Promise.resolve(null),
    [endsAt]
  );
  const span = {
    startsAt: rental.startsAt,
    endsAt,
    graceMinutes: preview.data?.graceMinutes,
  };
  const listed =
    preview.data === null || preview.isLoading
      ? null
      : { days: preview.data.days, total: preview.data.gross };
  const standing = standingTotal(typed, span, listed);
  const total = standing ?? preview.data?.gross ?? null;
  const isChanged = standing !== null && standing !== preview.data?.gross;
  const discount =
    rental.discount === null
      ? ""
      : `; ${discountName(rental.discount).toLocaleLowerCase("tr")} bundan düşülür`;
  const isLong = rental.kind === "long_term";
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Uzat · ${rental.customer.name}`}
      description={`Şimdiki dönüş ${wallText(rental.endsAt)}. Yanlış uzattıysanız daha erken bir gün seçin.`}
      submitLabel={endsAt < rental.endsAt ? "Kısalt" : "Uzat"}
      isSubmitting={save.isSaving}
      isDirty={typed !== null || reason !== ""}
      reads={[preview]}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("rental.extend", {
            contract: rental.id,
            endsAt,
            total: isChanged ? standing : null,
            manualReason: isChanged ? reason : "",
          })
        );
        if (!isDone) return;
        toast.success(`Dönüş ${wallText(endsAt)} oldu.`);
        onDone();
      }}
      size="compact"
      testId="extend-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field
            label="Yeni dönüş"
            isRequired
            error={save.fieldError("endsAt")}
          >
            {(props) => (
              <DateField
                {...props}
                type="datetime-local"
                value={endsAt}
                onChange={(event) => setEndsAt(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        {!isLong && (
          <FormGridItem span={12}>
            <MoneyField
              label="Yeni toplam"
              isRequired
              value={total}
              error={save.fieldError("total")}
              onChange={(next) => {
                setTyped(
                  next === null
                    ? null
                    : { amount: next, startsAt: rental.startsAt, endsAt }
                );
                if (standing === null) setReason("");
              }}
              {...(preview.data === null
                ? {}
                : {
                    hint:
                      typedForText(typed, span, listed) ??
                      `${String(preview.data.days)} gün; ${
                        preview.data.difference === null
                          ? "liste fiyatı yok, tutarı yazın"
                          : `liste farkı ${moneyText(preview.data.difference) as string}`
                      }${discount}`,
                  })}
            />
          </FormGridItem>
        )}
        {preview.data !== null && (
          <FormGridItem span={12}>
            <DroppedTotal typed={typed} span={span} price={listed} />
          </FormGridItem>
        )}
        {isChanged && (
          <FormGridItem span={12}>
            <TextField
              label="Fiyat neden değişti? (isteğe bağlı)"
              value={reason}
              error={save.fieldError("manualReason")}
              onChange={setReason}
            />
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Araç değiştir: the first vehicle comes back and another goes out in its place. */
const SwapDialog = ({ rental, onClose, onDone }: ChangeProps): ReactElement => {
  const { call } = useEngine();
  const line = rental.lines.at(-1) as Line;
  const [vehicle, setVehicle] = useState<string | null>(null);
  // What was refused of one vehicle is not said of the next.
  const [sent, setSent] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [from, setFrom] = useState(NO_LOOK);
  const [to, setTo] = useState(NO_LOOK);
  const [after, setAfter] = useState<AfterReturn>("maintenance");
  const save = useFormSave([
    "vehicle",
    "reason",
    "from.km",
    "from.fuel",
    "to.km",
    "to.fuel",
  ]);
  const free = useLoad(
    () =>
      readAll<{
        id: string;
        plate: string;
        title: string;
        vehicle_class_name: string | null;
        km: number | null;
      }>(call, "vehicles.vehicle:list", { filters: { state: ["available"] } }),
    []
  );
  const rows = (free.data ?? []).filter(({ id }) => id !== line.vehicle);
  const chosen = rows.find(({ id }) => id === vehicle);
  const errorOf = (field: string): string | undefined =>
    sent === vehicle ? save.fieldError(field) : undefined;
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Araç değiştir · ${line.plate}`}
      submitLabel="Değiştir"
      isSubmitting={save.isSaving}
      isDirty={vehicle !== null || reason !== "" || from.km !== null}
      reads={[free]}
      error={save.error}
      onSubmit={async () => {
        setSent(vehicle);
        const isDone = await save.run(() =>
          call("rental.swap", {
            contract: rental.id,
            vehicle,
            reason,
            from: { ...from, vehicleStatus: after },
            to,
          })
        );
        if (!isDone) return;
        toast.success(`${chosen?.plate ?? "Araç"} verildi.`, {
          description: "İki aracın belgesi Teslim ve iade sekmesinde.",
        });
        onDone();
      }}
      size="standard"
      testId="swap-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <TextField
            label="Neden"
            isRequired
            value={reason}
            error={save.fieldError("reason")}
            placeholder="Arıza"
            onChange={setReason}
          />
        </FormGridItem>
      </FormGrid>
      <fieldset className="trip-driver">
        <legend>{`Dönen araç: ${line.plate}`}</legend>
        <LookFields
          look={from}
          onChange={setFrom}
          errors={{
            km: save.fieldError("from.km"),
            fuel: save.fieldError("from.fuel"),
          }}
          kmHint={`Teslimde ${kmText(line.out?.km) ?? "–"}`}
        />
        <ChoiceField<AfterReturn>
          label="Araç bundan sonra"
          options={AFTER_RETURN}
          value={after}
          onChange={setAfter}
        />
      </fieldset>
      <fieldset className="trip-driver">
        <legend>Verilen araç</legend>
        {free.data !== null && rows.length === 0 && (
          <Alert tone="warning">Şu anda müsait başka araç yok.</Alert>
        )}
        <ChoiceField<string>
          label="Araç"
          isRequired
          options={rows.map((row) => ({
            value: row.id,
            label: [row.plate, row.title, row.vehicle_class_name]
              .filter(Boolean)
              .join(" · "),
          }))}
          value={vehicle}
          error={errorOf("vehicle")}
          onChange={(id) => {
            setVehicle(id);
            const km = rows.find((row) => row.id === id)?.km ?? null;
            // A km said to be right was the other vehicle's.
            setTo({ ...to, km, isKmSure: false });
          }}
        />
        <LookFields
          look={to}
          onChange={setTo}
          errors={{ km: errorOf("to.km"), fuel: errorOf("to.fuel") }}
        />
      </fieldset>
    </WriteFormDialog>
  );
};

export { ExtendDialog, SwapDialog };
