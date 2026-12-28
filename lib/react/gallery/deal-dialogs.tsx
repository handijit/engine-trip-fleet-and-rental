import { todayIso } from "@handijitcom/app-kit";
import { WriteButton, WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  ProgramRecordDialog,
  useEngine,
  useFormSave,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  CREDIT_STATUSES,
  FORM_FIELDS,
  FRESH_REPORT,
  PURCHASE_DOCUMENTS,
  REPORT,
  REPORT_DATE,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  Alert,
  Checkbox,
  ChipGroup,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";
import { createPortal } from "react-dom";

import { customerBox } from "../dialogs/customer";
import { EndingDialog } from "../dialogs/ending";
import {
  ChoiceField,
  DayField,
  OFFER_DAYS,
  plusDays,
  TextField,
  WholeField,
} from "../kit";
import type { Named } from "../kit";
import type { FieldRenderer, Values } from "../parts/fields";
import { MissingPapers } from "../parts/files";
import { PickBox, pickBox, useFollowing } from "../parts/pick";
import type { Deal, DealDetail, DealFacts } from "./deal";
import { isByCredit } from "./deal";

/** The expert's report is asked for by law; the other papers may come after the vehicle. */
const REPORTS: readonly string[] = [REPORT, REPORT_DATE, FRESH_REPORT];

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
/** What the sale needs of the vehicle taken in part payment; its sketch waits on its own page. */
const TRADEIN_FIELDS: readonly string[] = [
  "customer",
  "plate",
  "make",
  "model",
  "model_year",
  "km",
  "offered_price",
];
const tradeinName = (row: Values): string =>
  [row["plate"], row["title"], row["customer_name"]]
    .filter(Boolean)
    .join(" · ");
/** The vehicle taken in part payment: one already appraised, or written on the spot. */
const TradeinBox = ({
  buyer,
  known,
  onChange,
  onPick,
  ...box
}: Pick<Parameters<FieldRenderer>[0], "control" | "label" | "value"> & {
  readonly known: Named | null;
  /** Whose vehicle a new one is, until said otherwise. */
  readonly buyer: Named | null;
  readonly onChange: (id: string | null) => void;
  readonly onPick: (row: Values | null) => void;
}): ReactElement => {
  const [added, setAdded] = useState<Named | null>(null);
  const [owner, setOwner] = useState<{ readonly of: Named | null } | null>(
    null
  );
  return (
    <span
      className="trip-picker"
      // Its submit is not the form's, in whose tree it stands for React.
      onSubmit={(event) => event.stopPropagation()}
    >
      <PickBox
        {...box}
        // One just written is the one chosen.
        key={added?.id ?? "known"}
        channel="stock.appraisal"
        filters={{ state: ["open", "expired"], purpose: ["tradein"] }}
        labelOf={tradeinName}
        known={added ?? known}
        onChange={onChange}
        onPick={onPick}
      />
      <WriteButton
        type="button"
        variant={UIVariant.SECONDARY}
        size={UISize.SMALL}
        onClick={() => setOwner({ of: buyer })}
      >
        Takas aracı ekle
      </WriteButton>
      {/* On the page itself: the browser stops the submit of a form that stands in another form. */}
      {owner !== null &&
        createPortal(
          <ProgramRecordDialog
            record="appraisal"
            fields={TRADEIN_FIELDS}
            initial={{
              purpose: "tradein",
              valid_until: plusDays(todayIso(), OFFER_DAYS),
              ...(owner.of === null ? {} : { customer: owner.of.id }),
            }}
            title="Takas aracı ekle"
            submitLabel="Ekle"
            renderField={{ customer: customerBox(owner.of) }}
            onClose={() => setOwner(null)}
            onSaved={(row) => {
              setOwner(null);
              setAdded({ id: row.id, name: tradeinName(row) });
              onPick(row);
              onChange(row.id);
            }}
            testId="tradein-dialog"
          />,
          document.body
        )}
    </span>
  );
};
const tradeinBox =
  (
    known: Named | null,
    buyer: Named | null,
    onPick: (row: Values | null) => void = () => undefined
  ): FieldRenderer =>
  ({ control, label, onChange, value }) => (
    <TradeinBox
      control={control}
      label={label}
      value={value}
      known={known}
      buyer={buyer}
      onChange={onChange}
      onPick={onPick}
    />
  );

/** The price of a sale, with a line under it when it is less than the vehicle cost the house. */
const useCostBox = (
  vehicle: string | null,
  draw: FieldRenderer
): {
  readonly box: FieldRenderer;
  readonly of: (row: Values | null) => void;
} => {
  const { call } = useEngine();
  // Undefined until another vehicle is chosen: the one it was opened for.
  const [picked, setPicked] = useState<Values | null | undefined>();
  const first = useLoad(
    () =>
      vehicle === null
        ? Promise.resolve(null)
        : call<Values>("stock.vehicle:get", vehicle),
    [vehicle]
  );
  const row = picked === undefined ? first.data : picked;
  const cost =
    row === null || row["ownership"] === "consignment"
      ? 0
      : Number(row["cost"] ?? 0);
  return {
    of: setPicked,
    box: (props) => {
      const { value } = props;
      return (
        <>
          {draw(props)}
          {typeof value === "number" && value > 0 && value < cost && (
            <span className="trip-hint" role="status">
              {`Maliyetin ${formatMoney((cost - value) as never)} altında.`}
            </span>
          )}
        </>
      );
    },
  };
};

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
  const cost = useCostBox(vehicle?.id ?? null, price.box);
  const [buying, setBuying] = useState(buyer ?? null);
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
          cost.of(row);
          if (vehicle === undefined) return;
          price.follow((row?.["list_price"] ?? null) as number | null);
          setName(row === null ? null : stockName(row));
        }),
        price: cost.box,
        buyer: customerBox(buyer ?? null, setBuying),
        tradein: tradeinBox(null, buying),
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
        tradein: tradeinBox(
          tradein,
          { id: deal.buyer, name: deal.buyer_name },
          (row) =>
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

/** Teslim et: the vehicle is given after the notary; what it waits for is completed here, at once. */
const DeliverDialog = ({
  deal,
  onClose,
  onDone,
}: DialogProps & { readonly deal: DealFacts }): ReactElement => {
  const { call, print } = useEngine();
  const detail = useLoad(
    () => call<DealDetail>("deals.detail", { deal: deal.id }),
    [deal.id]
  );
  const vehicle = detail.data?.vehicle ?? null;
  const missing = detail.data?.missing ?? [];
  const later = missing.filter((paper) => !REPORTS.includes(paper));
  const needsPaper =
    vehicle !== null &&
    vehicle.ownership !== "consignment" &&
    vehicle.purchaseDocument === null;
  const [day, setDay] = useState<string | null>(todayIso());
  const [notaryOn, setNotaryOn] = useState<string | null>(
    deal.notary_on !== null && deal.notary_on <= todayIso()
      ? deal.notary_on
      : todayIso()
  );
  // Undefined until it is typed: the km of the card.
  const [typed, setKm] = useState<number | null | undefined>();
  const km = typed === undefined ? (vehicle?.km ?? null) : typed;
  const [isKmSure, setKmSure] = useState(false);
  const [handed, setHanded] = useState("2 anahtar, ruhsat");
  const [paper, setPaper] = useState<string | null>(null);
  const [arePapersSkipped, setPapersSkipped] = useState(false);
  const save = useFormSave([
    "day",
    "notaryOn",
    "km",
    "handed",
    "purchaseDocument",
    "arePapersSkipped",
  ]);
  const kmError = save.fieldError("km");
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Teslim et · ${deal.plate}`}
      submitLabel="Teslim et"
      isSubmitting={save.isSaving}
      reads={[detail]}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("deals.deliver", {
              deal: deal.id,
              day,
              notaryOn,
              km,
              isKmSure,
              handed,
              purchaseDocument: paper,
              arePapersSkipped,
            }),
          [
            ...(needsPaper && paper === null
              ? [
                  {
                    field: "purchaseDocument",
                    message: "Aracı hangi belgeyle aldığınızı seçin.",
                  },
                ]
              : []),
            ...(later.length > 0 && !arePapersSkipped
              ? [
                  {
                    field: "arePapersSkipped",
                    message: `${later.join(" ve ")} eksik. Ekleyin ya da eksik teslim ettiğinizi işaretleyin.`,
                  },
                ]
              : []),
          ]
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
        {vehicle !== null && missing.length > 0 && (
          <FormGridItem span={12}>
            <MissingPapers
              title="Araç dosyasında eksik var"
              id={vehicle.id}
              missing={missing}
              onAdded={detail.reload}
            />
          </FormGridItem>
        )}
        {later.length > 0 && (
          <FormGridItem span={12}>
            <Checkbox
              label={`${later.join(" ve ")} eksik, yine de teslim et`}
              checked={arePapersSkipped}
              error={save.fieldError("arePapersSkipped")}
              onChange={(event) => setPapersSkipped(event.target.checked)}
            />
          </FormGridItem>
        )}
        {needsPaper && (
          <FormGridItem span={12}>
            <ChoiceField<string>
              label="Alış belgesi"
              isRequired
              options={PURCHASE_DOCUMENTS}
              value={paper}
              error={save.fieldError("purchaseDocument")}
              hint="Aracı alırken düzenlenen belge; satış faturasının KDV'si buna göre hesaplanır."
              onChange={setPaper}
            />
          </FormGridItem>
        )}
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
            onChange={(next) => {
              setKm(next);
              setKmSure(false);
            }}
            error={kmError}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          {kmError !== undefined || isKmSure ? (
            <Checkbox
              label="Km doğru, kontrol ettim"
              checked={isKmSure}
              onChange={(event) => setKmSure(event.target.checked)}
            />
          ) : null}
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
  taken,
  onClose,
  onDone,
}: DialogProps & {
  readonly deal: DealFacts;
  /** Everything taken for the sale. */
  readonly taken: number;
}): ReactElement => {
  const { call } = useEngine();
  return (
    <EndingDialog
      title={`Satışı iptal et · ${deal.plate}`}
      submitLabel="Satışı iptal et"
      paid={taken}
      cut={{ field: "reportFee", label: "Kesilecek ekspertiz ücreti" }}
      onClose={onClose}
      onEnd={async ({ cut: reportFee, ...ended }) => {
        await call("deals.cancel", { deal: deal.id, reportFee, ...ended });
        toast.success("Satış iptal edildi; araç yeniden stokta.");
        onDone();
      }}
      testId="cancel-deal-dialog"
    />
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
