import type { StatementSource } from "@handijitcom/domain-party";
import {
  CHARGE_KINDS,
  EXPENSE_KINDS,
  MOVEMENT_KINDS,
  PAYMENT_WAYS,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";

import { dayText } from "./day-text";
import type { SourceRef } from "./money-source";
import { movementOf, vehicleBoxes } from "./paper-about";
import { plateSql } from "./vehicle-card";
import type { TripWorld } from "./world";

type Named = ReturnType<StatementSource>;
type AccountRow = Parameters<StatementSource>[1];
type World = Pick<TripWorld, "data" | "hooks" | "program" | "services">;

const labelOf = (
  options: readonly { readonly value: string; readonly label: string }[],
  value: unknown
): string => options.find((option) => option.value === value)?.label ?? "";
/** "Borç", with what was written of it. */
const chargeName = (description: string | null | undefined): string =>
  ["Borç", description].filter(Boolean).join(" · ");
const daysText = (from: string, to: string): string =>
  `${dayText(from.slice(0, 10))} – ${dayText(to.slice(0, 10))}`;

/**
 * How a statement names the rows the engine's own records wrote: what each is, its number, the
 * vehicle it is about, what was done, and the record it opens. A record that is gone is named by what
 * its row says.
 */
const statementSources = (world: World): Map<string, StatementSource> => {
  const { data, services } = world;
  const { party, treasury } = services;

  const plateOf = (refs: readonly SourceRef[]) => {
    const [plate] = vehicleBoxes(world, refs);
    return plate === undefined ? null : { label: plate.value };
  };
  // A vehicle taken back out of the stock keeps its rows, and its plate on them.
  const plateRow = data.db.prepare(
    `SELECT ${plateSql("code")} AS plate FROM asset_object WHERE id = ?`
  );
  const plateOfObject = (objectId: string) => ({
    label: (plateRow.get(objectId) as { plate: string }).plate,
  });
  const reading = (sql: string) => {
    const read = data.db.prepare(sql);
    return (id: string) => read.get(id) as Record<string, string> | undefined;
  };
  const rental = reading(
    "SELECT id, code, starts_at, ends_at FROM trip_rental_contract WHERE id = ?"
  );
  const reservation = reading(
    "SELECT id, code, pickup_at, return_at FROM trip_reservation WHERE id = ?"
  );
  const charge = reading(
    `SELECT t.id AS id, t.kind AS kind, t.place AS place, t.note AS note, k.id AS contract, k.code AS code
     FROM trip_chargeback t JOIN trip_rental_line l ON l.id = t.line_id
       JOIN trip_rental_contract k ON k.id = l.contract_id WHERE t.id = ?`
  );
  const month = reading(
    `SELECT b.id AS id, b.period_start AS period_start, b.period_end AS period_end, k.id AS contract, k.code AS code
     FROM billingschedule_accrual b
       JOIN trip_rental_contract k ON k.id = b.source_id WHERE b.id = ?`
  );
  const expense = reading(
    "SELECT id, object_id, kind, note FROM trip_vehicle_expense WHERE id = ?"
  );
  const bought = reading(
    "SELECT id, object_id FROM trip_stock_vehicle WHERE id = ?"
  );
  const share = reading(
    `SELECT t.role AS role, d.id AS deal, d.code AS code FROM trip_deal_distribution t
     JOIN trip_deal d ON d.id = t.deal_id WHERE t.id = ?`
  );
  const deal = reading("SELECT id, code FROM trip_deal WHERE id = ?");

  /** What a row is called when its record has nothing more to say of it. */
  const plain = (document: string, id: string, row: AccountRow): Named => ({
    document,
    documentId: id,
    number: row.documentLabel,
    label: row.documentLabel,
  });
  const source =
    (
      document: string,
      read: (id: string) => Record<string, string> | undefined,
      say: (
        found: Record<string, string>,
        row: AccountRow
      ) => Omit<NonNullable<Named>, "document" | "label">
    ): StatementSource =>
    (id, row) => {
      const found = read(id);
      if (found === undefined) return plain(document, id, row);
      const said = say(found, row);
      return {
        ...said,
        document,
        label: [
          [said.type, said.number].filter(Boolean).join(" "),
          said.description,
        ]
          .filter(Boolean)
          .join(" · "),
      };
    };
  const contractRef = (id: string): SourceRef => ({
    type: TRIP_RECORD_TYPES.contract,
    id,
  });

  return new Map<string, StatementSource>([
    [
      TRIP_RECORD_TYPES.contract,
      source("contract", rental, (found, row) => ({
        documentId: found["id"] as string,
        type: "Kiralama",
        number: found["code"] as string,
        about: plateOf([contractRef(found["id"] as string)]),
        // A discount stands in the row's own words, with the price before it.
        description: [
          daysText(found["starts_at"] as string, found["ends_at"] as string),
          row.description,
        ]
          .filter(Boolean)
          .join(" · "),
      })),
    ],
    [
      "billingschedule.accrual",
      source("accrual", month, (found) => ({
        documentId: found["contract"] as string,
        type: "Aylık kira",
        number: found["code"] as string,
        about: plateOf([contractRef(found["contract"] as string)]),
        description: daysText(
          found["period_start"] as string,
          found["period_end"] as string
        ),
      })),
    ],
    [
      TRIP_RECORD_TYPES.reservation,
      source("reservation", reservation, (found) => ({
        documentId: found["id"] as string,
        type: "Rezervasyon",
        number: found["code"] as string,
        about: plateOf([
          { type: TRIP_RECORD_TYPES.reservation, id: found["id"] as string },
        ]),
        description: daysText(
          found["pickup_at"] as string,
          found["return_at"] as string
        ),
      })),
    ],
    [
      TRIP_RECORD_TYPES.chargeback,
      source("chargeback", charge, (found) => ({
        documentId: found["contract"] as string,
        type: labelOf(CHARGE_KINDS, found["kind"]),
        number: found["code"] as string,
        about: plateOf([
          { type: TRIP_RECORD_TYPES.chargeback, id: found["id"] as string },
        ]),
        description: [found["place"], found["note"]]
          .filter(Boolean)
          .join(" · "),
      })),
    ],
    [
      TRIP_RECORD_TYPES.deal,
      source("deal", deal, (found, row) => ({
        documentId: found["id"] as string,
        type: "Araç satışı",
        number: found["code"] as string,
        about: plateOf([
          { type: TRIP_RECORD_TYPES.deal, id: found["id"] as string },
        ]),
        description: row.description ?? "",
      })),
    ],
    [
      TRIP_RECORD_TYPES.dealShare,
      source("dealShare", share, (found) => ({
        documentId: found["deal"] as string,
        type: found["role"] === "partner" ? "Ortak payı" : "Araç bedeli",
        number: found["code"] as string,
        about: plateOf([
          { type: TRIP_RECORD_TYPES.deal, id: found["deal"] as string },
        ]),
        description: "",
      })),
    ],
    [
      TRIP_RECORD_TYPES.stockVehicle,
      source("purchase", bought, (found) => ({
        documentId: found["id"] as string,
        type: "Araç alışı",
        number: "",
        about: plateOfObject(found["object_id"] as string),
        description: "",
      })),
    ],
    [
      TRIP_RECORD_TYPES.vehicleExpense,
      source("expense", expense, (found) => ({
        documentId: found["id"] as string,
        type: "Araç masrafı",
        number: "",
        about: plateOfObject(found["object_id"] as string),
        description: [labelOf(EXPENSE_KINDS, found["kind"]), found["note"]]
          .filter(Boolean)
          .join(" · "),
      })),
    ],
    // A cut has no paper of its own; the record it was cut for is in its words.
    [
      TRIP_RECORD_TYPES.depositCapture,
      (id, row) => ({
        document: "depositCapture",
        documentId: id,
        type: "Teminattan kesinti",
        number: row.documentLabel.replace(/^Teminattan kesinti ?/u, ""),
        label: row.documentLabel,
        description: row.description ?? "",
      }),
    ],
    // A debt written by hand has no paper and no number: what was written of it is its name.
    [
      TRIP_RECORD_TYPES.charge,
      (id, row) => {
        const stands = party.ledger.findBySource(TRIP_RECORD_TYPES.charge, id);
        const description = stands?.description ?? row.description ?? "";
        return {
          // What it was and what it was corrected to open the debt as it stands; a deleted one has no page.
          document: stands === null ? "deletedCharge" : "charge",
          documentId: id,
          type: "Borç",
          number: "",
          label: chargeName(description),
          description,
        };
      },
    ],
    // The till's money: how it came and what was paid with it.
    [
      "treasury.movement",
      (id, row) => {
        if (row.isReversal === true) return null;
        const { kind, method, number } = treasury.getMovement(id as never);
        const type = labelOf(MOVEMENT_KINDS, kind);
        const way = labelOf(PAYMENT_WAYS, method);
        return {
          document: row.credit > 0 ? "collection" : "payment",
          documentId: id,
          type,
          number: number ?? "",
          label: [[type, number].filter(Boolean).join(" "), way]
            .filter(Boolean)
            .join(" · "),
          about: plateOf(movementOf(world, id).records),
          // What was paid out says why, as it was written.
          description: [way, kind === "payment" ? row.description : ""]
            .filter(Boolean)
            .join(" · "),
        };
      },
    ],
  ]);
};

export { chargeName, statementSources };
