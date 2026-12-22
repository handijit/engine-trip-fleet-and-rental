import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { CUSTOMER } from "@handijitcom/engine-trip-fleet-and-rental";
import {
  Alert,
  Button,
  FormGrid,
  FormGridItem,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";

import type { CustomerCard } from "../dialogs/customer";
import { CustomerField, dayText, TextField } from "../kit";
import type { Named } from "../kit";
import { isBlank, missingOf, RecordFields } from "../parts/fields";
import type { Errors, Values } from "../parts/fields";

/** What the contract writes of a driver; the renter's card keeps the same. */
const FACTS = [
  "id_kind",
  "id_no",
  "passport_country",
  "birth_date",
  "licence_no",
  "licence_class",
  "licence_issued_on",
  "licence_valid_until",
  "address",
] as const;
const NEEDED = [
  "id_no",
  "birth_date",
  "licence_no",
  "licence_class",
  "licence_issued_on",
  "address",
] as const;

/** A driver being written: who, what the contract says of them, why they are let in all the same. */
type Driver = {
  readonly key: string;
  readonly customer: Named | null;
  readonly facts: Values;
  readonly overrideReason: string;
  /** Whether everything was on the card: it is then said in a line, not asked again. */
  readonly isKnown: boolean;
};
const driverOf = (card: CustomerCard): Driver => {
  const facts = Object.fromEntries(
    FACTS.map((name) => [
      name,
      card[name] ?? (name === "id_kind" ? "tckn" : null),
    ])
  );
  return {
    key: card.id,
    customer: { id: card.id, name: card.name },
    facts,
    overrideReason: "",
    isKnown: NEEDED.every((name) => !isBlank(facts[name])),
  };
};

type Eligibility = {
  readonly isEligible: boolean;
  readonly isBlocked: boolean;
  readonly text: string;
  readonly suitable: readonly string[];
};

const sentence = (text: string): string =>
  text.charAt(0).toLocaleUpperCase("tr-TR") + text.slice(1);

/** One driver: their identity and licence, and whether the class may be given to them. */
const DriverFields = ({
  driver,
  title,
  vehicleClass,
  pickupOn,
  errors,
  onChange,
  onChecked,
  onRemove,
}: {
  readonly driver: Driver;
  readonly title: string;
  readonly vehicleClass: string;
  readonly pickupOn: string;
  readonly errors: Errors;
  readonly onChange: (driver: Driver) => void;
  /** What the class's limits say of them, each time it is asked. */
  readonly onChecked: (answer: Eligibility | null) => void;
  readonly onRemove?: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const { customer, facts, isKnown, overrideReason } = driver;
  const isWhole =
    !isBlank(facts["birth_date"]) &&
    !isBlank(facts["licence_class"]) &&
    !isBlank(facts["licence_issued_on"]);
  const check = useLoad(async () => {
    const said = isWhole
      ? await call<Eligibility>("rental.eligibility.check", {
          vehicleClass,
          birthOn: facts["birth_date"],
          licenceClass: facts["licence_class"],
          licenceIssuedOn: facts["licence_issued_on"],
          licenceValidUntil: facts["licence_valid_until"] ?? null,
          pickupOn,
        })
      : null;
    onChecked(said);
    return said;
  }, [
    vehicleClass,
    pickupOn,
    isWhole,
    facts["birth_date"],
    facts["licence_class"],
    facts["licence_issued_on"],
    facts["licence_valid_until"],
  ]);
  const answer = check.data;
  // Something of the card is wrong: its fields are opened.
  const hasError = FACTS.some((name) => errors[name] !== undefined);
  return (
    <fieldset className="trip-driver">
      <legend>{title}</legend>
      <FormGrid>
        <FormGridItem span={12}>
          <CustomerField
            label="Ad soyad"
            isRequired
            value={customer}
            error={errors["customer"]}
            onChange={(chosen) => {
              if (chosen === null)
                onChange({ ...driver, customer: null, isKnown: false });
              else
                void call<CustomerCard>("party.account:get", chosen.id).then(
                  (card) => onChange({ ...driverOf(card), key: driver.key }),
                  () => onChange({ ...driver, customer: chosen })
                );
            }}
          />
        </FormGridItem>
      </FormGrid>
      {customer !== null &&
        (isKnown && !hasError ? (
          <p className="trip-line">
            <span>
              {[
                `Kimlik ${String(facts["id_no"])}`,
                `ehliyet ${String(facts["licence_class"])}`,
                `${dayText(facts["licence_issued_on"] as string) as string} veriliş`,
              ].join(" · ")}
            </span>
            <Button
              type="button"
              variant={UIVariant.SECONDARY}
              size={UISize.XSMALL}
              onClick={() => onChange({ ...driver, isKnown: false })}
            >
              Bilgilerini değiştir
            </Button>
          </p>
        ) : (
          <RecordFields
            record={CUSTOMER}
            names={FACTS.filter(
              (name) =>
                name !== "passport_country" || facts["id_kind"] === "passport"
            )}
            values={facts}
            errors={errors}
            required={NEEDED}
            span={4}
            onChange={(changed) => onChange({ ...driver, facts: changed })}
          />
        ))}
      {answer !== null && !answer.isEligible && (
        <Alert tone={answer.isBlocked ? "danger" : "warning"}>
          {`${sentence(answer.text)}.${
            answer.isBlocked
              ? " Bu sürücüye araç verilmez."
              : answer.suitable.length > 0
                ? ` Uygun sınıflar: ${answer.suitable.join(", ")}.`
                : ""
          }`}
        </Alert>
      )}
      {((answer !== null && !answer.isEligible && !answer.isBlocked) ||
        errors["overrideReason"] !== undefined) && (
        <TextField
          label="Yine de eklemenin nedeni"
          isRequired
          value={overrideReason}
          error={errors["overrideReason"]}
          onChange={(reason) => onChange({ ...driver, overrideReason: reason })}
        />
      )}
      {onRemove !== undefined && (
        <div>
          <Button
            type="button"
            variant={UIVariant.SECONDARY}
            size={UISize.XSMALL}
            onClick={onRemove}
          >
            Sürücüyü çıkar
          </Button>
        </div>
      )}
    </fieldset>
  );
};

/** What a driver still wants before the next step, by the field it is said on. */
const missingOfDriver = (
  { customer, facts, overrideReason }: Driver,
  answer: Eligibility | null | undefined
): Readonly<Record<string, string>> => {
  if (customer === null) return { customer: "Sürücüyü seçin." };
  const blank = missingOf(NEEDED, facts) as Readonly<Record<string, string>>;
  if (Object.keys(blank).length > 0) return blank;
  if (answer?.isBlocked === true)
    return { customer: "Bu sürücüye araç verilmez; başka sürücü seçin." };
  return answer?.isEligible === false && overrideReason.trim() === ""
    ? { overrideReason: "Nedenini yazın." }
    : {};
};

export type { Driver, Eligibility };
export { DriverFields, driverOf, FACTS, missingOfDriver };
