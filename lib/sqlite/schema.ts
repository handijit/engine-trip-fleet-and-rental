import { column, defineSchema } from "@handijitcom/engine-kit/sqlite";
import type { SchemaColumn, SchemaTable } from "@handijitcom/engine-kit/sqlite";

/** The engine's catalog short name and its tables' prefix (engine document section 1). */
const ENGINE = Object.freeze({ name: "trip", prefix: "trip_" });

const {
  text,
  required,
  optionalText,
  optionalInstant,
  day,
  optionalDay,
  wallTime,
  optionalWallTime,
  object,
  list,
  optionalId,
  anyId,
  key,
  flag,
  whole,
  optionalWhole,
  scaled,
  optionalScaled,
  amount,
  quantity,
  ref,
  optionalRef,
  choice,
  currency,
} = column;

/** An amount in kuruş that must be given; `check` over its name. */
const money = (check = "$ >= 0"): SchemaColumn => ({
  sql: `INTEGER NOT NULL CHECK (${check})`,
  spec: { type: "integer", scale: "kurus" },
});
/** A choice that may be left empty (`''`). */
const choiceOrEmpty = (values: readonly string[]): SchemaColumn => ({
  sql: `TEXT NOT NULL DEFAULT '' CHECK ($ IN ('',${values.map((value) => `'${value}'`).join(",")}))`,
  spec: { type: "text" },
});
const requiredObject: SchemaColumn = {
  sql: "TEXT NOT NULL",
  spec: { type: "json" },
};
const FUELS = ["petrol", "diesel", "lpg", "hybrid", "electric"] as const;
const GEARS = ["manual", "automatic"] as const;

/** Section 3.1's tables in its order, by the module that writes them. */
const TABLES = {
  // party
  customer: {
    columns: {
      account_id: ref("party_account"),
      risky: flag(),
      risk_reason: text,
      // Who the renter or a driver is: a T.C. number is the card's own (`party_contact`).
      id_kind: choiceOrEmpty(["tckn", "foreign_id", "passport"]),
      id_no: text,
      passport_country: text,
      licence_no: text,
      licence_class: text,
      licence_issued_on: optionalDay,
      licence_valid_until: optionalDay,
    },
    unique: [["account_id"]],
    checks: [
      "risky = 0 OR risk_reason <> ''",
      "licence_valid_until IS NULL OR licence_issued_on IS NULL OR licence_valid_until > licence_issued_on",
    ],
  },
  // rates
  vehicle_class: {
    columns: {
      code: required,
      code_key: key("code"),
      name: required,
      min_driver_age: whole("$ BETWEEN 18 AND 99", 21),
      min_licence_years: whole("$ BETWEEN 0 AND 60", 1),
      transmission: choiceOrEmpty(GEARS),
      deposit_amount: scaled("kurus"),
      currency,
      daily_km_limit: optionalWhole(),
      extra_km_price: optionalScaled("price4"),
      active: flag(true),
    },
    unique: [["code_key"]],
  },
  // vehicles
  vehicle: {
    columns: {
      object_id: ref("asset_object"),
      class_id: optionalRef("trip_vehicle_class"),
      ownership: {
        sql: "TEXT NOT NULL DEFAULT 'owned' CHECK ($ IN ('owned','leased','partner'))",
        spec: { type: "text" },
      },
      fuel: choiceOrEmpty(FUELS),
      transmission: choiceOrEmpty(GEARS),
      status: choice([
        "available",
        "maintenance",
        "damaged",
        "out_of_service",
        "sold",
      ]),
      // Why a vehicle is not available, and when it is back if that is known.
      status_note: text,
      status_until: optionalWallTime,
      // The days it was sold on and, once it came back, came back on: `[{ from, to }]`.
      sold_json: list,
      hgs_tag_no: text,
      // What the vehicle is found by: its plate, chassis number, make, model, year and colour.
      card_words: text,
    },
    search: ["hgs_tag_no", "card_words"],
    unique: [["object_id"]],
    index: [["class_id", "status"]],
  },
  vehicle_expense: {
    class: "ledger",
    columns: {
      object_id: ref("asset_object"),
      kind: choice([
        "maintenance",
        "repair",
        "tyre",
        "inspection",
        "insurance",
        "tax",
        "paint",
        "expertise",
        "cleaning",
        "notary",
        "listing",
        "fuel",
        "other",
      ]),
      spent_on: day,
      // A reversing row takes the whole amount back: it is the one below zero.
      amount: money("$ >= 0 OR reverses_id IS NOT NULL"),
      vat_amount: scaled("kurus", "$ >= 0 OR reverses_id IS NOT NULL"),
      currency,
      supplier_account_id: optionalRef("party_account"),
      km: optionalWhole(),
      note: text,
      treasury_movement_id: optionalId,
      reverses_id: optionalRef("trip_vehicle_expense"),
    },
    unique: [["reverses_id"]],
    index: [["object_id", "spent_on"], ["supplier_account_id"]],
  },
  // rental
  reservation: {
    columns: {
      code: required,
      code_key: key("code"),
      status: choice([
        "pending",
        "confirmed",
        "converted",
        "cancelled",
        "no_show",
      ]),
      account_id: optionalRef("party_account"),
      contact_name: required,
      phone_e164: text,
      class_id: ref("trip_vehicle_class"),
      vehicle_id: optionalRef("trip_vehicle"),
      pickup_at: wallTime,
      return_at: wallTime,
      pickup_place: text,
      return_place: text,
      channel: choice(["office", "phone", "web", "agency", "other"]),
      quoted_total: optionalScaled("kurus"),
      currency,
      note: text,
      contact_id_no: text,
      contact_email: text,
      additional_driver: text,
      // The price it was promised at, which a cancellation is counted from.
      price_json: object,
      cancel_reason: text,
      cancelled_on: optionalDay,
      contract_id: optionalRef("trip_rental_contract"),
    },
    search: ["code", "contact_name", "phone_e164"],
    unique: [["code_key"]],
    index: [
      ["class_id", "pickup_at"],
      ["status", "pickup_at"],
      ["vehicle_id", "pickup_at"],
      ["account_id"],
      ["contract_id"],
    ],
    checks: [
      "return_at > pickup_at",
      "status NOT IN ('cancelled','no_show') OR cancel_reason <> ''",
    ],
  },
  rental_contract: {
    columns: {
      code: required,
      code_key: key("code"),
      account_id: ref("party_account"),
      kind: choice(["short", "long_term"]),
      renter_is_consumer: {
        sql: "INTEGER NOT NULL CHECK ($ IN (0,1))",
        spec: { type: "boolean" },
      },
      // The vehicle of its last line, kept here so that a search by plate reads one index.
      vehicle_id: ref("trip_vehicle"),
      cover_kind: choice(["kasko", "own_cover"]),
      cover_deductible: scaled("kurus"),
      personal_accident_cover: flag(),
      status: choice(["draft", "open", "returned", "closed", "cancelled"]),
      starts_at: wallTime,
      ends_at: wallTime,
      // The end the contract was signed with, once it was extended.
      extended_from: optionalText,
      pickup_place: text,
      return_place: text,
      km_limit_mode: choice(["daily", "total", "unlimited"]),
      km_limit: optionalWhole(),
      extra_km_price: optionalScaled("price4"),
      fuel_policy: {
        sql: "TEXT NOT NULL DEFAULT 'same_level' CHECK ($ IN ('same_level','full_to_full','prepaid'))",
        spec: { type: "text" },
      },
      price_json: requiredObject,
      total: money(),
      currency,
      price_manual: flag(),
      manual_reason: text,
      // What each change of a short one's debt had of the extras and why, by its day: the reports of
      // the days behind read it, not the price as it is now (`RentDay`).
      rent_json: list,
      // What the other vehicles have of a swapped contract's rent, by the day it was known (`RentShare`).
      share_json: list,
      special_terms: text,
      billing_schedule_id: optionalId,
      cancel_reason: text,
      // When the differences of the return were settled, with something to charge or without.
      settled_at: optionalInstant,
      closed_at: optionalInstant,
    },
    search: ["code"],
    unique: [["code_key"]],
    index: [["status"], ["account_id", "deleted_at", "id"]],
    raw: [
      // A search reads this and no row: counted whole, shown from the newest until a page is full.
      "CREATE INDEX $_recent_idx ON $ (starts_at, vehicle_id, account_id, search, deleted_at, id) WHERE deleted_at IS NULL",
      // The few whose debt was changed on a later day: only theirs is added up day by day.
      "CREATE INDEX $_changed_idx ON $ (id) WHERE json_array_length(rent_json) > 1",
      // The few whose rent is shared among vehicles.
      "CREATE INDEX $_shared_idx ON $ (id) WHERE share_json <> '[]'",
    ],
    checks: [
      "ends_at > starts_at",
      // A consumer is never asked for the casco policy's deductible (Kiralama Yön. md. 16/10).
      "cover_deductible = 0 OR (cover_kind = 'kasko' AND renter_is_consumer = 0)",
      "km_limit_mode = 'unlimited' OR km_limit IS NOT NULL",
      "price_manual = 0 OR manual_reason <> ''",
      "kind = 'long_term' OR billing_schedule_id IS NULL",
      "status <> 'cancelled' OR cancel_reason <> ''",
    ],
  },
  rental_line: {
    columns: {
      contract_id: ref("trip_rental_contract"),
      vehicle_id: ref("trip_vehicle"),
      starts_at: wallTime,
      ends_at: wallTime,
      returned_at: optionalWallTime,
      status: choice(["reserved", "out", "returned", "swapped", "cancelled"]),
      swapped_from_id: optionalRef("trip_rental_line"),
      swap_reason: text,
    },
    index: [
      ["vehicle_id", "starts_at"],
      ["contract_id", "id"],
      // The few that are out or promised, of all there ever were.
      ["status", "starts_at"],
    ],
    raw: [
      "CREATE INDEX $_vehicle_idx ON $ (vehicle_id, contract_id) WHERE deleted_at IS NULL",
      // The few contracts whose vehicle was swapped: the reports share only their rent out.
      "CREATE INDEX $_swapped_idx ON $ (contract_id) WHERE swapped_from_id IS NOT NULL",
    ],
    checks: ["ends_at > starts_at"],
  },
  rental_driver: {
    columns: {
      contract_id: ref("trip_rental_contract"),
      contact_id: ref("party_contact"),
      role: choice(["renter", "additional"]),
      id_kind: choice(["tckn", "foreign_id", "passport"]),
      id_no: required,
      passport_country: text,
      address: required,
      birth_on: day,
      licence_no: required,
      licence_class: required,
      licence_issued_on: day,
      licence_valid_until: optionalDay,
      eligible: {
        sql: "INTEGER NOT NULL CHECK ($ IN (0,1))",
        spec: { type: "boolean" },
      },
      override_reason: text,
    },
    unique: [["contract_id", "contact_id"]],
    index: [["contact_id"]],
    checks: [
      "eligible = 1 OR override_reason <> ''",
      "id_kind <> 'passport' OR passport_country <> ''",
    ],
  },
  rental_extra: {
    columns: {
      contract_id: ref("trip_rental_contract"),
      product_id: ref("product_product"),
      per: choice(["day", "rental"]),
      qty: quantity,
      unit_price: {
        sql: "INTEGER NOT NULL CHECK ($ >= 0)",
        spec: { type: "integer", scale: "price4" },
      },
    },
    index: [["contract_id"]],
  },
  handover: {
    columns: {
      line_id: ref("trip_rental_line"),
      kind: choice(["out", "in"]),
      at: wallTime,
      km: whole(),
      fuel_eighths: whole("$ BETWEEN 0 AND 8"),
      checklist_json: object,
      clean: flag(true),
      contactless: flag(),
      left_at: optionalWallTime,
      note: text,
      // The renter's signature as a picture; empty: signed on the paper.
      signature: text,
      // How the renter was given the copy (Kiralama Yön. md. 10/1, 16/6); empty: not yet.
      given_as: choiceOrEmpty(["paper", "electronic"]),
    },
    unique: [["line_id", "kind"]],
    raw: [
      "CREATE INDEX $_ungiven_idx ON $ (at) WHERE given_as = '' AND deleted_at IS NULL",
    ],
    checks: ["contactless = 0 OR (kind = 'in' AND left_at IS NOT NULL)"],
  },
  // billing
  deposit: {
    columns: {
      source_type: required,
      source_id: anyId,
      account_id: ref("party_account"),
      kind: choice(["cash", "card_hold", "transfer"]),
      amount,
      captured: scaled("kurus"),
      currency,
      status: choice([
        "held",
        "partly_captured",
        "captured",
        "released",
        "refunded",
      ]),
      taken_on: day,
      treasury_deposit_id: optionalId,
      hold_ref: text,
      hold_expires_on: optionalDay,
      closed_at: optionalInstant,
      note: text,
    },
    index: [["status"], ["source_id"], ["taken_on"], ["account_id"]],
    checks: [
      "captured <= amount",
      "(kind = 'card_hold') = (treasury_deposit_id IS NULL)",
    ],
  },
  // rental, charges
  chargeback: {
    columns: {
      kind: choice([
        "toll",
        "toll_violation",
        "traffic_fine",
        "damage",
        "value_loss",
        "fuel",
        "extra_km",
        "late_return",
        "cleaning",
        "other",
      ]),
      vehicle_id: ref("trip_vehicle"),
      occurred_at: wallTime,
      amount: money(),
      fee_amount: scaled("kurus"),
      currency,
      place: text,
      document_no: text,
      notified_on: optionalDay,
      due_on: optionalDay,
      source: choice(["return", "file", "manual"]),
      source_hash: optionalText,
      line_id: optionalRef("trip_rental_line"),
      status: choice(["unmatched", "matched", "charged", "disputed", "waived"]),
      driver_notice_on: optionalDay,
      // The office the notice of the driver was written to.
      driver_notice_to: text,
      // Why a damage is outside the cover (`OUTSIDE_COVER`); empty for one within it.
      outside_cover: text,
      note: text,
      waive_reason: text,
      // The day it was written to the renter's account, and the one it was given up on: what it
      // brings is of the first and goes on the second. Empty for one not asked for, or given up the
      // day it was written.
      charged_on: optionalDay,
      uncharged_on: optionalDay,
    },
    unique: [["source_hash"]],
    index: [["line_id"]],
    // The lists of a fleet's hundreds of thousands: counted and paged out of the index.
    raw: [
      // What the reports add up of a period, without the rows.
      "CREATE INDEX $_charged_idx ON $ (charged_on, vehicle_id, kind, amount, fee_amount, line_id, id) WHERE charged_on IS NOT NULL AND deleted_at IS NULL",
      "CREATE INDEX $_uncharged_idx ON $ (uncharged_on) WHERE uncharged_on IS NOT NULL AND deleted_at IS NULL",
      "CREATE INDEX $_vehicle_idx ON $ (vehicle_id, occurred_at, status, kind, amount, fee_amount, id) WHERE deleted_at IS NULL",
      // What a search asks of a row stands in it, `deleted_at` too: without it SQLite reads the row.
      "CREATE INDEX $_day_idx ON $ (occurred_at, kind, vehicle_id, line_id, search, deleted_at, id) WHERE deleted_at IS NULL",
      "CREATE INDEX $_state_idx ON $ (status, occurred_at, kind, due_on) WHERE deleted_at IS NULL",
      // For `CHARGE_TEXT` alone: a condition no list has keeps the planner from walking a list by it.
      "CREATE INDEX $_text_idx ON $ (search) WHERE deleted_at IS NULL AND search <> ''",
    ],
    search: ["document_no", "place"],
    checks: ["status <> 'waived' OR waive_reason <> ''"],
  },
  rental_notice: {
    columns: {
      contract_id: ref("trip_rental_contract"),
      line_id: optionalRef("trip_rental_line"),
      kind: choice(["start", "end", "change"]),
      status: choice(["pending", "manual_done"]),
      done_at: optionalInstant,
      reference: text,
    },
    unique: [["line_id", "kind"]],
    index: [["status"]],
  },
  // stock
  stock_vehicle: {
    columns: {
      object_id: ref("asset_object"),
      status: choice(["in_stock", "reserved", "sold", "returned_to_owner"]),
      ownership: choice(["own", "partnership", "consignment"]),
      acquired_on: day,
      // The day it was sold or went back: its days in stock end.
      left_on: optionalDay,
      purchase_price: optionalScaled("kurus"),
      currency,
      seller_account_id: optionalRef("party_account"),
      purchase_document: choiceOrEmpty([
        "notary",
        "invoice",
        "dealer_margin",
        "tradein",
      ]),
      consignor_account_id: optionalRef("party_account"),
      consignor_price: optionalScaled("kurus"),
      list_price: optionalScaled("kurus"),
      min_price: optionalScaled("kurus"),
      km_at_intake: optionalWhole(),
      location: text,
      listing_text: text,
      listing_no: text,
      photo_folder: text,
      // What the introduction card must say (Ticaret Yön. md. 20).
      vehicle_kind: text,
      trim_level: text,
      equipment: text,
      damage_record: text,
      restriction: text,
      warranty_left: text,
      // What a consigned vehicle's slip must say beside them (md. 19).
      registration_no: text,
      owner_statement: text,
      consigned_until: optionalDay,
      appraisal_id: optionalRef("trip_appraisal"),
    },
    search: ["location", "listing_no"],
    raw: [
      "CREATE UNIQUE INDEX $_open_idx ON $ (object_id) WHERE status IN ('in_stock','reserved') AND deleted_at IS NULL",
    ],
    index: [
      ["status", "acquired_on"],
      ["object_id"],
      ["seller_account_id"],
      ["appraisal_id"],
      ["consignor_account_id"],
    ],
    checks: [
      "ownership <> 'consignment' OR (consignor_account_id IS NOT NULL AND consignor_price IS NOT NULL)",
      "ownership = 'consignment' OR purchase_price IS NOT NULL",
    ],
  },
  stock_share: {
    columns: {
      stock_vehicle_id: ref("trip_stock_vehicle"),
      account_id: ref("party_account"),
      share_pct: {
        sql: "INTEGER NOT NULL CHECK ($ BETWEEN 1 AND 10000)",
        spec: { type: "integer", scale: "pct2" },
      },
      invested: scaled("kurus"),
      currency,
    },
    unique: [["stock_vehicle_id", "account_id"]],
    index: [["account_id"]],
  },
  appraisal: {
    columns: {
      code: required,
      code_key: key("code"),
      account_id: ref("party_account"),
      plate_key: text,
      vin: text,
      make: required,
      model: required,
      model_year: optionalWhole("$ BETWEEN 1900 AND 9999"),
      km: optionalWhole(),
      body: text,
      // The sketch's marks: written on the vehicle when it is taken into the stock.
      findings_json: list,
      asked_price: optionalScaled("kurus"),
      offered_price: optionalScaled("kurus"),
      currency,
      purpose: choice(["purchase", "tradein", "consignment"]),
      appraised_on: day,
      valid_until: day,
      status: choice(["open", "accepted", "rejected"]),
      object_id: optionalRef("asset_object"),
      note: text,
    },
    search: ["code", "plate_key", "vin", "make", "model"],
    unique: [["code_key"]],
    index: [["plate_key"], ["status"], ["account_id"]],
  },
  // wanted
  wanted: {
    columns: {
      account_id: ref("party_account"),
      make: text,
      model: text,
      // The two folded as a card's search is, to be looked for in it.
      make_key: text,
      model_key: text,
      year_min: optionalWhole(),
      year_max: optionalWhole(),
      km_max: optionalWhole(),
      budget_max: optionalScaled("kurus"),
      currency,
      fuel: choiceOrEmpty(FUELS),
      transmission: choiceOrEmpty(GEARS),
      body: text,
      note: text,
      status: choice(["open", "closed"]),
      close_reason: text,
      asked_on: day,
      expires_on: optionalDay,
    },
    search: ["make", "model"],
    index: [["status"], ["account_id"]],
  },
  // stock
  interest: {
    columns: {
      stock_vehicle_id: ref("trip_stock_vehicle"),
      account_id: optionalRef("party_account"),
      contact_name: text,
      phone_e164: text,
      source: choice(["listing", "phone", "walk_in", "referral", "other"]),
      at: wallTime,
      note: text,
    },
    index: [["stock_vehicle_id", "at"]],
  },
  // deals
  deal: {
    columns: {
      code: required,
      code_key: key("code"),
      stock_vehicle_id: ref("trip_stock_vehicle"),
      buyer_account_id: ref("party_account"),
      salesperson_id: optionalRef("employee_staff"),
      price: amount,
      currency,
      below_min_reason: text,
      stage: choice([
        "deposit",
        "credit_pending",
        "notary",
        "delivered",
        "cancelled",
      ]),
      payment_way: choice(["secure_payment", "credit", "mixed"]),
      tradein_appraisal_id: optionalRef("trip_appraisal"),
      tradein_value: optionalScaled("kurus"),
      credit_bank: text,
      credit_amount: optionalScaled("kurus"),
      credit_status: choiceOrEmpty(["applied", "approved", "rejected"]),
      opened_on: day,
      notary_on: optionalDay,
      delivered_on: optionalDay,
      delivered_at: optionalInstant,
      // The deliveries taken back on a later day, with what each was counted at (`TakenBack`).
      taken_back_json: list,
      km_at_delivery: optionalWhole(),
      // What was handed over with the vehicle, as the slip says it.
      handed_items: text,
      note: text,
      cancel_reason: text,
    },
    search: ["code"],
    unique: [["code_key"]],
    raw: [
      "CREATE UNIQUE INDEX $_open_idx ON $ (stock_vehicle_id) WHERE stage IN ('deposit','credit_pending','notary') AND deleted_at IS NULL",
    ],
    index: [
      ["stage"],
      ["buyer_account_id"],
      ["tradein_appraisal_id"],
      ["salesperson_id"],
      ["stock_vehicle_id"],
    ],
    checks: ["stage <> 'cancelled' OR cancel_reason <> ''"],
  },
  deal_distribution: {
    class: "ledger",
    columns: {
      deal_id: ref("trip_deal"),
      account_id: ref("party_account"),
      role: choice(["partner", "consignor", "gallery"]),
      amount: {
        sql: "INTEGER NOT NULL",
        spec: { type: "integer", scale: "kurus" },
      },
      currency,
      // The row a delivery taken back undoes.
      reverses_id: optionalRef("trip_deal_distribution"),
    },
    unique: [["reverses_id"]],
    index: [["deal_id"], ["account_id"]],
  },
} satisfies Readonly<Record<string, SchemaTable>>;

/** The engine's first tables, as they were published: this step never changes. */
const { sql: TRIP_SCHEMA_V1_SQL } = defineSchema(ENGINE.prefix, TABLES);

/**
 * The discount of a whole reservation, rental or sale. The amount columns beside it (`quoted_total`,
 * `total`, `price`) stay what is owed, after the discount: a row of version 1 has none and keeps its
 * amount, and what reads those columns reads the same figure as before.
 */
const DISCOUNT = {
  discount_kind: choiceOrEmpty(["amount", "rate"]),
  discount_value: {
    sql: "INTEGER NOT NULL DEFAULT 0 CHECK ($ >= 0)",
    spec: { type: "integer" },
  },
  discount_amount: {
    sql: "INTEGER NOT NULL DEFAULT 0 CHECK ($ >= 0)",
    spec: { type: "integer", scale: "kurus" },
  },
} satisfies Readonly<Record<string, SchemaColumn>>;
/** What the closing of a return took off the rent beside it. */
const cut_amount = {
  sql: "INTEGER NOT NULL DEFAULT 0 CHECK ($ >= 0)",
  spec: { type: "integer", scale: "kurus" },
} satisfies SchemaColumn;
/**
 * Version 1 kept what a return took off only as the rent's debt written anew: the debt that stood when
 * the last vehicle came back and was replaced after it, less what the contract comes to now.
 */
const FILL_CUT_AMOUNT = `UPDATE ${ENGINE.prefix}rental_contract AS c SET cut_amount = COALESCE((
  SELECT MAX(0, m.amount - c.total)
  FROM ${ENGINE.prefix}handover h
  JOIN party_movement m ON m.source_type = 'trip.rental_contract' AND m.source_id = c.id
    AND m.side = 'debit' AND m.reversal_of IS NULL AND m.id < h.id
  JOIN party_movement r ON r.id = m.reversed_by AND r.id > h.id
  WHERE h.kind = 'in' AND h.line_id = (
    SELECT l.id FROM ${ENGINE.prefix}rental_line l WHERE l.contract_id = c.id
    ORDER BY l.starts_at DESC, l.created_at DESC, l.id DESC LIMIT 1)
  ORDER BY m.id DESC LIMIT 1), 0);`;
/** What is left of a sale in parts, each with its day: `[{ dueOn, amount }]` (`Installment`). */
const installments_json = list;
const added = (
  table: string,
  columns: Readonly<Record<string, SchemaColumn>>
): string =>
  Object.entries(columns)
    .map(
      ([name, { sql }]) =>
        `ALTER TABLE ${ENGINE.prefix}${table} ADD COLUMN ${name} ${sql.replaceAll("$", name)};`
    )
    .join("\n");
/** Where an account's rows are; a file first written by 1.0.3–1.0.6 was made without them. */
const LATER_INDEXES = [
  ["vehicle_expense", 2, "supplier_account_id"],
  ["rental_driver", 1, "contact_id"],
  ["deposit", 4, "account_id"],
  ["stock_share", 1, "account_id"],
  ["stock_vehicle", 5, "consignor_account_id"],
  ["wanted", 2, "account_id"],
  ["deal", 4, "salesperson_id"],
  ["deal", 5, "stock_vehicle_id"],
  ["deal_distribution", 2, "account_id"],
].map(
  ([table, place, column]) =>
    `CREATE INDEX IF NOT EXISTS ${ENGINE.prefix}${String(table)}_i${String(place)}_idx ON ${ENGINE.prefix}${String(table)} (${String(column)});`
);
const TRIP_SCHEMA_V2_SQL = [
  added("reservation", DISCOUNT),
  added("rental_contract", { ...DISCOUNT, cut_amount }),
  FILL_CUT_AMOUNT,
  added("deal", { ...DISCOUNT, installments_json }),
  // The few sales paid in parts: Bugün reads them alone.
  `CREATE INDEX ${ENGINE.prefix}deal_installments_idx ON ${ENGINE.prefix}deal (id) WHERE installments_json <> '[]';`,
  // A receipt of a deposit asks which one its money is of.
  `CREATE INDEX ${ENGINE.prefix}deposit_treasury_idx ON ${ENGINE.prefix}deposit (treasury_deposit_id) WHERE treasury_deposit_id IS NOT NULL;`,
  // The charges by their days with all that the reports add up of them and the order by the last day
  // to pay: hundreds of thousands are then read out of the index alone.
  `DROP INDEX IF EXISTS ${ENGINE.prefix}chargeback_day_idx;`,
  `CREATE INDEX ${ENGINE.prefix}chargeback_day_idx ON ${ENGINE.prefix}chargeback (occurred_at, kind, vehicle_id, line_id, search, deleted_at, id, status, due_on, charged_on, amount, fee_amount) WHERE deleted_at IS NULL;`,
  // The vehicles for sale, which each wanted row is held against, without reading their own rows.
  `CREATE INDEX ${ENGINE.prefix}stock_vehicle_sale_idx ON ${ENGINE.prefix}stock_vehicle (status, object_id, list_price) WHERE deleted_at IS NULL;`,
  // The few long rentals, whose months are of their schedule, and the few sales taken back.
  `CREATE INDEX ${ENGINE.prefix}rental_contract_schedule_idx ON ${ENGINE.prefix}rental_contract (billing_schedule_id) WHERE billing_schedule_id IS NOT NULL;`,
  `CREATE INDEX ${ENGINE.prefix}deal_taken_back_idx ON ${ENGINE.prefix}deal (id) WHERE taken_back_json <> '[]';`,
  ...LATER_INDEXES,
].join("\n");

/** The tables (engine document section 3.1) as every step has left them. */
const { table: TRIP_TABLE, tables: TRIP_TABLES } = defineSchema(ENGINE.prefix, {
  ...TABLES,
  reservation: {
    ...TABLES.reservation,
    columns: { ...TABLES.reservation.columns, ...DISCOUNT },
  },
  rental_contract: {
    ...TABLES.rental_contract,
    columns: { ...TABLES.rental_contract.columns, ...DISCOUNT, cut_amount },
  },
  deal: {
    ...TABLES.deal,
    columns: { ...TABLES.deal.columns, ...DISCOUNT, installments_json },
  },
});

const SETTING_TABLE = TRIP_TABLE.setting;

export {
  ENGINE,
  TRIP_SCHEMA_V1_SQL,
  TRIP_SCHEMA_V2_SQL,
  TRIP_TABLE,
  TRIP_TABLES,
  SETTING_TABLE,
};
