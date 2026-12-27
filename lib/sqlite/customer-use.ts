import type { DataContext } from "@handijitcom/data/sqlite";

import { referencesTo } from "./merge";
import { TRIP_TABLE, TRIP_TABLES } from "./schema";

/**
 * Where a customer's name stands, in the user's words. Two tables of the engine name a card and
 * are no use of it: its own row, which goes with it, and who asked about a vehicle, written there
 * by name again once the card is gone.
 */
const PLACES: Readonly<Record<string, string>> = Object.freeze({
  [TRIP_TABLE.vehicle_expense.name]: "Masrafta",
  [TRIP_TABLE.reservation.name]: "Rezervasyonda",
  [TRIP_TABLE.rental_contract.name]: "Kiralamada",
  [TRIP_TABLE.rental_driver.name]: "Kiralamada",
  [TRIP_TABLE.deposit.name]: "Teminatta",
  [TRIP_TABLE.stock_vehicle.name]: "Stok araçta",
  [TRIP_TABLE.stock_share.name]: "Araç ortaklığında",
  [TRIP_TABLE.appraisal.name]: "Değerlendirmede",
  [TRIP_TABLE.wanted.name]: "Arayışta",
  [TRIP_TABLE.deal.name]: "Satışta",
  [TRIP_TABLE.deal_distribution.name]: "Kâr dağıtımında",
});

const USES = [
  ...referencesTo(TRIP_TABLES, "party_account").map((reference) => ({
    ...reference,
    // The condition is the index's own: without it every account is read.
    of: "IN (SELECT id FROM party_account WHERE contact_id = ? AND deleted_at IS NULL)",
  })),
  ...referencesTo(TRIP_TABLES, "party_contact").map((reference) => ({
    ...reference,
    of: "= ?",
  })),
].flatMap(({ table, column, of }) => {
  const place = PLACES[table];
  return place === undefined
    ? []
    : [
        {
          place,
          sql: `SELECT 1 FROM ${table} WHERE ${column} ${of} AND deleted_at IS NULL LIMIT 1`,
        },
      ];
});

/**
 * Why a card stays, asked by "Sil" and by an import's "Geri al" alike: a record names it, an ended
 * one too, whose page still reads the name. Null: nothing does.
 */
const contactUse = (
  { db }: Pick<DataContext, "db">,
  contact: string
): string | null => {
  const use = USES.find(
    ({ sql }) => db.prepare(sql).get(contact) !== undefined
  );
  return use === undefined ? null : `${use.place} adı geçen müşteri silinmez.`;
};

export { contactUse };
