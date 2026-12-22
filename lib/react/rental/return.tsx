import {
  Comparison,
  ContentCard,
  LeaveQuestion,
  Page,
  PatternState,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  useEngine,
  useLoad,
  useFormSave,
} from "@handijitcom/app-kit/program-react";
import type { DamageMark, VehicleBody } from "@handijitcom/domain-vehicle";
import { DamageList, DamageSketch } from "@handijitcom/domain-vehicle/react";
import {
  CHARGE_KINDS,
  EXPERT_REPORT,
  OUTSIDE_COVER,
  ROAD_KINDS,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  Alert,
  Button,
  FormGrid,
  FormGridItem,
  toast,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useEffect, useState } from "react";

import {
  ChoiceField,
  kmText,
  labelIn,
  MoneyField,
  moneyText,
  refusedFields,
  TextField,
  wallText,
} from "../kit";
import { FilesTab } from "../parts/files";
import type { Route } from "../routes";
import { fuelText } from "./look";
import type { Rental } from "./types";

type Look = { readonly at: string; readonly km: number; readonly fuel: number };
/** `rental.return.compare`. */
type Compared = {
  readonly driven: number;
  readonly lateMinutes: number;
  readonly days: number;
  readonly sides: readonly {
    readonly line: string;
    readonly plate: string;
    readonly body: VehicleBody | null;
    readonly out: Look;
    readonly in: Look;
    readonly damage: {
      readonly added: readonly DamageMark[];
      readonly kept: readonly DamageMark[];
    };
  }[];
  readonly differences: readonly {
    readonly kind: string;
    readonly text: string;
    readonly amount: number | null;
  }[];
  readonly isRegulated: boolean;
};
type Item = {
  readonly key: string;
  readonly kind: string;
  /** What the program found; an item the user adds has none. */
  readonly found: string | null;
  readonly amount: number | null;
  readonly note: string;
  readonly documentNo: string;
  readonly outsideCover: string;
};

const KINDS = CHARGE_KINDS.filter(
  ({ value }) => !ROAD_KINDS.some((road) => road.value === value)
);
const COVERS = [{ value: "", label: "Güvence kapsamında" }, ...OUTSIDE_COVER];
const isDamage = ({ kind }: Item): boolean =>
  kind === "damage" || kind === "value_loss";

/** One difference: what it is, what is asked for it and by which paper. */
const ItemFields = ({
  item,
  errors,
  onChange,
  onRemove,
}: {
  readonly item: Item;
  readonly errors: Readonly<Record<string, string | undefined>>;
  readonly onChange: (item: Item) => void;
  readonly onRemove?: () => void;
}): ReactElement => (
  <fieldset className="trip-driver">
    <legend>
      {[labelIn(CHARGE_KINDS, item.kind), item.found]
        .filter(Boolean)
        .join(" · ")}
    </legend>
    <FormGrid>
      {item.found === null && (
        <FormGridItem span={4}>
          <ChoiceField<string>
            label="Tür"
            options={KINDS}
            value={item.kind}
            onChange={(kind) => onChange({ ...item, kind })}
          />
        </FormGridItem>
      )}
      <FormGridItem span={4}>
        <MoneyField
          label="Kiracıdan istenecek"
          value={item.amount}
          error={errors["amount"]}
          hint="Boş bırakılırsa istenmez."
          onChange={(amount) => onChange({ ...item, amount })}
        />
      </FormGridItem>
      {isDamage(item) && (
        <FormGridItem span={4}>
          <ChoiceField<string>
            label="Güvence"
            options={COVERS}
            value={item.outsideCover}
            error={errors["outsideCover"]}
            onChange={(outsideCover) => onChange({ ...item, outsideCover })}
          />
        </FormGridItem>
      )}
      {(isDamage(item) || ["cleaning", "other"].includes(item.kind)) && (
        <FormGridItem span={4}>
          <TextField
            label="Belge no"
            value={item.documentNo}
            error={errors["documentNo"]}
            placeholder="Fatura ya da rapor no"
            onChange={(documentNo) => onChange({ ...item, documentNo })}
          />
        </FormGridItem>
      )}
      <FormGridItem span={12}>
        <TextField
          label="Açıklama"
          value={item.note}
          error={errors["note"]}
          onChange={(note) => onChange({ ...item, note })}
        />
      </FormGridItem>
    </FormGrid>
    {onRemove !== undefined && (
      <div>
        <Button type="button" variant={UIVariant.SECONDARY} onClick={onRemove}>
          Kalemi çıkar
        </Button>
      </div>
    )}
  </fieldset>
);

const lateText = (minutes: number): string =>
  minutes === 0
    ? "Zamanında"
    : `${String(Math.floor(minutes / 60))} saat ${String(minutes % 60)} dk geç`;

const ReturnForm = ({
  rental,
  compared,
}: {
  readonly rental: Rental;
  readonly compared: Compared;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const [items, setItems] = useState<readonly Item[]>(() =>
    compared.differences.map(({ kind, text, amount }, index) => ({
      key: String(index),
      kind,
      found: text,
      amount,
      note: text,
      documentNo: "",
      outsideCover: "",
    }))
  );
  const [cut, setCut] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const [isDirty, setDirty] = useState(false);
  const save = useFormSave();
  const [isClosed, setClosed] = useState(false);
  // Left once the draft is let go of, so that nothing is asked about what was just saved.
  useEffect(() => {
    if (isClosed)
      navigation.replace({ view: "rental", id: rental.id, tab: "account" });
  }, [isClosed, navigation, rental.id]);
  const change = (next: readonly Item[]): void => {
    setDirty(true);
    setErrors({});
    setItems(next);
  };
  const asked = items.filter(({ amount }) => (amount ?? 0) > 0);
  const total = asked.reduce((sum, { amount }) => sum + (amount ?? 0), 0);
  const back = (): void =>
    navigation.navigate({ view: "rental", id: rental.id });
  const submit = async (): Promise<void> => {
    const isDone = await save.run(async () => {
      try {
        await call("rental.return.close", {
          contract: rental.id,
          items: asked.map(
            ({ amount, documentNo, kind, note, outsideCover }) => ({
              kind,
              amount,
              note,
              documentNo,
              outsideCover,
            })
          ),
          rentCut: cut === null || cut === 0 ? null : { amount: cut, reason },
        });
      } catch (cause) {
        const refused = refusedFields(cause);
        if (refused !== null) {
          // Only what is asked for was sent: a refusal's place is among those.
          setErrors(
            Object.fromEntries(
              Object.entries(refused).map(([field, message]) => {
                const [list, place, name] = field.split(".");
                return list === "items"
                  ? [
                      `${asked[Number(place)]?.key ?? ""}.${name ?? "amount"}`,
                      message,
                    ]
                  : [field, message];
              })
            )
          );
        }
        throw cause;
      }
    });
    if (!isDone) return;
    setDirty(false);
    toast.success(
      total > 0
        ? `Farklar kapatıldı: ${moneyText(total) as string} kiracının hesabına yazıldı.`
        : "Farklar kapatıldı."
    );
    setClosed(true);
  };
  const hasDamage = items.some(isDamage);
  return (
    <Page
      title={`Farkları kapat · ${rental.customer.name}`}
      subtitle={`${rental.code} · ${compared.sides.map(({ plate }) => plate).join(", ")}`}
      layout="scroll"
      testId="return"
      footer={
        <>
          <Button type="button" variant={UIVariant.SECONDARY} onClick={back}>
            Vazgeç
          </Button>
          <WriteButton
            type="button"
            variant={UIVariant.PRIMARY}
            isLoading={save.isSaving}
            onClick={() => void submit()}
          >
            {total > 0
              ? `Farkları kapat (${moneyText(total) as string})`
              : "Farkları kapat"}
          </WriteButton>
        </>
      }
    >
      <LeaveQuestion isDirty={isDirty} />
      {save.error !== null && <Alert tone="danger">{save.error}</Alert>}
      {compared.sides.map((side) => {
        const { added, kept } = side.damage;
        const marks = [
          ...kept,
          ...added.map((mark) => ({ ...mark, isNew: true })),
        ];
        return (
          <ContentCard key={side.line} title={side.plate}>
            <Comparison
              label={`${side.plate}: teslim ve iade`}
              fields={[
                { key: "at", label: "Ne zaman" },
                { key: "km", label: "Km" },
                { key: "fuel", label: "Yakıt" },
              ]}
              sides={(
                [
                  ["out", "Teslimde"],
                  ["in", "İadede"],
                ] as const
              ).map(([id, title]) => ({
                id,
                title,
                values: {
                  at: wallText(side[id].at),
                  km: kmText(side[id].km),
                  fuel: fuelText(side[id].fuel),
                },
              }))}
            />
            {marks.length > 0 && (
              <>
                <DamageSketch body={side.body} marks={marks} />
                <DamageList body={side.body} marks={marks} />
              </>
            )}
          </ContentCard>
        );
      })}
      <ContentCard
        title="Kiracıya yansıtılacaklar"
        actions={
          <Button
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={() =>
              change([
                ...items,
                {
                  key: crypto.randomUUID(),
                  kind: "cleaning",
                  found: null,
                  amount: null,
                  note: "",
                  documentNo: "",
                  outsideCover: "",
                },
              ])
            }
          >
            Kalem ekle
          </Button>
        }
      >
        <p>
          {[
            `${compared.driven.toLocaleString("tr")} km yapıldı`,
            `${String(compared.days)} gün`,
            lateText(compared.lateMinutes),
          ].join(" · ")}
        </p>
        {items.length === 0 && <p>Fark bulunmadı.</p>}
        {hasDamage && compared.isRegulated && (
          <Alert tone="info">
            Tüketiciden güvence kapsamındaki hasar için ücret istenmez. Güvence
            dışındaysa nedenini seçin; eksper raporu bu sayfadan eklenir.
          </Alert>
        )}
        {items.map((item) => (
          <ItemFields
            key={item.key}
            item={item}
            errors={Object.fromEntries(
              Object.entries(errors).flatMap(([field, message]) =>
                field.startsWith(`${item.key}.`)
                  ? [[field.slice(item.key.length + 1), message]]
                  : []
              )
            )}
            onChange={(next) =>
              change(items.map((each) => (each.key === item.key ? next : each)))
            }
            {...(item.found === null
              ? {
                  onRemove: () =>
                    change(items.filter(({ key }) => key !== item.key)),
                }
              : {})}
          />
        ))}
      </ContentCard>
      {hasDamage && (
        <FilesTab
          type={TRIP_RECORD_TYPES.contract}
          id={rental.id}
          title="Eksper raporu"
          category={EXPERT_REPORT}
        />
      )}
      {rental.kind === "short" && (
        <ContentCard title="Kiradan indirim">
          <FormGrid>
            <FormGridItem span={4}>
              <MoneyField
                label="İndirim"
                value={cut}
                error={errors["rentCut.amount"]}
                hint="Erken dönen araç için; yoksa boş bırakın."
                onChange={(next) => {
                  setDirty(true);
                  setCut(next);
                }}
              />
            </FormGridItem>
            {(cut ?? 0) > 0 && (
              <FormGridItem span={6}>
                <TextField
                  label="Neden"
                  isRequired
                  value={reason}
                  error={errors["rentCut.reason"]}
                  onChange={setReason}
                />
              </FormGridItem>
            )}
          </FormGrid>
        </ContentCard>
      )}
    </Page>
  );
};

/** Farkları kapat: the vehicle as it left beside as it came, and what the renter owes for it. */
const ReturnPage = ({ id }: { readonly id: string }): ReactElement => {
  const { call } = useEngine();
  const load = useLoad(async () => {
    const [rental, compared] = await Promise.all([
      call<Rental>("rental.contract.detail", { contract: id }),
      call<Compared>("rental.return.compare", { contract: id }),
    ]);
    return { rental, compared };
  }, [id]);
  return (
    <PatternState
      isLoading={load.data === null && load.error === null}
      error={load.error}
      onRetry={load.reload}
    >
      {load.data !== null && <ReturnForm {...load.data} />}
    </PatternState>
  );
};

export { ReturnPage };
