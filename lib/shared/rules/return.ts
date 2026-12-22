/** Eighths a tank is read in. */
const FULL_TANK = 8;
/** A unit price's ten-thousandths over kuruş. */
const PER_KURUS = 100;

/** How the km are limited (`trip_rental_contract.km_limit_mode`). */
type KmLimit = {
  readonly mode: "daily" | "total" | "unlimited";
  readonly limit: number | null;
};

/**
 * The km over the limit. The limit is that of the contract's own days: a late day brings none
 * (engine document section 5.2, `rental.return.compare`).
 */
const extraKm = (
  driven: number,
  { mode, limit }: KmLimit,
  days: number
): number =>
  mode === "unlimited"
    ? 0
    : Math.max(0, driven - (limit as number) * (mode === "daily" ? days : 1));

/** What km cost at a price per km in ten-thousandths, in kuruş. */
const kmAmount = (km: number, price: number): number =>
  Math.round((km * price) / PER_KURUS);

/** The litres missing from the tank, in tenths: none when it came back as full or fuller. */
const missingFuel = (
  out: number,
  back: number,
  tankLitres: number
): { readonly eighths: number; readonly litres: number } => {
  const eighths = Math.max(0, out - back);
  return {
    eighths,
    litres: Math.round((eighths * tankLitres * 10) / FULL_TANK) / 10,
  };
};

/** Why a damage is outside the cover (Kiralama Yön. md. 16/10, the contract's condition 9). */
const OUTSIDE_COVER = Object.freeze([
  { value: "traffic", label: "Alkol, uyuşturucu ya da ciddi trafik ihlali" },
  { value: "intent", label: "Bilerek verilen zarar" },
  { value: "driver", label: "Yetkisiz sürücü" },
  { value: "crime", label: "Yasa dışı kullanım" },
  { value: "scene", label: "Kaza yerini terk ya da tutanaksız kaza" },
] as const);

/** The most a renter may be asked for a damage of theirs; null: no limit. */
const damageLimit = (
  cover: {
    readonly kind: "kasko" | "own_cover";
    readonly isConsumer: boolean;
    readonly deductible: number;
  },
  isOutsideCover: boolean
): number | null =>
  isOutsideCover
    ? null
    : cover.kind === "kasko" && !cover.isConsumer
      ? cover.deductible
      : 0;

export type { KmLimit };
export { damageLimit, extraKm, kmAmount, missingFuel, OUTSIDE_COVER };
