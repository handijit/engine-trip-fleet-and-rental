import {
  Checkbox,
  ChipGroup,
  Field,
  FormGrid,
  FormGridItem,
} from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";

import { WholeField } from "../kit";

const FUEL_LEVELS = Array.from({ length: 9 }, (_, eighths) => ({
  value: String(eighths),
  label:
    eighths === 0 ? "Boş" : eighths === 8 ? "Dolu" : `${String(eighths)}/8`,
}));
const fuelText = (eighths: number): string =>
  FUEL_LEVELS[eighths]?.label ?? "–";

/** What stands a vehicle in after it comes back. */
const AFTER_RETURN = [
  { value: "available", label: "Müsait" },
  { value: "maintenance", label: "Bakımda" },
  { value: "damaged", label: "Hasarlı" },
] as const;
type AfterReturn = (typeof AFTER_RETURN)[number]["value"];

/** The km and the fuel of a vehicle at a moment. */
type Look = {
  readonly km: number | null;
  readonly isKmSure: boolean;
  readonly fuel: number | null;
};
const NO_LOOK: Look = { km: null, isKmSure: false, fuel: null };

/** Km ve yakıt: read from the vehicle's own clock and gauge. */
const LookFields = ({
  look,
  onChange,
  children,
  kmHint,
  errors,
}: {
  readonly look: Look;
  readonly onChange: (look: Look) => void;
  readonly kmHint?: string | undefined;
  readonly errors: Readonly<Record<string, string | undefined>>;
  /** More of the same step, in the same grid. */
  readonly children?: ReactNode;
}): ReactElement => (
  <FormGrid>
    <FormGridItem span={6}>
      <WholeField
        label="Km"
        suffix="km"
        isRequired
        value={look.km}
        error={errors["km"]}
        hint={kmHint}
        onChange={(km) => onChange({ ...look, km, isKmSure: false })}
      />
    </FormGridItem>
    <FormGridItem span={6}>
      {errors["km"] !== undefined && look.km !== null ? (
        <Checkbox
          label="Km doğru, kontrol ettim"
          checked={look.isKmSure}
          onChange={(event) =>
            onChange({ ...look, isKmSure: event.target.checked })
          }
        />
      ) : null}
    </FormGridItem>
    <FormGridItem span={12}>
      <Field label="Yakıt" isRequired error={errors["fuel"]}>
        {({ id }) => (
          <ChipGroup<string>
            id={id}
            label="Yakıt"
            options={FUEL_LEVELS}
            value={look.fuel === null ? null : String(look.fuel)}
            onChange={(level) => {
              if (level !== null) onChange({ ...look, fuel: Number(level) });
            }}
          />
        )}
      </Field>
    </FormGridItem>
    {children}
  </FormGrid>
);

export type { AfterReturn, Look };
export { AFTER_RETURN, fuelText, LookFields, NO_LOOK };
