import { uniqueKey } from "@handijitcom/data";
import { createSequences, createStore } from "@handijitcom/data/sqlite";
import type { Kurus } from "@handijitcom/decimal";
import type { ObjectId } from "@handijitcom/domain-asset";
import type { AccountId } from "@handijitcom/domain-party";
import type {
  RecordService,
  RecordServiceRow,
  StoredValue,
} from "@handijitcom/engine-kit";
import {
  DEAL,
  DEAL_STAGES,
  FRESH_REPORT,
  installmentsTotal,
  installmentsWithin,
  omit,
  PURCHASE_DOCUMENTS,
  REPORT,
  REPORT_DATE,
  STOCK_VEHICLE,
  tripError,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  operation,
  operationTable,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import type { Installment } from "@handijitcom/engine-trip-fleet-and-rental";
import { addDays } from "@handijitcom/date";
import { z } from "zod";

import { accountName, setPayable } from "../account";
import type { Appraisals } from "../appraisals";
import { registerDealMoney } from "../deals";
import type { Deals } from "../deals";
import { columnsOf, discounted, discountInput, discountOf } from "../discount";
import {
  accept,
  day,
  id,
  km as kmInput,
  kurus,
  NO_REASON,
  reason,
} from "../input";
import { draftInvoice } from "../invoicing";
import { money } from "../money";
import { keepPayer, payOwnFirst } from "../own-money";
import { TRIP_TABLE } from "../schema";
import { hasDeal, plateSql, withStatus } from "../vehicle-card";
import type { TodayItem } from "../hooks";
import { DELIVERED } from "../reports-gallery";
import type { TakenBack } from "../vehicle-money";
import type { Payments } from "../payments";
import type { TripWorld } from "../world";
import { dayText } from "../day-text";
import { DEAL_HAS, EVERY_ROW, searchIn } from "../search";
import { EXPENSES, labelOf, ownAccount } from "./stock";

/** The days before the notary's day when Bugün says so. */
const NOTARY_DAYS = 2;
const OPEN_STAGES = ["deposit", "credit_pending", "notary"] as const;
/** What the law asks of the expert's report before a sale (Taşıt Ticareti Yön. md. 16). */
const REPORTS: readonly string[] = [REPORT, REPORT_DATE, FRESH_REPORT];

const isOpen = (deal: RecordServiceRow): boolean =>
  (OPEN_STAGES as readonly unknown[]).includes(deal["stage"]);

/** `deals`: a sale from its down payment to the vehicle's delivery, and who gets what of it. */
const dealsModule = (
  world: TripWorld,
  deals: Deals,
  appraisals: Appraisals,
  payments: Payments
): OperationTable => {
  const { bridge, clock, data, hooks, operations, program, services } = world;
  if (!program.isModuleOn("deals")) return {};
  const { documents, invoices, party } = services;
  const { ledger } = party;
  const store = createStore(data, TRIP_TABLE.deal);
  const stock = createStore(data, TRIP_TABLE.stock_vehicle);
  const vehicles = createStore(data, TRIP_TABLE.vehicle);
  const shares = createStore(data, TRIP_TABLE.deal_distribution);
  const sequences = createSequences(data);
  registerDealMoney(world, deals);

  const refOf = (deal: string) => ({ type: TRIP_RECORD_TYPES.deal, id: deal });
  const openOf = (deal: string): number =>
    ledger
      .sourceDebts({ sourceType: TRIP_RECORD_TYPES.deal, sourceId: deal })
      .reduce((sum, { movement }) => sum + movement.openAmount, 0);
  const stockStatus = (
    stockVehicle: string,
    status: "in_stock" | "reserved" | "sold",
    leftOn: string | null = null
  ): void => {
    stock.update(
      stockVehicle,
      stock.require(stockVehicle)["version"] as number,
      { status, left_on: leftOn }
    );
  };

  const text = searchIn([DEAL_HAS]);
  const found = omit(
    tableRecord(data, {
      table: TRIP_TABLE.deal,
      select: `t.code AS code, t.stock_vehicle_id AS vehicle, t.buyer_account_id AS buyer,
        ${accountName("t.buyer_account_id")} AS buyer_name, t.salesperson_id AS salesperson,
        (SELECT NULLIF(c.phone_e164, '') FROM party_contact c JOIN party_account a ON a.contact_id = c.id
          WHERE a.id = t.buyer_account_id) AS buyer_phone, t.opened_on AS opened_on,
        t.price + t.discount_amount AS price, t.price AS net, t.discount_kind AS discount_kind,
        t.discount_value AS discount_value, t.discount_amount AS discount_amount, t.installments_json AS installments_json, NULLIF(t.below_min_reason, '') AS below_min_reason,
        t.payment_way AS payment_way, NULLIF(t.credit_bank, '') AS credit_bank,
        t.credit_amount AS credit_amount, NULLIF(t.credit_status, '') AS credit_status,
        t.tradein_appraisal_id AS tradein, t.tradein_value AS tradein_value,
        t.notary_on AS notary_on, NULLIF(t.note, '') AS note, t.stage AS stage,
        t.delivered_on AS delivered_on, t.delivered_at AS delivered_at,
        t.km_at_delivery AS km_at_delivery, t.handed_items AS handed_items,
        NULLIF(t.cancel_reason, '') AS cancel_reason, ${plateSql("o.code")} AS plate,
        TRIM(p.make || ' ' || p.model || ' ' || COALESCE(p.model_year, '')) AS title`,
      joins: `JOIN trip_stock_vehicle s ON s.id = t.stock_vehicle_id
        JOIN asset_object o ON o.id = s.object_id
        JOIN vehicle_profile p ON p.object_id = s.object_id AND p.deleted_at IS NULL`,
      name: "t.code",
      read: (row) => {
        const { advance, collected, taken } = deals.moneyOf(row as never);
        const paid = advance + collected;
        return {
          advance: taken,
          paid,
          left:
            row["stage"] === "cancelled"
              ? 0
              : row["stage"] === "delivered"
                ? openOf(row.id)
                : deals.leftOf(row),
        };
      },
      sorts: {
        price: "t.price + t.discount_amount",
        net: "t.price",
        notary_on: "COALESCE(t.notary_on, '9')",
      },
      filters: {
        ...text.filter,
        stage: "t.stage",
        salesperson: "t.salesperson_id",
        buyer: "t.buyer_account_id",
        vehicle: "t.stock_vehicle_id",
      },
      write: ({ value, previous }) => {
        if (previous !== null && !isOpen(previous))
          throw tripError(
            "WRONG_STATUS",
            "Teslim edilen ya da iptal edilen satış değişmez."
          );
        const vehicleId = value("vehicle") as string;
        if (previous !== null && previous["vehicle"] !== vehicleId)
          throw tripError(
            "INVALID",
            "Satışın aracı değişmez; bunu iptal edip yeni satış açın.",
            "vehicle"
          );
        if (previous !== null)
          keepPayer(
            world,
            [refOf(previous.id)],
            value("buyer") as string,
            "buyer"
          );
        const vehicle = world
          .record(STOCK_VEHICLE.id)
          .get(vehicleId) as RecordServiceRow;
        if (previous === null && vehicle["status"] !== "in_stock")
          throw tripError(
            "CONFLICT",
            vehicle["status"] === "reserved"
              ? "Bu aracın açık satışı var."
              : "Bu araç artık stokta değil.",
            "vehicle"
          );
        const { net: price, columns } = discounted(
          value("price") as number,
          previous === null ? null : discountOf(columnsOf(previous))
        );
        const least = vehicle["min_price"] as number | null;
        const why = (value("below_min_reason") ?? "") as string;
        if (least !== null && price < least && why === "")
          throw tripError(
            "INVALID",
            `Fiyat, en düşük fiyatın (${money(least)}) altında; nedenini yazın.`,
            "below_min_reason"
          );
        const tradein = value("tradein") as string | null;
        if (tradein !== null) {
          const offer = appraisals.need(tradein);
          if (
            offer["status"] !== "open" ||
            (offer["deal"] !== null && offer["deal"] !== previous?.id)
          )
            throw tripError(
              "CONFLICT",
              "Bu değerlendirme sonuçlanmış ya da başka bir satışta.",
              "tradein"
            );
          if (offer["plate"] === null)
            throw tripError(
              "INVALID",
              "Önce değerlendirmeye takas aracının plakasını yazın.",
              "tradein"
            );
        }
        const code =
          (previous?.["code"] as string | undefined) ??
          sequences.next("trip.deal", { prefix: "SD-", width: 6 }).text;
        return {
          code,
          code_key: uniqueKey(code),
          stock_vehicle_id: vehicleId,
          buyer_account_id: value("buyer"),
          salesperson_id: value("salesperson"),
          price,
          ...columns,
          ...(previous === null
            ? {}
            : installmentsKept(previous, price, value("tradein_value"))),
          below_min_reason: least !== null && price < least ? why : "",
          stage: previous?.["stage"] ?? "deposit",
          payment_way: value("payment_way"),
          tradein_appraisal_id: tradein,
          tradein_value: value("tradein_value"),
          credit_bank: value("credit_bank") ?? "",
          credit_amount: value("credit_amount"),
          credit_status: value("credit_status") ?? "",
          ...(previous === null ? { opened_on: clock.today() } : {}),
          notary_on: value("notary_on"),
          note: value("note") ?? "",
        };
      },
      saved: (_deal, { value, previous }) => {
        if (previous === null)
          stockStatus(value("vehicle") as string, "reserved");
      },
      canRemove: () => {
        throw tripError("CONFLICT", "Satış silinmez; iptal edin.");
      },
    }),
    "restore"
  );
  const record: RecordService = { ...found, list: text.list(found.list) };

  const needOpen = (deal: string): RecordServiceRow => {
    const row = deals.need(deal);
    if (!isOpen(row))
      throw tripError("WRONG_STATUS", "Bu satış zaten kapanmış.");
    return row;
  };

  // --- What is left, in parts --------------------------------------------------------------------
  const planOf = (deal: Readonly<Record<string, unknown>>): Installment[] =>
    JSON.parse(deal["installments_json"] as string) as Installment[];
  /** The parts once the sale costs so much: what it costs less comes off the last of them. */
  const installmentsKept = (
    deal: RecordServiceRow,
    net: number,
    tradein: unknown
  ): { installments_json: string } => ({
    installments_json: JSON.stringify(
      installmentsWithin(
        planOf(deal),
        Math.max(
          0,
          net - ((tradein ?? 0) as number) - deals.moneyOf(deal as never).taken
        )
      )
    ),
  });
  /** When a delivered sale's debt is paid: what is in no part of it, on the day of the delivery. */
  const dueOf = (
    deal: Readonly<Record<string, unknown>>,
    date: string
  ): { dueOn: string } | { dueParts: { dueOn: string; amount: Kurus }[] } => {
    const plan = planOf(deal);
    if (plan.length === 0) return { dueOn: date };
    const rest = (deal["net"] as number) - installmentsTotal(plan);
    return {
      dueParts: [
        ...(rest > 0 ? [{ dueOn: date, amount: rest }] : []),
        ...plan,
      ].map(({ dueOn, amount }) => ({
        // A part whose day went by before the vehicle was given is due with it.
        dueOn: dueOn < date ? date : dueOn,
        amount: amount as Kurus,
      })),
    };
  };
  const partsDue = data.db.prepare(
    `SELECT t.id AS id FROM trip_deal t WHERE t.installments_json <> '[]' AND t.stage = 'delivered'
       AND t.deleted_at IS NULL AND EXISTS (SELECT 1 FROM party_movement m
         JOIN party_open_item o ON o.movement_id = m.id AND o.open_amount > 0
         WHERE m.source_type = '${TRIP_RECORD_TYPES.deal}' AND m.source_id = t.id AND m.side = 'debit')`
  );
  /** The parts of a delivered sale's debt as they stand: the earliest are paid first. */
  const partsOf = (deal: string) =>
    ledger
      .sourceDebts({ sourceType: TRIP_RECORD_TYPES.deal, sourceId: deal })
      .flatMap(({ parts }) => parts);
  hooks.today.push((today) => ({
    items: (partsDue.all() as { id: string }[]).flatMap(
      ({ id: deal }): TodayItem[] => {
        const due = partsOf(deal).filter(
          ({ dueOn, openAmount }) => openAmount > 0 && dueOn <= today
        );
        const [first] = due;
        if (first === undefined) return [];
        const { buyer_name: buyer, plate } = deals.need(deal);
        return [
          {
            group: "installments",
            id: deal,
            record: deal,
            title: `${plate as string} · ${buyer as string}`,
            text:
              first.dueOn < today
                ? `${due.length === 1 ? "Taksit" : `${String(due.length)} taksit`} gecikti (${dayText(first.dueOn)})`
                : "Taksit günü bugün",
            amount: due.reduce((sum, part) => sum + part.openAmount, 0),
            due: first.dueOn,
          },
        ];
      }
    ),
  }));

  // --- The delivery ------------------------------------------------------------------------------
  /** Writes who gets what; what is a partner's or the owner's goes to their account. */
  const writeShares = (deal: RecordServiceRow, date: string): void => {
    for (const { account, role, amount } of deals.sharesOf(deal)) {
      const isOurs = role === "gallery";
      const row = shares.insert({
        deal_id: deal.id,
        account_id: isOurs ? ownAccount(world) : account,
        role,
        amount,
      })["id"] as string;
      if (isOurs) continue;
      const source = {
        sourceType: TRIP_RECORD_TYPES.dealShare,
        sourceId: row,
        date,
        reference: `${deal["code"] as string} ${role === "partner" ? "ortak payı" : "araç bedeli"}`,
      };
      // A partner carries their part of a loss.
      if (amount < 0)
        ledger.setSourceDebt({
          ...source,
          accountId: account as AccountId,
          amount: -amount as Kurus,
        });
      else setPayable(party, { ...source, accountId: account, amount });
    }
  };
  const takeTradein = (deal: RecordServiceRow, date: string): string | null => {
    const tradein = deal["tradein"] as string | null;
    if (tradein === null) return null;
    const offer = appraisals.need(tradein);
    return world.record(STOCK_VEHICLE.id).save(
      {
        id: null,
        version: null,
        values: {
          ...Object.fromEntries(
            ["plate", "vin", "make", "model", "model_year", "km", "body"].map(
              (field) => [field, offer[field] as StoredValue]
            )
          ),
          vehicle_kind: "Otomobil",
          ownership: "own",
          acquired_on: date,
          purchase_price: deal["tradein_value"] as number,
          purchase_document: "tradein",
          seller: deal["buyer"] as string,
          appraisal: tradein,
        },
      },
      null
    );
  };
  const kmOf = ({ km }: RecordServiceRow): string =>
    (km as number).toLocaleString("tr");
  const readKm = (
    vehicle: RecordServiceRow,
    value: number | null,
    isSure: boolean
  ): void => {
    const objectId = vehicle["object_id"] as ObjectId;
    if (value === null || value === vehicle["km"]) return;
    if (isSure) {
      world.cards.correctKm(objectId, value);
      return;
    }
    const { flag } = services.assets.meters.post({ objectId, value });
    if (flag !== null)
      throw tripError(
        "INVALID",
        flag === "fast"
          ? `Km, karttaki ${kmOf(vehicle)} km'den çok fazla; doğruysa yanındaki kutuyu işaretleyin.`
          : `Km, karttaki ${kmOf(vehicle)} km'den küçük; doğruysa yanındaki kutuyu işaretleyin.`,
        "km"
      );
  };
  const deliver = ({
    deal: dealId,
    day: date,
    notaryOn,
    km,
    isKmSure,
    handed,
    purchaseDocument,
    arePapersSkipped,
  }: {
    readonly deal: string;
    readonly day: string;
    readonly notaryOn: string;
    readonly km: number | null;
    readonly isKmSure: boolean;
    readonly handed: string;
    readonly purchaseDocument: string | null;
    readonly arePapersSkipped: boolean;
  }) => {
    const deal = needOpen(dealId);
    if (purchaseDocument !== null) {
      const { id: stockId, version } = deals.vehicleOf(deal);
      world.record(STOCK_VEHICLE.id).save(
        {
          id: stockId,
          version,
          values: { purchase_document: purchaseDocument },
        },
        world.record(STOCK_VEHICLE.id).get(stockId)
      );
    }
    const vehicle = deals.vehicleOf(deal);
    if (date > clock.today())
      throw tripError("INVALID", "Teslim günü bugünden sonra olamaz.", "day");
    if (notaryOn > date || notaryOn < (vehicle["acquired_on"] as string))
      throw tripError(
        "INVALID",
        "Noter günü aracın geliş gününden önce ya da teslimden sonra olamaz.",
        "notaryOn"
      );
    if (
      vehicle["ownership"] !== "consignment" &&
      vehicle["purchase_document"] === null
    )
      throw tripError(
        "BLOCKED",
        "Aracın alış belgesini seçin; faturanın KDV'si buna göre hesaplanır.",
        "purchaseDocument",
        { reason: "purchaseDocument", missing: ["Alış belgesi"] }
      );
    const missing = deals
      .missing(deal, notaryOn)
      .filter((paper) => !arePapersSkipped || REPORTS.includes(paper));
    if (missing.length > 0)
      throw tripError(
        "BLOCKED",
        `Araç dosyasında eksik var: ${missing.join(", ")}.`,
        missing.every((paper) => !REPORTS.includes(paper))
          ? "arePapersSkipped"
          : undefined,
        { reason: "documents", missing }
      );
    // A vehicle of the fleet may be for sale while it works; its renters come first.
    const [promise] = world.fleet.promisesOf(vehicle["vehicle"] as string);
    if (promise !== undefined)
      throw tripError(
        "BLOCKED",
        promise.isOut
          ? "Araç kirada; önce iadesini alın."
          : "Araç kiralama için ayrılmış; önce o kiralamaya başka araç verin.",
        undefined,
        { reason: "rented" }
      );
    readKm(vehicle, km, isKmSure);
    // Counted before the vehicle leaves: what it cost until now.
    writeShares(deal, date);
    const buyer = deal["buyer"] as AccountId;
    const paid = deals.creditsOf(dealId);
    ledger.setSourceDebt({
      accountId: buyer,
      sourceType: TRIP_RECORD_TYPES.deal,
      sourceId: dealId,
      amount: deal["net"] as Kurus,
      date,
      ...dueOf(deal, date),
      reference: deal["code"] as string,
    });
    const tradein = takeTradein(deal, date);
    const traded =
      tradein === null
        ? null
        : ledger.findBySource(TRIP_RECORD_TYPES.stockVehicle, tradein);
    payOwnFirst(
      world,
      buyer,
      [refOf(dealId)],
      [...paid, ...(traded === null ? [] : [traded.id as string])]
    );
    store.update(dealId, deal.version, {
      stage: "delivered",
      notary_on: notaryOn,
      delivered_on: date,
      delivered_at: clock.now(),
      km_at_delivery: km ?? vehicle["km"],
      handed_items: handed,
    });
    stockStatus(vehicle.id, "sold", date);
    const card = vehicle["vehicle"] as string;
    const row = vehicles.require(card);
    vehicles.update(
      card,
      row["version"] as number,
      withStatus(row, "sold", date)
    );
    return {
      stock: tradein,
      invoice: draftInvoice(world, refOf(dealId))?.id ?? null,
    };
  };
  /** Why a delivery cannot be taken back; null when it can, and only then its button is shown. */
  const whyStays = (deal: RecordServiceRow): string | null => {
    const cut = invoices.liveInvoices({ origin: refOf(deal.id) as never });
    if (cut.some(({ finalizedAt }) => finalizedAt !== null))
      return "Satışın faturası kesilmiş; önce faturayı iptal edin.";
    const vehicle = deals.vehicleOf(deal);
    const isBack =
      stock.count({
        where: `object_id = ? AND created_at >
          (SELECT sold.created_at FROM trip_stock_vehicle sold WHERE sold.id = ?)`,
        params: [vehicle["object_id"] as string, vehicle.id],
      }) > 0;
    if (isBack)
      return "Araç yeniden stoğa alınmış; önceki satışın teslimi geri alınmaz.";
    if (deal["tradein"] === null) return null;
    const taken = appraisals.need(deal["tradein"] as string)[
      "stock_vehicle"
    ] as string;
    const { status, spent } = data.db
      .prepare(
        `SELECT t.status, ${EXPENSES} AS spent FROM trip_stock_vehicle t WHERE t.id = ?`
      )
      .get(taken) as { status: string; spent: number };
    if (status !== "in_stock")
      return "Takasla alınan araç kaporalı ya da satılmış; önce o satışı geri alın.";
    if (hasDeal(data, taken))
      return "Takasla alınan aracın iptal edilmiş bir satışı var; teslim geri alınmaz.";
    return spent === 0
      ? null
      : "Takasla alınan araca masraf yazılmış; önce masrafları geri alın.";
  };
  const takeBack = (dealId: string, why: string): void => {
    const deal = deals.need(dealId);
    if (deal["stage"] !== "delivered")
      throw tripError("WRONG_STATUS", "Bu satış teslim edilmemiş.");
    const stays = whyStays(deal);
    if (stays !== null) throw tripError("BLOCKED", stays);
    const cut = invoices.liveInvoices({ origin: refOf(dealId) as never });
    const vehicle = deals.vehicleOf(deal);
    const today = clock.today();
    // The days before say what they said: the sale as it was counted, until today.
    const takenBack = [
      ...(JSON.parse(
        store.require(dealId)["taken_back_json"] as string
      ) as TakenBack[]),
      ...((deal["delivered_on"] as string) < today
        ? [
            {
              ...(data.db.prepare(DELIVERED).get(dealId) as Omit<
                TakenBack,
                "until"
              >),
              until: today,
            },
          ]
        : []),
    ];
    for (const { id: draft, version } of cut)
      documents.removeDraft(draft, version);
    for (const share of deals.written(dealId)) {
      shares.insert({
        deal_id: dealId,
        account_id: share.account,
        role: share.role,
        amount: -share.amount,
        reverses_id: share.id,
      });
      const source = {
        accountId: share.account as AccountId,
        sourceType: TRIP_RECORD_TYPES.dealShare,
        sourceId: share.id,
      };
      if (share.amount < 0)
        ledger.removeSourceDebt({ ...source, reversedOn: today });
      else
        setPayable(party, {
          ...source,
          accountId: null,
          amount: 0,
          date: today,
          reversedOn: today,
          reference: "",
        });
    }
    ledger.removeSourceDebt({
      accountId: deal["buyer"] as AccountId,
      sourceType: TRIP_RECORD_TYPES.deal,
      sourceId: dealId,
      reversedOn: today,
    });
    store.update(dealId, deal.version, {
      stage: "notary",
      taken_back_json: JSON.stringify(takenBack),
      delivered_on: null,
      delivered_at: null,
      note: [
        deal["note"],
        why === NO_REASON ? "Teslim geri alındı" : `Teslim geri alındı: ${why}`,
      ]
        .filter(Boolean)
        .join("\n"),
    });
    stockStatus(vehicle.id, "reserved");
    const card = vehicle["vehicle"] as string;
    const row = vehicles.require(card);
    vehicles.update(
      card,
      row["version"] as number,
      withStatus(row, "available", clock.today())
    );
    // The vehicle taken in part payment goes back too; one sold or spent on since does not.
    const tradein = deal["tradein"] as string | null;
    if (tradein === null) return;
    const taken = world
      .record(STOCK_VEHICLE.id)
      .get(
        appraisals.need(tradein)["stock_vehicle"] as string
      ) as RecordServiceRow;
    world
      .record(STOCK_VEHICLE.id)
      .remove({ id: taken.id, version: taken.version }, taken);
  };

  const rowsAt = (stages: readonly string[]): readonly RecordServiceRow[] =>
    record.list({
      search: "",
      filters: { stage: [...stages] },
      sort: { field: "notary_on", direction: "asc" },
      offset: 0,
      limit: EVERY_ROW,
    }).rows;
  hooks.today.push(() => ({
    figures: {
      openDeals: store.count({
        where: `stage IN (${OPEN_STAGES.map(() => "?").join(",")})`,
        params: [...OPEN_STAGES],
      }),
    },
  }));
  hooks.today.push((today) => ({
    items: rowsAt(OPEN_STAGES).flatMap((row): TodayItem[] => {
      const notaryOn = row["notary_on"] as string | null;
      const item = {
        group: "deals",
        id: row.id,
        record: row.id,
        title: `${row["plate"] as string} · ${row["buyer_name"] as string}`,
        amount: row["net"] as number,
      };
      if (row["credit_status"] === "rejected")
        return [{ ...item, text: "Kredisi reddedildi", due: null }];
      if (notaryOn !== null && notaryOn <= addDays(today, NOTARY_DAYS))
        return [
          {
            ...item,
            text:
              notaryOn < today
                ? `Noter günü geçti (${dayText(notaryOn)})`
                : `Noter günü ${notaryOn === today ? "bugün" : dayText(notaryOn)}`,
            due: notaryOn,
          },
        ];
      return row["stage"] === "credit_pending"
        ? [{ ...item, text: "Kredisi bekleniyor", due: null }]
        : [];
    }),
  }));

  return {
    ...bridge(DEAL, record),
    ...operationTable(operations, "deals", {
      "deals.detail": operation({
        input: z.object({ deal: id }),
        run: ({ deal: dealId }) => {
          const deal = deals.need(dealId);
          const vehicle = deals.vehicleOf(deal);
          const soldOn = (deal["notary_on"] as string | null) ?? clock.today();
          const isDelivered = deal["stage"] === "delivered";
          const tradein =
            deal["tradein"] === null
              ? null
              : appraisals.need(deal["tradein"] as string);
          return {
            deal,
            vehicle: {
              id: vehicle.id,
              plate: vehicle["plate"],
              title: vehicle["title"],
              km: vehicle["km"],
              ownership: vehicle["ownership"],
              purchaseDocument: vehicle["purchase_document"],
              cost: vehicle["cost"],
            },
            tradein:
              tradein === null
                ? null
                : {
                    id: tradein.id,
                    code: tradein["code"],
                    title: tradein["title"],
                    plate: tradein["plate"],
                    stockVehicle: tradein["stock_vehicle"],
                  },
            money: {
              ...deals.moneyOf(deal as never),
              open: openOf(dealId),
            },
            missing: isDelivered ? [] : deals.missing(deal, soldOn),
            canTakeBack: isDelivered && whyStays(deal) === null,
            exemption: deals.exemption(deal, soldOn),
            /** Until the delivery the plan; then each part with what is open of it. */
            installments:
              isDelivered && planOf(deal).length > 0
                ? partsOf(dealId).map(
                    ({ dueOn, amount, openAmount, overdue }) => ({
                      dueOn,
                      amount,
                      open: openAmount,
                      isOverdue: overdue,
                    })
                  )
                : planOf(deal).map((part) => ({
                    ...part,
                    open: part.amount,
                    isOverdue: false,
                  })),
            invoices: invoices
              .liveInvoices({ origin: refOf(dealId) as never })
              .map((invoice) => ({
                id: invoice.id,
                number: invoice.number,
                date: invoice.date,
                payable: invoice.totals.payable,
                isFinal: invoice.finalizedAt !== null,
              })),
          };
        },
      }),
      "deals.distribution.preview": operation({
        input: z.object({ deal: id }),
        run: ({ deal: dealId }) => {
          const deal = deals.need(dealId);
          const written = deals.written(dealId);
          const vehicle = deals.vehicleOf(deal);
          const nameOf = data.db.prepare(`SELECT ${accountName("?")} AS name`);
          return {
            isWritten: written.length > 0,
            price: deal["net"],
            cost: vehicle["cost"],
            rows: (written.length > 0 ? written : deals.sharesOf(deal)).map(
              ({ account, role, amount }) => {
                const isOurs = role === "gallery";
                return {
                  role,
                  amount,
                  customer: isOurs ? null : account,
                  name: isOurs
                    ? null
                    : (nameOf.get(account) as { name: string }).name,
                };
              }
            ),
          };
        },
      }),
      "deals.stage": operation({
        input: z.object({
          deal: id,
          stage: z.enum(OPEN_STAGES),
          notaryOn: day.nullable().optional(),
          creditStatus: z.enum(["applied", "approved", "rejected"]).optional(),
        }),
        undo: "Satışın aşaması değişti",
        run: ({ deal: dealId, stage, notaryOn, creditStatus }) => {
          const deal = needOpen(dealId);
          const isByCredit = deal["payment_way"] !== "secure_payment";
          if (!isByCredit && (stage === "credit_pending" || creditStatus))
            throw tripError(
              "INVALID",
              "Bu satışın ödeme yolunda kredi yok; önce ödeme yolunu değiştirin."
            );
          const credit =
            creditStatus ??
            deal["credit_status"] ??
            (stage === "credit_pending" ? "applied" : "");
          if (stage === "notary" && isByCredit && credit !== "approved")
            throw tripError(
              "BLOCKED",
              "Kredi onaylanmadan notere geçilmez.",
              "creditStatus"
            );
          const date = notaryOn === undefined ? deal["notary_on"] : notaryOn;
          store.update(dealId, deal.version, {
            stage,
            credit_status: credit,
            notary_on: date,
          });
          return { stage: labelOf(DEAL_STAGES, stage) };
        },
      }),
      // İskonto, on the whole sale; what the vehicle was bought for stays as it is.
      "deals.discount": operation({
        input: z.object({
          deal: id,
          discount: discountInput,
          /** Why it is sold under the vehicle's least price, when the discount brings it there. */
          belowMinReason: z.string().trim().max(300).default(""),
        }),
        undo: "İskonto değişti",
        run: ({ deal: dealId, discount, belowMinReason }) => {
          const deal = deals.need(dealId);
          if (!isOpen(deal))
            throw tripError(
              "BLOCKED",
              deal["stage"] === "cancelled"
                ? "İptal edilen satışın iskontosu değişmez."
                : "Teslim edilen satışın iskontosu değişmez; önce teslimi geri alın.",
              "discount"
            );
          const { net, columns } = discounted(
            deal["price"] as number,
            discount,
            true
          );
          const others =
            ((deal["credit_amount"] ?? 0) as number) +
            ((deal["tradein_value"] ?? 0) as number);
          if (others > net)
            throw tripError(
              "INVALID",
              `İskontodan sonra kalan ${money(net)}, kredi ve takas toplamının (${money(others)}) altında.`,
              "discount"
            );
          const least = deals.vehicleOf(deal)["min_price"] as number | null;
          const isBelow = least !== null && net < least;
          const why =
            belowMinReason || ((deal["below_min_reason"] ?? "") as string);
          if (isBelow && why === "")
            throw tripError(
              "INVALID",
              `İskontodan sonra fiyat, en düşük fiyatın (${money(least)}) altında; nedenini yazın.`,
              "belowMinReason"
            );
          store.update(dealId, deal.version, {
            price: net,
            ...columns,
            below_min_reason: isBelow ? why : "",
            ...installmentsKept(deal, net, deal["tradein_value"]),
          });
          return { total: net, discount: columns.discount_amount };
        },
      }),
      // Kalanı taksitle: the days what is left is paid on, before the delivery or after it.
      "deals.installments": operation({
        input: z.object({
          deal: id,
          installments: z
            .array(z.object({ dueOn: day, amount: kurus }))
            .max(120, "En çok 120 taksit yazılır."),
        }),
        undo: "Taksitler değişti",
        run: ({ deal: dealId, installments }) => {
          const deal = deals.need(dealId);
          const isDelivered = deal["stage"] === "delivered";
          if (deal["stage"] === "cancelled")
            throw tripError(
              "WRONG_STATUS",
              "İptal edilen satışa taksit yazılmaz."
            );
          const from = isDelivered
            ? (deal["delivered_on"] as string)
            : (deal["opened_on"] as string);
          installments.forEach(({ dueOn }, index) => {
            const before = installments[index - 1]?.dueOn;
            if (dueOn < from || (before !== undefined && dueOn <= before))
              throw tripError(
                "INVALID",
                before === undefined
                  ? "İlk taksit satıştan önce olamaz."
                  : "Her taksitin günü öncekinden sonra olmalı.",
                `installments.${String(index)}.dueOn`
              );
          });
          const left = isDelivered ? openOf(dealId) : deals.leftOf(deal);
          const whole = installmentsTotal(installments);
          if (whole > left)
            throw tripError(
              "INVALID",
              `Taksitlerin toplamı (${money(whole)}) satışın kalanını (${money(left)}) aşıyor.`,
              "installments"
            );
          const row = store.update(dealId, deal.version, {
            installments_json: JSON.stringify(installments),
          });
          if (isDelivered)
            ledger.setSourceDebt({
              accountId: deal["buyer"] as AccountId,
              sourceType: TRIP_RECORD_TYPES.deal,
              sourceId: dealId,
              amount: deal["net"] as Kurus,
              date: from,
              ...dueOf({ ...deal, ...row }, from),
              reference: deal["code"] as string,
              reversedOn: clock.today(),
            });
          return { left: left - whole };
        },
      }),
      "deals.deliver": operation({
        input: z.object({
          deal: id,
          day,
          notaryOn: day,
          km: kmInput.nullable().default(null),
          isKmSure: z.boolean().default(false),
          /** The paper the vehicle was bought by, when its card does not say it yet. */
          purchaseDocument: z
            .enum(PURCHASE_DOCUMENTS.map(({ value }) => value))
            .nullable()
            .default(null),
          /** Given without the papers that may come later; the expert's report is the law's. */
          arePapersSkipped: z.boolean().default(false),
          handed: z.string().trim().max(300).default(""),
        }),
        undo: "Araç teslim edildi",
        run: deliver,
      }),
      "deals.deliver.reverse": operation({
        input: z.object({ deal: id, reason }),
        write: true,
        run: ({ deal, reason: why }) => {
          takeBack(deal, why);
        },
      }),
      // The down payment stands on the buyer's account and is paid back from there; what may be
      // kept of it is the report's fee alone (the preliminary protocol's fourth clause).
      "deals.cancel": operation({
        input: z.object({
          deal: id,
          reason,
          reportFee: z.number().int().min(0).default(0),
          /** The rest goes back now; else it stays on the buyer's account. */
          giveBack: z.boolean().default(false),
          accept,
        }),
        write: true,
        run: ({
          deal: dealId,
          reason: why,
          reportFee,
          giveBack,
          accept: yes,
        }) => {
          const deal = needOpen(dealId);
          const give = payments.giverOf([refOf(dealId)]);
          const { taken: paid } = deals.moneyOf(deal as never);
          if (reportFee > paid)
            throw tripError(
              "INVALID",
              `Kesinti alınan parayı (${money(paid)}) aşamaz.`,
              "reportFee"
            );
          if (reportFee > 0)
            ledger.setSourceDebt({
              accountId: deal["buyer"] as AccountId,
              sourceType: TRIP_RECORD_TYPES.deal,
              sourceId: dealId,
              amount: reportFee as Kurus,
              date: clock.today(),
              dueOn: clock.today(),
              reference: deal["code"] as string,
            });
          store.update(dealId, deal.version, {
            stage: "cancelled",
            cancel_reason: why,
          });
          stockStatus(deal["vehicle"] as string, "in_stock");
          hooks.events.emit({
            type: "trip.stock.changed",
            stockVehicleId: deal["vehicle"] as string,
          });
          const back = paid - reportFee;
          if (giveBack && back > 0)
            give({
              customer: deal["buyer"] as string,
              amount: back,
              note: `${deal["code"] as string} · iptal iadesi`,
              accept: yes,
            });
          return { back };
        },
      }),
      // Cancelled by mistake: the vehicle is the buyer's again; what was given back stays given.
      "deals.reopen": operation({
        input: z.object({ deal: id }),
        write: true,
        run: ({ deal: dealId }) => {
          const deal = deals.need(dealId);
          if (deal["stage"] !== "cancelled")
            throw tripError("WRONG_STATUS", "Bu satış iptal edilmemiş.");
          if (deals.vehicleOf(deal)["status"] !== "in_stock")
            throw tripError(
              "CONFLICT",
              "Araç bu arada başka alıcıya ayrılmış ya da stoktan çıkmış; iptal geri alınmaz."
            );
          const tradein = deal["tradein"] as string | null;
          const offer = tradein === null ? null : appraisals.need(tradein);
          if (
            offer !== null &&
            (offer["status"] !== "open" ||
              (offer["deal"] !== null && offer["deal"] !== dealId))
          )
            throw tripError(
              "CONFLICT",
              "Takas aracının değerlendirmesi sonuçlanmış ya da başka bir satışta; yeni satış açın."
            );
          ledger.removeSourceDebt({
            accountId: deal["buyer"] as AccountId,
            sourceType: TRIP_RECORD_TYPES.deal,
            sourceId: dealId,
            reversedOn: clock.today(),
          });
          store.update(dealId, deal.version, {
            stage:
              deal["payment_way"] !== "secure_payment" &&
              deal["credit_status"] === "applied"
                ? "credit_pending"
                : deal["notary_on"] === null
                  ? "deposit"
                  : "notary",
            cancel_reason: "",
          });
          stockStatus(deal["vehicle"] as string, "reserved");
        },
      }),
    }),
  };
};

export { dealsModule };
