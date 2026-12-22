import { todayIso } from "@handijitcom/app-kit";
import {
  useNavigation,
  WholeNumberInput,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  RecordListSettings,
  useCompanySettings,
  useEngine,
  useLoad,
  useSettingsForm,
} from "@handijitcom/app-kit/program-react";
import type { SettingsSectionState } from "@handijitcom/app-kit/program-react";
import {
  EXTRA_PER,
  LISTING_MARKS,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type { Season } from "@handijitcom/engine-trip-fleet-and-rental";
import {
  Alert,
  Button,
  Checkbox,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  Input,
  Textarea,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { Fragment, useState } from "react";

import { act, labelIn, moneyText } from "../kit";
import type { Page } from "../kit";
import type { Route } from "../routes";

type ClassRow = {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly min_driver_age: number;
  readonly min_licence_years: number;
  readonly deposit_amount: number | null;
  readonly vehicle_count: number;
  readonly active: boolean;
};
type ExtraRow = {
  readonly id: string;
  readonly name: string;
  readonly per: string;
  readonly sale_price: number | null;
  readonly active: boolean;
};

const used = <
  Row extends { readonly active: boolean },
>(): DataTableColumn<Row> => ({
  key: "active",
  label: "Kullanımda",
  render: (row) => (row.active ? "Evet" : "Hayır"),
});

/** The settings of whole numbers, each with its question, unit and help. */
type NumberSetting = {
  readonly key: string;
  readonly label: string;
  readonly unit: string;
  readonly hint?: string;
};
const RENTAL_NUMBERS: readonly NumberSetting[] = [
  {
    key: "rental.graceMinutes",
    label: "Geç dönüşte ücretsiz süre",
    unit: "dakika",
    hint: "Bu süreyi aşmayan gecikme yeni gün sayılmaz. Tüketici kiralamasında 60 dakikanın altına inmez.",
  },
  {
    key: "rental.prepMinutes",
    label: "İki kiralama arası hazırlık",
    unit: "dakika",
    hint: "Araç dönünce bu süre dolmadan yeniden verilmez.",
  },
  {
    key: "rental.dailyKmLimit",
    label: "Günlük km sınırı",
    unit: "km",
    hint: "Araç sınıfında ayrı bir sınır yazılmadıysa bu geçerlidir.",
  },
];
const VEHICLE_NUMBERS: readonly NumberSetting[] = [
  {
    key: "vehicles.docWarnDays",
    label: "Evrak bitişini kaç gün önce göster",
    unit: "gün",
    hint: "Muayene, trafik sigortası ve kasko Bugün ekranında bu kadar önceden görünür.",
  },
  {
    key: "upkeep.intervalMonths",
    label: "Yeni bakım planında kaç ayda bir",
    unit: "ay",
  },
  {
    key: "upkeep.intervalKm",
    label: "Yeni bakım planında kaç km'de bir",
    unit: "km",
  },
];
const STOCK_NUMBERS: readonly NumberSetting[] = [
  {
    key: "stock.agingDays",
    label: "Stok günü eşiği",
    unit: "gün",
    hint: "Bundan uzun bekleyen araç Bugün'de ve listede kırmızı görünür.",
  },
];

type NumberForm = Readonly<Record<string, string>>;

const NumberFields = ({
  fields,
  form,
  errors,
  onChange,
}: {
  readonly fields: readonly NumberSetting[];
  readonly form: NumberForm | null;
  readonly errors: Readonly<Record<string, string>>;
  readonly onChange: (form: NumberForm) => void;
}): ReactElement => (
  <FormGrid>
    {fields.map(({ key, label, unit, hint }) => (
      <FormGridItem key={key} span={6}>
        <Field
          label={label}
          error={errors[key]}
          {...(hint === undefined ? {} : { hint })}
        >
          {(props) => (
            <WholeNumberInput
              {...props}
              unit={unit}
              value={form?.[key] ?? ""}
              onChange={(value) => onChange({ ...form, [key]: value })}
            />
          )}
        </Field>
      </FormGridItem>
    ))}
  </FormGrid>
);

const missingNumbers = (
  fields: readonly NumberSetting[],
  form: NumberForm
): Record<string, string> =>
  Object.fromEntries(
    fields
      .filter(({ key }) => form[key] === "")
      .map(({ key }) => [key, "Bir sayı yazın."])
  );

/** A section that is only numbers. */
const useNumberSettings = (
  fields: readonly NumberSetting[]
): SettingsSectionState => {
  const settings = useSettingsForm<NumberForm>({
    keys: fields.map(({ key }) => key),
    read: (values) =>
      Object.fromEntries(
        fields.map(({ key }) => [key, String(values[key] ?? "")])
      ),
    write: (form) =>
      Object.fromEntries(fields.map(({ key }) => [key, Number(form[key])])),
    check: (form) => missingNumbers(fields, form),
  });
  return {
    isDirty: settings.isDirty,
    isSaving: settings.isSaving,
    onSave: settings.save,
    content: (
      <NumberFields
        fields={fields}
        form={settings.form}
        errors={settings.errors}
        onChange={settings.setForm}
      />
    ),
  };
};
const useRentalSettings = (): SettingsSectionState =>
  useNumberSettings(RENTAL_NUMBERS);
const useVehicleSettings = (): SettingsSectionState =>
  useNumberSettings(VEHICLE_NUMBERS);

/** Firma: app-kit's section, and the dealer's licence number the papers print. */
const useFirmSettings = (): SettingsSectionState => {
  const company = useCompanySettings();
  const licence = useSettingsForm<{ readonly no: string }>({
    keys: ["company.licenceNo"],
    read: (values) => ({ no: String(values["company.licenceNo"] ?? "") }),
    write: ({ no }) => ({ "company.licenceNo": no }),
  });
  return {
    isDirty: company.isDirty || licence.isDirty,
    isSaving: company.isSaving || licence.isSaving,
    onSave: async () => {
      if (company.isDirty) await company.onSave();
      if (licence.isDirty) await licence.save();
    },
    content: (
      <FormGrid>
        <FormGridItem span={12}>{company.content}</FormGridItem>
        <FormGridItem span={6}>
          <Field
            label="Yetki belgesi no"
            hint="Taşıt tanıtım kartında ve taşıt teslim belgesinde yazar."
            error={licence.errors["company.licenceNo"]}
          >
            {(props) => (
              <Input
                {...props}
                value={licence.form?.no ?? ""}
                onChange={(event) =>
                  licence.setForm({ no: event.target.value })
                }
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    ),
  };
};

/** Stok araçlar: when a vehicle has waited too long, and the text a listing is made of. */
const useStockSettings = (): SettingsSectionState => {
  const key = "stock.listingText";
  const settings = useSettingsForm<NumberForm>({
    keys: [...STOCK_NUMBERS.map((field) => field.key), key],
    read: (values) =>
      Object.fromEntries(
        Object.entries(values).map(([name, value]) => [
          name,
          String(value ?? ""),
        ])
      ),
    write: (form) => ({
      "stock.agingDays": Number(form["stock.agingDays"]),
      [key]: form[key],
    }),
    check: (form) => missingNumbers(STOCK_NUMBERS, form),
  });
  return {
    isDirty: settings.isDirty,
    isSaving: settings.isSaving,
    onSave: settings.save,
    content: (
      <FormGrid>
        <FormGridItem span={12}>
          <NumberFields
            fields={STOCK_NUMBERS}
            form={settings.form}
            errors={settings.errors}
            onChange={settings.setForm}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <Field
            label="İlan metni"
            hint={`Araçtan doldurulan alanlar: ${LISTING_MARKS.map((mark) => `{${mark}}`).join(" ")}. Boş olan alan ilana yazılmaz.`}
            error={settings.errors[key]}
          >
            {(props) => (
              <Textarea
                {...props}
                rows={8}
                value={settings.form?.[key] ?? ""}
                onChange={(event) =>
                  settings.setForm({
                    ...settings.form,
                    [key]: event.target.value,
                  })
                }
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    ),
  };
};

/** Araç sınıfları: what a renter books; the ready list is one press while there is none. */
const ClassSettings = (): ReactElement => {
  const { call, term, lower } = useEngine();
  const [round, setRound] = useState(0);
  const count = useLoad(
    () => call<Page<ClassRow>>("rates.vehicle-class:list", { limit: 1 }),
    [round]
  );
  const reload = (): void => setRound((value) => value + 1);
  return (
    <>
      {count.data?.total === 0 && (
        <Alert
          tone="info"
          action={
            <WriteButton
              variant={UIVariant.SECONDARY}
              size={UISize.XSMALL}
              onClick={() =>
                void act(async () => {
                  await call("rates.setup");
                  toast.success("Hazır sınıflar ve ek kalemler eklendi.");
                  reload();
                })
              }
            >
              Hazır listeyi ekle
            </WriteButton>
          }
        >
          Ekonomi, Orta, Üst, SUV ve Ticari sınıflarıyla başlayabilirsiniz;
          sonra hepsini değiştirebilirsiniz.
        </Alert>
      )}
      <RecordListSettings<ClassRow>
        key={round}
        record="vehicle_class"
        label={term("vehicleClass.plural")}
        addLabel={`${term("vehicleClass")} ekle`}
        emptyMessage={`Henüz ${lower("vehicleClass")} yok.`}
        onChanged={count.reload}
        columns={[
          {
            key: "name",
            label: "Ad",
            isAlwaysVisible: true,
            render: (row) => row.name,
          },
          { key: "code", label: "Kod", render: (row) => row.code },
          {
            key: "driver",
            label: "Sürücü",
            render: (row) =>
              `${String(row.min_driver_age)} yaş, ${String(row.min_licence_years)} yıl ehliyet`,
          },
          {
            key: "deposit",
            label: "Depozito",
            isMoney: true,
            render: (row) => moneyText(row.deposit_amount) ?? "–",
          },
          {
            key: "vehicles",
            label: "Araç",
            isNumeric: true,
            render: (row) => row.vehicle_count,
          },
          used<ClassRow>(),
        ]}
      />
    </>
  );
};

/** Ek kalemler: what is added to a rental, by the day or once. */
const ExtraSettings = (): ReactElement => {
  const { term, lower } = useEngine();
  return (
    <RecordListSettings<ExtraRow>
      record="rental_extra_item"
      label={term("extra.plural")}
      addLabel={`${term("extra")} ekle`}
      emptyMessage={`Henüz ${lower("extra")} yok.`}
      columns={[
        {
          key: "name",
          label: "Ad",
          isAlwaysVisible: true,
          render: (row) => row.name,
        },
        {
          key: "per",
          label: "Birim",
          render: (row) => labelIn(EXTRA_PER, row.per) ?? "–",
        },
        {
          key: "price",
          label: "Fiyat",
          isMoney: true,
          render: (row) =>
            row.sale_price === null || row.sale_price === 0
              ? "–"
              : moneyText(Math.round(row.sale_price / 100)),
        },
        used<ExtraRow>(),
      ]}
    />
  );
};

const KEY = "rates.seasons";
type SeasonForm = readonly Season[];

const isYearly = ({ from }: Season): boolean => from.length === 5;
/** A season's day as a date field takes it: a yearly one is shown in this year. */
const dateOf = (day: string): string =>
  day.length === 5 ? `${todayIso().slice(0, 4)}-${day}` : day;
const dayOf = (date: string, yearly: boolean): string =>
  yearly ? date.slice(5) : date;

/** Fiyatlar: the way to the price list, and the seasons it has lines for. */
const usePriceSettings = (): SettingsSectionState => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const settings = useSettingsForm<SeasonForm>({
    keys: [KEY],
    read: (values) => (values[KEY] ?? []) as SeasonForm,
    write: (seasons) => ({ [KEY]: seasons }),
  });
  const classes = useLoad(
    () => call<Page<unknown>>("rates.vehicle-class:list", { limit: 1 }),
    []
  );
  const seasons = settings.form ?? [];
  const change = (index: number, patch: Partial<Season>): void =>
    settings.setForm(
      seasons.map((season, at) =>
        at === index ? { ...season, ...patch } : season
      )
    );
  const errorOf = (index: number, field: string): string | undefined =>
    settings.errors[`${KEY}.${String(index)}.${field}`];
  return {
    isDirty: settings.isDirty,
    isSaving: settings.isSaving,
    onSave: settings.save,
    content: (
      <FormGrid>
        <FormGridItem span={12}>
          <Alert
            tone="info"
            action={
              <Button
                variant={UIVariant.SECONDARY}
                size={UISize.XSMALL}
                disabled={classes.data?.total === 0}
                onClick={() => navigation.navigate({ view: "prices" })}
              >
                Fiyat listesini aç
              </Button>
            }
          >
            {classes.data?.total === 0
              ? "Fiyat yazmadan önce Araç sınıfları bölümünden sınıfları ekleyin."
              : "Günlük fiyatlar sınıfa, sezona ve kiralama süresine göre yazılır."}
          </Alert>
        </FormGridItem>
        {seasons.map((season, index) => (
          <Fragment key={season.code}>
            <FormGridItem span={3}>
              <Field label="Sezon" error={errorOf(index, "name")}>
                {(props) => (
                  <Input
                    {...props}
                    value={season.name}
                    onChange={(event) =>
                      change(index, { name: event.target.value })
                    }
                  />
                )}
              </Field>
            </FormGridItem>
            <FormGridItem span={3}>
              <Field label="İlk gün" error={errorOf(index, "from")}>
                {(props) => (
                  <DateField
                    {...props}
                    value={season.from === "" ? "" : dateOf(season.from)}
                    onChange={(event) =>
                      change(index, {
                        from: dayOf(event.target.value, isYearly(season)),
                      })
                    }
                  />
                )}
              </Field>
            </FormGridItem>
            <FormGridItem span={3}>
              <Field label="Son gün" error={errorOf(index, "to")}>
                {(props) => (
                  <DateField
                    {...props}
                    value={season.to === "" ? "" : dateOf(season.to)}
                    onChange={(event) =>
                      change(index, {
                        to: dayOf(event.target.value, isYearly(season)),
                      })
                    }
                  />
                )}
              </Field>
            </FormGridItem>
            <FormGridItem span={3}>
              <div className="trip-season-end">
                <Checkbox
                  label="Her yıl"
                  checked={isYearly(season)}
                  onChange={(event) => {
                    const yearly = event.target.checked;
                    change(index, {
                      from: dayOf(dateOf(season.from), yearly),
                      to: dayOf(dateOf(season.to), yearly),
                    });
                  }}
                />
                <WriteButton
                  variant={UIVariant.SECONDARY}
                  size={UISize.XSMALL}
                  aria-label={`${season.name} sezonunu kaldır`}
                  onClick={() =>
                    settings.setForm(seasons.filter((_, at) => at !== index))
                  }
                >
                  Kaldır
                </WriteButton>
              </div>
            </FormGridItem>
          </Fragment>
        ))}
        <FormGridItem span={12}>
          <WriteButton
            variant={UIVariant.SECONDARY}
            onClick={() =>
              settings.setForm([
                ...seasons,
                {
                  code: crypto.randomUUID().slice(0, 8),
                  name: "",
                  from: "06-15",
                  to: "09-15",
                },
              ])
            }
          >
            Sezon ekle
          </WriteButton>
        </FormGridItem>
      </FormGrid>
    ),
  };
};

export {
  ClassSettings,
  ExtraSettings,
  useFirmSettings,
  usePriceSettings,
  useRentalSettings,
  useStockSettings,
  useVehicleSettings,
};
