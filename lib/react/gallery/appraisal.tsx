import {
  ContentCard,
  PatternState,
  RecordPage,
  Reference,
  TableCard,
  useNavigation,
  Wizard,
  useOnScreen,
} from "@handijitcom/app-kit/react";
import {
  useEngine,
  useLoad,
  ReasonDialog,
} from "@handijitcom/app-kit/program-react";
import {
  createRecordClient,
  RecordRefusal,
  rowOf,
} from "@handijitcom/app-kit/records";
import type { DamageItem, VehicleBody } from "@handijitcom/domain-vehicle";
import {
  DamageEditor,
  DamageList,
  DamageSketch,
} from "@handijitcom/domain-vehicle/react";
import {
  APPRAISAL,
  APPRAISAL_PURPOSES,
  APPRAISAL_STATE_TONES,
  APPRAISAL_STATES,
  APPRAISAL_STEPS,
  BODIES,
  omit,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  ChipGroup,
  DataTable,
  Field,
  FormGrid,
  formatMoney,
  StatusBadge,
  toast,
  TotalsList,
} from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { AskFirst } from "../dialogs/confirm";
import { customerBox } from "../dialogs/customer";
import {
  useLanding,
  dayText,
  Fact,
  kmText,
  labelIn,
  moneyText,
  plusDays,
  TextField,
  useOpen,
} from "../kit";
import { FilesTab } from "../parts/files";
import type { Drafts } from "../parts/damage";
import { isBlank, missingOf, RecordFields } from "../parts/fields";
import type { Errors, Values } from "../parts/fields";
import { listTab, TabbedList } from "../parts/list";
import type { AppraisalsTab, Route } from "../routes";
import { todayIso } from "@handijitcom/app-kit";
import { readOnlyAs } from "../parts/record-table";

type Appraisal = Values & {
  readonly id: string;
  readonly version: number;
  readonly code: string;
  readonly customer: string;
  readonly customer_name: string;
  readonly purpose: string;
  readonly plate: string | null;
  readonly vin: string | null;
  readonly title: string;
  readonly km: number | null;
  readonly body: string | null;
  readonly findings: string | null;
  readonly asked_price: number | null;
  readonly offered_price: number | null;
  readonly valid_until: string;
  readonly note: string | null;
  readonly state: string;
  readonly deal: string | null;
  readonly stock_vehicle: string | null;
};
type Earlier = {
  readonly id: string;
  readonly code: string;
  readonly customer: string;
  readonly offered: number | null;
  readonly km: number | null;
  readonly status: string;
  readonly day: string;
};

const findingsOf = (row: Pick<Appraisal, "findings">): readonly DamageItem[] =>
  JSON.parse(row.findings ?? "[]") as DamageItem[];

const stateBadge = (state: string): ReactElement => (
  <StatusBadge tone={APPRAISAL_STATE_TONES[state] ?? "neutral"}>
    {labelIn(APPRAISAL_STATES, state)}
  </StatusBadge>
);

const columns: readonly DataTableColumn<Appraisal>[] = [
  { key: "code", label: "No", render: (row) => row.code },
  {
    key: "title",
    label: "Araç",
    isAlwaysVisible: true,
    render: (row) => [row.plate, row.title].filter(Boolean).join(" · "),
  },
  {
    key: "customer",
    label: "Kimden",
    isAlwaysVisible: true,
    render: (row) => row.customer_name,
  },
  {
    key: "purpose",
    label: "Ne için",
    render: (row) => labelIn(APPRAISAL_PURPOSES, row.purpose),
  },
  {
    key: "valid_until",
    label: "Geçerli",
    render: (row) => dayText(row.valid_until),
  },
  {
    key: "state",
    label: "Durum",
    render: (row) => stateBadge(row.state),
  },
  {
    key: "asked_price",
    label: "İstenen",
    isMoney: true,
    render: (row) => moneyText(row.asked_price) ?? "–",
  },
  {
    key: "offered_price",
    label: "Verilen",
    isMoney: true,
    isAlwaysVisible: true,
    render: (row) => moneyText(row.offered_price) ?? "–",
  },
];

const EMPTY_TEXTS: Readonly<Record<AppraisalsTab, string>> = {
  open: "Açık değerlendirme yok.",
  accepted: "Stoğa alınan değerlendirme yok.",
  rejected: "Reddedilen değerlendirme yok.",
  expired: "Süresi dolan değerlendirme yok.",
};

/** Alım ve takas: the vehicles offered to the gallery and what each was valued at. */
const AppraisalsPage = ({
  tab,
}: {
  readonly tab?: AppraisalsTab;
}): ReactElement => {
  const navigation = useNavigation<Route>();
  const add = {
    label: "Araç değerlendir",
    isNew: true,
    onClick: () => navigation.navigate({ view: "appraisal", id: null }),
  };
  return (
    <TabbedList
      title="Alım ve takas"
      tab={tab}
      onTab={(id) =>
        navigation.replace({ view: "appraisals", tab: id as AppraisalsTab })
      }
      primaryAction={add}
      tabs={APPRAISAL_STATES.map(({ value, label }) =>
        listTab<Appraisal>({
          id: value,
          label,
          channel: "stock.appraisal",
          filters: { state: [value] },
          noun: "değerlendirme",
          placeholder: "Plaka, marka ya da müşteri",
          columns,
          isClosed: ({ status }) => status !== "open",
          onOpen: ({ id }) => navigation.navigate({ view: "appraisal", id }),
          empty: {
            title: EMPTY_TEXTS[value],
            description:
              "Satılmak ya da takas edilmek istenen araca verdiğiniz değer burada durur.",
            ...(value === "open" ? { action: add } : {}),
          },
        })
      )}
      testId="appraisals"
    />
  );
};

/** What the same plate was worth before, whoever brought it. */
const EarlierTable = ({
  plate,
  except,
}: {
  readonly plate: string | null;
  readonly except: string | null;
}): ReactElement | null => {
  const { call } = useEngine();
  const open = useOpen();
  const load = useLoad(
    () =>
      isBlank(plate)
        ? Promise.resolve([])
        : call<readonly Earlier[]>("stock.appraisal.history", {
            plate,
            except,
          }),
    [plate, except]
  );
  if ((load.data?.length ?? 0) === 0) return null;
  return (
    <TableCard title="Bu plakanın önceki değerlendirmeleri">
      <DataTable<Earlier>
        label="Önceki değerlendirmeler"
        rows={[...(load.data ?? [])]}
        getRowKey={(row) => row.id}
        columns={readOnlyAs("log", [
          {
            key: "day",
            label: "Tarih",
            isAlwaysVisible: true,
            render: (row) => (
              <Reference
                text={dayText(row.day)}
                onOpen={open("appraisal", row.id)}
              />
            ),
          },
          { key: "who", label: "Kimden", render: (row) => row.customer },
          { key: "km", label: "Km", render: (row) => kmText(row.km) ?? "–" },
          {
            key: "status",
            label: "Durum",
            render: (row) => stateBadge(row.status),
          },
          {
            key: "offered",
            label: "Verilen",
            isMoney: true,
            isAlwaysVisible: true,
            render: (row) => moneyText(row.offered) ?? "–",
          },
        ])}
      />
    </TableCard>
  );
};

type Decision = "buy" | "reject" | "wait";
const DECISIONS = [
  { value: "wait", label: "Teklif verildi, bekliyor" },
  { value: "buy", label: "Stoğa alınacak" },
  { value: "reject", label: "Alınmayacak" },
] as const;

/** The days an offer stands unless the user says otherwise. */
const OFFER_DAYS = 7;

const AppraisalForm = ({
  row,
}: {
  readonly row: Appraisal | null;
}): ReactElement => {
  const { call, client } = useEngine();
  const navigation = useNavigation<Route>();
  const land = useLanding();
  const isHere = useOnScreen();
  const [values, setValues] = useState<Values>(
    () =>
      row ?? {
        purpose: "purchase",
        valid_until: plusDays(todayIso(), OFFER_DAYS),
      }
  );
  const [drafts, setDrafts] = useState<Drafts>(() =>
    row === null
      ? []
      : findingsOf(row).map((finding, at) => ({
          ...finding,
          key: String(at),
          id: null,
        }))
  );
  const [errors, setErrors] = useState<Errors>({});
  const [index, setIndex] = useState(0);
  const [isDirty, setDirty] = useState(false);
  const [decision, setDecision] = useState<Decision>("wait");
  const [why, setWhy] = useState("");
  // Kept so that a decision refused after the saving does not write the appraisal twice.
  const [saved, setSaved] = useState<{ id: string; version: number } | null>(
    row
  );
  const change = (next: Values, name: string): void => {
    setDirty(true);
    setValues(next);
    setErrors({ ...errors, [name]: undefined });
  };
  const check = (required: readonly string[]) => (): string | null => {
    const missing = missingOf(required, values);
    setErrors(missing);
    return Object.keys(missing).length === 0
      ? null
      : "İşaretli alanları doldurun.";
  };
  const save = async (): Promise<void> => {
    let id: string;
    try {
      const written = rowOf(
        await createRecordClient(APPRAISAL, client.answer).save({
          ...(saved === null ? {} : { id: saved.id, version: saved.version }),
          ...Object.fromEntries(
            [...APPRAISAL_STEPS.vehicle, ...APPRAISAL_STEPS.price].map(
              (name) => [name, values[name] ?? null]
            )
          ),
          findings: JSON.stringify(
            drafts.map((draft) => omit(draft, "key", "id", "version"))
          ),
        } as never)
      );
      ({ id } = written);
      setSaved({ id, version: Number(written["version"]) });
    } catch (cause) {
      if (!(cause instanceof RecordRefusal)) throw cause;
      const found: Errors = Object.fromEntries(
        cause.fields.map(({ field, message }) => [field, message])
      );
      const at = [
        APPRAISAL_STEPS.vehicle,
        ["findings"],
        APPRAISAL_STEPS.price,
      ].findIndex((names) => names.some((name) => found[name] !== undefined));
      if (at < 0 || !isHere()) throw cause;
      setErrors(found);
      setIndex(at);
      return;
    }
    if (decision === "reject") {
      await call("stock.appraisal.reject", { appraisal: id, note: why });
      toast.success("Değerlendirme reddedildi.");
    } else toast.success("Değerlendirme kaydedildi.");
    land(
      decision === "buy"
        ? { view: "stock-new", appraisal: id }
        : { view: "appraisal", id },
      "replace"
    );
  };
  const body = (values["body"] ?? null) as VehicleBody | null;
  return (
    <Wizard
      title={row === null ? "Araç değerlendir" : "Değerlendirmeyi düzenle"}
      stepIndex={index}
      onStepChange={setIndex}
      finishLabel={decision === "buy" ? "Kaydet ve stoğa al" : "Kaydet"}
      isDirty={isDirty}
      onCancel={() =>
        navigation.navigate(
          row === null
            ? { view: "appraisals" }
            : { view: "appraisal", id: row.id }
        )
      }
      onFinish={save}
      testId="appraisal-form"
      steps={[
        {
          id: "vehicle",
          label: "Araç",
          validate: check(["customer", "purpose", "make", "model"]),
          render: () => (
            <>
              <RecordFields
                record={APPRAISAL}
                names={APPRAISAL_STEPS.vehicle}
                values={values}
                errors={errors}
                renderers={{
                  customer: customerBox(
                    row === null
                      ? null
                      : { id: row.customer, name: row.customer_name }
                  ),
                }}
                onChange={change}
              />
              <EarlierTable
                plate={(values["plate"] ?? null) as string | null}
                except={row?.id ?? null}
              />
            </>
          ),
        },
        {
          id: "damage",
          label: "Hasar ve boya krokisi",
          render: () => (
            <DamageEditor
              body={body}
              value={drafts}
              onChange={(next) => {
                setDirty(true);
                setDrafts(next);
              }}
              withPaint
            />
          ),
        },
        {
          id: "price",
          label: "Fiyat",
          validate: check(["valid_until"]),
          render: () => (
            <RecordFields
              record={APPRAISAL}
              names={APPRAISAL_STEPS.price}
              values={values}
              errors={errors}
              onChange={change}
            />
          ),
        },
        {
          id: "decision",
          label: "Karar",
          render: () => (
            <>
              <TotalsList
                items={[
                  {
                    term: "Araç",
                    description: [
                      values["plate"],
                      values["make"],
                      values["model"],
                      values["model_year"],
                    ]
                      .filter((part) => !isBlank(part))
                      .join(" "),
                  },
                  {
                    term: "Krokide",
                    description:
                      drafts.length === 0
                        ? "İşaret yok"
                        : `${String(drafts.length)} işaret`,
                  },
                  {
                    term: "İstenen",
                    description:
                      moneyText(values["asked_price"] as number | null) ??
                      "Yazılmadı",
                  },
                  {
                    term: "Verilen değer",
                    description:
                      moneyText(values["offered_price"] as number | null) ??
                      "Yazılmadı",
                    isTotal: true,
                  },
                ]}
              />
              <Field label="Karar">
                {({ id }) => (
                  <ChipGroup<Decision>
                    id={id}
                    label="Karar"
                    options={DECISIONS.filter(
                      ({ value }) =>
                        // A vehicle taken in part payment comes with its sale.
                        value !== "buy" || values["purpose"] !== "tradein"
                    )}
                    value={decision}
                    onChange={(next) => {
                      if (next !== null) setDecision(next);
                    }}
                  />
                )}
              </Field>
              {decision === "reject" && (
                <TextField label="Neden" value={why} onChange={setWhy} />
              )}
            </>
          ),
        },
      ]}
    />
  );
};

/** One appraisal: the vehicle, its sketch, what was asked and offered, and what came of it. */
const AppraisalPage = ({
  id,
  isEditing = false,
}: {
  readonly id: string | null;
  readonly isEditing?: boolean;
}): ReactElement => {
  const { call, has, print } = useEngine();
  const navigation = useNavigation<Route>();
  const land = useLanding();
  const open = useOpen();
  const [dialog, setDialog] = useState<"reject" | "remove" | null>(null);
  const [round, setRound] = useState(0);
  const load = useLoad(
    () =>
      id === null
        ? Promise.resolve(null)
        : call<Appraisal>("stock.appraisal:get", id),
    [id, round]
  );
  const row = load.data;
  if (id === null) return <AppraisalForm row={null} />;
  if (isEditing)
    return (
      <PatternState
        isLoading={row === null && load.error === null}
        error={load.error}
        onRetry={load.reload}
      >
        {row !== null && <AppraisalForm row={row} />}
      </PatternState>
    );
  const isLive =
    row !== null && ["open", "expired"].includes(row.state) && !row.deal;
  const findings = row === null ? [] : findingsOf(row);
  const body = (row?.body ?? null) as VehicleBody | null;
  return (
    <>
      <RecordPage
        title={row === null ? "Değerlendirme" : (row.plate ?? row.title)}
        {...(row === null
          ? {}
          : {
              reference: row.code,
              status: {
                label: labelIn(APPRAISAL_STATES, row.state) ?? "",
                tone: APPRAISAL_STATE_TONES[row.state] ?? "neutral",
              },
              meta: [row.code, row.title, row.customer_name].join(" · "),
            })}
        back={{
          label: "Alım ve takas",
          onClick: () => navigation.navigate({ view: "appraisals" }),
        }}
        {...(isLive && row.purpose !== "tradein"
          ? {
              nextStep: {
                label: "Stoğa al",
                isWrite: true,
                onClick: () =>
                  navigation.navigate({ view: "stock-new", appraisal: id }),
              },
            }
          : {})}
        {...(isLive && row.purpose === "tradein"
          ? {
              nextStepHint:
                "Takas aracı, satışta seçilince ve satış teslim edilince stoğa girer.",
            }
          : {})}
        actions={[
          {
            id: "print",
            label: "Teklif formunu yazdır",
            onSelect: () =>
              void print({ output: "appraisal-form", record: id }),
          },
          ...(isLive
            ? [
                {
                  id: "edit",
                  label: "Düzenle",
                  isWrite: true,
                  onSelect: () =>
                    navigation.navigate({
                      view: "appraisal",
                      id,
                      isEditing: true,
                    }),
                },
                {
                  id: "reject",
                  label: "Reddet",
                  isWrite: true,
                  onSelect: () => setDialog("reject"),
                },
                {
                  id: "remove",
                  label: "Sil",
                  isWrite: true,
                  isDanger: true,
                  onSelect: () => setDialog("remove"),
                },
              ]
            : []),
        ]}
        isLoading={load.isLoading && row === null}
        error={load.error}
        onRetry={load.reload}
        testId="appraisal"
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content:
              row === null ? null : (
                <>
                  <ContentCard title="Değerlendirme">
                    <FormGrid>
                      <Fact label="Kimden">
                        <Reference
                          text={row.customer_name}
                          onOpen={open("customer", row.customer)}
                        />
                      </Fact>
                      <Fact label="Ne için">
                        {labelIn(APPRAISAL_PURPOSES, row.purpose)}
                      </Fact>
                      <Fact label="Geçerli">{dayText(row.valid_until)}</Fact>
                      <Fact label="Şasi no">{row.vin}</Fact>
                      <Fact label="Km">{kmText(row.km)}</Fact>
                      <Fact label="Gövde">{labelIn(BODIES, row.body)}</Fact>
                      <Fact label="İstenen">{moneyText(row.asked_price)}</Fact>
                      <Fact label="Verilen değer">
                        {row.offered_price === null
                          ? null
                          : formatMoney(row.offered_price)}
                      </Fact>
                      {row.deal !== null && (
                        <Fact label="Satış">
                          <Reference
                            text="Takas olduğu satışı aç"
                            onOpen={open("deal", row.deal)}
                          />
                        </Fact>
                      )}
                      {row.stock_vehicle !== null && (
                        <Fact label="Stok araç">
                          <Reference
                            text="Stoktaki aracı aç"
                            onOpen={open("stock-vehicle", row.stock_vehicle)}
                          />
                        </Fact>
                      )}
                      <Fact label="Not" span={12}>
                        {row.note}
                      </Fact>
                    </FormGrid>
                  </ContentCard>
                  <ContentCard title="Hasar ve boya">
                    <DamageSketch body={body} marks={findings} />
                    <DamageList body={body} marks={findings} />
                  </ContentCard>
                  <EarlierTable plate={row.plate} except={id} />
                </>
              ),
          },
          ...(has("attachments")
            ? [
                {
                  id: "files",
                  label: "Belgeler",
                  content: (
                    <FilesTab type={TRIP_RECORD_TYPES.appraisal} id={id} />
                  ),
                },
              ]
            : []),
        ]}
      />
      {dialog === "reject" && (
        <ReasonDialog
          title="Değerlendirmeyi reddet"
          submitLabel="Reddet"
          onClose={() => setDialog(null)}
          onSubmit={async (note) => {
            await call("stock.appraisal.reject", { appraisal: id, note });
            toast.success("Değerlendirme reddedildi.");
            setDialog(null);
            setRound(round + 1);
          }}
        />
      )}
      {dialog === "remove" && row !== null && (
        <AskFirst
          title="Değerlendirme silinsin mi?"
          description="Yanlış girilen değerlendirme içindir."
          confirmLabel="Sil"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await call("stock.appraisal:remove", { id, version: row.version });
            toast.success("Değerlendirme silindi.");
            land({ view: "appraisals" });
          }}
        />
      )}
    </>
  );
};

export { AppraisalPage, AppraisalsPage };
