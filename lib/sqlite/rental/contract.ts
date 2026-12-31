import type { Row } from "@handijitcom/data";
import { uniqueKey } from "@handijitcom/data";
import { createSequences } from "@handijitcom/data/sqlite";
import type { AccountId } from "@handijitcom/domain-party";
import type { ObjectId } from "@handijitcom/domain-asset";
import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import {
  cancelCut,
  checkAvailability,
  checkDriver,
  CONTRACT,
  CUSTOMER,
  DEPOSIT,
  isCoverAllowed,
  isShortConsumer,
  askedDeposit,
  maxDeposit,
  minDailyKm,
  rentalDays,
  RESERVATION,
  SHORT_RENTAL_DAYS,
  tripError,
  TRIP_RECORD_TYPES,
  VEHICLE,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  operation,
  operationTable,
  replaceChildren,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { addDays } from "@handijitcom/date";
import { z } from "zod";

import {
  depositBasis,
  eligibilityText,
  extrasOf,
  grossOf,
  isUnderRegulation,
  rentBasis,
} from "../contracts";
import type { ContractPrice, ContractRow, Contracts } from "../contracts";
import { rentalCompany } from "../company";
import { columnsOf, discounted, discountInput, discountOf } from "../discount";
import type { Discount } from "../discount";
import { accept, day, id, reason, wallTime } from "../input";
import { money } from "../money";
import { quoteExtras, quoteRental } from "../quote";
import { renewDrafts } from "../invoicing";
import { contractSearch } from "../search";
import { plateSql } from "../vehicle-card";
import { keepPayer, takenFor } from "../own-money";
import { aroundMoney } from "../payments";
import type { Payments } from "../payments";
import type { TripWorld } from "../world";
import { depositAskedOf } from "./deposit";
import {
  classOf,
  limitsOf,
  refuseBusy,
  suitableClasses,
  tryQuote,
} from "./plan";
import { TRIP_TABLE } from "../schema";

const QTY = 10_000;
/** The toll tag is given for nothing (Kiralama Yön. md. 13/6): no extra of its name has a price. */
const TOLL_TAG = /\b(hgs|ogs|hızlı geçiş)\b/iu;

/** What of a record's debts is open, as SQL over the account's own rows. */
const openSql = (type: string, column: string): string =>
  `(SELECT COALESCE(SUM(oi.open_amount), 0) FROM party_movement pm
    JOIN party_open_item oi ON oi.movement_id = pm.id
    WHERE pm.source_type = '${type}' AND pm.source_id = ${column} AND pm.side = 'debit')`;
/** What a record's standing debts were written for. */
const debtSql = (type: string, column: string): string =>
  `(SELECT COALESCE(SUM(pm.amount), 0) FROM party_movement pm
    WHERE pm.source_type = '${type}' AND pm.source_id = ${column} AND pm.side = 'debit'
      AND pm.reversal_of IS NULL AND pm.reversed_by IS NULL)`;
/** A rental's own debts together: its rent, a long one's months, what was charged beside it. */
const ofRental = (of: typeof openSql): string =>
  `(${of(TRIP_RECORD_TYPES.contract, "t.id")}
  + COALESCE((SELECT SUM(${of("billingschedule.accrual", "b.id")}) FROM billingschedule_accrual b
      WHERE t.billing_schedule_id IS NOT NULL AND b.schedule_id = t.billing_schedule_id), 0)
  + COALESCE((SELECT SUM(${of(TRIP_RECORD_TYPES.chargeback, "h.id")}) FROM trip_rental_line hl
      JOIN trip_chargeback h ON h.line_id = hl.id WHERE hl.contract_id = t.id), 0))`;

const OPEN_AMOUNT = ofRental(openSql);

const stateSql = (now: string): string => `CASE
  WHEN t.status = 'open' AND t.ends_at < '${now}' THEN 'overdue'
  WHEN t.status = 'returned' AND t.settled_at IS NOT NULL THEN 'settled' ELSE t.status END`;

/** Until it is closed a rental waits for its renter's copies; later its own page says so. */
const COPY_MISSING_STATUS = "t.status IN ('open','returned')";
const COPY_MISSING = `(${COPY_MISSING_STATUS} AND EXISTS (SELECT 1 FROM trip_rental_line l
  JOIN trip_handover h ON h.line_id = l.id WHERE l.contract_id = t.id AND l.deleted_at IS NULL
    AND h.given_as = '' AND h.deleted_at IS NULL))`;

const contractRecord = (
  world: TripWorld,
  { advancesOf }: Pick<Contracts, "advancesOf">
): RecordService => {
  const { clock, data, wallNow } = world;
  const text = contractSearch(data.db);
  const state = (): string => stateSql(wallNow());
  // One whose hour has passed is late, as Bugün counts it.
  const returnsToday = (): string =>
    `(t.status = 'open' AND t.ends_at >= '${wallNow()}' AND t.ends_at < '${addDays(clock.today(), 1)}T00:00')`;
  // The renter, the last vehicle and the open debt are read beside the page's own rows: as columns
  // they would be looked up for every row found, before the sort.
  const beside = data.db.prepare(
    `SELECT c.name AS party_name, NULLIF(c.phone_e164, '') AS phone, v.id AS vehicle, ${plateSql("o.code")} AS plate,
      TRIM(p.make || ' ' || p.model) AS vehicle_name, ${OPEN_AMOUNT} AS open_amount,
      ${ofRental(debtSql)} AS debt,
      ${COPY_MISSING} AS copy_missing
    FROM trip_rental_contract t
      LEFT JOIN trip_vehicle v ON v.id = t.vehicle_id
      LEFT JOIN asset_object o ON o.id = v.object_id
      LEFT JOIN vehicle_profile p ON p.object_id = v.object_id AND p.deleted_at IS NULL
      LEFT JOIN party_account a ON a.id = t.account_id
      LEFT JOIN party_contact c ON c.id = a.contact_id
    WHERE t.id = ?`
  );
  const view = tableView(data, {
    table: TRIP_TABLE.rental_contract,
    read: ({ id: contract, status, total }) => {
      const { debt, open_amount: owed, ...row } = beside.get(contract) as Row;
      const open = owed as number;
      // Until the vehicle is given nothing is owed yet: what was taken ahead is what is paid.
      const isAhead = status === "draft";
      const paid = isAhead
        ? takenFor(world, advancesOf(contract))
        : (debt as number) - open;
      return {
        ...row,
        copy_missing: row["copy_missing"] === 1,
        billed: isAhead ? total : debt,
        paid,
        left: isAhead ? Math.max(0, (total as number) - paid) : open,
      };
    },
    select:
      () => `t.code AS code, t.account_id AS customer, t.kind AS contract_kind,
      t.starts_at AS starts_at, t.ends_at AS ends_at, ${state()} AS state, t.status AS status,
      t.total AS total, t.discount_kind AS discount_kind, t.discount_value AS discount_value,
      t.discount_amount + t.cut_amount AS discount_amount, ${returnsToday()} AS returns_today`,
    booleans: ["returns_today"],
    name: "t.starts_at",
    sorts: { code: "t.code", ends_at: "t.ends_at" },
    filters: {
      ...text.filter,
      state: (value) => ({
        sql: `(${state()}) IN (${(value as string[]).map(() => "?").join(",")})`,
        params: value as string[],
      }),
      "returns-today": (value) => ({
        sql: `${returnsToday()} = ${value === true ? "1" : "0"}`,
        params: [],
      }),
      "copy-missing": (value) => ({
        sql: `${COPY_MISSING} = ${value === true ? "1" : "0"}`,
        params: [],
      }),
      customer: "t.account_id",
      vehicle: (value) => ({
        sql: `EXISTS (SELECT 1 FROM trip_rental_line l WHERE l.contract_id = t.id
          AND l.deleted_at IS NULL AND l.vehicle_id IN (${(value as string[]).map(() => "?").join(",")}))`,
        params: value as string[],
      }),
    },
  });
  const final = (): never => {
    throw tripError("WRONG_STATUS", "Kiralama kendi işlemleriyle değişir.");
  };
  return { ...view, list: text.list(view.list), save: final, remove: final };
};

/** Who a driver is, as the contract keeps it; what the card lacks is written to the card too. */
const facts = z
  .object({
    id_kind: z.enum(["tckn", "foreign_id", "passport"]),
    id_no: z.string().trim().max(30),
    passport_country: z.string().trim().max(60).nullable(),
    address: z.string().trim().max(500),
    birth_date: day,
    licence_no: z.string().trim().max(30),
    licence_class: z.string().trim().max(30),
    licence_issued_on: day,
    licence_valid_until: day.nullable(),
  })
  .partial();
const NEEDED = [
  ["id_no", "kimlik no"],
  ["address", "adres"],
  ["birth_date", "doğum tarihi"],
  ["licence_no", "ehliyet no"],
  ["licence_class", "ehliyet sınıfı"],
  ["licence_issued_on", "ehliyetin veriliş tarihi"],
] as const;

const contractInput = z
  .object({
    id: id.nullable().default(null),
    version: z.number().int().optional(),
    reservation: id.nullable().default(null),
    customer: id,
    kind: z.enum(["short", "long_term"]).default("short"),
    isConsumer: z.boolean(),
    coverKind: z.enum(["kasko", "own_cover"], {
      error: "Güvencenin türünü seçin.",
    }),
    coverDeductible: z.number().int().min(0).default(0),
    personalAccident: z.boolean().default(false),
    vehicle: id,
    /** The class the vehicle was chosen from: one of another class is refused. */
    vehicleClass: id.nullable().default(null),
    /** The class it is priced by, when a higher one is given for the same price. */
    priceClass: id.nullable().default(null),
    startsAt: wallTime,
    endsAt: wallTime,
    pickupPlace: z.string().trim().max(120).default(""),
    returnPlace: z.string().trim().max(120).default(""),
    kmLimitMode: z.enum(["daily", "total", "unlimited"]),
    kmLimit: z.number().int().min(0).max(1_000_000).nullable().default(null),
    extraKmPrice: z.number().int().min(0).nullable().default(null),
    fuelPolicy: z
      .enum(["same_level", "full_to_full", "prepaid"])
      .default("same_level"),
    extras: z
      .array(z.object({ extra: id, qty: z.number().int().min(1).max(99) }))
      .max(30)
      .default([]),
    /** A price other than the list's before the discount, with its reason; a long rental's month. */
    total: z
      .number()
      .int()
      .min(0)
      .max(100_000_000_000)
      .nullable()
      .default(null),
    manualReason: reason,
    /** Of the whole rental; left out, it stays as it was, or as its reservation has it. */
    discount: discountInput.optional(),
    specialTerms: z.string().trim().max(4_000).default(""),
    drivers: z
      .array(
        z.object({
          customer: id,
          facts: facts.default({}),
          overrideReason: z.string().trim().max(300).default(""),
        })
      )
      .min(1, "En az bir sürücü yazın.")
      .max(10),
  })
  .refine(({ startsAt, endsAt }) => endsAt > startsAt, {
    path: ["endsAt"],
    message: "Dönüş alıştan sonra olmalı.",
  })
  .refine(
    ({ kmLimitMode, kmLimit }) =>
      kmLimitMode === "unlimited" || kmLimit !== null,
    { path: ["kmLimit"], message: "Km sınırını yazın." }
  );
type ContractInput = z.infer<typeof contractInput>;

/** A contract's writing until the vehicle is given, its page and its two ends. */
const contractOperations = (
  world: TripWorld,
  contracts: Contracts,
  payments: Payments
): OperationTable => {
  const {
    bridge,
    clock,
    data,
    deposits,
    fleet,
    operations,
    services,
    setting,
  } = world;
  const { party } = services;
  const sequences = createSequences(data);

  /** The price: the list's, the user's own with its reason, or a month's. */
  const priceOf = (
    input: ContractInput,
    vehicleClass: string
  ): { price: ContractPrice; total: number; isManual: boolean } => {
    const days = rentalDays(
      input.startsAt,
      input.endsAt,
      setting("rental.graceMinutes")
    );
    if (input.kind === "long_term") {
      if (days <= SHORT_RENTAL_DAYS)
        throw tripError(
          "INVALID",
          "Uzun dönem kiralama en az 30 gündür.",
          "endsAt"
        );
      if (input.total === null || input.total === 0)
        throw tripError("INVALID", "Aylık bedeli yazın.", "total");
      return {
        price: {
          vehicleClass,
          days,
          tier: "Uzun dönem",
          rental: input.total,
          extras: quoteExtras(world, input.extras, days),
        },
        total: input.total,
        isManual: false,
      };
    }
    const request = {
      vehicleClass,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      extras: input.extras,
    };
    const quote =
      input.total === null
        ? quoteRental(world, request)
        : tryQuote(world, request);
    const extras = quote?.extras ?? quoteExtras(world, input.extras, days);
    const total = input.total ?? (quote?.total as number);
    const isManual = total !== quote?.total;
    return {
      price: {
        vehicleClass,
        days,
        tier: quote?.tier ?? "",
        rental: quote?.rental ?? total,
        extras,
      },
      total,
      isManual,
    };
  };

  /** What the regulation asks of a consumer's short rental before it is written. */
  const checkRegulated = (input: ContractInput, price: ContractPrice): void => {
    const { days, extras } = price;
    const least = minDailyKm(days) * (input.kmLimitMode === "total" ? days : 1);
    if (input.kmLimitMode !== "unlimited" && (input.kmLimit as number) < least)
      throw tripError(
        "INVALID",
        `Km sınırı en az ${least.toLocaleString("tr")} olmalı (Kiralama Yön. md. 13/2).`,
        "kmLimit"
      );
    if (extras.some(({ name, amount }) => amount > 0 && TOLL_TAG.test(name)))
      throw tripError(
        "INVALID",
        "Hızlı geçiş etiketi bedelsiz verilir; fiyatlı ek kalem olarak eklenmez (Kiralama Yön. md. 13/6).",
        "extras"
      );
  };

  const cardOf = (customer: string, field: string): RecordServiceRow => {
    const row = world.record(CUSTOMER.id).get(customer);
    if (row === null)
      throw tripError("NOT_FOUND", "Müşteri bulunamadı.", field);
    return row;
  };
  /** The drivers' rows: each fact from the contract's form, else from the card. */
  const driverRows = (input: ContractInput, vehicleClass: string): Row[] => {
    const limits = limitsOf(classOf(world, vehicleClass));
    const pickupOn = input.startsAt.slice(0, 10);
    return input.drivers.map((driver, index) => {
      const at = `drivers.${String(index)}`;
      const card = cardOf(driver.customer, `${at}.customer`);
      if (card["kind"] === "company")
        throw tripError(
          "INVALID",
          "Sürücü gerçek kişidir; şirketin sürücüsünü kendi kartıyla ekleyin.",
          `${at}.customer`
        );
      const given = Object.fromEntries(
        Object.entries(driver.facts).filter(([, value]) => value !== undefined)
      );
      const said = (field: string): string | null =>
        ((Object.hasOwn(given, field) ? given[field] : card[field]) ?? null) as
          string | null;
      const missing = NEEDED.find(([field]) => (said(field) ?? "") === "");
      if (missing !== undefined)
        throw tripError(
          "INVALID",
          `${card["name"] as string}: ${missing[1]} yazılmamış (Kiralama Yön. md. 10/3-b).`,
          `${at}.${missing[0]}`
        );
      const changed = Object.fromEntries(
        Object.entries(given).filter(([field, value]) => card[field] !== value)
      );
      if (Object.keys(changed).length > 0)
        world
          .record(CUSTOMER.id)
          .save({ id: card.id, version: card.version, values: changed }, card);
      const asked = {
        birthOn: said("birth_date"),
        licenceClass: said("licence_class") as string,
        licenceIssuedOn: said("licence_issued_on"),
        licenceValidUntil: said("licence_valid_until"),
      };
      const answer = checkDriver(asked, limits, pickupOn);
      const why = `${card["name"] as string}: ${eligibilityText(answer, limits)}`;
      if (answer.isBlocked)
        throw tripError(
          "BLOCKED",
          `${why}. Bu sürücüye araç verilmez (Kiralama Yön. md. 17/1).`,
          `${at}.licence_class`,
          { reason: "licence" }
        );
      if (!answer.isEligible && driver.overrideReason === "")
        throw tripError(
          "INVALID",
          `${why}. Yine de eklemek için nedenini yazın.`,
          `${at}.overrideReason`,
          {
            reason: "ineligible",
            suitable: suitableClasses(world, asked, pickupOn),
          }
        );
      return {
        contact_id: party.accounts.get(driver.customer as AccountId)
          ?.contactId as string,
        role: index === 0 ? "renter" : "additional",
        id_kind: said("id_kind") ?? "tckn",
        id_no: said("id_no"),
        passport_country: said("passport_country") ?? "",
        address: said("address"),
        birth_on: asked.birthOn,
        licence_no: said("licence_no"),
        licence_class: asked.licenceClass,
        licence_issued_on: asked.licenceIssuedOn,
        licence_valid_until: asked.licenceValidUntil,
        eligible: answer.isEligible,
        override_reason: answer.isEligible ? "" : driver.overrideReason,
      };
    });
  };

  /** An amount off a rental billed month by month does not say whether it is of one month or of all. */
  const refuseMonthlyAmount = (
    kind: ContractRow["kind"],
    discount: Discount | null
  ): void => {
    if (kind === "long_term" && discount !== null && "amount" in discount)
      throw tripError(
        "INVALID",
        "Uzun dönem kiralamada iskontoyu yüzde olarak yazın (ör. %10); her ayın bedelinden düşer.",
        "discount"
      );
  };

  /** Each month is a debt of its own: one of nothing cannot be written when the vehicle leaves. */
  const refuseFreeMonths = (kind: ContractRow["kind"], net: number): void => {
    if (kind === "long_term" && net === 0)
      throw tripError(
        "INVALID",
        "Uzun dönem kiralamada iskonto aylık bedelin tamamını alamaz; daha düşük bir yüzde yazın.",
        "discount"
      );
  };

  const save = (input: ContractInput): { id: string; code: string } => {
    const { startsAt, endsAt, isConsumer } = input;
    const previous = input.id === null ? null : contracts.need(input.id);
    if (previous !== null && previous.status !== "draft")
      throw tripError(
        "WRONG_STATUS",
        "Araç teslim edildikten sonra sözleşme değişmez; süreyi “Uzat” ile değiştirin."
      );
    // Its months stay the renter's they were charged to: the days before keep them.
    if (
      previous !== null &&
      previous.billing_schedule_id !== null &&
      (input.customer !== previous.account_id || input.kind !== previous.kind)
    )
      throw tripError(
        "INVALID",
        "Teslimi geri alınan uzun dönem kiralamanın kiracısı ve türü değişmez; bunu iptal edip yenisini açın.",
        input.customer === previous.account_id ? "kind" : "customer"
      );
    cardOf(input.customer, "customer");
    const cover = {
      kind: input.coverKind,
      isConsumer,
      deductible: input.coverDeductible,
    };
    if (!isCoverAllowed(cover))
      throw tripError(
        "INVALID",
        "Muafiyet yalnız kaskolu ticari kiralamada yazılır (Kiralama Yön. md. 16/10).",
        "coverDeductible"
      );
    const vehicle = world.record(VEHICLE.id).get(input.vehicle);
    if (vehicle === null)
      throw tripError("NOT_FOUND", "Araç bulunamadı.", "vehicle");
    const vehicleClass = vehicle["vehicle_class"] as string;
    if (input.vehicleClass !== null && input.vehicleClass !== vehicleClass)
      throw tripError(
        "CONFLICT",
        "Seçilen araç bu sınıfta değil; aracı yeniden seçin.",
        "vehicle"
      );
    const booking =
      input.reservation === null
        ? null
        : world.record(RESERVATION.id).get(input.reservation);
    if (input.reservation !== null && booking?.["is_open"] !== true)
      throw tripError(
        "WRONG_STATUS",
        "Bu rezervasyon kapanmış ya da sözleşmesi yapılmış."
      );
    if (previous !== null)
      keepPayer(
        world,
        contracts.advancesOf(previous.id),
        input.customer,
        "customer"
      );
    if (booking !== null)
      keepPayer(
        world,
        [{ type: TRIP_RECORD_TYPES.reservation, id: booking.id }],
        input.customer,
        "customer"
      );
    const line = previous === null ? null : contracts.lastLine(previous.id);
    const {
      price,
      total: gross,
      isManual,
    } = priceOf(
      input,
      input.priceClass ??
        (booking?.["vehicle_class"] as string | undefined) ??
        (line?.vehicle_id === input.vehicle
          ? previous?.price.vehicleClass
          : undefined) ??
        vehicleClass
    );
    if (
      input.kind === "short" &&
      isShortConsumer({ isConsumer, days: price.days })
    )
      checkRegulated(input, price);
    const kept = previous ?? (booking === null ? null : columnsOf(booking));
    const discount =
      input.discount === undefined
        ? kept === null
          ? null
          : discountOf(kept)
        : input.discount;
    refuseMonthlyAmount(input.kind, discount);
    const { net, columns } = discounted(
      gross,
      discount,
      input.discount !== undefined
    );
    refuseFreeMonths(input.kind, net);

    // The reservation gives its place up first; a refusal below takes the whole save back.
    if (booking !== null)
      contracts.reservations.update(booking.id, booking.version, {
        status: "converted",
        account_id: input.customer,
      });
    refuseBusy(
      checkAvailability(
        {
          vehicleId: input.vehicle,
          startsAt,
          endsAt,
          ...(line === null ? {} : { except: line.id }),
        },
        fleet.planOf(vehicleClass, { startsAt, endsAt })
      ),
      true
    );
    const drivers = driverRows(input, vehicleClass);

    const code =
      previous?.code ??
      sequences.next("trip.contract", { prefix: "KS-", width: 6 }).text;
    const row = {
      account_id: input.customer,
      vehicle_id: input.vehicle,
      kind: input.kind,
      renter_is_consumer: isConsumer,
      cover_kind: input.coverKind,
      cover_deductible: input.coverDeductible,
      personal_accident_cover: input.personalAccident,
      starts_at: startsAt,
      ends_at: endsAt,
      pickup_place: input.pickupPlace,
      return_place: input.returnPlace,
      km_limit_mode: input.kmLimitMode,
      km_limit: input.kmLimitMode === "unlimited" ? null : input.kmLimit,
      extra_km_price: input.extraKmPrice,
      fuel_policy: input.fuelPolicy,
      price_json: JSON.stringify(price),
      total: net,
      ...columns,
      cut_amount: 0,
      price_manual: isManual,
      manual_reason: isManual ? input.manualReason : "",
      special_terms: input.specialTerms,
    };
    const saved = (
      previous === null
        ? contracts.contracts.insert({
            ...row,
            code,
            code_key: uniqueKey(code),
            status: "draft",
          })
        : contracts.contracts.update(previous.id, input.version as number, row)
    )["id"] as string;
    const place = {
      vehicle_id: input.vehicle,
      starts_at: startsAt,
      ends_at: endsAt,
    };
    if (line === null)
      contracts.lines.insert({
        ...place,
        contract_id: saved,
        status: "reserved",
      });
    else contracts.lines.update(line.id, line.version, place);
    replaceChildren(
      data,
      TRIP_TABLE.rental_driver,
      { contract_id: saved },
      ["contact_id"],
      drivers
    );
    replaceChildren(
      data,
      TRIP_TABLE.rental_extra,
      { contract_id: saved },
      ["product_id"],
      price.extras.map(({ extra, per, qty, unitPrice }) => ({
        product_id: extra,
        per,
        qty: qty * QTY,
        unit_price: unitPrice,
      }))
    );
    if (booking !== null)
      contracts.reservations.update(
        booking.id,
        contracts.reservations.require(booking.id)["version"] as number,
        { contract_id: saved }
      );
    // An invoice's draft written before is of the old rent.
    if (previous !== null)
      renewDrafts(
        world,
        { type: TRIP_RECORD_TYPES.contract, id: saved },
        previous.account_id
      );
    return { id: saved, code };
  };

  /** Why a rental's discount can no longer change; null when it can. */
  const whyDiscountStays = (contract: ContractRow): string | null => {
    if (contract.status === "cancelled")
      return "İptal edilen kiralamanın iskontosu değişmez.";
    if (contract.kind === "long_term" && contract.status !== "draft")
      return "Uzun dönem kiralamanın iskontosu araç teslim edilmeden yazılır; aylık bedel sonra değişmez.";
    return services.invoices
      .liveInvoices({
        origin: { type: TRIP_RECORD_TYPES.contract, id: contract.id },
      })
      .some(({ finalizedAt }) => finalizedAt !== null)
      ? "Faturası kesilen kiralamanın iskontosu değişmez; önce faturayı iptal edin."
      : null;
  };
  const setDiscount = (
    contractId: string,
    discount: Discount | null
  ): { total: number; discount: number } => {
    const contract = contracts.need(contractId);
    const stays = whyDiscountStays(contract);
    if (stays !== null) throw tripError("BLOCKED", stays, "discount");
    refuseMonthlyAmount(contract.kind, discount);
    const { cut_amount: cut } = contract;
    const gross = grossOf(contract);
    const { net, columns } = discounted(gross, discount, true);
    refuseFreeMonths(contract.kind, net);
    const total = net - cut;
    if (total < 0)
      throw tripError(
        "INVALID",
        `İskonto ve iadedeki indirim (${money(cut)}) birlikte toplamı (${money(gross)}) aşıyor.`,
        "discount"
      );
    const ref = { type: TRIP_RECORD_TYPES.contract, id: contractId };
    // A rental that waited for the rest of its money may owe nothing now.
    aroundMoney(world.hooks, contract.account_id, () => {
      contracts.update(contractId, { total, ...columns });
      if (contract.status !== "draft") {
        contracts.setDebt(contract, {
          amount: total,
          on: contracts.outDay(contractId),
          extras: extrasOf(contract),
        });
        // Money taken for what is taken off now pays the renter's other debts, or stays theirs.
        party.ledger.settle(contract.account_id as AccountId);
      }
      renewDrafts(world, ref, contract.account_id);
    });
    return { total, discount: columns.discount_amount + cut };
  };

  const reservationOf = (contract: string): Row | undefined =>
    contracts.reservations.list({
      where: "contract_id = ?",
      params: [contract],
    })[0];
  /** The rental's own money for its page, and beside it what else the renter owes. */
  const moneyOf = (contract: ContractRow) => {
    const own = contracts.moneyFor(contract);
    const charges = contracts
      .chargesOf(contract.id)
      .filter(({ status }) => status === "charged" || status === "disputed")
      .reduce(
        (sum, { amount, fee_amount: fee }) =>
          sum + (amount as number) + (fee as number),
        0
      );
    const ownIds = new Set(contracts.debtsOf(contract).map((ref) => ref.id));
    return {
      own,
      charges,
      /** The renter's open debts that are not this rental's. */
      older: party.ledger
        .openDebts({ accountId: contract.account_id as AccountId })
        .filter(({ movement }) => !ownIds.has(movement.sourceId as string))
        .reduce((sum, { movement }) => sum + movement.openAmount, 0),
    };
  };

  const detail = (contractId: string) => {
    const contract = contracts.need(contractId);
    const isRegulated = isUnderRegulation(contract);
    const ref = { type: TRIP_RECORD_TYPES.contract, id: contractId };
    const { rent, days } = depositBasis(contract);
    const lines = contracts.linesOf(contractId).map((line) => {
      const { objectId } = world.cards.keysOf(line.vehicle_id);
      const card = world.cards.profile(objectId);
      const shown = (kind: "in" | "out") => {
        const handover = contracts.handoverOf(line.id, kind);
        return handover === null
          ? null
          : {
              id: handover.id,
              at: handover.at,
              km: handover.km,
              fuel: handover.fuel_eighths,
              isClean: handover.clean === 1,
              note: handover.note,
              checklist: JSON.parse(handover.checklist_json) as unknown,
              isSigned: handover.signature !== "",
              givenAs: handover.given_as,
            };
      };
      return {
        id: line.id,
        vehicle: line.vehicle_id,
        plate: card.plate,
        title: `${card.make} ${card.model}`.trim(),
        body: card.bodyType,
        km: services.assets.meters.last(objectId as ObjectId)?.value ?? null,
        startsAt: line.starts_at,
        endsAt: line.ends_at,
        returnedAt: line.returned_at,
        status: line.status,
        swapReason: line.swap_reason,
        out: shown("out"),
        in: shown("in"),
      };
    });
    const renter = cardOf(contract.account_id, "customer");
    const reservation = reservationOf(contractId);
    return {
      id: contractId,
      version: contract.version,
      code: contract.code,
      status: contract.status,
      isSettled: contract.settled_at !== null,
      isLate: contract.status === "open" && contract.ends_at < world.wallNow(),
      kind: contract.kind,
      isConsumer: contract.renter_is_consumer === 1,
      isRegulated,
      customer: {
        id: contract.account_id,
        name: renter["name"],
        phone: renter["phone"],
        isRisky: renter["risky"],
        riskReason: renter["risk_reason"],
      },
      reservation:
        reservation === undefined
          ? null
          : { id: reservation["id"], code: reservation["code"] },
      coverKind: contract.cover_kind,
      coverDeductible: contract.cover_deductible,
      personalAccident: contract.personal_accident_cover === 1,
      startsAt: contract.starts_at,
      endsAt: contract.ends_at,
      pickupPlace: contract.pickup_place,
      returnPlace: contract.return_place,
      kmLimitMode: contract.km_limit_mode,
      kmLimit: contract.km_limit,
      extraKmPrice: contract.extra_km_price,
      fuelPolicy: contract.fuel_policy,
      specialTerms: contract.special_terms,
      price: contract.price,
      total: contract.total,
      /** The price before the discount and what the return took off. */
      gross: grossOf(contract),
      discount: discountOf(contract),
      discountAmount: contract.discount_amount,
      cutAmount: contract.cut_amount,
      discountStays: whyDiscountStays(contract),
      isPriceManual: contract.price_manual === 1,
      manualReason: contract.manual_reason,
      lines,
      drivers: contracts.driversOf(contractId).map((driver) => {
        const account = party.accounts.list({
          contactId: driver.contact_id as never,
        }).rows[0]?.id as string;
        return {
          ...driver,
          customer: account,
          name: cardOf(account, "drivers")["name"],
        };
      }),
      money: {
        open: contracts.openOf(contracts.debtsOf(contract)),
        advance: takenFor(world, contracts.advancesOf(contractId)),
        ...moneyOf(contract),
        held: deposits.heldOf(ref),
        depositAsked: depositAskedOf(world, contracts, contract),
        depositMost: isRegulated ? maxDeposit(rent, days) : null,
        deposits: deposits
          .ofSource(ref)
          .map((each) => world.record(DEPOSIT.id).get(each.id)),
      },
      charges: contracts.chargesOf(contractId).map((charge) => ({
        id: charge["id"],
        kind: charge["kind"],
        status: charge["status"],
        occurredAt: charge["occurred_at"],
        amount: (charge["amount"] as number) + (charge["fee_amount"] as number),
        note: charge["note"],
        open: contracts.openOf([
          { type: TRIP_RECORD_TYPES.chargeback, id: charge["id"] as string },
        ]),
      })),
      months:
        contract.kind === "short"
          ? []
          : contracts
              .rentDebts(contract)
              .filter(({ type }) => type !== TRIP_RECORD_TYPES.contract)
              .map(({ id: accrual }) => {
                const row = services.billingSchedule.getAccrual(
                  accrual as never
                );
                return {
                  id: accrual,
                  from: row.periodStart,
                  to: row.periodEnd,
                  dueOn: row.dueDate,
                  amount: row.amount,
                  open: row.openAmount as number,
                };
              }),
      invoices: contracts
        .debtsOf(contract)
        .flatMap((origin) => services.invoices.liveInvoices({ origin }))
        .filter(
          (invoice, index, all) =>
            all.findIndex((other) => other.id === invoice.id) === index
        )
        .map((invoice) => ({
          id: invoice.id,
          number: invoice.number,
          date: invoice.date,
          payable: invoice.totals.payable,
          isFinal: invoice.finalizedAt !== null,
        })),
      notices: contracts.notices
        .list({
          where: "contract_id = ?",
          params: [contractId],
          orderBy: "created_at, id",
        })
        .map((notice) => ({
          id: notice["id"],
          kind: notice["kind"],
          status: notice["status"],
          doneAt: notice["done_at"],
          reference: notice["reference"],
        })),
      companyMissing: isRegulated ? rentalCompany(world).missing : [],
      now: world.wallNow(),
    };
  };

  return {
    ...bridge(CONTRACT, contractRecord(world, contracts)),
    ...operationTable(operations, "rental", {
      "rental.contract.save": operation({
        input: contractInput,
        undo: "Kiralama kaydedildi",
        run: save,
      }),
      "rental.contract.detail": operation({
        input: z.object({ contract: id }),
        run: ({ contract }) => detail(contract),
      }),
      // İskonto, on the whole rental: typed in its row of the list or on its page.
      "rental.contract.discount": operation({
        input: z.object({ contract: id, discount: discountInput }),
        undo: "İskonto değişti",
        run: ({ contract, discount }) => setDiscount(contract, discount),
      }),
      // What the wizard shows before anything is saved: the price and the regulation's limits.
      "rental.contract.preview": operation({
        input: z.object({
          vehicleClass: id,
          startsAt: wallTime,
          endsAt: wallTime,
          extras: z
            .array(z.object({ extra: id, qty: z.number().int().min(1) }))
            .default([]),
          isConsumer: z.boolean().default(true),
        }),
        run: ({ isConsumer, ...request }) => {
          const quote = tryQuote(world, request);
          const days = rentalDays(
            request.startsAt,
            request.endsAt,
            setting("rental.graceMinutes")
          );
          const vehicleClass = classOf(world, request.vehicleClass);
          const isRegulated = isShortConsumer({ isConsumer, days });
          const kmLimit = (vehicleClass["daily_km_limit"] ??
            setting("rental.dailyKmLimit")) as number;
          const deposit = (vehicleClass["deposit_amount"] ?? 0) as number;
          const most =
            isRegulated && quote !== null
              ? maxDeposit(quote.rental, days)
              : null;
          return {
            days,
            graceMinutes: setting("rental.graceMinutes"),
            quote,
            isRegulated,
            kmLimit: isRegulated
              ? Math.max(kmLimit, minDailyKm(days))
              : kmLimit,
            extraKmPrice: vehicleClass["extra_km_price"],
            deposit:
              quote === null
                ? deposit
                : askedDeposit({
                    asked: deposit,
                    days,
                    isRegulated,
                    rent: quote.rental,
                  }),
            depositMost: most,
          };
        },
      }),
      "rental.contract.cancel": operation({
        input: z.object({
          contract: id,
          reason,
          cut: z.number().int().min(0).default(0),
          /** What is not kept goes back now; else it stays on the renter's account. */
          giveBack: z.boolean().default(false),
          accept,
        }),
        write: true,
        run: ({
          contract: contractId,
          reason: why,
          cut,
          giveBack,
          accept: yes,
        }) => {
          const contract = contracts.need(contractId);
          if (contract.status !== "draft")
            throw tripError(
              "WRONG_STATUS",
              "Araç teslim edildikten sonra kiralama iptal edilmez; iade alın."
            );
          if (
            deposits.heldOf({
              type: TRIP_RECORD_TYPES.contract,
              id: contractId,
            }) > 0
          )
            throw tripError(
              "BLOCKED",
              "Önce tutulan teminatı geri verin.",
              undefined,
              { reason: "depositHeld" }
            );
          const refs = contracts.advancesOf(contractId);
          const paid = takenFor(world, refs);
          const give = payments.giverOf(refs);
          const { rent, days } = rentBasis(contract);
          const most = isUnderRegulation(contract)
            ? Math.min(
                paid,
                cancelCut(
                  { pickupAt: contract.starts_at, days, rent },
                  world.wallNow()
                )
              )
            : paid;
          if (cut > most)
            throw tripError(
              "INVALID",
              `Kesinti en çok ${money(most)} olabilir.`,
              "cut"
            );
          if (cut > 0)
            contracts.setDebt(contract, {
              amount: cut,
              on: clock.today(),
              extras: 0,
            });
          const line = contracts.lastLine(contractId);
          contracts.lines.update(line.id, line.version, {
            status: "cancelled",
          });
          contracts.update(contractId, {
            status: "cancelled",
            cancel_reason: why,
            closed_at: clock.now(),
          });
          if (giveBack && paid > cut)
            give({
              customer: contract.account_id,
              amount: paid - cut,
              note: `${contract.code} · iptal iadesi`,
              accept: yes,
            });
        },
      }),
      // Cancelled by mistake: it waits for its vehicle's delivery again; what was given back stays
      // given.
      "rental.contract.reopen": operation({
        input: z.object({ contract: id }),
        write: true,
        run: ({ contract: contractId }) => {
          const contract = contracts.need(contractId);
          if (contract.status !== "cancelled")
            throw tripError("WRONG_STATUS", "Bu kiralama iptal edilmemiş.");
          const line = contracts.lastLine(contractId);
          const { starts_at: startsAt, ends_at: endsAt } = line;
          refuseBusy(
            checkAvailability(
              { vehicleId: line.vehicle_id, startsAt, endsAt, except: line.id },
              fleet.planOf(
                world.record(VEHICLE.id).get(line.vehicle_id)?.[
                  "vehicle_class"
                ] as string,
                { startsAt, endsAt }
              )
            ),
            true
          );
          contracts.setDebt(contract, {
            amount: 0,
            on: clock.today(),
            extras: 0,
            reason: null,
            isTakenBack: true,
          });
          contracts.lines.update(line.id, line.version, { status: "reserved" });
          contracts.update(contractId, {
            status: "draft",
            cancel_reason: "",
            closed_at: null,
          });
        },
      }),
    }),
  };
};

export { contractOperations, COPY_MISSING_STATUS, OPEN_AMOUNT, openSql };
