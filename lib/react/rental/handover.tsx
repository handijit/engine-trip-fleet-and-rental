import {
  NewRecordPage,
  PatternState,
  PhotoDropZone,
  SignatureField,
  useNavigation,
  WriteFormDialog,
  useOnScreen,
} from "@handijitcom/app-kit/react";
import type { PhotoItem } from "@handijitcom/app-kit/react";
import {
  sayError,
  useEngine,
  useLoad,
  useFormSave,
} from "@handijitcom/app-kit/program-react";
import { DamageEditor } from "@handijitcom/domain-vehicle/react";
import type { VehicleBody } from "@handijitcom/domain-vehicle";
import {
  omit,
  SETTING_DEFAULTS,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  Alert,
  Button,
  Checkbox,
  ChipGroup,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  useLanding,
  attachPhotos,
  ChoiceField,
  kmText,
  moneyText,
  refusedFields,
  TextField,
  useAttachments,
} from "../kit";
import { marksOf } from "../parts/damage";
import type { Damage, Drafts } from "../parts/damage";
import { useFirmSettings } from "../pages/settings-sections";
import type { Route } from "../routes";
import { AFTER_RETURN, LookFields, NO_LOOK } from "./look";
import type { AfterReturn, Look } from "./look";
import type { Line, Rental, Slip } from "./types";

type GivenAs = "electronic" | "paper";
const COPIES = [
  { value: "paper", label: "Basılı" },
  { value: "electronic", label: "Elektronik" },
] as const;

/** Nüsha: how the renter got their copy; from then on the papers no longer change. */
const CopyField = ({
  value,
  onChange,
  error,
  hint,
}: {
  readonly value: GivenAs | null;
  readonly onChange: (value: GivenAs | null) => void;
  readonly error?: string | undefined;
  readonly hint?: string;
}): ReactElement => (
  <Field
    label="Kiracının nüshası nasıl verildi?"
    error={error}
    {...(hint === undefined ? {} : { hint })}
  >
    {({ id }) => (
      <ChipGroup<GivenAs>
        id={id}
        label="Kiracının nüshası nasıl verildi?"
        options={[...COPIES]}
        value={value}
        onChange={onChange}
      />
    )}
  </Field>
);

/** İmzala ve ver: a slip written before, signed or given now; it and the contract are final then. */
const SignDialog = ({
  slip,
  kind,
  onClose,
  onDone,
}: {
  readonly slip: Slip;
  readonly kind: "in" | "out";
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call, print } = useEngine();
  const [signature, setSignature] = useState<string | null>(null);
  const [givenAs, setGivenAs] = useState<GivenAs | null>("paper");
  const save = useFormSave(["signature", "givenAs"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${kind === "out" ? "Teslim" : "İade"} belgesini ${slip.isSigned ? "ver" : "imzalat"}`}
      description="İmzalanan ya da verilen belge ve sözleşme değişmez."
      submitLabel={slip.isSigned ? "Verildi" : "İmzalandı"}
      isSubmitting={save.isSaving}
      isDirty={signature !== null}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("rental.handover.sign", {
            handover: slip.id,
            signature,
            givenAs,
          })
        );
        if (!isDone) return;
        toast.success(slip.isSigned ? "Belge verildi." : "Belge imzalandı.", {
          action: {
            label: "Yazdır",
            onClick: () =>
              void print({ output: "handover-slip", record: slip.id }),
          },
        });
        onDone();
      }}
      size="standard"
      testId="sign-dialog"
    >
      {!slip.isSigned && (
        <SignatureField
          label="Kiracının imzası"
          hint="Kâğıtta imzalatıyorsanız boş bırakın."
          error={save.fieldError("signature")}
          onChange={setSignature}
        />
      )}
      <CopyField
        value={givenAs}
        onChange={setGivenAs}
        error={save.fieldError("givenAs")}
      />
    </WriteFormDialog>
  );
};

/** Firma bilgileri: what the consumer's contract lacks of the company, written without leaving the handover. */
const FirmDialog = ({
  rental,
  missing,
  onClose,
  onSaved,
}: {
  readonly rental: string;
  readonly missing: readonly string[];
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const firm = useFirmSettings();
  const [lacking, setLacking] = useState(missing);
  const save = useFormSave();
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Firma bilgileri"
      description={`Kiracıya verilen sözleşmede yazar. Eksik: ${lacking.join(", ")}.`}
      submitLabel="Kaydet"
      isSubmitting={save.isSaving || firm.isSaving}
      isDirty={firm.isDirty}
      error={save.error}
      onSubmit={async () => {
        let left: readonly string[] = lacking;
        const isDone = await save.run(async () => {
          if (firm.isDirty) await firm.onSave();
          left = (
            await call<Rental>("rental.contract.detail", { contract: rental })
          ).companyMissing;
        });
        if (!isDone) return;
        setLacking(left);
        if (left.length === 0) onSaved();
      }}
      size="standard"
      testId="firm-dialog"
    >
      {firm.content}
    </WriteFormDialog>
  );
};

type Start = {
  readonly rental: Rental;
  readonly line: Line;
  readonly damage: Damage;
  readonly checklist: readonly string[];
};
type Form = {
  readonly at: string;
  readonly look: Look;
  readonly items: readonly {
    readonly name: string;
    readonly isThere: boolean;
  }[];
  readonly note: string;
  readonly isClean: boolean;
  readonly isLeft: boolean;
  readonly leftAt: string;
  readonly vehicleStatus: AfterReturn;
  readonly drafts: Drafts;
  readonly photos: readonly PhotoItem[];
  readonly signature: string | null;
  readonly givenAs: GivenAs | null;
  readonly isDepositSkipped: boolean;
};

const HandoverForm = ({
  kind,
  start: { rental, line, damage, checklist },
}: {
  readonly kind: "in" | "out";
  readonly start: Start;
}): ReactElement => {
  const { call, print } = useEngine();
  const files = useAttachments();
  const navigation = useNavigation<Route>();
  const land = useLanding();
  const isHere = useOnScreen();
  const isBack = kind === "in";
  const [isDamaged, setDamaged] = useState(false);
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const [isDirty, setDirty] = useState(false);
  const [form, setForm] = useState<Form>(() => ({
    at: rental.now,
    look: { ...NO_LOOK, km: isBack ? null : line.km },
    items: checklist.map((name) => ({
      name,
      // What was not there at the handover is not looked for on the way back.
      isThere: isBack
        ? (line.out?.checklist.find((item) => item.name === name)?.isThere ??
          true)
        : true,
    })),
    note: "",
    isClean: true,
    isLeft: false,
    leftAt: "",
    vehicleStatus: "available",
    drafts: [],
    photos: [],
    signature: null,
    givenAs: null,
    isDepositSkipped: false,
  }));
  const [lacking, setLacking] = useState<readonly string[]>(
    isBack ? [] : rental.companyMissing
  );
  const [isWritingFirm, setWritingFirm] = useState(false);
  const isDepositLacking =
    !isBack && rental.money.depositAsked > 0 && rental.money.held === 0;
  const set = (patch: Partial<Form>): void => {
    setDirty(true);
    setForm((current) => ({ ...current, ...patch }));
  };
  const back = (): void =>
    navigation.navigate({ view: "rental", id: rental.id, tab: "handover" });
  const save = async (): Promise<void> => {
    const { look } = form;
    let written: { readonly handover: string; readonly isClosed?: boolean };
    try {
      written = await call(`rental.handover.${kind}`, {
        contract: rental.id,
        at: form.at,
        km: look.km,
        isKmSure: look.isKmSure,
        fuel: look.fuel,
        checklist: form.items,
        note: form.note,
        marks: marksOf(form.drafts),
        ...(isBack
          ? {
              isClean: form.isClean,
              leftAt: form.isLeft ? form.leftAt : null,
              vehicleStatus: form.vehicleStatus,
            }
          : { isDepositSkipped: form.isDepositSkipped }),
      });
    } catch (cause) {
      const refused = refusedFields(cause);
      if (refused !== null && isHere()) setErrors(refused);
      throw cause;
    }
    const { handover: slip, isClosed = false } = written;
    // The vehicle is given from here on: a photo or a signature that fails is said, and is done
    // on the rental's page.
    await attachPhotos(
      files,
      { type: TRIP_RECORD_TYPES.handover, id: slip },
      form.photos
    );
    if (form.givenAs !== null || form.signature !== null)
      try {
        await call("rental.handover.sign", {
          handover: slip,
          signature: form.signature,
          givenAs: form.givenAs,
        });
      } catch (cause) {
        toast.error(`İmza yazılamadı: ${sayError(cause)}`);
      }
    toast.success(
      isBack
        ? `${line.plate} iade alındı.${isClosed ? " Fark, borç ve teminat yok; kiralama kapandı." : ""}`
        : `${line.plate} teslim edildi.`,
      {
        action: {
          label: "Belgesini yazdır",
          onClick: () => void print({ output: "handover-slip", record: slip }),
        },
      }
    );
    land(
      isBack && !isClosed
        ? { view: "return", id: rental.id }
        : { view: "rental", id: rental.id },
      "replace"
    );
  };
  const validate = (): string | null => {
    const found: Record<string, string> = {
      ...(form.at === ""
        ? { at: isBack ? "İade zamanını yazın." : "Teslim zamanını yazın." }
        : {}),
      ...(form.look.km === null ? { km: "Km'yi yazın." } : {}),
      ...(form.look.fuel === null ? { fuel: "Yakıtı seçin." } : {}),
      ...(isDepositLacking && !form.isDepositSkipped
        ? {
            isDepositSkipped:
              "Teminat alınmadı. Yine de teslim ediyorsanız işaretleyin.",
          }
        : {}),
      ...(form.isLeft && form.leftAt === ""
        ? { leftAt: "Bırakıldığı zamanı yazın." }
        : {}),
    };
    // The km's own refusal stays with its box until the number changes.
    setErrors(
      form.look.isKmSure && errors["km"] !== undefined
        ? { ...found, km: errors["km"] }
        : found
    );
    if (Object.keys(found).length > 0) return "İşaretli alanları doldurun.";
    if (lacking.length === 0) return null;
    setWritingFirm(true);
    return "Önce firma bilgilerini tamamlayın.";
  };
  return (
    <>
      <NewRecordPage
        title={`${isBack ? "İade al" : "Teslim et"} · ${line.plate}`}
        saveLabel={isBack ? "İade al" : "Teslim et"}
        isDirty={isDirty}
        validate={validate}
        onSave={save}
        onCancel={back}
        hasMoreProblem={["leftAt", "note"].some(
          (field) => errors[field] !== undefined
        )}
        more={
          <FormGrid>
            {isBack && (
              <>
                <FormGridItem span={6}>
                  <ChoiceField<AfterReturn>
                    label="Araç bundan sonra"
                    options={AFTER_RETURN}
                    value={form.vehicleStatus}
                    onChange={(vehicleStatus) => set({ vehicleStatus })}
                  />
                </FormGridItem>
                <FormGridItem span={12}>
                  <Checkbox
                    label="Araç kimse yokken bırakıldı"
                    hint="Süre, bırakıldığı anda biter."
                    checked={form.isLeft}
                    onChange={(event) => set({ isLeft: event.target.checked })}
                  />
                </FormGridItem>
                {form.isLeft && (
                  <FormGridItem span={6}>
                    <Field
                      label="Bırakıldığı zaman"
                      isRequired
                      error={errors["leftAt"]}
                    >
                      {(props) => (
                        <DateField
                          {...props}
                          type="datetime-local"
                          value={form.leftAt}
                          onChange={(event) =>
                            set({ leftAt: event.target.value })
                          }
                        />
                      )}
                    </Field>
                  </FormGridItem>
                )}
              </>
            )}
            <FormGridItem span={12}>
              <TextField
                label="Not"
                rows={3}
                value={form.note}
                error={errors["note"]}
                hint="Belgeye basılır."
                onChange={(note) => set({ note })}
              />
            </FormGridItem>
          </FormGrid>
        }
        testId="handover"
      >
        {lacking.length > 0 && (
          <Alert tone="warning">
            {`Sözleşme için firma bilgisi eksik: ${lacking.join(", ")}.`}{" "}
            <Button
              type="button"
              variant={UIVariant.SECONDARY}
              size={UISize.XSMALL}
              onClick={() => setWritingFirm(true)}
            >
              Şimdi yaz
            </Button>
          </Alert>
        )}
        <FormGrid>
          <FormGridItem span={6}>
            <Field
              label={isBack ? "İade zamanı" : "Teslim zamanı"}
              isRequired
              error={errors["at"]}
            >
              {(props) => (
                <DateField
                  {...props}
                  type="datetime-local"
                  value={form.at}
                  onChange={(event) => set({ at: event.target.value })}
                />
              )}
            </Field>
          </FormGridItem>
        </FormGrid>
        <LookFields
          look={form.look}
          errors={errors}
          kmHint={
            isBack
              ? `Teslimde ${kmText(line.out?.km) ?? "–"}`
              : line.km === null
                ? undefined
                : `Son okunan ${kmText(line.km) as string}`
          }
          onChange={(look) => {
            if (look.km !== form.look.km) setErrors((said) => omit(said, "km"));
            set({ look });
          }}
        >
          {isBack && (
            <FormGridItem span={12}>
              <Checkbox
                label="Araç temiz döndü"
                checked={form.isClean}
                onChange={(event) => set({ isClean: event.target.checked })}
              />
            </FormGridItem>
          )}
          {isDepositLacking && (
            <FormGridItem span={12}>
              <Checkbox
                label="Teminat alınmadı, yine de teslim et"
                hint={`Bu sınıfta ${moneyText(rental.money.depositAsked) as string} teminat istenir.`}
                checked={form.isDepositSkipped}
                error={errors["isDepositSkipped"]}
                onChange={(event) => {
                  setErrors((said) => omit(said, "isDepositSkipped"));
                  set({ isDepositSkipped: event.target.checked });
                }}
              />
            </FormGridItem>
          )}
        </LookFields>
        <fieldset className="trip-checks">
          <legend>{isBack ? "Araçla dönenler" : "Araçla verilenler"}</legend>
          {form.items.map((item, at) => (
            <Checkbox
              key={item.name}
              label={item.name}
              checked={item.isThere}
              onChange={(event) =>
                set({
                  items: form.items.map((each, place) =>
                    place === at
                      ? { ...each, isThere: event.target.checked }
                      : each
                  ),
                })
              }
            />
          ))}
          {form.items.length === 0 && (
            <p>
              Liste boş; Araçlar › Kontrol listesi&apos;nden ekleyebilirsiniz.
            </p>
          )}
        </fieldset>

        {isDamaged ? (
          <DamageEditor
            body={damage.body}
            known={damage.marks}
            value={form.drafts}
            onChange={(drafts) => set({ drafts })}
          />
        ) : (
          <div className="trip-row-actions">
            <Button
              type="button"
              variant={UIVariant.SECONDARY}
              onClick={() => {
                setDamaged(true);
              }}
            >
              Hasar ekle
            </Button>
            {damage.marks.length > 0 && (
              <span className="trip-hint">{`Bilinen ${String(damage.marks.length)} hasar kayıtlı.`}</span>
            )}
          </div>
        )}
        {files !== null && (
          <PhotoDropZone
            photos={form.photos}
            onChange={(photos) => set({ photos })}
          />
        )}
        <SignatureField
          label="Kiracının imzası"
          hint="Kâğıtta imzalatıyorsanız boş bırakın."
          onChange={(signature) => set({ signature })}
        />
        <CopyField
          value={form.givenAs}
          onChange={(givenAs) => {
            setErrors((said) => omit(said, "givenAs"));
            set({ givenAs });
          }}
          error={errors["givenAs"]}
          hint="Elden verdiyseniz seçin. Belgeyi yazdırınca ya da PDF kaydedince verildi sayılır."
        />
      </NewRecordPage>
      {isWritingFirm && (
        <FirmDialog
          rental={rental.id}
          missing={lacking}
          onClose={() => setWritingFirm(false)}
          onSaved={() => {
            setLacking([]);
            setWritingFirm(false);
          }}
        />
      )}
    </>
  );
};

/** Teslim et / İade al: the vehicle as it is given or as it comes back, and its signed slip. */
const HandoverPage = ({
  id,
  kind,
}: {
  readonly id: string;
  readonly kind: "in" | "out";
}): ReactElement => {
  const { call } = useEngine();
  const load = useLoad(async (): Promise<Start> => {
    const rental = await call<Rental>("rental.contract.detail", {
      contract: id,
    });
    const line = rental.lines.at(-1) as Line;
    const [damage, settings] = await Promise.all([
      call<Damage>("vehicles.damage.read", { vehicle: line.vehicle }),
      call<Record<string, { value: readonly string[] }>>("core.settings.get", {
        keys: ["rental.checklist"],
      }),
    ]);
    return {
      rental,
      line,
      damage: { ...damage, body: damage.body ?? (line.body as VehicleBody) },
      checklist:
        settings["rental.checklist"]?.value ??
        SETTING_DEFAULTS["rental.checklist"],
    };
  }, [id]);
  return (
    <PatternState
      isLoading={load.data === null && load.error === null}
      error={load.error}
      onRetry={load.reload}
    >
      {load.data !== null && <HandoverForm kind={kind} start={load.data} />}
    </PatternState>
  );
};

export { HandoverPage, SignDialog };
