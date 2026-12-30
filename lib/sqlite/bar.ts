import type {
  RecordDefinition,
  RecordServiceQuery,
} from "@handijitcom/engine-kit";
import {
  BAR_FILTERS,
  barFiguresOf,
  CONTRACT,
  STOCK_VEHICLE,
  VEHICLE,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type { BarFigureId } from "@handijitcom/engine-trip-fleet-and-rental";

import type { TripWorld } from "./world";

/** What the list "Borcumuz olanlar" adds up to: whom we owe, of the program's own customers. */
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

/** The figures of the program's bottom bar by their ids, each counted by the list its tab opens. */
const readBar = (
  world: TripWorld,
  /** The stock report's "Bağlı sermaye": our own money in it, not a consignor's. */
  stockValue: () => number
): Partial<Record<BarFigureId, number>> => {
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
  const held = (kind: "bank" | "cash"): number =>
    services.treasury
      .balances()
      .rows.filter((row) => row.account.kind === kind)
      .reduce((sum, { balance }) => sum + balance, 0);
  const figures: Readonly<Record<BarFigureId, () => number>> = {
    rented: () => count(VEHICLE, BAR_FILTERS.rented),
    available: () => count(VEHICLE, BAR_FILTERS.available),
    returning: () => count(CONTRACT, BAR_FILTERS.returning),
    inStock: () => count(STOCK_VEHICLE, BAR_FILTERS.inStock),
    stockValue,
    receivable: () =>
      services.party.ledger.receivables({ today: clock.today() }).amount,
    payable: () => owedToOthers(world),
    cash: () => held("cash"),
    bank: () => held("bank"),
  };
  return Object.fromEntries(
    barFiguresOf(program.isModuleOn).map(({ id }) => [id, figures[id]()])
  );
};

export { readBar };
