import { createStore } from "@handijitcom/data/sqlite";
import type { Store } from "@handijitcom/data/sqlite";
import type { Row } from "@handijitcom/data";
import type { Kurus } from "@handijitcom/decimal";
import type { AccountId } from "@handijitcom/domain-party";
import {
  discountShown,
  isShortConsumer,
  lateReturn,
  rentalDays,
  tripError,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type {
  CoverKind,
  DiscountShown,
  Eligibility,
  LateReturn,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { addDays } from "@handijitcom/date";

import { discountOf } from "./discount";
import type { DiscountColumns } from "./discount";
import { money } from "./money";
import type { SourceRef } from "./money-source";
import { creditsFor, ownMoney, payOwnFirst } from "./own-money";
import type { OwnMoney } from "./own-money";
import type { RentalQuote } from "./quote";
import { shareRent } from "./rental/share";
import { TRIP_TABLE } from "./schema";
import type { TripWorld } from "./world";

/** The days a long rental's month is counted as when a day of it is priced. */
const MONTH_DAYS = 30;

/** The price a contract was made at; a later price list never changes it. */
type ContractPrice = Pick<
  RentalQuote,
  "days" | "extras" | "rental" | "tier"
> & {
  readonly vehicleClass: string;
  /** How the price was given before the return took off it: what a return taken back brings back. */
  readonly beforeCut?: { readonly isManual: boolean; readonly reason: string };
};

type ContractRow = {
  readonly id: string;
  readonly version: number;
  readonly code: string;
  readonly account_id: string;
  /** The vehicle of its last line. */
  readonly vehicle_id: string;
  readonly kind: "long_term" | "short";
  readonly renter_is_consumer: number;
  readonly cover_kind: CoverKind;
  readonly cover_deductible: number;
  readonly personal_accident_cover: number;
  readonly status: "cancelled" | "closed" | "draft" | "open" | "returned";
  readonly starts_at: string;
  readonly ends_at: string;
  readonly extended_from: string | null;
  readonly pickup_place: string;
  readonly return_place: string;
  readonly km_limit_mode: "daily" | "total" | "unlimited";
  readonly km_limit: number | null;
  readonly extra_km_price: number | null;
  readonly fuel_policy: "full_to_full" | "prepaid" | "same_level";
  readonly price: ContractPrice;
  /** What the renter owes for it, after its discount and what the return took off. */
  readonly total: number;
  /** What the return took off; null: a contract of the first version, whose account says it. */
  readonly cut_amount: number;
  readonly price_manual: number;
  readonly manual_reason: string;
  readonly special_terms: string;
  readonly billing_schedule_id: string | null;
  readonly settled_at: string | null;
  readonly closed_at: string | null;
} & DiscountColumns;

type LineRow = {
  readonly id: string;
  readonly version: number;
  readonly contract_id: string;
  readonly vehicle_id: string;
  readonly starts_at: string;
  readonly ends_at: string;
  readonly returned_at: string | null;
  readonly status: "cancelled" | "out" | "reserved" | "returned" | "swapped";
  readonly swapped_from_id: string | null;
  readonly swap_reason: string;
};

type HandoverRow = {
  readonly id: string;
  readonly version: number;
  readonly line_id: string;
  readonly kind: "in" | "out";
  readonly at: string;
  readonly km: number;
  readonly fuel_eighths: number;
  readonly checklist_json: string;
  readonly clean: number;
  readonly contactless: number;
  readonly left_at: string | null;
  readonly note: string;
  readonly signature: string;
  readonly given_as: "" | "electronic" | "paper";
};

/**
 * Whether a slip is final, and as which one: signed on the screen it is one for good; given to the
 * renter it is until that is taken back, and the next one given is another.
 */
const finalSlip = (slip: HandoverRow | null): string | false => {
  if (slip === null) return false;
  if (slip.signature !== "") return "signed";
  return slip.given_as === "" ? false : `given-${String(slip.version)}`;
};

type DriverRow = {
  readonly id: string;
  readonly contact_id: string;
  readonly role: "additional" | "renter";
  readonly id_kind: "foreign_id" | "passport" | "tckn";
  readonly id_no: string;
  readonly passport_country: string;
  readonly address: string;
  readonly birth_on: string;
  readonly licence_no: string;
  readonly licence_class: string;
  readonly licence_issued_on: string;
  readonly licence_valid_until: string | null;
  readonly eligible: number;
  readonly override_reason: string;
};

/** What a change of a rental's debt had of the extras (their difference), and why the price is by hand. */
type RentDay = {
  readonly on: string;
  readonly extras: number;
  readonly reason: string;
  /** The delivery was taken back on that day: a debt written after it begins no sooner. */
  readonly isTakenBack?: boolean;
};

type NoticeKind = "change" | "end" | "start";

/** Whether the regulation of a consumer's short rental holds for a contract. */
const isUnderRegulation = (contract: ContractRow): boolean =>
  contract.kind === "short" &&
  isShortConsumer({
    isConsumer: contract.renter_is_consumer === 1,
    days: contract.price.days,
  });

/** What of a contract's price is extras. */
const extrasOf = ({ price }: Pick<ContractRow, "price">): number =>
  price.extras.reduce((sum, { amount }) => sum + amount, 0);

/** What one day of a contract is counted from: the rent and the days it is of. */
const rentBasis = ({
  kind,
  price,
  total,
}: ContractRow): { readonly rent: number; readonly days: number } =>
  kind === "long_term"
    ? { rent: total, days: MONTH_DAYS }
    : {
        rent: Math.max(0, total - extrasOf({ price })),
        days: price.days,
      };

/** The price before the discount and before what the return took off. */
const grossOf = ({
  total,
  discount_amount: discount,
  cut_amount: cut,
}: ContractRow): number => total + discount + cut;

/** The basis of the deposit, which no discount lowers. */
const depositBasis = (contract: ContractRow): ReturnType<typeof rentBasis> =>
  rentBasis({ ...contract, total: contract.total + contract.discount_amount });

/** What a paper writes of the contract's discount, what the return took off in it. */
const shownDiscount = (contract: ContractRow): DiscountShown | null =>
  discountShown(
    contract.total,
    { discount: discountOf(contract), amount: contract.discount_amount },
    contract.cut_amount
  );

type Contracts = {
  readonly contracts: Store;
  readonly drivers: Store;
  readonly handovers: Store;
  readonly lines: Store;
  readonly notices: Store;
  readonly reservations: Store;
  readonly need: (id: string) => ContractRow;
  readonly update: (id: string, patch: Row) => void;
  /** The vehicles of a contract, the first first; the last is the one it is of now. */
  readonly linesOf: (contract: string) => LineRow[];
  readonly lastLine: (contract: string) => LineRow;
  readonly driversOf: (contract: string) => DriverRow[];
  readonly handoverOf: (line: string, kind: "in" | "out") => HandoverRow | null;
  readonly graceOf: () => number;
  /** The last day a rental from a moment to another is counted. */
  readonly lastDay: (startsAt: string, at: string) => string;
  /** The debts of a contract itself: a short one's rent, a long one's months. */
  readonly rentDebts: (contract: ContractRow) => SourceRef[];
  /** What was charged beside the rent, the oldest first. */
  readonly chargesOf: (contract: string) => Row[];
  readonly debtsOf: (contract: ContractRow) => SourceRef[];
  /** Where the money taken before the vehicle left stands: the contract and its reservation. */
  readonly advancesOf: (contract: string) => SourceRef[];
  /** All a contract's money may have been taken for: itself, its debts, its reservation. */
  readonly moneyOf: (contract: ContractRow) => SourceRef[];
  readonly openOf: (refs: readonly SourceRef[]) => number;
  /** Its rent and what was charged beside it, what was paid for them and what is left. */
  readonly moneyFor: (contract: ContractRow) => OwnMoney;
  /** The money taken ahead for it closes its own debt before an older one. */
  readonly payAhead: (
    contract: ContractRow,
    credits: readonly string[]
  ) => void;
  /** The account's credits of that money, read before the debt is written. */
  readonly creditsOf: (contract: string) => readonly string[];
  /**
   * Brings a short contract's debt to an amount. A change after the first is of the day it is made:
   * the days before keep what was owed.
   */
  readonly setDebt: (
    contract: ContractRow,
    debt: {
      readonly amount: number;
      /** The day the debt began. */
      readonly on: string;
      /** What of the amount is extras. */
      readonly extras: number;
      /** Why the amount was given by hand; null: it no longer is. */
      readonly reason?: string | null;
      /** The delivery was taken back: the days until now keep what was owed. */
      readonly isTakenBack?: boolean;
    }
  ) => void;
  /** The day the vehicle of a delivered rental left: its debt is of it. */
  readonly outDay: (contract: string) => string;
  /** Names the card a reservation's money is written to. */
  readonly linkCustomer: (reservation: string, account: string) => void;
  /** Days a return is late by, over the contract's own planned time. */
  readonly lateOf: (contract: ContractRow, returnedAt: string) => LateReturn;
  /** Writes a rental notice for the police (1774 ek 3), one of a kind a line. */
  readonly notice: (contract: string, line: string, kind: NoticeKind) => void;
};

/** Reads and writes the contracts' own rows, for every operation over a rental. */
const createContracts = ({
  clock,
  data,
  hooks,
  services,
  setting,
}: Pick<
  TripWorld,
  "clock" | "data" | "hooks" | "services" | "setting"
>): Contracts => {
  const { billingSchedule, party } = services;
  const { ledger } = party;
  const contracts = createStore(data, TRIP_TABLE.rental_contract);
  const reservations = createStore(data, TRIP_TABLE.reservation);
  const lines = createStore(data, TRIP_TABLE.rental_line);
  const handovers = createStore(data, TRIP_TABLE.handover);
  const drivers = createStore(data, TRIP_TABLE.rental_driver);
  const notices = createStore(data, TRIP_TABLE.rental_notice);

  const need = (id: string): ContractRow => {
    const row = contracts.get(id);
    if (row === undefined)
      throw tripError("NOT_FOUND", "Kiralama bulunamadı; silinmiş olabilir.");
    const { price_json: price, ...rest } = row;
    return {
      ...rest,
      price: JSON.parse(price as string) as ContractPrice,
    } as unknown as ContractRow;
  };
  const update = (id: string, patch: Row): void => {
    contracts.update(id, contracts.require(id)["version"] as number, patch);
  };
  const linesOf = (contract: string): LineRow[] =>
    lines.list({
      where: "contract_id = ?",
      params: [contract],
      orderBy: "starts_at, created_at, id",
    }) as unknown as LineRow[];
  /** The line of the vehicle the renter has, will have or had last. */
  const lastLine = (contract: string): LineRow =>
    linesOf(contract).at(-1) as LineRow;
  const handoverOf = (line: string, kind: "in" | "out"): HandoverRow | null =>
    (handovers.list({
      where: "line_id = ? AND kind = ?",
      params: [line, kind],
    })[0] as unknown as HandoverRow | undefined) ?? null;

  const graceOf = (): number => setting("rental.graceMinutes");
  /** The last day a rental until a moment covers: its days are counted by the grace. */
  const lastDay = (startsAt: string, at: string): string =>
    addDays(startsAt.slice(0, 10), rentalDays(startsAt, at, graceOf()) - 1);

  const rentDebts = ({
    id,
    kind,
    billing_schedule_id: schedule,
  }: ContractRow): SourceRef[] =>
    kind === "short" || schedule === null
      ? [{ type: TRIP_RECORD_TYPES.contract, id }]
      : billingSchedule
          .listAccruals({ scheduleId: schedule as never, limit: 1000 })
          .rows.toSorted((one, other) => one.date.localeCompare(other.date))
          .map((accrual) => ({
            type: "billingschedule.accrual",
            id: accrual.id as string,
          }));
  const chargesOf = (contract: string): Row[] =>
    data.db
      .prepare(
        `SELECT c.* FROM trip_chargeback c JOIN trip_rental_line l ON l.id = c.line_id
         WHERE l.contract_id = ? AND c.deleted_at IS NULL ORDER BY c.occurred_at, c.created_at, c.id`
      )
      .all(contract) as Row[];
  const debtsOf = (contract: ContractRow): SourceRef[] => [
    ...rentDebts(contract),
    ...chargesOf(contract.id)
      .filter(({ status }) => status === "charged" || status === "disputed")
      .map(({ id }) => ({
        type: TRIP_RECORD_TYPES.chargeback,
        id: id as string,
      })),
  ];
  /** The months of a long rental whose delivery was taken back: what was paid for them is its own. */
  const takenBackMonths = (contract: string): SourceRef[] => {
    const { billing_schedule_id: schedule, status } = need(contract);
    return status !== "draft" || schedule === null
      ? []
      : billingSchedule
          .listAccruals({
            scheduleId: schedule as never,
            includeReversed: true,
          })
          .rows.map(({ id }) => ({ type: "billingschedule.accrual", id }));
  };
  const advancesOf = (contract: string): SourceRef[] => [
    { type: TRIP_RECORD_TYPES.contract, id: contract },
    ...takenBackMonths(contract),
    ...reservations
      .list({ where: "contract_id = ?", params: [contract] })
      .map(({ id }) => ({
        type: TRIP_RECORD_TYPES.reservation,
        id: id as string,
      })),
  ];
  const moneyOf = (contract: ContractRow): SourceRef[] => [
    ...debtsOf(contract).filter(({ id }) => id !== contract.id),
    ...advancesOf(contract.id),
  ];
  const openOf = (refs: readonly SourceRef[]): number =>
    refs
      .flatMap(({ type, id }) =>
        ledger.sourceDebts({ sourceType: type, sourceId: id })
      )
      .reduce((sum, { movement }) => sum + movement.openAmount, 0);

  const moneyFor = (contract: ContractRow): OwnMoney => {
    const debts = debtsOf(contract);
    const written = debts
      .flatMap(({ type, id }) =>
        ledger.sourceDebts({ sourceType: type, sourceId: id })
      )
      .reduce((sum, { movement }) => sum + movement.amount, 0);
    return ownMoney(
      { data, hooks, services },
      {
        total: contract.status === "draft" ? contract.total : written,
        debts,
        advances: advancesOf(contract.id),
      }
    );
  };
  const creditsOf = (contract: string): readonly string[] =>
    creditsFor({ data, services }, advancesOf(contract));
  const payAhead: Contracts["payAhead"] = (contract, credits) => {
    payOwnFirst({ services }, contract.account_id, debtsOf(contract), credits);
  };

  const setDebt: Contracts["setDebt"] = (
    contract,
    { amount, on: asked, extras, reason = "", isTakenBack = false }
  ) => {
    const today = clock.today();
    const now = need(contract.id);
    const days = JSON.parse(
      contracts.require(contract.id)["rent_json"] as string
    ) as RentDay[];
    const discount = amount === now.total ? shownDiscount(now) : null;
    const back = days.findLast((day) => day.isTakenBack === true)?.on ?? "";
    const on = asked < back ? back : asked;
    const { change } = ledger.setSourceDebt({
      accountId: contract.account_id as AccountId,
      sourceType: TRIP_RECORD_TYPES.contract,
      sourceId: contract.id,
      amount: amount as Kurus,
      date: on,
      dueOn: on,
      reference: contract.code,
      reversedOn: today,
      ...(discount === null
        ? {}
        : {
            description: `Ara toplam ${money(discount.gross)}, ${discount.name} ${money(discount.amount)}`,
          }),
    });
    if (change === "none") return;
    const before = days.reduce((sum, day) => sum + day.extras, 0);
    const day = days.length === 0 || today < on ? on : today;
    const same = days.find((each) => each.on === day);
    update(contract.id, {
      rent_json: JSON.stringify([
        ...days.filter((each) => each !== same),
        {
          on: day,
          extras: (same?.extras ?? 0) + Math.min(extras, amount) - before,
          reason: reason === "" ? (same?.reason ?? "") : (reason ?? ""),
          ...(isTakenBack || same?.isTakenBack === true
            ? { isTakenBack: true }
            : {}),
        } satisfies RentDay,
      ]),
    });
    shareRent({ clock, data }, contract.id);
  };

  return {
    outDay: (contract) => {
      const [first] = linesOf(contract) as [LineRow];
      return (handoverOf(first.id, "out") as HandoverRow).at.slice(0, 10);
    },
    contracts,
    drivers,
    handovers,
    lines,
    notices,
    reservations,
    chargesOf,
    debtsOf,
    graceOf,
    handoverOf,
    lastDay,
    lastLine,
    linesOf,
    advancesOf,
    creditsOf,
    moneyFor,
    moneyOf,
    need,
    openOf,
    payAhead,
    rentDebts,
    setDebt,
    update,
    driversOf: (contract: string): DriverRow[] =>
      drivers.list({
        where: "contract_id = ?",
        params: [contract],
        orderBy: "role DESC, created_at, id",
      }) as unknown as DriverRow[],
    linkCustomer: (reservation: string, account: string): void => {
      reservations.update(
        reservation,
        reservations.require(reservation)["version"] as number,
        { account_id: account }
      );
    },
    lateOf: (contract: ContractRow, returnedAt: string) =>
      lateReturn(
        { startsAt: contract.starts_at, endsAt: contract.ends_at },
        returnedAt,
        graceOf()
      ),
    notice: (contract: string, line: string, kind: NoticeKind): void => {
      const [told] = notices.list({
        where: "line_id = ? AND kind = ?",
        params: [line, kind],
      });
      // Told of a handover that was taken back since: the new one is told again.
      if (told !== undefined) {
        notices.update(told["id"] as string, told["version"] as number, {
          status: "pending",
          done_at: null,
          reference: "",
        });
        return;
      }
      notices.insert({
        contract_id: contract,
        line_id: line,
        kind,
        status: "pending",
      });
    },
  };
};

const ISSUE_TEXTS: Readonly<
  Record<Eligibility["issues"][number], (limits: Limits) => string>
> = {
  licenceClass: () => "ehliyet sınıfı otomobil kullanmaya yetmiyor",
  licenceExpired: () => "ehliyetin süresi teslim gününde geçmiş oluyor",
  licenceMissing: () => "ehliyet sınıfı ya da veriliş tarihi yazılmamış",
  age: ({ minAge }) => `yaşı ${String(minAge)} yaş sınırının altında`,
  licenceYears: ({ minLicenceYears }) =>
    `ehliyeti ${String(minLicenceYears)} yıldan yeni`,
  birthMissing: () => "doğum tarihi yazılmamış",
};
type Limits = { readonly minAge: number; readonly minLicenceYears: number };

/** Why a driver may not take a class, in the user's words; empty when nothing is against it. */
const eligibilityText = (
  { issues }: Pick<Eligibility, "issues">,
  limits: Limits
): string => issues.map((issue) => ISSUE_TEXTS[issue](limits)).join(", ");

export type {
  ContractPrice,
  ContractRow,
  Contracts,
  DriverRow,
  HandoverRow,
  LineRow,
  NoticeKind,
};
export {
  createContracts,
  depositBasis,
  eligibilityText,
  extrasOf,
  finalSlip,
  grossOf,
  isUnderRegulation,
  rentBasis,
  shownDiscount,
};
