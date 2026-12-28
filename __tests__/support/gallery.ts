import type { TestWorldOptions } from "@handijitcom/engine-trip-fleet-and-rental/testing";

import { attach, DAY, openTrip, tl } from "./trip";
import type { Row, Trip, Values } from "./trip";

type DealDetail = {
  deal: Row;
  vehicle: { id: string; ownership: string; cost: number };
  tradein: { id: string; stockVehicle: string | null } | null;
  money: {
    taken: number;
    advance: number;
    collected: number;
    tradein: number;
    credit: number;
    elsewhere: number;
    open: number;
    payments: { id: string; amount: number; isAdvance: boolean }[];
  };
  missing: string[];
  exemption: string;
  invoices: { id: string; payable: number; isFinal: boolean }[];
};
type Shares = {
  isWritten: boolean;
  price: number;
  cost: number;
  rows: {
    role: string;
    amount: number;
    customer: string | null;
    name: string | null;
  }[];
};

/** A gallery ready to work: its papers' facts and short ways to buy and to sell. */
const openGallery = (options: TestWorldOptions = {}) => {
  const trip: Trip = openTrip(options);
  const { version } = trip.call<{ version: number }>("core.company.get");
  trip.call("core.company.save", {
    version,
    name: "Yıldız Oto",
    legal_name: "Yıldız Otomotiv Ltd. Şti.",
    tax_number: "1234567890",
    tax_office: "Kadıköy",
    address: "Bağdat Cad. 1 Kadıköy",
    phone: "0216 123 45 67",
  });
  trip.setting("company.licenceNo", "34-1234");
  /** The papers a vehicle is sold with. */
  const file = (stock: Row, issuedOn: string | null = DAY): void => {
    attach(trip, "trip.stock_vehicle", stock.id, "Ruhsat");
    attach(trip, "trip.stock_vehicle", stock.id, "Fotoğraf");
    attach(trip, "trip.stock_vehicle", stock.id, "Ekspertiz raporu", {
      issued_on: issuedOn,
      number: "EKS-7",
    });
  };
  const bought = (more: Values = {}): Row =>
    trip.stock({
      model_year: 2021,
      km: 90_000,
      purchase_price: tl(800_000),
      purchase_document: "notary",
      ...more,
    });
  const spend = (stock: Row, lira: number): Row =>
    trip.add("vehicles.expense", {
      vehicle: stock["vehicle"],
      expense_kind: "paint",
      spent_on: DAY,
      amount: tl(lira),
    });
  const open = (stock: Row, buyer: Row, lira: number, more: Values = {}): Row =>
    trip.add("deals.deal", {
      vehicle: stock.id,
      buyer: buyer.id,
      price: tl(lira),
      ...more,
    });
  const appraise = (owner: Row, more: Values = {}): Row =>
    trip.add("stock.appraisal", {
      customer: owner.id,
      make: "Renault",
      model: "Clio",
      model_year: 2018,
      km: 120_000,
      plate: "34 TKS 01",
      offered_price: tl(300_000),
      valid_until: "2026-12-29",
      ...more,
    });
  const deliver = (deal: Row, more: Values = {}) =>
    trip.call<{ stock: string | null; invoice: string | null }>(
      "deals.deliver",
      { deal: deal.id, day: DAY, notaryOn: DAY, ...more }
    );
  const detail = (deal: Row): DealDetail =>
    trip.call<DealDetail>("deals.detail", { deal: deal.id });
  const sharesOf = (deal: Row): Shares =>
    trip.call<Shares>("deals.distribution.preview", { deal: deal.id });
  const dealRef = (deal: Row) => ({ type: "trip.deal", id: deal.id });

  return {
    ...trip,
    trip,
    appraise,
    bought,
    dealRef,
    deliver,
    detail,
    file,
    open,
    sharesOf,
    spend,
  };
};

type Gallery = ReturnType<typeof openGallery>;

export type { Gallery };
export { openGallery };
