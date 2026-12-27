import { todayIso } from "@handijitcom/app-kit";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  ProgramRecordDialog,
  useEngine,
  useFormSave,
} from "@handijitcom/app-kit/program-react";
import {
  CREDIT_STATUSES,
  FORM_FIELDS,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  Alert,
  ChipGroup,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { customerBox } from "../dialogs/customer";
import { DayField, MoneyField, TextField, WholeField } from "../kit";
import type { Named } from "../kit";
import type { FieldRenderer, Values } from "../parts/fields";
import { pickBox, useFollowing } from "../parts/pick";
import type { Deal, DealFacts } from "./deal";
import { isByCredit } from "./deal";

type DialogProps = {
  readonly onClose: () => void;
  readonly onDone: () => void;
};

const stockName = (row: Values): string =>
  `${String(row["plate"])} · ${String(row["title"])}`;
const vehicleBox = (
  known: Named | null,
  onPick: (row: Values | null) => void
): FieldRenderer =>
  pickBox({
    onPick,
    channel: "stock.vehicle",
    filters: { status: ["in_stock"] },
    labelOf: stockName,
    known,
  });
const tradeinBox = (
  known: Named | null,
  onPick: (row: Values | null) => void = () => undefined
): FieldRenderer =>
  pickBox({
    onPick,
    channel: "stock.appraisal",
    filters: { state: ["open", "expired"], purpose: ["tradein"] },
    labelOf: (row) =>
      [row["plate"], row["title"], row["customer_name"]]
        .filter(Boolean)
        .join(" · "),
    known,
  });

/** What is known of a new sale: its vehicle, or its buyer. */
type SaleStart = {
  readonly vehicle?: Named & { readonly price: number | null };
  readonly buyer?: Named;
};
/** Satış aç: a vehicle of the stock promised to a buyer. */
const NewDealDialog = ({
  start = {},
  onClose,
  onSaved,
}: {
  readonly start?: SaleStart;
  readonly onClose: () => void;
  readonly onSaved: (id: string) => void;
}): ReactElement => {
  const { vehicle, buyer } = start;
  const price = useFollowing(vehicle?.price ?? null);
  // The heading names the vehicle that is sold: the one chosen last.
  const [name, setName] = useState(vehicle?.name ?? null);
  return (
    <ProgramRecordDialog
      record="deal"
      fields={FORM_FIELDS.dealNew}
      initial={{
        ...(vehicle === undefined
          ? {}
          : { vehicle: vehicle.id, price: vehicle.price }),
        ...(buyer === undefined ? {} : { buyer: buyer.id }),
      }}
      title={name === null ? "Satış aç" : `Satış aç · ${name}`}
      submitLabel="Satışı aç"
      renderField={{
        vehicle: vehicleBox(vehicle ?? null, (row) => {
          // The list price came with the vehicle of the page; another one brings its own.
          if (vehicle === undefined) return;
          price.follow((row?.["list_price"] ?? null) as number | null);
          setName(row === null ? null : stockName(row));
        }),
        price: price.box,
        buyer: customerBox(buyer ?? null),
        tradein: tradeinBox(null),
      }}
      onClose={onClose}
      onSaved={(row) => {
        toast.success("Satış açıldı.");
        onSaved(String(row.id));
      }}
      testId="deal-dialog"
    />
  );
};

/** Satışı düzenle: its price, its ways of payment and its trade-in. */
const EditDealDialog = ({
  deal,
  tradein,
  onClose,
  onDone,
}: DialogProps & {
  readonly deal: Deal;
  readonly tradein: Named | null;
}): ReactElement => {
  const worth = useFollowing(deal.tradein_value);
  return (
    <ProgramRecordDialog
      record="deal"
      row={deal}
      fields={FORM_FIELDS.deal}
      title={`Satışı düzenle · ${deal.plate}`}
      renderField={{
        // The value is of the vehicle it was agreed for: another one is asked its own.
        tradein: tradeinBox(tradein, (row) =>
          worth.follow(
            row !== null && row["id"] === tradein?.id
              ? deal.tradein_value
              : null
          )
        ),
        tradein_value: worth.box,
      }}
      onClose={onClose}
      onSaved={() => {
        toast.success("Satış güncellendi.");
        onDone();
      }}
    />
  );
};

/** Kredi sonucu: what the bank said; approved, the sale goes on to the notary's day. */
const CreditDialog = ({
  deal,
  onClose,
  onDone,
}: DialogProps & { readonly deal: DealFacts }): ReactElement => {
  const { call } = useEngine();
  const [status, setStatus] = useState<string>("approved");
  const [notaryOn, setNotaryOn] = useState<string | null>(deal.notary_on);
  const save = useFormSave(["creditStatus", "notaryOn"]);
  const isApproved = status === "approved";
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Kredi sonucu · ${deal.buyer_name}`}
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("deals.stage", {
            deal: deal.id,
            stage: isApproved ? "notary" : "credit_pending",
            creditStatus: status,
            notaryOn,
          })
        );
        if (!isDone) return;
        toast.success("Kredi durumu kaydedildi.");
        onDone();
      }}
      size="compact"
      testId="credit-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field label="Kredi durumu" error={save.fieldError("creditStatus")}>
            {({ id }) => (
              <ChipGroup<string>
                id={id}
                label="Kredi durumu"
                options={[...CREDIT_STATUSES]}
                value={status}
                onChange={(next) => {
                  if (next !== null) setStatus(next);
                }}
              />
            )}
          </Field>
        </FormGridItem>
        {isApproved && (
          <FormGridItem span={12}>
            <Field
              label="Noter günü"
              hint="Belli değilse boş bırakın."
              error={save.fieldError("notaryOn")}
            >
              {(props) => (
                <DateField
                  {...props}
                  value={notaryOn ?? ""}
                  onChange={(event) => setNotaryOn(event.target.value || null)}
                />
              )}
            </Field>
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Teslim et: the vehicle is given after the notary; the debt and the shares are written. */
const DeliverDialog = ({
  deal,
  km: known,
  onClose,
  onDone,
}: DialogProps & {
  readonly deal: DealFacts;
  readonly km: number | null;
}): ReactElement => {
  const { call, print } = useEngine();
  const [day, setDay] = useState<string | null>(todayIso());
  const [notaryOn, setNotaryOn] = useState<string | null>(
    deal.notary_on !== null && deal.notary_on <= todayIso()
      ? deal.notary_on
      : todayIso()
  );
  const [km, setKm] = useState(known);
  const [handed, setHanded] = useState("2 anahtar, ruhsat");
  const save = useFormSave(["day", "notaryOn", "km", "handed"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Teslim et · ${deal.plate}`}
      submitLabel="Teslim et"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("deals.deliver", { deal: deal.id, day, notaryOn, km, handed })
        );
        if (!isDone) return;
        toast.success(`${deal.plate} teslim edildi.`, {
          action: {
            label: "Teslim belgesini yazdır",
            onClick: () =>
              void print({ output: "delivery-slip", record: deal.id }),
          },
        });
        onDone();
      }}
      size="standard"
      testId="deliver-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Alert tone="info">
            Satış noterde yapılır. Noter işlemi bittikten sonra teslim edin.
          </Alert>
        </FormGridItem>
        <FormGridItem span={6}>
          <DayField
            label="Noter günü"
            value={notaryOn}
            onChange={setNotaryOn}
            error={save.fieldError("notaryOn")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <DayField
            label="Teslim günü"
            value={day}
            onChange={setDay}
            error={save.fieldError("day")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <WholeField
            label="Km"
            suffix="km"
            value={km}
            onChange={setKm}
            error={save.fieldError("km")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <TextField
            label="Araçla verilenler"
            value={handed}
            onChange={setHanded}
            error={save.fieldError("handed")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** İptal et: the vehicle goes back on sale; only the report's fee may be kept. */
const CancelDealDialog = ({
  deal,
  advance,
  onClose,
  onDone,
}: DialogProps & {
  readonly deal: DealFacts;
  readonly advance: number;
}): ReactElement => {
  const { call } = useEngine();
  const [reason, setReason] = useState("");
  const [fee, setFee] = useState<number | null>(null);
  const save = useFormSave(["reason", "reportFee"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Satışı iptal et · ${deal.plate}`}
      submitLabel="Satışı iptal et"
      isSubmitting={save.isSaving}
      isDirty={reason !== "" || fee !== null}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("deals.cancel", {
            deal: deal.id,
            reason,
            reportFee: fee ?? 0,
          })
        );
        if (!isDone) return;
        toast.success("Satış iptal edildi; araç yeniden stokta.");
        onDone();
      }}
      size="compact"
      testId="cancel-deal-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <TextField
            label="Neden"
            rows={2}
            isRequired
            value={reason}
            error={save.fieldError("reason")}
            onChange={setReason}
          />
        </FormGridItem>
        {advance > 0 && (
          <FormGridItem span={12}>
            <MoneyField
              label="Kesilecek ekspertiz ücreti"
              value={fee}
              onChange={setFee}
              error={save.fieldError("reportFee")}
              hint={`Alınan kapora ${formatMoney(advance as never)}. Kesilmeyen kısmı alıcının sayfasından Ödeme yap ile iade edin.`}
            />
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

/** What a sale waits for before it goes to a stage: the dialog that asks it, or the reason not. */
const stepTo = (
  deal: DealFacts & Pick<Deal, "stage">,
  stage: string
): "credit" | "deliver" | "stage" | { readonly why: string } => {
  if (stage === "credit_pending")
    return isByCredit(deal)
      ? "stage"
      : { why: "Bu satışın ödeme yolunda kredi yok." };
  if (
    (stage === "notary" || stage === "delivered") &&
    isByCredit(deal) &&
    deal.credit_status !== "approved"
  )
    return "credit";
  return stage === "delivered" ? "deliver" : "stage";
};

export {
  CancelDealDialog,
  CreditDialog,
  DeliverDialog,
  EditDealDialog,
  NewDealDialog,
  stepTo,
};
export type { SaleStart };
