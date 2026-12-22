import { defineTable } from "@handijitcom/data";
import type { ColumnSpec, TableDefinition } from "@handijitcom/data";
import {
  COMMON_COLUMNS_SQL,
  liveUniqueIndexSql,
  SEARCH_COLUMN_SQL,
} from "@handijitcom/data/sqlite";
import { settingTable } from "@handijitcom/engine-kit/sqlite";

/** The engine's catalog short name and its tables' prefix (engine document section 1). */
const ENGINE = Object.freeze({ name: "trip", prefix: "trip_" });

const SETTING = settingTable(ENGINE.prefix);

/**
 * One column written once: its SQL (`$` stands for its name) and its declaration for the store.
 * The table's SQL and its `defineTable` declaration are both made from it, so they never differ.
 */
type Column = { readonly sql: string; readonly spec: ColumnSpec };

const text: Column = {
  sql: "TEXT NOT NULL DEFAULT ''",
  spec: { type: "text" },
};
const required: Column = {
  sql: "TEXT NOT NULL CHECK ($ <> '')",
  spec: { type: "text" },
};
const optionalText: Column = {
  sql: "TEXT",
  spec: { type: "text", nullable: true },
};
const optionalInstant: Column = {
  sql: "TEXT",
  spec: { type: "instant", nullable: true },
};
const day: Column = {
  sql: "TEXT NOT NULL CHECK (length($) = 10)",
  spec: { type: "date" },
};
const optionalDay: Column = {
  sql: "TEXT CHECK (length($) = 10)",
  spec: { type: "date", nullable: true },
};
const wallTime: Column = {
  sql: "TEXT NOT NULL CHECK (length($) = 16)",
  spec: { type: "wall-time" },
};
const optionalWallTime: Column = {
  sql: "TEXT CHECK (length($) = 16)",
  spec: { type: "wall-time", nullable: true },
};
const object: Column = {
  sql: "TEXT NOT NULL DEFAULT '{}'",
  spec: { type: "json" },
};
const list: Column = {
  sql: "TEXT NOT NULL DEFAULT '[]'",
  spec: { type: "json" },
};
const optionalId: Column = {
  sql: "TEXT",
  spec: { type: "id", nullable: true },
};
const anyId: Column = { sql: "TEXT NOT NULL", spec: { type: "id" } };

/** The folded key of a text column, unique among live rows (its index is in `unique`). */
const key = (of: string): Column => ({
  sql: "TEXT NOT NULL",
  spec: { type: "text", businessKey: of },
});
const flag = (isOn = false): Column => ({
  sql: `INTEGER NOT NULL DEFAULT ${isOn ? 1 : 0} CHECK ($ IN (0,1))`,
  spec: { type: "boolean" },
});
const whole = (check = "$ >= 0", initial?: number): Column => ({
  sql: `INTEGER NOT NULL${initial === undefined ? "" : ` DEFAULT ${initial}`} CHECK (${check})`,
  spec: { type: "integer" },
});
const optionalWhole = (check = "$ >= 0"): Column => ({
  sql: `INTEGER CHECK (${check})`,
  spec: { type: "integer", nullable: true },
});
const scaled = (
  scale: NonNullable<ColumnSpec["scale"]>,
  check = "$ >= 0"
): Column => ({
  sql: `INTEGER NOT NULL DEFAULT 0 CHECK (${check})`,
  spec: { type: "integer", scale },
});
const optionalScaled = (scale: NonNullable<ColumnSpec["scale"]>): Column => ({
  sql: "INTEGER CHECK ($ >= 0)",
  spec: { type: "integer", scale, nullable: true },
});
/** An amount that is something: a tip, a deposit. */
const amount: Column = {
  sql: "INTEGER NOT NULL CHECK ($ > 0)",
  spec: { type: "integer", scale: "kurus" },
};
const quantity: Column = {
  sql: "INTEGER NOT NULL CHECK ($ > 0)",
  spec: { type: "integer", scale: "qty4" },
};
const ref = (table: string): Column => ({
  sql: `TEXT NOT NULL REFERENCES ${table} (id)`,
  spec: { type: "id", references: table },
});
const optionalRef = (table: string): Column => ({
  sql: `TEXT REFERENCES ${table} (id)`,
  spec: { type: "id", references: table, nullable: true },
});
const choice = (values: readonly string[]): Column => ({
  sql: `TEXT NOT NULL CHECK ($ IN (${values.map((value) => `'${value}'`).join(",")}))`,
  spec: { type: "text" },
});

type Table = {
  readonly class?: "main" | "ledger";
  readonly columns: Readonly<Record<string, Column>>;
  readonly search?: readonly string[];
  /** Unique among live rows. */
  readonly unique?: readonly (readonly string[])[];
  /** Unique among the rows a condition holds for. */
  readonly uniqueWhere?: readonly {
    readonly columns: readonly string[];
    readonly where: string;
  }[];
  readonly index?: readonly (readonly string[])[];
  readonly checks?: readonly string[];
};

/** An amount in kuruş that must be given; `check` over its name. */
const money = (check = "$ >= 0"): Column => ({
  sql: `INTEGER NOT NULL CHECK (${check})`,
  spec: { type: "integer", scale: "kurus" },
});
/** The money of a row, beside its amounts. */
const currency: Column = {
  sql: "TEXT NOT NULL DEFAULT 'TRY' CHECK (length($) BETWEEN 3 AND 8)",
  spec: { type: "text" },
};
/** A choice that may be left empty (`''`). */
const choiceOrEmpty = (values: readonly string[]): Column => ({
  sql: `TEXT NOT NULL DEFAULT '' CHECK ($ IN ('',${values.map((value) => `'${value}'`).join(",")}))`,
  spec: { type: "text" },
});
const requiredObject: Column = {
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
    index: [["object_id", "spent_on"]],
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
    index: [["class_id", "pickup_at"]],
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
      special_terms: text,
      billing_schedule_id: optionalId,
      cancel_reason: text,
      // When the differences of the return were settled, with something to charge or without.
      settled_at: optionalInstant,
      closed_at: optionalInstant,
    },
    search: ["code"],
    unique: [["code_key"]],
    index: [["status"], ["account_id"]],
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
    index: [["vehicle_id", "starts_at"], ["contract_id"]],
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
      treasury_deposit_id: optionalId,
      hold_ref: text,
      hold_expires_on: optionalDay,
      closed_at: optionalInstant,
      note: text,
    },
    index: [["status"], ["source_id"]],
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
    },
    unique: [["source_hash"]],
    index: [["vehicle_id", "occurred_at"], ["status"], ["line_id"]],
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
      commission_pct: {
        sql: "INTEGER CHECK ($ BETWEEN 0 AND 10000)",
        spec: { type: "integer", scale: "pct2", nullable: true },
      },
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
    uniqueWhere: [
      {
        columns: ["object_id"],
        where: "status IN ('in_stock','reserved') AND deleted_at IS NULL",
      },
    ],
    index: [["status", "acquired_on"], ["object_id"]],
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
      valid_until: day,
      status: choice(["open", "accepted", "rejected"]),
      object_id: optionalRef("asset_object"),
      note: text,
    },
    search: ["code", "plate_key", "vin", "make", "model"],
    unique: [["code_key"]],
    index: [["plate_key"], ["status"]],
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
      expires_on: optionalDay,
    },
    search: ["make", "model"],
    index: [["status"]],
  },
  // stock
  interest: {
    class: "ledger",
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
      notary_on: optionalDay,
      delivered_on: optionalDay,
      delivered_at: optionalInstant,
      km_at_delivery: optionalWhole(),
      // What was handed over with the vehicle, as the slip says it.
      handed_items: text,
      note: text,
      cancel_reason: text,
    },
    search: ["code"],
    unique: [["code_key"]],
    uniqueWhere: [
      {
        columns: ["stock_vehicle_id"],
        where:
          "stage IN ('deposit','credit_pending','notary') AND deleted_at IS NULL",
      },
    ],
    index: [["stage"]],
    checks: ["stage <> 'cancelled' OR cancel_reason <> ''"],
  },
  deal_distribution: {
    class: "ledger",
    columns: {
      deal_id: ref("trip_deal"),
      account_id: ref("party_account"),
      role: choice(["partner", "consignor", "commission", "gallery"]),
      amount: {
        sql: "INTEGER NOT NULL",
        spec: { type: "integer", scale: "kurus" },
      },
      currency,
      // The row a delivery taken back undoes.
      reverses_id: optionalRef("trip_deal_distribution"),
    },
    unique: [["reverses_id"]],
    index: [["deal_id"]],
  },
} satisfies Readonly<Record<string, Table>>;

/** A table of the engine by its name without the prefix. */
type TripTableName = "setting" | keyof typeof TABLES;

const ENTRIES = Object.entries(TABLES) as readonly [string, Table][];

/** A table's `CREATE TABLE` with its indexes. */
const sqlOf = (short: string, table: Table): string => {
  const name = `${ENGINE.prefix}${short}`;
  const lines = [
    COMMON_COLUMNS_SQL,
    ...Object.entries(table.columns).map(
      ([column, { sql }]) => `${column} ${sql.replaceAll("$", column)}`
    ),
    ...(table.search === undefined ? [] : [SEARCH_COLUMN_SQL]),
    ...(table.checks ?? []).map((check) => `CHECK (${check})`),
  ];
  // `_u1`, `_u2` for the unique ones, `_i1` for the rest: a name of its columns gets too long.
  const index = (kind: "i" | "u", position: number): string =>
    `${name}_${kind}${position + 1}_idx`;
  return [
    `CREATE TABLE ${name} (\n  ${lines.join(",\n  ")}\n)`,
    ...(table.unique ?? []).map((columns, position) =>
      liveUniqueIndexSql(index("u", position), name, [...columns])
    ),
    ...(table.uniqueWhere ?? []).map(
      ({ columns, where }, position) =>
        `CREATE UNIQUE INDEX ${index("u", (table.unique ?? []).length + position)} ON ${name} (${columns.join(", ")}) WHERE ${where}`
    ),
    ...(table.index ?? []).map(
      (columns, position) =>
        `CREATE INDEX ${index("i", position)} ON ${name} (${columns.join(", ")})`
    ),
  ]
    .map((statement) => `${statement};`)
    .join("\n");
};

const declared = (short: string, table: Table): TableDefinition =>
  defineTable({
    name: `${ENGINE.prefix}${short}`,
    prefix: ENGINE.prefix,
    class: table.class ?? "main",
    columns: Object.fromEntries(
      Object.entries(table.columns).map(([column, { spec }]) => [column, spec])
    ),
    ...(table.search === undefined ? {} : { search: table.search }),
  });

/**
 * The engine's tables (engine document section 3.1) as one migration step. Until the engine is
 * published this step may change; once a program has shipped, every change is a new step.
 */
const TRIP_SCHEMA_V1_SQL = [
  SETTING.step,
  ...ENTRIES.map(([short, table]) => sqlOf(short, table)),
].join("\n\n");

/** The declarations of the tables by their short name, for the store. */
const TRIP_TABLE = Object.freeze({
  setting: SETTING.table,
  ...Object.fromEntries(
    ENTRIES.map(([short, table]) => [short, declared(short, table)])
  ),
}) as Readonly<Record<TripTableName, TableDefinition>>;

/** The declarations of the tables, for the undo stack, the sample and the backup. */
const TRIP_TABLES: readonly TableDefinition[] = Object.freeze(
  Object.values(TRIP_TABLE)
);

const SETTING_TABLE = SETTING.table;

export type { TripTableName };
export { ENGINE, TRIP_SCHEMA_V1_SQL, TRIP_TABLE, TRIP_TABLES, SETTING_TABLE };
