import type { TestWorldOptions } from "@handijitcom/engine-trip-fleet-and-rental/testing";

import { DAY, openTrip, price, tl } from "./trip";
import type { Row, Trip, Values } from "./trip";

/** Who a driver is, as a card and a contract ask it. */
const DRIVER = {
  id_kind: "tckn",
  id_no: "10000000146",
  address: "Lale Sokak 5",
  birth_date: "1990-05-01",
  licence_no: "123456",
  licence_class: "B",
  licence_issued_on: "2012-01-01",
};

type Detail = {
  id: string;
  version: number;
  code: string;
  status: string;
  isSettled: boolean;
  isRegulated: boolean;
  total: number;
  price: { days: number; tier: string; rental: number };
  isPriceManual: boolean;
  manualReason: string;
  reservation: { id: string } | null;
  lines: {
    id: string;
    vehicle: string;
    status: string;
    out: { id: string; km: number } | null;
    in: { id: string; km: number } | null;
  }[];
  drivers: {
    customer: string;
    name: string;
    eligible: number;
    override_reason: string;
  }[];
  money: {
    open: number;
    advance: number;
    own: { total: number; paid: number; left: number; back: number };
    charges: number;
    older: number;
    held: number;
    depositAsked: number;
    depositMost: number | null;
    deposits: { id: string; status: string; captured: number }[];
  };
  charges: {
    id: string;
    kind: string;
    status: string;
    amount: number;
    open: number;
  }[];
  months: { id: string; amount: number; open: number; from: string }[];
  invoices: { id: string; payable: number; isFinal: boolean }[];
  notices: { id: string; kind: string; status: string }[];
  companyMissing: string[];
};

/** A rental company ready to work: a class with its prices, its vehicles, its papers' facts. */
const openRental = (
  options: TestWorldOptions & { readonly classMore?: Values } = {}
) => {
  const { classMore, ...world } = options;
  const trip: Trip = openTrip(world);
  const { version } = trip.call<{ version: number }>("core.company.get");
  trip.call("core.company.save", {
    version,
    name: "Kaya Rent",
    legal_name: "Kaya Araç Kiralama Ltd. Şti.",
    tax_number: "1234567890",
    tax_office: "Kadıköy",
    address: "Moda Cad. 1 Kadıköy",
    phone: "0216 123 45 67",
  });
  trip.setting("company.mersisNo", "0123456789000015");
  const economy = trip.vehicleClass("Ekonomi", {
    daily_km_limit: 300,
    extra_km_price: price(2),
    ...classMore,
  });
  /** Writes the price list: a class with its prices by the days' step. */
  const prices = (
    lines: readonly (readonly [Row, readonly number[]])[]
  ): void => {
    const draft = trip.call<{ id: string; version: number }>(
      "rates.tariff.save",
      {
        effectiveFrom: DAY,
        version: null,
        lines: lines.map(([kind, steps]) => ({
          classId: kind.id,
          season: null,
          prices: steps.map((lira) => tl(lira)),
          weekend: null,
        })),
      }
    );
    trip.call("rates.tariff.publish", {
      revision: draft.id,
      version: draft.version,
    });
  };
  const clio = trip.vehicle(economy, { km: 40_000 });

  const driver = (name: string, more: Values = {}): Row =>
    trip.customer(name, { ...DRIVER, ...more });
  const save = (values: Values): { id: string; code: string } =>
    trip.call("rental.contract.save", {
      isConsumer: true,
      coverKind: "kasko",
      vehicle: clio.id,
      startsAt: "2026-12-22T12:00",
      endsAt: "2026-12-26T12:00",
      kmLimitMode: "daily",
      kmLimit: 300,
      extraKmPrice: price(2),
      ...values,
    });
  const detail = (contract: string): Detail =>
    trip.call<Detail>("rental.contract.detail", { contract });
  const out = (contract: string, values: Values = {}): string =>
    trip.call<{ handover: string }>("rental.handover.out", {
      contract,
      km: 40_000,
      fuel: 8,
      ...values,
    }).handover;
  const back = (contract: string, values: Values = {}): string =>
    trip.call<{ handover: string }>("rental.handover.in", {
      contract,
      km: 40_500,
      fuel: 8,
      ...values,
    }).handover;
  const sign = (handover: string): void => {
    trip.call("rental.handover.sign", { handover, givenAs: "paper" });
  };
  /** Moves the clock to a moment of the wall. */
  const go = (at: string): void => {
    trip.clock.now = Date.parse(`${at}:00+03:00`);
  };
  const contractRef = (id: string) => ({ type: "trip.rental_contract", id });

  return {
    ...trip,
    trip,
    back,
    clio,
    contractRef,
    detail,
    driver,
    economy,
    go,
    out,
    prices,
    save,
    sign,
  };
};

export type { Detail };
export { DRIVER, openRental };
