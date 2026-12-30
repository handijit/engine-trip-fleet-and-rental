import { sha256Hex } from "@handijitcom/data/sqlite";
import type { RecordServiceRow } from "@handijitcom/engine-kit";
import { damageRows, damageSketchImage } from "@handijitcom/domain-vehicle";
import type { SketchMark, VehicleBody } from "@handijitcom/domain-vehicle";
import {
  APPRAISAL,
  CUSTOMER,
  DEAL_PAYMENT_WAYS,
  discountShown,
  OUTPUT_NAMES,
  tripError,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type { DiscountShown } from "@handijitcom/engine-trip-fleet-and-rental";

import { columnsOf, discountOf } from "./discount";
import type { Deals } from "./deals";
import { labelOf, paintText } from "./modules/stock";
import { dayText } from "./day-text";
import { ownMoney } from "./own-money";
import {
  APPRAISAL_FORM,
  DELIVERY_SLIP,
  PROFIT_STATEMENT,
  SALE_PROTOCOL,
} from "./templates-gallery";
import type { TripWorld } from "./world";

const ROLES: Readonly<Record<string, string>> = {
  partner: "Ortak payı",
  consignor: "Araç sahibine ödenecek",
  gallery: "Galerinin payı",
};
const kmText = (value: unknown): string =>
  typeof value === "number" ? value.toLocaleString("tr") : "";

/** Whom a gallery's paper is with. */
const personOf = ({ record }: TripWorld, account: string) => {
  const card = record(CUSTOMER.id).get(account) as RecordServiceRow;
  return {
    name: card["name"],
    idNo: card["id_no"] ?? card["tax_number"],
    phone: card["phone"],
    address: [card["address"], card["district"], card["city"]]
      .filter(Boolean)
      .join(", "),
  };
};
const heading = (code: string) => ({
  document: {
    title: (OUTPUT_NAMES[code] as string).toLocaleUpperCase("tr-TR"),
    subtitle: "",
  },
});

const registerAppraisalOutput = (world: TripWorld): void => {
  const appraisalOf = (id: string): RecordServiceRow => {
    const row = world.record(APPRAISAL.id).get(id);
    if (row === null) throw tripError("NOT_FOUND", "Değerlendirme bulunamadı.");
    return row;
  };
  world.outputs.register({
    code: "appraisal-form",
    layouts: { A4: APPRAISAL_FORM },
    title: (id) => `Değerlendirme formu ${appraisalOf(id)["code"] as string}`,
    fileName: (id) => {
      const { code, plate, title } = appraisalOf(id);
      return {
        of: (plate ?? title) as string,
        document: OUTPUT_NAMES["appraisal-form"] as string,
        detail: code as string,
      };
    },
    // An offer that was taken or refused stays as it was made; one opened again has a new paper.
    frozen: (id) => {
      const { status, version } = appraisalOf(id);
      return status !== "open" && String(version);
    },
    data: (id, company) => {
      const row = appraisalOf(id);
      if (row["offered_price"] === null)
        throw tripError(
          "INVALID",
          "Formda verilen değer yazar; önce değeri girin."
        );
      const body = row["body"] as VehicleBody | null;
      const marks = JSON.parse(row["findings_json"] as string) as SketchMark[];
      return {
        company,
        ...heading("appraisal-form"),
        code: row["code"],
        on: row["appraised_on"],
        buyer: personOf(world, row["customer"] as string),
        vehicle: {
          plate: row["plate"],
          title: row["title"],
          vin: row["vin"],
          km: kmText(row["km"]),
        },
        sketch: damageSketchImage(body, marks),
        damage: damageRows(body, marks),
        note: row["note"],
        offered: row["offered_price"],
        until: row["valid_until"],
      };
    },
  });
};

/** What a sale's papers write of its discount. */
const discountOfDeal = (deal: RecordServiceRow): DiscountShown | null => {
  const columns = columnsOf(deal);
  return discountShown(deal["net"] as number, {
    discount: discountOf(columns),
    amount: columns.discount_amount,
  });
};

/** The papers of a sale: its preliminary protocol, its delivery slip, who gets what of it. */
const registerDealOutputs = (world: TripWorld, deals: Deals): void => {
  const { clock, outputs, setting } = world;
  const title = (code: string) => (id: string) =>
    `${OUTPUT_NAMES[code] as string} ${deals.need(id)["code"] as string}`;
  const fileName = (code: string) => (id: string) => {
    const deal = deals.need(id);
    return {
      of: deals.vehicleOf(deal)["plate"] as string,
      document: OUTPUT_NAMES[code] as string,
      detail: deal["code"] as string,
    };
  };
  /** A sale delivered again after its delivery was taken back has papers of its own. */
  const isFinal = (id: string): boolean | string => {
    const { delivered_at: at, stage } = deals.need(id);
    return (at as string | null) ?? stage === "cancelled";
  };
  /** What the protocol says of the sale, but the day it is printed on. */
  const protocolOf = (id: string) => {
    const deal = deals.need(id);
    const discount = discountOfDeal(deal);
    const vehicle = deals.vehicleOf(deal);
    const report = deals.reportOf(vehicle.id);
    return {
      ...heading("sale-protocol"),
      code: deal["code"],
      licenceNo: setting<string>("company.licenceNo"),
      buyer: personOf(world, deal["buyer"] as string),
      vehicle: {
        plate: vehicle["plate"],
        title: [
          vehicle["make"],
          vehicle["model"],
          vehicle["trim_level"],
          vehicle["model_year"],
        ]
          .filter(Boolean)
          .join(" "),
        vin: vehicle["vin"],
        km: vehicle["km"] === null ? "" : `${kmText(vehicle["km"])} km`,
      },
      price: deal["net"],
      // Left out without one: a protocol handed out before stays the one of the same terms.
      ...(discount === null ? {} : { discount }),
      paymentWay: labelOf(DEAL_PAYMENT_WAYS, deal["payment_way"]),
      tradein:
        deal["tradein"] === null
          ? ""
          : (world.record(APPRAISAL.id).get(deal["tradein"] as string)?.[
              "title"
            ] as string),
      paid: deal["advance"],
      // What the two agreed on, whatever was paid since.
      left: Math.max(
        0,
        (deal["net"] as number) -
          ((deal["tradein_value"] ?? 0) as number) -
          (deal["advance"] as number)
      ),
      notaryOn: deal["notary_on"],
      damage:
        [
          paintText(world, vehicle["object_id"] as string),
          vehicle["damage_record"],
        ]
          .filter(Boolean)
          .join("; ") || "belirtilmedi",
      report:
        report === null
          ? "yok"
          : [
              report.number,
              report.issuedOn === null ? "" : dayText(report.issuedOn),
            ]
              .filter(Boolean)
              .join(", ") || "araç dosyasında",
      exemption: deals.exemption(
        deal,
        (deal["notary_on"] as string | null) ?? clock.today()
      ),
    };
  };
  const lastProtocol = world.data.db.prepare(
    `SELECT document FROM doctemplate_print WHERE output = 'sale-protocol' AND record_id = ?
       AND deleted_at IS NULL ORDER BY created_at DESC, id DESC LIMIT 1`
  );
  outputs.register({
    code: "sale-protocol",
    layouts: { A4: SALE_PROTOCOL },
    title: title("sale-protocol"),
    fileName: fileName("sale-protocol"),
    // One handed out stays as it was given. While the sale is open other terms are another paper;
    // once it is over, the last one handed out is the protocol.
    frozen: (id) => {
      const last = lastProtocol.get(id) as { document: string } | undefined;
      return isFinal(id) !== false && last !== undefined
        ? last.document
        : sha256Hex(JSON.stringify(protocolOf(id)));
    },
    live: (id) => ({
      stamp: deals.need(id)["stage"] === "cancelled" ? "İPTAL" : "",
    }),
    data: (id, company) => ({
      company,
      today: clock.today(),
      ...protocolOf(id),
    }),
  });
  outputs.register({
    code: "delivery-slip",
    layouts: { A4: DELIVERY_SLIP },
    title: title("delivery-slip"),
    fileName: fileName("delivery-slip"),
    frozen: isFinal,
    data: (id, company) => {
      const deal = deals.need(id);
      if (deal["stage"] !== "delivered")
        throw tripError(
          "WRONG_STATUS",
          "Teslim tutanağı araç teslim edilince basılır."
        );
      const vehicle = deals.vehicleOf(deal);
      return {
        company,
        ...heading("delivery-slip"),
        code: deal["code"],
        buyer: personOf(world, deal["buyer"] as string),
        vehicle: {
          plate: vehicle["plate"],
          title: vehicle["title"],
          vin: vehicle["vin"],
        },
        notaryOn: deal["notary_on"],
        deliveredOn: deal["delivered_on"],
        km: kmText(deal["km_at_delivery"]),
        handed: deal["handed_items"],
        own: {
          ...ownMoney(world, {
            total: deal["net"] as number,
            debts: [{ type: TRIP_RECORD_TYPES.deal, id: deal.id }],
            advances: [],
          }),
          discount: discountOfDeal(deal),
        },
      };
    },
  });
  outputs.register({
    code: "profit-statement",
    layouts: { A4: PROFIT_STATEMENT },
    title: title("profit-statement"),
    fileName: fileName("profit-statement"),
    frozen: isFinal,
    data: (id, company) => {
      const deal = deals.need(id);
      const vehicle = deals.vehicleOf(deal);
      const written = deals.written(id);
      const rows = written.length > 0 ? written : deals.sharesOf(deal);
      const isConsigned = vehicle["ownership"] === "consignment";
      const bought = (vehicle["purchase_price"] ??
        vehicle["consignor_price"]) as number;
      const price = deal["net"] as number;
      const discount = discountOfDeal(deal);
      const cost = vehicle["cost"] as number;
      return {
        company,
        ...heading("profit-statement"),
        code: deal["code"],
        buyer: { name: deal["buyer_name"] },
        vehicle: { plate: vehicle["plate"], title: vehicle["title"] },
        deliveredOn: deal["delivered_on"],
        lines: [
          ...(discount === null
            ? [{ label: "Satış fiyatı", amount: price }]
            : [
                { label: "Ara toplam", amount: discount.gross },
                { label: discount.name, amount: discount.amount },
                { label: "Satış bedeli", amount: price },
              ]),
          {
            label: isConsigned ? "Araç sahibine ödenecek" : "Alış fiyatı",
            amount: -bought,
          },
          { label: "Masraflar", amount: bought - cost },
          { label: "Kâr", amount: price - cost },
        ],
        shares: rows.map(({ account, role, amount }) => ({
          name:
            role === "gallery" ? company.name : personOf(world, account).name,
          role: ROLES[role],
          amount,
        })),
      };
    },
  });
};

export { registerAppraisalOutput, registerDealOutputs };
