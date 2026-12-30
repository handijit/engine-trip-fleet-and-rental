import {
  Comparison,
  ContentCard,
  LeaveQuestion,
  Page,
  PatternState,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { PaymentMethod } from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import type { DamageMark, VehicleBody } from "@handijitcom/domain-vehicle";
import { DamageList, DamageSketch } from "@handijitcom/domain-vehicle/react";
import {
  CHARGE_KINDS,
  DEPOSIT_CHARGES,
  EXPERT_REPORT,
  OUTSIDE_COVER,
  ROAD_KINDS,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  Alert,
  Button,
  Checkbox,
  Disclosure,
  FormGrid,
  FormGridItem,
  TotalsList,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useEffect, useState } from "react";

import { MethodField, usePaper } from "../dialogs/collect";
import type { Paper } from "../dialogs/collect";
import {
  ChoiceField,
  kmText,
  labelIn,
  METHOD_OF,
  MoneyField,
  moneyText,
  NO_CASH,
  refusedFields,
  TextField,
  wallText,
  useAskedSave,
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
  readonly earlyDays: number;
  readonly depositOwed: number;
  readonly issuedRent: number;
  readonly balance: number;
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
  isFree,
  onChange,
  onRemove,
}: {
  readonly item: Item;
  /** The contract says that nothing is asked for it. */
  readonly isFree: boolean;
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
          hint={
            isFree
              ? "Sözleşmede aşan km için bedel istenmeyeceği yazıyor."
              : "Boş bırakılırsa istenmez."
          }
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
    {isFree && (item.amount ?? 0) > 0 && (
      <Alert tone="warning">
        Sözleşmede aşım ücreti yok: kiracıya verilen sözleşmede “bedel istenmez”
        yazıyor, bu tutara itiraz edebilir.
      </Alert>
    )}
    {onRemove !== undefined && (
      <div>
        <Button type="button" variant={UIVariant.SECONDARY} onClick={onRemove}>
          Kalemi çıkar
        </Button>
      </div>
    )}
  </fieldset>
);

const lateText = ({
  earlyDays,
  lateMinutes: minutes,
}: Pick<Compared, "earlyDays" | "lateMinutes">): string =>
  minutes === 0
    ? earlyDays > 0
      ? `${String(earlyDays)} gün erken`
      : "Zamanında"
    : `${String(Math.floor(minutes / 60))} saat ${String(minutes % 60)} dk geç`;

/** Teslimde / iadede: each vehicle as it left beside as it came, with its marks. */
const Sides = ({
  sides,
}: {
  readonly sides: Compared["sides"];
}): ReactElement => (
  <>
    {sides.map((side) => {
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
  </>
);

/** What the user changed of the account's proposal; undefined: as the program proposes. */
type Ending = {
  readonly cut?: number | null;
  readonly collect?: number | null;
  readonly back?: number | null;
  readonly backBy: PaymentMethod;
  readonly isTold: boolean;
  readonly isGivenBack: boolean;
  readonly refund: PaymentMethod;
  readonly method: PaymentMethod;
};

const ReturnForm = ({
  rental,
  compared,
}: {
  readonly rental: Rental;
  readonly compared: Compared;
}): ReactElement => {
  const { call } = useEngine();
  const say = usePaper();
  const navigation = useNavigation<Route>();
  const { isRegulated, isSettled, money } = rental;
  const [items, setItems] = useState<readonly Item[]>(() =>
    isSettled
      ? []
      : compared.differences.map(({ kind, text, amount }, index) => ({
          key: String(index),
          kind,
          found: text,
          amount,
          note: text,
          documentNo: "",
          outsideCover: "",
        }))
  );
  const held = money.deposits.filter(({ left }) => left > 0);
  const heldMoney = held.find(({ deposit_kind: kind }) => kind !== "card_hold");
  const [discount, setDiscount] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [ending, setEnding] = useState<Ending>({
    isTold: false,
    isGivenBack: true,
    refund: heldMoney?.deposit_kind === "transfer" ? "transfer" : "cash",
    method: isRegulated ? "card" : "cash",
    backBy: "transfer",
  });
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const [isDirty, setDirty] = useState(false);
  const save = useAskedSave([]);
  const [isClosed, setClosed] = useState(false);
  // Left once the draft is let go of, so that nothing is asked about what was just saved.
  useEffect(() => {
    if (isClosed)
      navigation.replace({ view: "rental", id: rental.id, tab: "account" });
  }, [isClosed, navigation, rental.id]);
  const touch = (): void => {
    setDirty(true);
    setErrors({});
  };
  const change = (next: readonly Item[]): void => {
    touch();
    setItems(next);
  };
  const end = (patch: Partial<Ending>): void => {
    touch();
    setEnding((current) => ({ ...current, ...patch }));
  };
  const asked = items.filter(({ amount }) => (amount ?? 0) > 0);
  const sumOf = (rows: readonly Item[]): number =>
    rows.reduce((sum, { amount }) => sum + (amount ?? 0), 0);
  const total = sumOf(asked);
  // The account as it will stand once the differences are written, until the money is spoken of.
  const owed = Math.max(0, money.open + total - (discount ?? 0));
  const cuttable = Math.min(
    money.held,
    owed,
    Math.max(
      0,
      compared.depositOwed +
        sumOf(
          asked.filter(
            ({ kind }) => !isRegulated || DEPOSIT_CHARGES.includes(kind)
          )
        ) -
        (discount ?? 0)
    )
  );
  const cut = (ending.cut === undefined ? cuttable : ending.cut) ?? 0;
  const left = Math.max(0, owed - cut);
  const collected = (ending.collect === undefined ? left : ending.collect) ?? 0;
  const rest = Math.max(0, money.held - cut);
  // Rent paid already that the cut makes the renter's again; another debt of theirs takes it first.
  const theirs = Math.max(
    0,
    Math.min(
      (discount ?? 0) - total - money.open,
      (discount ?? 0) - total - compared.balance
    )
  );
  const given =
    theirs === 0
      ? 0
      : ((ending.back === undefined ? theirs : ending.back) ?? 0);
  // An issued invoice stays as printed: what it says too much is told.
  const overInvoiced =
    rental.kind === "short" && (discount ?? 0) > 0
      ? Math.max(0, compared.issuedRent - (rental.total - (discount ?? 0)))
      : 0;
  const submit = async (): Promise<void> => {
    const isDone = await save.run(async (yes) => {
      try {
        const {
          isClosed: isOver,
          overInvoiced: over,
          papers,
        } = await call<{
          isClosed: boolean;
          overInvoiced: number;
          papers: readonly Paper[];
        }>("rental.return.close", {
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
          rentCut:
            discount === null || discount === 0
              ? null
              : { amount: discount, reason },
          deposit:
            money.held === 0
              ? null
              : {
                  cut,
                  isTold: ending.isTold,
                  giveBack: ending.isGivenBack && rest > 0,
                  method:
                    heldMoney === undefined ? null : METHOD_OF[ending.refund],
                },
          collect:
            collected === 0
              ? null
              : { amount: collected, method: METHOD_OF[ending.method] },
          refund:
            given === 0
              ? null
              : { amount: given, method: METHOD_OF[ending.backBy] },
          ...yes,
        });
        const notes = [
          given > 0
            ? `${moneyText(given) as string} müşteriye geri verildi.`
            : null,
          theirs > given
            ? `${moneyText(theirs - given) as string} müşterinin hesabında alacak kaldı.`
            : null,
          over > 0
            ? `Kesilmiş fatura ${moneyText(over) as string} fazla; Hesap sekmesinden açıp iptal edin ve yeniden kesin.`
            : null,
        ].filter((note) => note !== null);
        say(
          [
            isOver
              ? "Hesap kapandı, kiralama bitti."
              : `Hesap yazıldı. ${[
                  left > collected
                    ? `${moneyText(left - collected) as string} borç`
                    : null,
                  rest > 0 && !ending.isGivenBack
                    ? `${moneyText(rest) as string} teminat`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" ve ")} açık kaldı.`,
            ...notes,
          ].join(" "),
          papers.at(-1) ?? null
        );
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
    setClosed(true);
  };
  const hasDamage = items.some(isDamage);
  const discountFields = (
    <FormGrid>
      <FormGridItem span={4}>
        <MoneyField
          label="Kiradan indirim"
          value={discount}
          error={errors["rentCut.amount"]}
          hint={
            compared.earlyDays > 0
              ? `Araç ${String(compared.earlyDays)} gün erken döndü; indirim yoksa boş bırakın.`
              : "Yoksa boş bırakın."
          }
          onChange={(next) => {
            touch();
            setDiscount(next);
          }}
        />
      </FormGridItem>
      {(discount ?? 0) > 0 && (
        <FormGridItem span={6}>
          <TextField
            label="İndirimin nedeni"
            placeholder="İsterseniz yazın"
            value={reason}
            error={errors["rentCut.reason"]}
            onChange={setReason}
          />
        </FormGridItem>
      )}
    </FormGrid>
  );
  return (
    <Page
      title={`Hesabı kapat · ${rental.customer.name}`}
      subtitle={`${rental.code} · ${compared.sides.map(({ plate }) => plate).join(", ")}`}
      layout="scroll"
      testId="return"
      footer={
        <>
          <Button
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={() =>
              navigation.navigate({ view: "rental", id: rental.id })
            }
          >
            Vazgeç
          </Button>
          <WriteButton
            type="button"
            variant={UIVariant.PRIMARY}
            isLoading={save.isSaving}
            onClick={() => submit()}
          >
            Hesabı kapat
          </WriteButton>
        </>
      }
    >
      <LeaveQuestion isDirty={isDirty} />
      {save.error !== null && <Alert tone="danger">{save.error}</Alert>}
      {!isSettled && (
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
              lateText(compared),
              compared.differences.length === 0 ? "Fark yok" : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {hasDamage && compared.isRegulated && (
            <Alert tone="info">
              Tüketiciden güvence kapsamındaki hasar için ücret istenmez.
              Güvence dışındaysa nedenini seçin; eksper raporu bu sayfadan
              eklenir.
            </Alert>
          )}
          {items.map((item) => (
            <ItemFields
              key={item.key}
              item={item}
              isFree={
                item.kind === "extra_km" && (rental.extraKmPrice ?? 0) === 0
              }
              errors={Object.fromEntries(
                Object.entries(errors).flatMap(([field, message]) =>
                  field.startsWith(`${item.key}.`)
                    ? [[field.slice(item.key.length + 1), message]]
                    : []
                )
              )}
              onChange={(next) =>
                change(
                  items.map((each) => (each.key === item.key ? next : each))
                )
              }
              {...(item.found === null
                ? {
                    onRemove: () =>
                      change(items.filter(({ key }) => key !== item.key)),
                  }
                : {})}
            />
          ))}
          {rental.kind === "short" &&
            (compared.earlyDays > 0 ? (
              discountFields
            ) : (
              <Disclosure variant="plain" summary="Diğer bilgiler">
                {discountFields}
              </Disclosure>
            ))}
        </ContentCard>
      )}
      {hasDamage && (
        <FilesTab
          type={TRIP_RECORD_TYPES.contract}
          id={rental.id}
          title="Eksper raporu"
          category={EXPERT_REPORT}
        />
      )}
      <ContentCard title="Hesap">
        <FormGrid>
          {money.held > 0 && owed > 0 && (
            <>
              <FormGridItem span={4}>
                <MoneyField
                  label="Teminattan düşülecek"
                  value={ending.cut === undefined ? cuttable : ending.cut}
                  error={errors["deposit.amount"] ?? errors["deposit.cut"]}
                  hint={`Tutulan ${moneyText(money.held) as string}`}
                  onChange={(next) => end({ cut: next })}
                />
              </FormGridItem>
              <FormGridItem span={6}>
                {isRegulated && cut > 0 ? (
                  <Checkbox
                    label="Düşülen tutar ve nedeni kiracıya bildirildi"
                    checked={ending.isTold}
                    error={errors["deposit.isTold"]}
                    onChange={(event) => end({ isTold: event.target.checked })}
                  />
                ) : null}
              </FormGridItem>
            </>
          )}
          {rest > 0 && (
            <>
              <FormGridItem span={12}>
                <Checkbox
                  label={`Kalan ${moneyText(rest) as string} teminat geri verildi`}
                  checked={ending.isGivenBack}
                  hint={
                    heldMoney === undefined
                      ? "Provizyonu POS'tan da serbest bırakın; program yalnız kaydını kapatır."
                      : undefined
                  }
                  onChange={(event) =>
                    end({ isGivenBack: event.target.checked })
                  }
                />
              </FormGridItem>
              {heldMoney !== undefined && ending.isGivenBack && (
                <FormGridItem span={12}>
                  <MethodField
                    label="Teminat nasıl geri verildi?"
                    value={ending.refund}
                    methods={["cash", "transfer"]}
                    error={errors["deposit.method"]}
                    onChange={(refund) => end({ refund })}
                  />
                </FormGridItem>
              )}
            </>
          )}
          {left > 0 && (
            <>
              <FormGridItem span={4}>
                <MoneyField
                  label="Tahsil edilecek"
                  value={ending.collect === undefined ? left : ending.collect}
                  error={errors["collect.amount"]}
                  hint="Sonra alınacaksa boş bırakın."
                  onChange={(next) => end({ collect: next })}
                />
              </FormGridItem>
              <FormGridItem span={6}>
                <MethodField
                  value={ending.method}
                  {...(isRegulated ? { methods: NO_CASH } : {})}
                  error={errors["collect.method"]}
                  onChange={(method) => end({ method })}
                />
              </FormGridItem>
            </>
          )}
        </FormGrid>
        {theirs > 0 && (
          <FormGrid>
            <FormGridItem span={4}>
              <MoneyField
                label="Müşteriye geri verilecek"
                value={ending.back === undefined ? theirs : ending.back}
                error={errors["refund.amount"]}
                hint="Peşin ödenen kiradan. Sonra verilecekse boş bırakın; hesabında alacak kalır."
                onChange={(next) => end({ back: next })}
              />
            </FormGridItem>
            <FormGridItem span={6}>
              <MethodField
                label="Nasıl geri veriliyor?"
                value={ending.backBy}
                methods={["cash", "transfer"]}
                error={errors["refund.method"]}
                onChange={(backBy) => end({ backBy })}
              />
            </FormGridItem>
          </FormGrid>
        )}
        {overInvoiced > 0 && (
          <Alert tone="warning">
            {`Kesilmiş fatura yeni kiradan ${moneyText(overInvoiced) as string} fazla. Basılı fatura değişmez: hesabı kapattıktan sonra faturanın sayfasından "Faturayı iptal et" deyin, sonra kiralamadan yeni tutarla yeniden kesin.`}
          </Alert>
        )}
        <TotalsList
          testId="return-account"
          items={[
            { term: "Kiranın borcu", description: moneyText(money.open) },
            ...(total > 0
              ? [{ term: "Farklar", description: moneyText(total) }]
              : []),
            ...((discount ?? 0) > 0
              ? [{ term: "İndirim", description: moneyText(discount) }]
              : []),
            ...(cut > 0
              ? [{ term: "Teminattan düşülen", description: moneyText(cut) }]
              : []),
            {
              ...(theirs > 0
                ? {
                    term: "Müşteriye geri verilecek",
                    description: moneyText(theirs),
                  }
                : { term: "Kalan tahsilat", description: moneyText(left) }),
              isTotal: true,
            },
          ]}
        />
      </ContentCard>
      {!isSettled && compared.differences.length > 0 && (
        <Sides sides={compared.sides} />
      )}
    </Page>
  );
};

/** Hesabı kapat: what differs, what the deposit pays, what goes back and what is collected, at once. */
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
