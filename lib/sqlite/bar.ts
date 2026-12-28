import type {
  RecordDefinition,
  RecordServiceQuery,
} from "@handijitcom/engine-kit";
import {
  BAR_FILTERS,
  CONTRACT,
  STOCK_VEHICLE,
  VEHICLE,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type { BarFigure } from "@handijitcom/engine-trip-fleet-and-rental";

import type { TripWorld } from "./world";

/** What the list "Borçlu olduklarımız" adds up to: whom we owe, of the program's own customers. */
const owedToOthers = ({ data }: TripWorld): number =>
  (
    data.db
      .prepare(
        `SELECT COALESCE(SUM(b.credit - b.debit), 0) AS owed FROM party_balance b
         JOIN party_account a ON a.id = b.account_id AND a.deleted_at IS NULL
         JOIN trip_customer s ON s.account_id = a.id AND s.deleted_at IS NULL
         WHERE b.credit > b.debit`
      )
      .get() as { owed: number }
  ).owed;

/** The figures of the bottom bar, each counted by the list its tab opens. */
const barFigures = (
  world: TripWorld,
  /** The stock report's "Bağlı sermaye": our own money in it, not a consignor's. */
  stockValue: () => number
): readonly BarFigure[] => {
  const { clock, program, record, services } = world;
  const count = (
    { id, list }: Pick<RecordDefinition, "id" | "list">,
    filters: RecordServiceQuery["filters"]
  ): number =>
    record(id).list({
      search: "",
      filters,
      sort: list.defaultSort as RecordServiceQuery["sort"],
      offset: 0,
      limit: 1,
    }).total;
  const figures: BarFigure[] = [];
  if (program.isModuleOn("rental"))
    figures.push(
      {
        id: "rented",
        label: "Kirada",
        value: count(VEHICLE, BAR_FILTERS.rented),
        kind: "count",
        route: { view: "vehicles", tab: "rented" },
      },
      {
        id: "available",
        label: "Boşta",
        value: count(VEHICLE, BAR_FILTERS.available),
        kind: "count",
        route: { view: "vehicles", tab: "available" },
      },
      {
        id: "returning",
        label: "Bugün dönecek",
        value: count(CONTRACT, BAR_FILTERS.returning),
        kind: "count",
        route: { view: "rentals", tab: "returning" },
      }
    );
  if (program.isModuleOn("stock"))
    figures.push(
      {
        id: "inStock",
        label: "Stoktaki araç",
        value: count(STOCK_VEHICLE, BAR_FILTERS.inStock),
        kind: "count",
        route: { view: "stock", tab: "in_stock" },
      },
      {
        id: "stockValue",
        label: "Stok değeri",
        value: stockValue(),
        kind: "money",
        route: { view: "report", id: "stock" },
      }
    );
  if (program.isModuleOn("billing")) {
    const { rows } = services.treasury.balances();
    const held = (kind: string): number =>
      rows
        .filter((row) => row.account.kind === kind)
        .reduce((sum, { balance }) => sum + balance, 0);
    figures.push(
      {
        id: "receivable",
        label: "Alacak",
        value: services.party.ledger.receivables({ today: clock.today() })
          .amount,
        kind: "money",
        route: { view: "customers", tab: "debtors" },
      },
      // Only a gallery buys from those it sells to; its design asks for it.
      ...(program.isModuleOn("deals")
        ? [
            {
              id: "payable",
              label: "Borç",
              value: owedToOthers(world),
              kind: "money",
              route: { view: "customers", tab: "creditors" },
            } satisfies BarFigure,
          ]
        : []),
      ...(["cash", "bank"] as const).map((kind): BarFigure => ({
        id: kind,
        label: kind === "cash" ? "Kasa" : "Banka",
        value: held(kind),
        kind: "money",
        route: { view: "till", tab: "till" },
      }))
    );
  }
  return figures;
};

export { barFigures };
