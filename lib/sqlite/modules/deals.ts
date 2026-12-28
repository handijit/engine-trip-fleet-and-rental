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
import { addDays } from "@handijitcom/date";
import { z } from "zod";

import { accountName, setPayable } from "../account";
import type { Appraisals } from "../appraisals";
import { registerDealMoney } from "../deals";
import type { Deals } from "../deals";
import { day, id, km as kmInput, NO_REASON, reason } from "../input";
import { draftInvoice } from "../invoicing";
import { money } from "../money";
import { payOwnFirst } from "../own-money";
import { TRIP_TABLE } from "../schema";
import { hasDeal, plateSql, withStatus } from "../vehicle-card";
import type { TodayItem } from "../hooks";
import { DELIVERED } from "../reports-gallery";
import type { TakenBack } from "../vehicle-money";
import type { Payments } from "../payments";
import type { TripWorld } from "../world";
import { dayText } from "../day-text";
import { EVERY_ROW } from "../search";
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

  const record: RecordService = omit(
    tableRecord(data, {
      table: TRIP_TABLE.deal,
      select: `t.code AS code, t.stock_vehicle_id AS vehicle, t.buyer_account_id AS buyer,
        ${accountName("t.buyer_account_id")} AS buyer_name, t.salesperson_id AS salesperson,
        t.price AS price, NULLIF(t.below_min_reason, '') AS below_min_reason,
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
      search: `(t.search || ' ' || p.search || ' ' || (SELECT v.search FROM trip_vehicle v
          WHERE v.object_id = s.object_id AND v.deleted_at IS NULL)
        || ' ' || (SELECT c.search FROM party_contact c JOIN party_account a ON a.contact_id = c.id
          WHERE a.id = t.buyer_account_id))`,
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
        price: "t.price",
        notary_on: "COALESCE(t.notary_on, '9')",
      },
      filters: {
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
        const price = value("price") as number;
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

  const needOpen = (deal: string): RecordServiceRow => {
    const row = deals.need(deal);
    if (!isOpen(row))
      throw tripError("WRONG_STATUS", "Bu satış zaten kapanmış.");
    return row;
  };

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
      amount: deal["price"] as Kurus,
      date,
      dueOn: date,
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
            price: deal["price"],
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
        }),
        write: true,
        run: ({ deal: dealId, reason: why, reportFee, giveBack }) => {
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
