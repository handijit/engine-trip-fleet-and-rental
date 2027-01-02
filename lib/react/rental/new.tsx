import {
  NewRecordPage,
  PatternState,
  useNavigation,
  WriteButton,
  useOnScreen,
} from "@handijitcom/app-kit/react";
import {
  readAll,
  useEngine,
  useFormSave,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  COVER_KINDS,
  CUSTOMER,
  EXTRA_PER,
  FUEL_POLICIES,
  KM_LIMIT_MODES,
  RENTAL_KINDS,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  Alert,
  Button,
  Checkbox,
  ChipGroup,
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  QuantityStepper,
  ScaledInput,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useRef, useState } from "react";

import { AddCustomer } from "../dialogs/customer";
import type { CustomerCard } from "../dialogs/customer";
import { DiscountBox, useDiscounted } from "../dialogs/discount";
import {
  useLanding,
  act,
  ChoiceField,
  CustomerField,
  labelIn,
  MoneyField,
  moneyText,
  refusedFields,
  TextField,
  WholeField,
} from "../kit";
import { isBlank } from "../parts/fields";
import type { RentalStart, Route } from "../routes";
import { RangeFields } from "./ask";
import { draftFromRental, draftFromReservation, draftFromStart } from "./draft";
import type { Booking, Draft } from "./draft";
import { DriverFields, driverOf, missingOfDriver } from "./drivers";
import type { Driver, Eligibility } from "./drivers";
import { DroppedTotal, standingTotal, typedForText } from "./typed-total";
import type { Rental } from "./types";

type ClassPlace = {
  readonly id: string;
  readonly name: string;
  readonly vehicleCount: number;
  readonly free: number;
  readonly total: number | null;
};
type Extra = {
  readonly id: string;
  readonly name: string;
  readonly per: string;
  readonly sale_price: number;
};
/** `rental.contract.preview`. */
type Preview = {
  readonly days: number;
  readonly graceMinutes: number;
  readonly quote: {
    readonly tier: string;
    readonly rental: number;
    readonly extras: readonly {
      readonly name: string;
      readonly amount: number;
    }[];
    readonly total: number;
  } | null;
  readonly isRegulated: boolean;
  readonly kmLimit: number;
  readonly extraKmPrice: number | null;
  readonly deposit: number;
  readonly depositMost: number | null;
};
/** Who a reservation was taken for, while they have no card. */
type Contact = {
  readonly name: string;
  readonly phone: string;
  readonly idNo: string | null;
};

/** The fields of the closed section: a refusal of one opens it. */
const MORE_FIELDS: ReadonlySet<string> = new Set([
  "pickupPlace",
  "returnPlace",
  "extras",
  "coverDeductible",
  "specialTerms",
]);

/** Whether a driver still is as the program wrote them. */
const isUntouched = (driver: Driver, seated: Driver | null): boolean =>
  driver.key === seated?.key &&
  driver.customer?.id === seated.customer?.id &&
  driver.facts === seated.facts &&
  driver.overrideReason === "";

const RentalForm = ({
  initial,
  contact,
}: {
  readonly initial: Draft;
  readonly contact: Contact | null;
}): ReactElement => {
  const { call, term } = useEngine();
  const navigation = useNavigation<Route>();
  const land = useLanding();
  const isHere = useOnScreen();
  const [draft, setDraft] = useState(initial);
  // The renter just chosen, until their card is read.
  const [asked, setAsked] = useState<string | null>(null);
  // The renter put among the drivers by the program: untouched, they go with the renter.
  const [seated, setSeated] = useState<Driver | null>(
    initial.id === null ? (initial.drivers[0] ?? null) : null
  );
  // What the limits said of each driver, by its key.
  const checked = useRef(new Map<string, Eligibility | null>());
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const opening = useFormSave();
  const set = (patch: Partial<Draft>, ...more: (keyof Draft)[]): void => {
    setDraft((current) => ({ ...current, ...patch }));
    const touched = [...Object.keys(patch), ...more];
    setErrors((current) =>
      Object.fromEntries(
        Object.entries(current).filter(
          ([field]) => !touched.includes(field.split(".")[0] as string)
        )
      )
    );
  };
  const {
    drivers,
    endsAt,
    except,
    extras,
    isConsumer,
    kind,
    kmLimitMode,
    priceClass,
    startsAt,
    vehicle,
    vehicleClass,
  } = draft;
  const isRange = startsAt !== "" && endsAt > startsAt;
  const isLong = kind === "long_term";

  const classes = useLoad(
    () =>
      isRange
        ? call<readonly ClassPlace[]>("rental.availability.ask", {
            startsAt,
            endsAt,
            ...(except === null ? {} : { except }),
          })
        : Promise.resolve([]),
    [startsAt, endsAt]
  );
  const vehicles = useLoad(async () => {
    if (!isRange || vehicleClass === null) return null;
    const { vehicles: free } = await call<{
      vehicles: readonly { id: string; plate: string; title: string }[];
    }>("rental.availability.check", {
      vehicleClass,
      startsAt,
      endsAt,
      ...(except === null ? {} : { except }),
    });
    return free;
  }, [startsAt, endsAt, vehicleClass]);
  const list = useLoad(
    () =>
      readAll<Extra>(call, "rates.extra:list", { filters: { active: true } }),
    []
  );
  const chosen = Object.entries(extras)
    .filter(([, qty]) => qty > 0)
    .map(([extra, qty]) => ({ extra, qty }));
  const preview = useLoad(
    () =>
      isRange && priceClass !== null
        ? call<Preview>("rental.contract.preview", {
            vehicleClass: priceClass,
            startsAt,
            endsAt,
            extras: chosen,
            isConsumer,
          })
        : Promise.resolve(null),
    [startsAt, endsAt, priceClass, isConsumer, JSON.stringify(chosen)]
  );
  const quote = preview.data?.quote ?? null;
  const days = preview.data?.days ?? 0;
  // Those of the class or the dates before are nobody's choice.
  const free = vehicles.isLoading ? [] : (vehicles.data ?? []);
  // The first free vehicle is taken for one of the class asked for by its class alone.
  const given = vehicle ?? free[0]?.id ?? null;
  const card = useLoad(
    () =>
      given === null
        ? Promise.resolve(null)
        : call<{ casco_on: string | null }>("vehicles.vehicle:get", given),
    [given]
  );
  const kmLimit =
    draft.kmLimit ??
    (preview.data === null
      ? null
      : preview.data.kmLimit * (kmLimitMode === "total" ? days : 1));
  const extraKmPrice = draft.extraKmPrice ?? preview.data?.extraKmPrice ?? null;
  // A month's price is not of a number of days; a short rental's typed total is.
  const span = {
    startsAt,
    endsAt,
    graceMinutes: preview.data?.graceMinutes,
  };
  const typed =
    isLong || draft.total === null
      ? null
      : { amount: draft.total, ...draft.totalOf };
  const listed =
    preview.data === null || preview.isLoading
      ? null
      : { days, total: quote?.total ?? null };
  const total = isLong ? draft.total : standingTotal(typed, span, listed);
  const isChanged = !isLong && total !== null && total !== quote?.total;
  const price = total ?? (isLong ? null : (quote?.total ?? null));
  const net = useDiscounted(price, draft.discount);
  const coverKind =
    draft.coverKind ??
    ((card.data?.casco_on ?? "") >= endsAt.slice(0, 10) && endsAt !== ""
      ? "kasko"
      : null);
  const hasDeductible = coverKind === "kasko" && !isConsumer;

  const missing = (found: Readonly<Record<string, string | false>>) => {
    const said = Object.fromEntries(
      Object.entries(found).filter(([, message]) => message !== false)
    ) as Record<string, string>;
    setErrors(said);
    return Object.keys(said).length === 0
      ? null
      : "İşaretli alanları doldurun.";
  };
  const withRenter = (row: CustomerCard): void => {
    const isPerson = row.kind !== "company";
    const written = drivers.filter((driver) => !isUntouched(driver, seated));
    // A renter who is a person drives, until the drivers are written otherwise.
    const isDriving =
      isPerson &&
      !written.some(({ customer }) => customer?.id === row.id) &&
      (written.length < drivers.length ||
        written.every(({ customer }) => customer === null));
    const seat = isDriving ? driverOf(row) : null;
    setAsked(null);
    setSeated(seat);
    set({
      customer: { id: row.id, name: row.name },
      isConsumer: isPerson,
      drivers:
        seat === null
          ? written
          : [seat, ...written.filter(({ customer }) => customer !== null)],
    });
  };
  const renter = useLoad(
    () =>
      asked === null
        ? Promise.resolve(null)
        : call<CustomerCard>("party.account:get", asked),
    [asked]
  );
  if (asked !== null && renter.data?.id === asked) withRenter(renter.data);
  const setDriver = (key: string, next: Driver | null): void => {
    setDraft((current) => ({
      ...current,
      drivers: current.drivers.flatMap((driver) =>
        driver.key === key ? (next === null ? [] : [next]) : [driver]
      ),
    }));
    set({}, "drivers");
  };

  const save = async (): Promise<void> => {
    try {
      const { id, code } = await call<{ id: string; code: string }>(
        "rental.contract.save",
        {
          id: draft.id,
          ...(draft.version === null ? {} : { version: draft.version }),
          reservation: draft.reservation,
          customer: draft.customer?.id,
          kind,
          isConsumer,
          coverKind,
          coverDeductible: hasDeductible ? (draft.coverDeductible ?? 0) : 0,
          personalAccident: draft.personalAccident,
          vehicle: given,
          vehicleClass,
          priceClass,
          startsAt,
          endsAt,
          pickupPlace: draft.pickupPlace,
          returnPlace: draft.returnPlace,
          kmLimitMode,
          kmLimit: kmLimitMode === "unlimited" ? null : kmLimit,
          extraKmPrice,
          fuelPolicy: draft.fuelPolicy,
          extras: chosen,
          total: isLong || isChanged ? total : null,
          manualReason: draft.manualReason,
          discount: draft.discount,
          specialTerms: draft.specialTerms,
          drivers: drivers.map(({ customer, facts, overrideReason }) => ({
            customer: customer?.id,
            // An empty field is left to the card, which may already keep it.
            facts: Object.fromEntries(
              Object.entries(facts).filter(([, value]) => !isBlank(value))
            ),
            overrideReason,
          })),
        }
      );
      toast.success(`${code} kaydedildi.`);
      land(
        {
          view: "rental",
          id,
          isNew: draft.id === null && (preview.data?.deposit ?? 0) > 0,
        },
        "replace"
      );
    } catch (cause) {
      const refused = refusedFields(cause);
      if (refused !== null && isHere()) setErrors(refused);
      throw cause;
    }
  };

  const classOptions = (classes.data ?? []).map((row) => ({
    value: row.id,
    label: [
      row.name,
      row.free === 0 ? "boş araç yok" : `${String(row.free)} boş`,
      row.total === null ? null : formatMoney(row.total),
    ]
      .filter(Boolean)
      .join(" · "),
  }));
  const nameOfClass = (id: string | null): string =>
    classes.data?.find((row) => row.id === id)?.name ?? "";

  const validate = (): string | null =>
    missing({
      startsAt: startsAt === "" && "Alış zamanını yazın.",
      endsAt: !isRange && "Dönüş alıştan sonra olmalı.",
      priceClass: priceClass === null && "Araç sınıfını seçin.",
      vehicle: given === null && "Boş bir araç seçin.",
      total:
        (isLong ? (total ?? 0) === 0 : quote === null && total === null) &&
        (isLong ? "Aylık bedeli yazın." : "Bu sınıfın fiyatı yok; yazın."),
      kmLimit:
        kmLimitMode !== "unlimited" && kmLimit === null && "Km sınırını yazın.",
      coverKind: coverKind === null && "Güvencenin türünü seçin.",
      customer: draft.customer === null && "Kiracıyı seçin.",
      ...(drivers.length === 0 ? { drivers: "En az bir sürücü ekleyin." } : {}),
      ...Object.fromEntries(
        drivers.flatMap((driver, at) =>
          Object.entries(
            missingOfDriver(driver, checked.current.get(driver.key))
          ).map(([name, message]) => [`drivers.${String(at)}.${name}`, message])
        )
      ),
    });
  const deposit = preview.data?.deposit ?? 0;
  return (
    <NewRecordPage
      title={draft.id === null ? "Yeni kiralama" : "Kiralamayı düzenle"}
      saveLabel="Sözleşmeyi kaydet"
      isDirty={draft !== initial}
      reads={[classes, vehicles, list, preview, card, renter]}
      validate={validate}
      onSave={save}
      onCancel={() =>
        navigation.navigate(
          draft.id !== null
            ? { view: "rental", id: draft.id }
            : draft.reservation !== null
              ? { view: "reservation", id: draft.reservation }
              : { view: "rentals" }
        )
      }
      // Without a class there is no price yet: nothing is said rather than "0 gün".
      summary={
        isRange && preview.data !== null
          ? [
              `${String(days)} gün`,
              deposit === 0 ? null : `Teminat ${moneyText(deposit) as string}`,
              `${isLong ? "Aylık" : "Toplam"} ${moneyText(net ?? price ?? 0) as string}`,
            ]
              .filter(Boolean)
              .join(" · ")
          : undefined
      }
      moreLabel={`${term("extra.plural")} ve diğer koşullar`}
      hasMoreProblem={Object.keys(errors).some((field) =>
        MORE_FIELDS.has(field.split(".")[0] as string)
      )}
      more={
        <FormGrid>
          <FormGridItem span={12}>
            <Field label="Kiralama türü">
              {({ id }) => (
                <ChipGroup<Draft["kind"]>
                  id={id}
                  label="Kiralama türü"
                  options={[...RENTAL_KINDS]}
                  value={kind}
                  onChange={(next) => {
                    if (next !== null)
                      set({
                        kind: next,
                        total: null,
                        ...(next === "long_term"
                          ? { kmLimitMode: "total" as const, kmLimit: null }
                          : {}),
                      });
                  }}
                />
              )}
            </Field>
          </FormGridItem>
          {(list.data?.length ?? 0) > 0 && (
            <FormGridItem span={12}>
              <Field label={term("extra.plural")} error={errors["extras"]}>
                {() => (
                  <DataTable<Extra>
                    label={term("extra.plural")}
                    rows={list.data ?? []}
                    getRowKey={(row) => row.id}
                    columns={[
                      {
                        key: "name",
                        isWrapped: true,
                        label: "Ek kalem",
                        isAlwaysVisible: true,
                        render: (row) => row.name,
                      },
                      {
                        key: "price",
                        label: "Fiyat",
                        isMoney: true,
                        // The list's price: the rental's own is its total below.
                        readOnly: "page",
                        render: (row) =>
                          `${formatMoney(row.sale_price)} / ${(labelIn(EXTRA_PER, row.per) ?? "").toLocaleLowerCase("tr-TR")}`,
                      },
                      {
                        key: "qty",
                        label: "Adet",
                        isAlwaysVisible: true,
                        render: (row) => (
                          <QuantityStepper
                            size="sm"
                            label={`${row.name} adedi`}
                            min={0}
                            max={99}
                            value={extras[row.id] ?? 0}
                            onChange={(qty) =>
                              set({ extras: { ...extras, [row.id]: qty } })
                            }
                          />
                        ),
                      },
                    ]}
                  />
                )}
              </Field>
            </FormGridItem>
          )}
          <FormGridItem span={6}>
            <ChoiceField<string>
              label="Verilecek aracın sınıfı"
              options={(classes.data ?? []).map(({ id, name }) => ({
                value: id,
                label: name,
              }))}
              value={vehicleClass}
              hint={
                vehicleClass === priceClass
                  ? "Başka sınıftan araç verilirse fiyat değişmez."
                  : `${nameOfClass(priceClass)} fiyatıyla verilir.`
              }
              onChange={(next) => set({ vehicleClass: next, vehicle: null })}
            />
          </FormGridItem>
          <FormGridItem span={6}>
            <TextField
              label="Teslim yeri"
              value={draft.pickupPlace}
              onChange={(pickupPlace) => set({ pickupPlace })}
              placeholder="Ofis"
            />
          </FormGridItem>
          <FormGridItem span={6}>
            <TextField
              label="İade yeri"
              value={draft.returnPlace}
              onChange={(returnPlace) => set({ returnPlace })}
              placeholder="Ofis"
            />
          </FormGridItem>
          <FormGridItem span={6}>
            {hasDeductible ? (
              <MoneyField
                label="Kasko muafiyeti"
                value={draft.coverDeductible}
                error={errors["coverDeductible"]}
                hint="Yalnız ticari kiralamada yazılır; hasarda kiracıdan en çok bu tutar istenir."
                onChange={(coverDeductible) => set({ coverDeductible })}
              />
            ) : null}
          </FormGridItem>
          <FormGridItem span={6}>
            <ChoiceField<Draft["fuelPolicy"]>
              label="Yakıt"
              options={FUEL_POLICIES}
              value={draft.fuelPolicy}
              onChange={(fuelPolicy) => set({ fuelPolicy })}
            />
          </FormGridItem>
          <FormGridItem span={6}>
            <Checkbox
              label="Ferdi kaza sigortası var"
              checked={draft.personalAccident}
              onChange={(event) =>
                set({ personalAccident: event.target.checked })
              }
            />
          </FormGridItem>
          <FormGridItem span={12}>
            <TextField
              label="Özel şartlar"
              rows={3}
              value={draft.specialTerms}
              error={errors["specialTerms"]}
              placeholder="Araç yurt dışına çıkarılmaz."
              hint="Genel şartların yanına sözleşmeye basılır."
              onChange={(specialTerms) => set({ specialTerms })}
            />
          </FormGridItem>
        </FormGrid>
      }
      testId="rental-new"
    >
      {isRange &&
        !classes.isLoading &&
        classes.error === null &&
        (classes.data ?? []).every(
          ({ vehicleCount }) => vehicleCount === 0
        ) && (
          <Alert tone="info">
            {"Kiralamak için önce araç ekleyin. "}
            <Button
              type="button"
              variant={UIVariant.SECONDARY}
              size={UISize.XSMALL}
              onClick={() => navigation.navigate({ view: "vehicles" })}
            >
              Araçlara git
            </Button>
          </Alert>
        )}
      <FormGrid>
        <RangeFields
          range={{ startsAt, endsAt }}
          onChange={(range) =>
            set({ ...range, ...(initial.vehicle ? {} : { vehicle: null }) })
          }
          errorOf={(field) => errors[field]}
        />
        {/* Beside the dates that let go of it: the total itself is far below. */}
        {typed !== null && total === null && (
          <FormGridItem span={12}>
            <DroppedTotal typed={typed} span={span} price={listed} />
          </FormGridItem>
        )}
        <FormGridItem span={6}>
          <ChoiceField<string>
            label={term("vehicleClass")}
            isRequired
            options={classOptions}
            value={priceClass}
            error={errors["priceClass"] ?? errors["vehicleClass"]}
            hint="Boş araç sayısı ve tutar seçtiğiniz tarihlere göredir."
            onChange={(next) =>
              set({
                priceClass: next,
                vehicleClass: next,
                vehicle: null,
                total: null,
                kmLimit: null,
                extraKmPrice: null,
              })
            }
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <ChoiceField<string>
            label="Araç"
            isRequired
            options={free.map(({ id, plate, title }) => ({
              value: id,
              label: `${plate} · ${title}`,
            }))}
            value={free.some(({ id }) => id === given) ? given : null}
            error={errors["vehicle"]}
            hint={
              vehicleClass === null
                ? "Önce araç sınıfını seçin."
                : !vehicles.isLoading && vehicles.data?.length === 0
                  ? "Bu sınıfta o tarihlerde boş araç yok."
                  : undefined
            }
            onChange={(next) => set({ vehicle: next })}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <ChoiceField<NonNullable<Draft["coverKind"]>>
            label="Araç güvencesi"
            isRequired
            options={COVER_KINDS}
            value={coverKind}
            error={errors["coverKind"]}
            onChange={(next) => set({ coverKind: next })}
          />
        </FormGridItem>
      </FormGrid>
      <FormGrid>
        {contact !== null && draft.customer === null && (
          <FormGridItem span={12}>
            <Alert tone="info">
              {`Rezervasyon ${contact.name} adına; henüz kartı yok.`}{" "}
              <WriteButton
                type="button"
                variant={UIVariant.SECONDARY}
                size={UISize.XSMALL}
                isLoading={opening.isSaving}
                onClick={() =>
                  act(async () => {
                    withRenter(
                      await call<CustomerCard>(`${CUSTOMER.channel}:save`, {
                        kind: "person",
                        name: contact.name,
                        phone: contact.phone,
                        ...(contact.idNo === null
                          ? {}
                          : { id_no: contact.idNo }),
                      })
                    );
                  })
                }
              >
                Kartını aç
              </WriteButton>
            </Alert>
          </FormGridItem>
        )}
        <FormGridItem span={6}>
          <CustomerField
            label="Kiracı"
            isRequired
            value={draft.customer}
            error={errors["customer"]}
            onChange={(customer) => {
              set({ customer });
              setAsked(customer?.id ?? null);
            }}
          />
        </FormGridItem>
        <FormGridItem span={4}>
          <Field label="Kaydı yoksa">
            {() => <AddCustomer onAdded={withRenter} />}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Field
            label="Ne için kiralıyor?"
            hint="Tüketicide Araç Kiralama Yönetmeliği'nin km, teminat ve iptal sınırları uygulanır."
          >
            {({ id }) => (
              <ChipGroup<"business" | "consumer">
                id={id}
                label="Ne için kiralıyor?"
                options={[
                  { value: "consumer", label: "Kendisi için (tüketici)" },
                  { value: "business", label: "İşi için (ticari)" },
                ]}
                value={isConsumer ? "consumer" : "business"}
                onChange={(next) => {
                  if (next !== null) set({ isConsumer: next === "consumer" });
                }}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
      {drivers.map((driver, at) => (
        <DriverFields
          key={driver.key}
          driver={driver}
          title={at === 0 ? "Sürücü" : `Ek sürücü ${String(at)}`}
          vehicleClass={vehicleClass as string}
          pickupOn={startsAt.slice(0, 10)}
          errors={Object.fromEntries(
            Object.entries(errors).flatMap(([field, message]) => {
              const [list_, place, name] = field.split(".");
              return list_ === "drivers" &&
                place === String(at) &&
                name !== undefined
                ? [[name, message]]
                : [];
            })
          )}
          onChange={(next) => setDriver(driver.key, next)}
          onChecked={(answer) => checked.current.set(driver.key, answer)}
          {...(drivers.length > 1
            ? { onRemove: () => setDriver(driver.key, null) }
            : {})}
        />
      ))}
      {errors["drivers"] !== undefined && (
        <Alert tone="danger">{errors["drivers"]}</Alert>
      )}
      <div>
        <WriteButton
          type="button"
          variant={UIVariant.SECONDARY}
          onClick={() =>
            set({
              drivers: [
                ...drivers,
                {
                  key: crypto.randomUUID(),
                  customer: null,
                  facts: {},
                  overrideReason: "",
                  isKnown: false,
                },
              ],
            })
          }
        >
          {drivers.length === 0 ? "Sürücü ekle" : "Ek sürücü ekle"}
        </WriteButton>
      </div>
      {/* Printed on the contract and asked for at the return: said beside the price. */}
      <FormGrid>
        <FormGridItem span={4}>
          <ChoiceField<Draft["kmLimitMode"]>
            label="Km sınırı"
            options={KM_LIMIT_MODES}
            value={kmLimitMode}
            onChange={(next) => set({ kmLimitMode: next, kmLimit: null })}
          />
        </FormGridItem>
        {kmLimitMode !== "unlimited" && (
          <>
            <FormGridItem span={4}>
              <WholeField
                label={kmLimitMode === "daily" ? "Günde" : "Toplam"}
                suffix="km"
                isRequired
                value={kmLimit}
                error={errors["kmLimit"]}
                onChange={(next) => set({ kmLimit: next })}
              />
            </FormGridItem>
            <FormGridItem span={4}>
              <Field
                label="Aşan her km için"
                error={errors["extraKmPrice"]}
                hint={
                  extraKmPrice === null
                    ? "Boşsa aşan km için para istenmez; sözleşmede böyle yazar."
                    : undefined
                }
              >
                {(props) => (
                  <ScaledInput
                    {...props}
                    scaleDigits={4}
                    minFractionDigits={2}
                    min={0}
                    suffix="TL"
                    value={extraKmPrice}
                    onChange={(next) => set({ extraKmPrice: next })}
                  />
                )}
              </Field>
            </FormGridItem>
          </>
        )}
      </FormGrid>
      <FormGrid>
        <FormGridItem span={6}>
          <MoneyField
            label={isLong ? "Aylık bedel (KDV dahil)" : "Toplam (KDV dahil)"}
            isRequired
            value={price}
            error={errors["total"]}
            hint={
              isLong
                ? "Her ay bu bedel hesaba yazılır."
                : quote === null
                  ? (typedForText(typed, span, listed) ??
                    "Fiyat listesinde bu sınıfın fiyatı yok.")
                  : `${String(days)} gün, ${quote.tier}: kira ${formatMoney(quote.rental)}${quote.extras.length > 0 ? `, ekler ${formatMoney(quote.extras.reduce((sum, { amount }) => sum + amount, 0))}` : ""}`
            }
            onChange={(next) =>
              set({
                total: next,
                totalOf: { startsAt, endsAt },
                // What let go of the total before lets go of its reason.
                ...(total === null ? { manualReason: "" } : {}),
              })
            }
          />
        </FormGridItem>
        <FormGridItem span={6}>
          {isChanged ? (
            <TextField
              label="Fiyat neden değişti?"
              placeholder="İsterseniz yazın"
              value={draft.manualReason}
              error={errors["manualReason"]}
              onChange={(manualReason) => set({ manualReason })}
            />
          ) : null}
        </FormGridItem>
        <FormGridItem span={6}>
          <DiscountBox
            total={price}
            value={draft.discount}
            error={errors["discount"]}
            onChange={(discount) => set({ discount })}
          />
        </FormGridItem>
      </FormGrid>
    </NewRecordPage>
  );
};

/** The renter is known: their name, and a person as the driver. */
const withCard = (draft: Draft, card: CustomerCard): Draft => {
  const isPerson = card.kind !== "company";
  return {
    ...draft,
    customer: { id: card.id, name: card.name },
    isConsumer: isPerson,
    drivers: isPerson ? [driverOf(card)] : [],
  };
};

/** Yeni kiralama: from nothing, from a customer's page, from a place of the plan, from a reservation, or a draft again. */
const RentalNewPage = ({
  contract,
  customer,
  reservation,
  start,
}: {
  readonly contract?: string;
  readonly customer?: string;
  readonly reservation?: string;
  readonly start?: RentalStart;
}): ReactElement => {
  const { call } = useEngine();
  const load = useLoad(async (): Promise<{
    draft: Draft;
    contact: Contact | null;
  }> => {
    if (contract !== undefined) {
      const rental = await call<Rental>("rental.contract.detail", {
        contract,
      });
      const { vehicle_class: vehicleClass } = await call<{
        vehicle_class: string;
      }>("vehicles.vehicle:get", rental.lines.at(-1)?.vehicle);
      return { draft: draftFromRental(rental, vehicleClass), contact: null };
    }
    if (reservation === undefined) {
      const draft = draftFromStart(start);
      return {
        draft:
          customer === undefined
            ? draft
            : withCard(
                draft,
                await call<CustomerCard>("party.account:get", customer)
              ),
        contact: null,
      };
    }
    const booking = await call<
      Booking & {
        contact_name: string;
        phone: string;
        contact_id_no: string | null;
        customer: string | null;
      }
    >("rental.reservation:get", reservation);
    const draft = draftFromReservation(booking);
    if (booking.customer === null)
      return {
        draft,
        contact: {
          name: booking.contact_name,
          phone: booking.phone,
          idNo: booking.contact_id_no,
        },
      };
    const card = await call<CustomerCard>(
      "party.account:get",
      booking.customer
    );
    return { draft: withCard(draft, card), contact: null };
  }, [contract, customer, reservation]);
  return (
    <PatternState
      isLoading={load.data === null && load.error === null}
      error={load.error}
      onRetry={load.reload}
    >
      {load.data !== null && (
        <RentalForm initial={load.data.draft} contact={load.data.contact} />
      )}
    </PatternState>
  );
};

export { RentalNewPage };
