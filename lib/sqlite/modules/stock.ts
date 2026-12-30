import { damageRows, isPaintKind } from "@handijitcom/domain-vehicle";
import type { VehicleBody } from "@handijitcom/domain-vehicle";
import { createStore } from "@handijitcom/data/sqlite";
import type { ObjectId } from "@handijitcom/domain-asset";
import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import {
  CUSTOMER,
  DOCUMENT_CATEGORIES,
  fillListing,
  FUELS,
  GEARS,
  INTEREST_SOURCES,
  MAX_AGE,
  MAX_KM,
  REPORT,
  STOCK_VEHICLE,
  stockSummary,
  tripError,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type { ShareRow } from "@handijitcom/engine-trip-fleet-and-rental";
import {
  companyLetterhead,
  operation,
  operationTable,
  replaceChildren,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { formatPhone, normalizePhone } from "@handijitcom/tr";
import { z } from "zod";

import { factsOf } from "../facts";
import { accountName, setPayable } from "../account";
import { appraisalOperations } from "../appraisals";
import type { Appraisals } from "../appraisals";
import { day, id } from "../input";
import { money } from "../money";
import { TRIP_TABLE } from "../schema";
import {
  CARD_JOINS,
  cardSelect,
  hasDeal,
  KM_SQL,
  plateSql,
  vehicleUse,
} from "../vehicle-card";
import { EVERY_ROW } from "../search";
import type { TripWorld } from "../world";

const ACTIVE = "('in_stock', 'reserved')";

/**
 * A stock card's expenses, without VAT: those written while it is the vehicle's card. A vehicle
 * bought again has a card of its own from then on.
 */
/** What was spent on a vehicle while it was in the stock; after its sale nothing adds to it. */
const EXPENSES = `(SELECT COALESCE(SUM(e.amount), 0) FROM trip_vehicle_expense e
  WHERE e.object_id = t.object_id AND e.deleted_at IS NULL AND e.created_at >= t.created_at
    AND e.created_at <= COALESCE((SELECT d.delivered_at FROM trip_deal d WHERE d.stock_vehicle_id = t.id
      AND d.stage = 'delivered' AND d.deleted_at IS NULL), '9')
    AND NOT EXISTS (SELECT 1 FROM trip_stock_vehicle n WHERE n.object_id = t.object_id
      AND n.deleted_at IS NULL AND n.created_at > t.created_at AND n.created_at <= e.created_at))`;
const COST = `COALESCE(t.purchase_price, t.consignor_price, 0) + ${EXPENSES}`;
const daysSql = (today: string): string =>
  `(MAX(0, CAST(julianday(COALESCE(t.left_on, '${today}')) - julianday(t.acquired_on) AS INTEGER)) + 1)`;

const REQUIRED = DOCUMENT_CATEGORIES.filter(({ isRequired }) => isRequired).map(
  ({ value }) => value
);
/** The papers a stock card has: its own, and those of the appraisal it came from. */
const FILES = `attachment_document a WHERE a.deleted_at IS NULL AND (a.entity_type, a.entity_id) IN (
    VALUES ('${TRIP_RECORD_TYPES.stockVehicle}', t.id), ('${TRIP_RECORD_TYPES.appraisal}', t.appraisal_id))`;
/**
 * The required papers a stock card lacks, as a JSON list; a report is not asked of an old vehicle.
 * A paper written down without its file does not count, but a report is followed by its number and
 * its day.
 */
const missingSql = (today: string): string => `(SELECT json_group_array(r.value)
  FROM json_each('${JSON.stringify(REQUIRED)}') r
  WHERE NOT (r.value = '${REPORT}' AND (
      ${today.slice(0, 4)} - COALESCE(p.model_year, 9999) > ${String(MAX_AGE)}
      OR COALESCE(${KM_SQL}, 0) > ${String(MAX_KM)}))
    AND NOT EXISTS (SELECT 1 FROM ${FILES} AND a.category = r.value
      AND (a.file_name <> '' OR r.value = '${REPORT}')))`;

const TEXTS = [
  "location",
  "listing_text",
  "listing_no",
  "photo_folder",
  "vehicle_kind",
  "trim_level",
  "equipment",
  "damage_record",
  "restriction",
  "warranty_left",
  "registration_no",
  "owner_statement",
  "purchase_document",
] as const;

const labelOf = (
  options: readonly { readonly value: string; readonly label: string }[],
  value: unknown
): string => options.find((option) => option.value === value)?.label ?? "";

/** The gallery's own account, made the first time a partnership needs its share written. */
const ownAccount = ({
  services,
  setting,
  settings,
}: Pick<TripWorld, "services" | "setting" | "settings">): string => {
  const kept = setting<string>("stock.ownAccount");
  if (kept !== "") return kept;
  const { accounts, contacts } = services.party;
  const own = contacts.save({ kind: "other", name: "Galerinin kendi payı" });
  const account = accounts.ensure(own.id).id;
  settings.save(
    "stock.ownAccount",
    account,
    settings.entry("stock.ownAccount").version ?? undefined
  );
  return account;
};

const stockRecord = (
  world: TripWorld,
  appraisals: Appraisals
): RecordService => {
  const { cards, clock, data, hooks, setting } = world;
  const store = createStore(factsOf(world), TRIP_TABLE.stock_vehicle);
  const vehicles = createStore(data, TRIP_TABLE.vehicle);
  const days = (): string => daysSql(clock.today());
  const isFileMissing = (): string =>
    `(t.status IN ${ACTIVE} AND ${missingSql(clock.today())} <> '[]')`;
  const isAging = (): string =>
    `(t.status IN ${ACTIVE} AND ${days()} > ${String(setting("stock.agingDays"))})`;
  const shares = data.db.prepare(
    `SELECT account_id AS partner, share_pct AS share, invested AS invested FROM trip_stock_share
     WHERE stock_vehicle_id = ? AND account_id <> ? AND deleted_at IS NULL ORDER BY created_at, id`
  );
  const record = tableView(data, {
    table: TRIP_TABLE.stock_vehicle,
    joins: `${CARD_JOINS}
      JOIN trip_vehicle v ON v.object_id = t.object_id AND v.deleted_at IS NULL`,
    select:
      () => `${cardSelect("v")}, t.object_id AS object_id, v.id AS vehicle,
      t.ownership AS ownership, t.acquired_on AS acquired_on, t.left_on AS left_on,
      t.purchase_price AS purchase_price, t.seller_account_id AS seller, NULL AS paid_from,
      ${accountName("t.seller_account_id")} AS seller_name,
      ${accountName("t.consignor_account_id")} AS consignor_name,
      t.consignor_account_id AS consignor, t.consignor_price AS consignor_price,
      t.consigned_until AS consigned_until,
      t.list_price AS list_price, t.min_price AS min_price, t.km_at_intake AS km_at_intake,
      t.status AS status, ${TEXTS.map((name) => `NULLIF(t.${name}, '') AS ${name}`).join(", ")},
      ${COST} AS cost, ${days()} AS stock_days, ${isAging()} AS is_aging,
      ${isFileMissing()} AS is_file_missing, t.appraisal_id AS appraisal`,
    booleans: ["is_foreign_plate", "is_aging", "is_file_missing"],
    read: (row) => ({
      shares:
        row["ownership"] === "partnership"
          ? shares.all(row.id, setting<string>("stock.ownAccount"))
          : [],
    }),
    search: "v.search || ' ' || t.search",
    name: "o.code_key",
    sorts: {
      title: "p.search",
      list_price: "COALESCE(t.list_price, 0)",
      stock_days: days(),
      status: "t.status",
    },
    filters: {
      status: "t.status",
      ownership: "t.ownership",
      aging: (value) => ({
        sql: `${isAging()} = ${value === true ? "1" : "0"}`,
        params: [],
      }),
      "file-missing": (value) => ({
        sql: `${isFileMissing()} = ${value === true ? "1" : "0"}`,
        params: [],
      }),
    },
  });
  const cardOf = data.db.prepare(
    `SELECT ${cardSelect("t")} FROM trip_vehicle t ${CARD_JOINS} WHERE t.id = ?`
  );

  return {
    list: record.list,
    get: record.get,
    asks: true,
    save: ({ id: stockId, version, values, accept = [] }, previous) => {
      if (
        previous !== null &&
        !["in_stock", "reserved"].includes(previous["status"] as string)
      )
        throw tripError(
          "WRONG_STATUS",
          "Satılan ya da sahibine dönen aracın kaydı değişmez."
        );
      const given = (field: string): unknown =>
        (Object.hasOwn(values, field) ? values[field] : previous?.[field]) ??
        null;
      // A vehicle that was here before comes back on its own card.
      const known =
        previous === null
          ? cards.byPlate(given("plate") as string)
          : {
              vehicleId: previous["vehicle"] as string,
              objectId: previous["object_id"] as string,
            };
      if (
        previous === null &&
        known !== null &&
        store.list({
          where: `object_id = ? AND status IN ${ACTIVE}`,
          params: [known.objectId],
        }).length > 0
      )
        throw tripError("CONFLICT", "Bu plaka zaten stokta.", "plate");
      const card =
        previous === null && known !== null
          ? (cardOf.get(known.vehicleId) as RecordServiceRow)
          : null;
      const value = (field: string): unknown =>
        given(field) ?? card?.[field] ?? null;

      const ownership = given("ownership") as string;
      const isConsigned = ownership === "consignment";
      const isRented =
        known !== null &&
        vehicles.require(known.vehicleId)["class_id"] !== null;
      const { objectId } = cards.save(
        value,
        known,
        isRented
          ? {}
          : {
              ownership: isConsigned ? "partner" : "owned",
              status: "available",
            },
        // A vehicle for sale is not driven: another km is the first one written right.
        !isRented
      );
      const plate = cards.profile(objectId).plate;
      const row = {
        ownership,
        acquired_on: given("acquired_on"),
        purchase_price: isConsigned ? null : given("purchase_price"),
        seller_account_id: isConsigned ? null : given("seller"),
        consignor_account_id: isConsigned ? given("consignor") : null,
        consignor_price: isConsigned ? given("consignor_price") : null,
        consigned_until: isConsigned ? given("consigned_until") : null,
        list_price: given("list_price"),
        min_price: given("min_price"),
        ...Object.fromEntries(TEXTS.map((name) => [name, given(name) ?? ""])),
      };
      const saved = (
        stockId === null
          ? store.insert({
              ...row,
              object_id: objectId,
              status: "in_stock",
              km_at_intake: value("km"),
              appraisal_id: given("appraisal"),
            })
          : store.update(stockId, version as number, row)
      )["id"] as string;

      const partners =
        ownership === "partnership"
          ? (given("shares") as readonly (ShareRow & { invested?: number })[])
          : [];
      const rest = partners.reduce((left, { share }) => left - share, 10_000);
      replaceChildren(
        data,
        TRIP_TABLE.stock_share,
        { stock_vehicle_id: saved },
        ["account_id"],
        [
          ...partners.map(({ partner, share, invested }) => ({
            account_id: partner,
            share_pct: share,
            invested: invested ?? 0,
          })),
          ...(partners.length === 0
            ? []
            : [
                {
                  account_id: ownAccount(world),
                  share_pct: rest,
                  invested: 0,
                },
              ]),
        ]
      );
      setPayable(world.services.party, {
        sourceType: TRIP_RECORD_TYPES.stockVehicle,
        sourceId: saved,
        accountId: row.seller_account_id as string | null,
        amount: (row.purchase_price ?? 0) as number,
        date: row.acquired_on as string,
        ...(stockId === null ? {} : { reversedOn: clock.today() }),
        reference: `Araç alışı ${plate}`,
      });
      const paidFrom = (values["paid_from"] ?? null) as string | null;
      const bought = world.services.party.ledger.findBySource(
        TRIP_RECORD_TYPES.stockVehicle,
        saved
      );
      if (stockId === null && paidFrom !== null && bought !== null)
        world.services.party.ledger.pay({
          accountId: bought.accountId,
          // The till's money goes out today, whenever the vehicle was bought.
          date: clock.today(),
          amount: bought.amount,
          cashAccountId: world.services.treasury.accountFor({
            method: paidFrom as "cash" | "wire_transfer",
          }).id,
          method: paidFrom,
          description: `Araç alışı ${plate}`,
          allocate: [{ movementId: bought.id, amount: bought.amount }],
          accept,
        });
      if (stockId === null && given("appraisal") !== null)
        appraisals.accept(given("appraisal") as string, objectId);
      // News to who waits for one: a vehicle that came in, or came down to a price they can pay.
      const before = (previous?.["list_price"] ?? null) as number | null;
      const now = row.list_price as number | null;
      if (
        previous === null ||
        (now !== null && (before === null || now < before))
      )
        hooks.events.emit({
          type: "trip.stock.changed",
          stockVehicleId: saved,
        });
      return saved;
    },
    remove: ({ id: stockId, version }, previous) => {
      if (previous["status"] !== "in_stock")
        throw tripError(
          "WRONG_STATUS",
          "Kaporalı, satılan ya da sahibine dönen araç silinmez."
        );
      const appraisal = previous["appraisal"] as string | null;
      const isTradein =
        data.db
          .prepare(
            `SELECT 1 FROM trip_deal WHERE tradein_appraisal_id = ? AND stage = 'delivered'
               AND deleted_at IS NULL`
          )
          .get(appraisal) !== undefined;
      if (isTradein)
        throw tripError(
          "CONFLICT",
          "Takasla gelen araç silinmez; yanlışsa satışın teslimini geri alın."
        );
      // A cancelled sale still names its vehicle.
      if (hasDeal(data, stockId))
        throw tripError(
          "CONFLICT",
          "Satış kaydı olan stok araç silinmez; satış iptal edilmiş olsa da."
        );
      const objectId = previous["object_id"] as string;
      const { spent } = data.db
        .prepare(
          `SELECT ${EXPENSES} AS spent FROM trip_stock_vehicle t WHERE t.id = ?`
        )
        .get(stockId) as { spent: number };
      if (spent !== 0)
        throw tripError(
          "CONFLICT",
          "Masrafı olan stok araç silinmez; önce masrafları geri alın."
        );
      replaceChildren(
        data,
        TRIP_TABLE.stock_share,
        { stock_vehicle_id: stockId },
        ["account_id"],
        []
      );
      setPayable(world.services.party, {
        sourceType: TRIP_RECORD_TYPES.stockVehicle,
        sourceId: stockId,
        accountId: null,
        amount: 0,
        date: previous["acquired_on"] as string,
        reversedOn: clock.today(),
        reference: "",
      });
      if (appraisal !== null) appraisals.reopen(appraisal);
      store.remove(stockId, version);
      const keys = { vehicleId: previous["vehicle"] as string, objectId };
      if (
        vehicles.require(keys.vehicleId)["class_id"] === null &&
        vehicleUse(data, keys) === null
      )
        cards.remove(keys);
    },
  };
};

const FEED = [
  ["plate", "Plaka"],
  ["make", "Marka"],
  ["model", "Model"],
  ["trim_level", "Tip"],
  ["model_year", "Yıl"],
  ["km", "Km"],
  ["fuel", "Yakıt"],
  ["transmission", "Vites"],
  ["color", "Renk"],
  ["list_price", "Fiyat"],
  ["listing_no", "İlan no"],
  ["listing_text", "İlan metni"],
] as const;
/** The feed's tags in XML, in the same order. */
const TAGS = [
  "plaka",
  "marka",
  "model",
  "tip",
  "yil",
  "km",
  "yakit",
  "vites",
  "renk",
  "fiyat",
  "ilanNo",
  "ilanMetni",
] as const;

const ENTITIES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
};
const xmlText = (text: string): string =>
  text.replace(/[&<>]/g, (sign) => ENTITIES[sign] as string);
/** A cell of a semicolon file Excel opens in Turkish; a leading formula sign is made text. */
const csvCell = (text: string): string => {
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[";\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

/** What is written of someone who asked about a vehicle. */
const interestFields = {
  name: z.string().trim().max(120),
  phone: z.string().trim().max(30),
  source: z.enum(INTEREST_SOURCES.map(({ value }) => value) as [string], {
    error: "Nereden sorduğunu seçin.",
  }),
  note: z.string().trim().max(500),
};
const isPhoneRead = ({ phone = "" }: { phone?: string | undefined }): boolean =>
  phone === "" || normalizePhone(phone) !== undefined;
const PHONE_ISSUE = {
  path: ["phone"],
  message: "Telefonu başında 0 ile 11 hane yazın.",
};

/** The required papers a stock card lacks, by their names. */
const missingFile = (
  { clock, data }: Pick<TripWorld, "clock" | "data">,
  vehicle: string
): string[] =>
  JSON.parse(
    (
      data.db
        .prepare(
          `SELECT ${missingSql(clock.today())} AS missing FROM trip_stock_vehicle t ${CARD_JOINS} WHERE t.id = ?`
        )
        .get(vehicle) as { missing: string }
    ).missing
  ) as string[];

/** `stock`: the vehicles for sale, what each costs and earns, its listing, who asked about it. */
const stockModule = (
  world: TripWorld,
  appraisals: Appraisals
): OperationTable => {
  const { bridge, clock, data, hooks, operations, setting, wallNow } = world;
  const store = createStore(data, TRIP_TABLE.stock_vehicle);
  const interests = createStore(data, TRIP_TABLE.interest);
  const shares = data.db.prepare(
    `SELECT t.account_id AS customer, ${accountName("t.account_id")} AS name,
        t.share_pct AS share, t.invested AS invested
       FROM trip_stock_share t WHERE t.stock_vehicle_id = ? AND t.deleted_at IS NULL
      ORDER BY t.created_at, t.id`
  );
  /** Whose the vehicle is, the gallery's own share last and named by nobody. */
  const sharesOf = (vehicle: string) => {
    const own = setting<string>("stock.ownAccount");
    const rows = shares.all(vehicle) as {
      customer: string;
      name: string;
      share: number;
      invested: number;
    }[];
    return rows
      .map(({ customer, ...row }) =>
        customer === own
          ? { ...row, customer: null, name: null }
          : { ...row, customer }
      )
      .sort(
        (one, other) => Number(one.name === null) - Number(other.name === null)
      );
  };
  const need = (vehicle: string): RecordServiceRow => {
    const row = world.record(STOCK_VEHICLE.id).get(vehicle);
    if (row === null)
      throw tripError("NOT_FOUND", "Stok araç bulunamadı; silinmiş olabilir.");
    return row;
  };
  const needCustomer = (customer: string): void => {
    if (world.record(CUSTOMER.id).get(customer) === null)
      throw tripError("NOT_FOUND", "Müşteri bulunamadı.", "customer");
  };
  const rowsOf = (filters: Readonly<Record<string, never>>) =>
    world.record(STOCK_VEHICLE.id).list({
      search: "",
      filters,
      sort: { field: "plate", direction: "asc" },
      offset: 0,
      limit: EVERY_ROW,
    });

  /** The listing of one vehicle, from the text of Stok araçlar › Kurallar. */
  const listingOf = (row: RecordServiceRow): string => {
    const company = companyLetterhead(data);
    const text = (field: string): string => String(row[field] ?? "");
    return fillListing(setting<string>("stock.listingText"), {
      marka: text("make"),
      model: text("model"),
      tip: text("trim_level"),
      yıl: text("model_year"),
      km: row["km"] === null ? "" : (row["km"] as number).toLocaleString("tr"),
      yakıt: labelOf(FUELS, row["fuel"]),
      vites: labelOf(GEARS, row["transmission"]),
      renk: text("color"),
      donanım: text("equipment"),
      boya: paintText(world, row["object_id"] as string),
      hasar: text("damage_record"),
      fiyat:
        row["list_price"] === null ? "" : money(row["list_price"] as number),
      firma: company.name,
      telefon: formatPhone(company.phone) ?? String(company.phone ?? ""),
    });
  };

  hooks.today.push((today) => {
    const figures = data.db
      .prepare(
        `SELECT COUNT(*) AS inStock, COUNT(*) FILTER (WHERE ${daysSql(today)} > ?) AS aging
         FROM trip_stock_vehicle t WHERE t.status IN ${ACTIVE} AND t.deleted_at IS NULL`
      )
      .get(setting("stock.agingDays")) as { inStock: number; aging: number };
    return { figures };
  });
  // Every vehicle for sale is asked once what its file lacks, and nothing else of it is read.
  hooks.today.push((today) => ({
    items: (
      data.db
        .prepare(
          `WITH asked AS MATERIALIZED (SELECT t.id AS id, o.code AS code,
             TRIM(p.make || ' ' || p.model || ' ' || COALESCE(p.model_year, '')) AS title,
             ${missingSql(today)} AS missing
           FROM trip_stock_vehicle t ${CARD_JOINS}
           WHERE t.status IN ${ACTIVE} AND t.deleted_at IS NULL)
           SELECT id, ${plateSql("code")} AS plate, title, missing FROM asked
           WHERE missing <> '[]' ORDER BY code, id`
        )
        .all() as {
        id: string;
        plate: string;
        title: string;
        missing: string;
      }[]
    ).map(({ id: stock, plate, title, missing }) => ({
      group: "stock-file",
      id: stock,
      record: stock,
      title: `${plate} · ${title}`,
      text: `Belgesi eksik: ${(JSON.parse(missing) as string[]).join(", ")}`,
      due: null,
      isMissing: true,
    })),
  }));

  return {
    ...bridge(STOCK_VEHICLE, stockRecord(world, appraisals)),
    ...appraisalOperations(world, appraisals),
    ...operationTable(operations, "stock", {
      "stock.summary": operation({
        input: z.object({ vehicle: id }),
        run: ({ vehicle }) => {
          const row = need(vehicle);
          const bought = row["purchase_price"] as number | null;
          const consignorPrice = row["consignor_price"] as number | null;
          const expenses =
            (row["cost"] as number) - ((bought ?? consignorPrice) as number);
          return {
            ...stockSummary({
              purchasePrice: bought,
              consignorPrice,
              expenses,
              listPrice: row["list_price"] as number | null,
              minPrice: row["min_price"] as number | null,
            }),
            expenses,
            days: row["stock_days"],
            isAging: row["is_aging"],
            shares: sharesOf(vehicle),
            missingFile:
              row["status"] === "in_stock" || row["status"] === "reserved"
                ? missingFile(world, vehicle)
                : [],
          };
        },
      }),
      "stock.listing.text": operation({
        input: z.object({ vehicle: id }),
        run: ({ vehicle }) => ({ text: listingOf(need(vehicle)) }),
      }),
      "stock.feed.export": operation({
        input: z.object({ format: z.enum(["csv", "xml"]).default("csv") }),
        run: ({ format }) => {
          const { rows } = rowsOf({ status: ["in_stock"] } as never);
          if (rows.length === 0)
            throw tripError("NOT_FOUND", "Satışta araç yok.");
          const cells = rows.map((row) =>
            FEED.map(([field]) => {
              if (field === "fuel") return labelOf(FUELS, row[field]);
              if (field === "transmission") return labelOf(GEARS, row[field]);
              if (field === "list_price")
                return row[field] === null
                  ? ""
                  : String((row[field] as number) / 100);
              if (field === "listing_text")
                return String(row[field] ?? listingOf(row));
              return String(row[field] ?? "");
            })
          );
          return {
            fileName: `stok-listesi-${clock.today()}.${format}`,
            text:
              format === "csv"
                ? `\uFEFF${[FEED.map(([, label]) => label), ...cells]
                    .map((line) => line.map(csvCell).join(";"))
                    .join("\r\n")}`
                : `<?xml version="1.0" encoding="UTF-8"?>\n<araclar>\n${cells
                    .map(
                      (line) =>
                        `  <arac>${line
                          .map((cell, index) => {
                            const tag = TAGS[index] as string;
                            return `<${tag}>${xmlText(cell)}</${tag}>`;
                          })
                          .join("")}</arac>`
                    )
                    .join("\n")}\n</araclar>\n`,
          };
        },
      }),
      "stock.returnToOwner": operation({
        input: z.object({ vehicle: id, day }),
        undo: "Araç sahibine döndü",
        run: ({ vehicle, day: leftOn }) => {
          const row = need(vehicle);
          if (row["ownership"] !== "consignment")
            throw tripError(
              "WRONG_STATUS",
              "Yalnız konsinye araç sahibine geri verilir."
            );
          if (row["status"] === "reserved")
            throw tripError(
              "BLOCKED",
              "Aracın açık satışı var; önce satışı iptal edin."
            );
          if (row["status"] !== "in_stock")
            throw tripError("WRONG_STATUS", "Araç zaten stokta değil.");
          if (leftOn < (row["acquired_on"] as string) || leftOn > clock.today())
            throw tripError(
              "INVALID",
              "Gün, geliş gününden önce ya da bugünden sonra olamaz.",
              "day"
            );
          store.update(vehicle, row.version, {
            status: "returned_to_owner",
            left_on: leftOn,
          });
        },
      }),
      "stock.interest.add": operation({
        input: z
          .object({
            vehicle: id,
            customer: id.nullable().default(null),
            name: interestFields.name.default(""),
            phone: interestFields.phone.default(""),
            source: interestFields.source,
            note: interestFields.note.default(""),
          })
          .refine(
            ({ customer, name, phone }) =>
              customer !== null || name !== "" || phone !== "",
            { path: ["name"], message: "Müşteriyi seçin ya da adını yazın." }
          )
          .refine(isPhoneRead, PHONE_ISSUE),
        undo: "İlgi kaydı eklendi",
        run: ({ vehicle, customer, name, phone, source, note }) => {
          need(vehicle);
          if (customer !== null) needCustomer(customer);
          return {
            id: interests.insert({
              stock_vehicle_id: vehicle,
              account_id: customer,
              contact_name: name,
              phone_e164: phone === "" ? "" : normalizePhone(phone),
              source,
              at: wallNow(),
              note,
            })["id"],
          };
        },
      }),
      // One cell of the list: what is not sent stays as it is written.
      "stock.interest.change": operation({
        input: z
          .object({
            interest: id,
            customer: id,
            ...interestFields,
          })
          .partial({
            customer: true,
            name: true,
            phone: true,
            source: true,
            note: true,
          })
          .refine(isPhoneRead, PHONE_ISSUE),
        undo: "İlgi kaydı değişti",
        run: ({ interest, customer, name, phone, source, note }) => {
          const row = interests.get(interest);
          if (row === undefined)
            throw tripError("NOT_FOUND", "İlgi kaydı bulunamadı.");
          if (customer !== undefined) needCustomer(customer);
          const known = row["account_id"] as string | null;
          const kept =
            customer ??
            // A card deleted since: who asked is written here again.
            (known !== null && world.record(CUSTOMER.id).get(known) !== null
              ? known
              : null);
          const who = {
            contact_name: name ?? (row["contact_name"] as string),
            phone_e164:
              phone === undefined
                ? (row["phone_e164"] as string)
                : (normalizePhone(phone) ?? ""),
          };
          if (kept === null && who.contact_name === "" && who.phone_e164 === "")
            throw tripError(
              "INVALID",
              "Müşteriyi seçin ya da adını yazın.",
              "name"
            );
          interests.update(interest, row["version"] as number, {
            // A customer's name and phone are on their own card.
            ...(kept === null
              ? { account_id: null, ...who }
              : { account_id: kept, contact_name: "", phone_e164: "" }),
            ...(source === undefined ? {} : { source }),
            ...(note === undefined ? {} : { note }),
          });
        },
      }),
      "stock.interest.list": operation({
        input: z.object({ vehicle: id }),
        run: ({ vehicle }) =>
          interests
            .list({
              where: "stock_vehicle_id = ?",
              params: [vehicle],
              orderBy: "at DESC, id DESC",
            })
            .map((row) => {
              const customer = row["account_id"] as string | null;
              const card =
                customer === null
                  ? null
                  : world.record(CUSTOMER.id).get(customer);
              return {
                id: row["id"],
                at: row["at"],
                customer: card === null ? null : customer,
                name: card?.["name"] ?? row["contact_name"],
                phone: card?.["phone"] ?? row["phone_e164"],
                source: row["source"],
                note: row["note"],
              };
            }),
      }),
    }),
  };
};

/** The painted and replaced panels in words ("Kaput: Boyalı"); empty when none is written. */
const paintText = (
  { cards, services }: Pick<TripWorld, "cards" | "services">,
  objectId: string
): string => {
  const body = cards.profile(objectId).bodyType as VehicleBody | null;
  const marks = services.cars.damage
    .list({ objectId: objectId as ObjectId, withClosed: false })
    .filter(({ kind }) => isPaintKind(kind) && kind !== "original");
  return damageRows(body, marks)
    .map(({ part, kind }) => `${part}: ${kind}`)
    .join(", ");
};

export {
  COST,
  daysSql,
  EXPENSES,
  FILES,
  labelOf,
  missingFile,
  ownAccount,
  paintText,
  stockModule,
};
