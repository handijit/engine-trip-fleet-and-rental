import { formatMoney } from "@handijitcom/app-kit";
import type { DataTableColumn } from "@handijitcom/ui";

/** An amount in a list; where there is none a dash stands, never "0,00 TL". */
const moneyColumn = <Row,>(
  key: string,
  label: string,
  of: (row: Row) => number | null
): DataTableColumn<Row> => ({
  key,
  label,
  isMoney: true,
  isAlwaysVisible: true,
  render: (row) => {
    const amount = of(row);
    return amount === null || amount === 0 ? "–" : formatMoney(amount as never);
  },
});

/** What was taken off the whole job; the amount beside it is what is left to pay for. */
const discountColumn = <Row,>(
  of: (row: Row) => number | null
): DataTableColumn<Row> => moneyColumn("discount_amount", "İskonto", of);

/** What is still to be paid: the one amount of a row that asks for something, so it stands out. */
const leftColumn = <Row,>(
  of: (row: Row) => number | null
): DataTableColumn<Row> => ({
  ...moneyColumn("left", "Kalan", of),
  render: (row) => {
    const amount = of(row);
    return amount === null || amount === 0 ? (
      "–"
    ) : (
      <strong className="trip-left">{formatMoney(amount as never)}</strong>
    );
  },
});

export { discountColumn, leftColumn, moneyColumn };
