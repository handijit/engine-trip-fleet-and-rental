// Years of a company's till written straight into its file: every row is a copy of one the engine wrote, so a
// new column needs nothing here.
import { tl } from "./trip";
import type { Row, Trip } from "./trip";
import { attach } from "./trip";

/** Days the till was counted on. */
const DAYS = 1_825;
const MOVEMENTS = Number(process.env["VOLUME_MOVEMENTS"] ?? 250_000);
const INVOICES = Number(process.env["VOLUME_INVOICES"] ?? 60_000);
const SALES = Number(process.env["VOLUME_SALES"] ?? 15_000);
const EXPENSES = Number(process.env["VOLUME_EXPENSES"] ?? 60_000);
const DEPOSITS = Number(process.env["VOLUME_DEPOSITS"] ?? 50_000);
const RESERVATIONS = Number(process.env["VOLUME_RESERVATIONS"] ?? 50_000);
const APPRAISALS = Number(process.env["VOLUME_APPRAISALS"] ?? 20_000);
/** What customers look for: one in ten still waits. */
const WANTED = Number(process.env["VOLUME_WANTED"] ?? 5_000);

const idOf = (kind: number, n: string): string =>
  `printf('00000000-0000-7%03d-8000-%012x', ${String(kind)}, ${n})`;

const fillTill = (trip: Trip): { today: string; past: string } => {
  const { db } = trip.engine().data;
  const today = (
    db.prepare("SELECT date('now', 'localtime') AS d").get() as { d: string }
  ).d;
  const ahead = new Date(Date.parse(today) + 100 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  // One of each by the engine: a sale with its down payment, a card, a transfer, an invoice, an expense.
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
  const buyer = trip.customer("Alan Kişi", {
    tax_number: "10000000146",
    address: "Moda Cad. 5",
    city: "İstanbul",
    district: "Kadıköy",
  });
  const car = trip.stock({
    acquired_on: today,
    model_year: 2021,
    km: 90_000,
    purchase_price: tl(800_000),
    purchase_document: "notary",
  });
  attach(trip, "trip.stock_vehicle", car.id, "Ruhsat");
  attach(trip, "trip.stock_vehicle", car.id, "Fotoğraf");
  attach(trip, "trip.stock_vehicle", car.id, "Ekspertiz raporu", {
    issued_on: today,
    number: "EKS-7",
  });
  trip.add("vehicles.expense", {
    vehicle: car["vehicle"],
    expense_kind: "paint",
    spent_on: today,
    amount: tl(1_000),
  });
  const deal: Row = trip.add("deals.deal", {
    vehicle: car.id,
    buyer: buyer.id,
    price: tl(900_000),
    salesperson: trip.add("staff.employee", { name: "Satış Danışmanı" }).id,
  });
  trip.add("stock.appraisal", {
    customer: buyer.id,
    make: "Renault",
    model: "Clio",
    model_year: 2018,
    km: 120_000,
    plate: "34 TKS 01",
    offered_price: tl(300_000),
    valid_until: today,
  });
  trip.add("wanted.wanted", {
    customer: buyer.id,
    make: "Fiat",
    model: "Egea",
    year_min: 2016,
  });
  const {
    rows: [first],
  } = trip.list("rates.vehicle-class");
  trip.add("rental.reservation", {
    customer: buyer.id,
    contact_name: "Alan Kişi",
    phone: "0532 155 00 99",
    vehicle_class: (first as Row).id,
    pickup_at: `${ahead}T10:00`,
    return_at: `${ahead}T18:00`,
  });
  const collect = (amount: number, method: string): void => {
    trip.call("billing.collect", {
      source: { type: "trip.deal", id: deal.id },
      amount: tl(amount),
      method,
    });
  };
  collect(50_000, "cash");
  const { invoice } = trip.call<{ invoice: string }>("deals.deliver", {
    deal: deal.id,
    day: today,
    notaryOn: today,
  });
  collect(100_000, "card");
  collect(100_000, "wire_transfer");
  const draft = trip.get("billing.invoice", invoice);
  trip.call("billing.invoice.issue", { invoice, version: draft.version });

  const copy = (
    table: string,
    where: string,
    from: string,
    changed: Readonly<Record<string, string>>
  ): void => {
    const columns = (
      db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
    ).map(({ name }) => name);
    for (const name of Object.keys(changed))
      if (!columns.includes(name)) throw new Error(`${table}.${name}`);
    const { changes } = db
      .prepare(
        `INSERT INTO ${table} (${columns.join(", ")})
      SELECT ${columns.map((name) => changed[name] ?? `t.${name}`).join(", ")}
      FROM (${from}) n CROSS JOIN (SELECT * FROM ${table} WHERE ${where} LIMIT 1) t`
      )
      .run();
    if (Number(changes) === 0) throw new Error(`no row of ${table}`);
  };
  const most = Math.max(MOVEMENTS, INVOICES, SALES, EXPENSES, DEPOSITS, DAYS);
  const day = (n: string): string =>
    `date('${today}', '-' || (${n} % ${String(DAYS)}) || ' days')`;
  // In the morning: everything of today's was there before the engine's own rows.
  const at = (n: string): string =>
    `${day(n)} || printf('T%02d:%02d:%02d.000Z', ${n} % 6, ${n} % 60, ${n} / 60 % 60)`;
  db.exec("BEGIN");
  db.exec(`CREATE TEMP TABLE numbers (n INTEGER PRIMARY KEY);
    WITH RECURSIVE r (n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM r WHERE n + 1 < ${String(most)}) INSERT INTO numbers SELECT n FROM r;
    CREATE TEMP TABLE folk AS SELECT ROW_NUMBER() OVER (ORDER BY id) - 1 AS at, id, name, search FROM party_account;
    CREATE UNIQUE INDEX temp.folk_at ON folk (at);
    CREATE TEMP TABLE owed AS SELECT ROW_NUMBER() OVER (ORDER BY id) - 1 AS at, id, account_id, source_id FROM party_movement WHERE source_type = 'trip.rental_contract';
    CREATE UNIQUE INDEX temp.owed_at ON owed (at);
    CREATE TEMP TABLE cars AS SELECT ROW_NUMBER() OVER (ORDER BY id) - 1 AS at, id, object_id, acquired_on FROM trip_stock_vehicle WHERE status = 'in_stock';
    CREATE UNIQUE INDEX temp.cars_at ON cars (at);`);
  const count = (table: string): number =>
    (
      db.prepare(`SELECT COUNT(*) AS c FROM temp.${table}`).get() as {
        c: number;
      }
    ).c;
  const [folk, owed, cars] = [count("folk"), count("owed"), count("cars")];
  const upTo = (many: number): string =>
    `SELECT n FROM temp.numbers WHERE n < ${String(many)}`;
  copy(
    "treasury_session",
    "status = 'open'",
    `SELECT n FROM temp.numbers WHERE n BETWEEN 1 AND ${String(DAYS - 1)}`,
    {
      id: idOf(20, "n.n"),
      status: "'closed'",
      opening_date: day("n.n"),
      closing_date: day("n.n"),
      opened_at: `${day("n.n")} || 'T00:00:00.000Z'`,
      closed_at: `${day("n.n")} || 'T18:00:00.000Z'`,
      created_at: `${day("n.n")} || 'T00:00:00.000Z'`,
      updated_at: `${day("n.n")} || 'T18:00:00.000Z'`,
      expected: "100000",
      counted: "100000",
      difference: "0",
    }
  );
  // Of twenty: 12 collections, 3 down payments, a refund, 2 payments, 2 expenses; four in ten cash, four card.
  const kind = `CASE WHEN n.n % 20 < 12 THEN 'collection' WHEN n.n % 20 < 15 THEN 'down_payment' WHEN n.n % 20 = 15 THEN 'refund' WHEN n.n % 20 < 18 THEN 'payment' ELSE 'expense' END`;
  const isOut = "n.n % 20 >= 15";
  const amount = `(100000 + n.n % 977 * 100) * (CASE WHEN ${isOut} THEN -1 ELSE 1 END)`;
  const who = `SELECT m.n, f.id, f.name, f.search FROM temp.numbers m JOIN temp.folk f ON f.at = m.n % ${String(folk)} WHERE m.n < ${String(MOVEMENTS)}`;
  copy(
    "party_movement",
    "source_type = 'treasury.movement'",
    `SELECT * FROM (${who}) WHERE n % 20 < 18`,
    {
      id: idOf(21, "n.n"),
      account_id: "n.id",
      date: day("n.n"),
      due_date: day("n.n"),
      created_at: at("n.n"),
      updated_at: at("n.n"),
      kind: `CASE WHEN ${isOut} THEN 'payment' ELSE 'collection' END`,
      side: `CASE WHEN ${isOut} THEN 'debit' ELSE 'credit' END`,
      amount: `ABS(${amount})`,
      amount_base: `ABS(${amount})`,
      source_id: idOf(22, "n.n"),
      reference: "'H-' || n.n",
    }
  );
  for (const [method, where, rest] of [
    [
      "cash",
      "account_id IN (SELECT id FROM treasury_account WHERE kind = 'cash')",
      "n / 20 % 10 < 4",
    ],
    ["card", "method = 'card'", "n / 20 % 10 BETWEEN 4 AND 7"],
    ["wire_transfer", "method = 'wire_transfer'", "n / 20 % 10 > 7"],
  ] as const)
    copy("treasury_movement", where, `SELECT * FROM (${who}) WHERE ${rest}`, {
      id: idOf(22, "n.n"),
      number: "CASE WHEN n.n % 20 < 18 THEN 'H-' || n.n END",
      date: day("n.n"),
      created_at: at("n.n"),
      updated_at: at("n.n"),
      kind,
      amount,
      amount_base: amount,
      party_account_id: "n.id",
      party_name: "n.name",
      party_movement_id: `CASE WHEN n.n % 20 < 18 THEN ${idOf(21, "n.n")} END`,
      source_type: "NULL",
      source_id: "NULL",
      document_ref: "NULL",
      session_id:
        method === "cash"
          ? `CASE WHEN n.n % ${String(DAYS)} = 0 THEN t.session_id ELSE ${idOf(20, `n.n % ${String(DAYS)}`)} END`
          : "NULL",
      search: "'h ' || n.n || ' ' || COALESCE(n.search, lower(n.name))",
    });
  db.exec(`UPDATE party_balance SET (credit, credit_base) = (SELECT COALESCE(SUM(amount), 0), COALESCE(SUM(amount_base), 0)
      FROM party_movement m WHERE m.account_id = party_balance.account_id AND m.side = 'credit')`);
  db.exec(`INSERT INTO trip_deposit (id, version, created_at, updated_at, source_type, source_id, account_id, kind, amount, status, taken_on, hold_ref, hold_expires_on)
    SELECT ${idOf(23, "n.n")}, 1, ${at("n.n")}, ${at("n.n")}, 'trip.rental_contract', o.source_id, o.account_id, 'card_hold', 500000,
      CASE WHEN n.n % ${String(DAYS)} < 8 THEN 'held' ELSE 'released' END, ${day("n.n")}, 'P' || n.n, date(${day("n.n")}, '+25 days')
    FROM (${upTo(DEPOSITS)}) n JOIN temp.owed o ON o.at = n.n % ${String(owed)}`);
  const bill = `SELECT m.n, o.source_id AS source, o.account_id AS account, f.name, f.search FROM temp.numbers m
    JOIN temp.owed o ON o.at = m.n % ${String(owed)} JOIN temp.folk f ON f.id = o.account_id WHERE m.n < ${String(INVOICES)}`;
  copy("commercialdocument_document", "status = 'final'", bill, {
    id: idOf(24, "n.n"),
    number: "'HF' || n.n",
    date: day("n.n"),
    created_at: at("n.n"),
    updated_at: at("n.n"),
    finalized_at: at("n.n"),
    account_id: "n.account",
    party_name: "n.name",
    search: "'hf' || n.n || ' ' || COALESCE(n.search, '')",
    // The last half year's wait for the number of their e-document.
    edocument_number: `CASE WHEN n.n % ${String(DAYS)} > 180 THEN printf('HFA2026%09d', n.n) END`,
  });
  copy(
    "commercialdocument_line",
    "document_id IN (SELECT id FROM commercialdocument_document WHERE status = 'final')",
    bill,
    {
      id: idOf(25, "n.n"),
      document_id: idOf(24, "n.n"),
      origin_type: "'trip.rental_contract'",
      origin_id: "n.source",
      created_at: at("n.n"),
      updated_at: at("n.n"),
    }
  );
  const sold = `SELECT m.n, c.id AS car, c.object_id, f.id AS buyer, f.name FROM temp.numbers m JOIN temp.cars c ON c.at = m.n JOIN temp.folk f ON f.at = m.n % ${String(folk)} WHERE m.n < ${String(SALES)}`;
  copy("trip_deal", "stage = 'delivered'", sold, {
    id: idOf(26, "n.n"),
    code: "'HS-' || n.n",
    code_key: "'HS-' || n.n",
    stock_vehicle_id: "n.car",
    buyer_account_id: "n.buyer",
    price: "60000000 + n.n % 97 * 100000",
    opened_on: day("n.n"),
    notary_on: day("n.n"),
    delivered_on: day("n.n"),
    delivered_at: at("n.n"),
    created_at: at("n.n"),
    updated_at: at("n.n"),
    search: "'hs ' || n.n",
  });
  db.exec(`UPDATE trip_stock_vehicle SET status = 'sold', left_on = d.delivered_on, acquired_on = date(d.delivered_on, '-40 days')
    FROM trip_deal d WHERE d.stock_vehicle_id = trip_stock_vehicle.id AND d.stage = 'delivered'`);
  copy(
    "trip_vehicle_expense",
    "1",
    `SELECT m.n, c.object_id FROM temp.numbers m JOIN temp.cars c ON c.at = m.n % ${String(cars)} WHERE m.n < ${String(EXPENSES)}`,
    {
      id: idOf(27, "n.n"),
      kind: "CASE WHEN n.n % 6000 = 11 THEN 'tyre' ELSE t.kind END",
      object_id: "n.object_id",
      spent_on: day("n.n"),
      created_at: at("n.n"),
      updated_at: at("n.n"),
      amount: "100000 + n.n % 97 * 1000",
    }
  );
  const people = (many: number): string =>
    `SELECT m.n, f.id, f.name FROM temp.numbers m JOIN temp.folk f ON f.at = m.n % ${String(folk)} WHERE m.n < ${String(many)}`;
  copy("trip_appraisal", "1", people(APPRAISALS), {
    id: idOf(28, "n.n"),
    code: "'HD-' || n.n",
    code_key: "'HD-' || n.n",
    account_id: "n.id",
    appraised_on: day("n.n"),
    valid_until: day("n.n"),
    created_at: at("n.n"),
    updated_at: at("n.n"),
    status:
      "CASE n.n % 3 WHEN 0 THEN 'open' WHEN 1 THEN 'accepted' ELSE 'rejected' END",
    purpose:
      "CASE n.n % 3 WHEN 0 THEN 'purchase' WHEN 1 THEN 'tradein' ELSE 'consignment' END",
    search: "'hd ' || n.n || ' renault clio'",
  });
  copy("trip_wanted", "1", people(WANTED), {
    id: idOf(29, "n.n"),
    account_id: "n.id",
    asked_on: day("n.n"),
    created_at: at("n.n"),
    updated_at: at("n.n"),
    year_min: "2015 + n.n % 9",
    status: "CASE n.n % 10 WHEN 0 THEN 'open' ELSE 'closed' END",
  });
  copy("trip_reservation", "1", people(RESERVATIONS), {
    id: idOf(30, "n.n"),
    code: "'HR-' || n.n",
    code_key: "'HR-' || n.n",
    account_id: "n.id",
    contact_name: "n.name",
    pickup_at: `${day("n.n")} || 'T10:00'`,
    return_at: `${day("n.n")} || 'T18:00'`,
    created_at: at("n.n"),
    updated_at: at("n.n"),
    search: "'hr ' || n.n || ' ' || lower(n.name)",
    status: `CASE WHEN n.n % ${String(DAYS)} = 0 THEN t.status WHEN n.n % 9 = 0 THEN 'cancelled' ELSE 'converted' END`,
    cancel_reason: "'Vazgeçti'",
    cancelled_on: day("n.n"),
  });
  db.exec("COMMIT");
  return {
    today,
    past: `00000000-0000-7020-8000-${(30).toString(16).padStart(12, "0")}`,
  };
};

/** The same company, its till never counted: one open day holds every cash movement of the years. */
const neverCounted = (trip: Trip, today: string): void => {
  const { db } = trip.engine().data;
  const { id } = db
    .prepare("SELECT id FROM treasury_session WHERE status = 'open'")
    .get() as { id: string };
  db.exec("BEGIN");
  db.prepare(
    "UPDATE treasury_movement SET session_id = ? WHERE session_id IS NOT NULL"
  ).run(id);
  db.prepare("DELETE FROM treasury_session WHERE id <> ?").run(id);
  db.prepare(
    `UPDATE treasury_session SET opening_date = date(?, '-${String(DAYS)} days'), opened_at = date(?, '-${String(DAYS)} days') || 'T00:00:00.000Z', opening_count = 0 WHERE id = ?`
  ).run(today, today, id);
  db.exec("COMMIT");
};

export { fillTill, neverCounted };
