// Writes a file with the published engine 1.0.8 and what it answered, for the migration test.
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { gzipSync } from "node:zlib";
import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
const req = createRequire("/Users/ahmet/projects/oto-galeri/package.json");
const { createTestWorld } = await import(
  req.resolve("@handijitcom/engine-trip-fleet-and-rental/testing")
);
const out = process.argv[2];
const clock = { now: Date.parse("2026-12-22T09:00:00Z") };
let engine;
const w = createTestWorld({
  now: () => clock.now++,
  sector: { operations: (o) => ((engine = o), {}) },
});
const { call } = w;
const tl = (x) => Math.round(x * 100),
  price = (x) => Math.round(x * 10000);
const go = (at) => {
  clock.now = Date.parse(`${at}:00+03:00`);
};
const save = (c, v) => call(`${c}:save`, v);
const set = (key, value) => {
  const [k] = Object.values(call("core.settings.get", { keys: [key] }));
  call("core.settings.save", {
    key,
    value,
    ...(k?.version ? { version: k.version } : {}),
  });
};
call("core.company.save", {
  version: call("core.company.get").version,
  name: "Kaya Oto",
  legal_name: "Kaya Oto Ltd. Şti.",
  tax_number: "1234567890",
  tax_office: "Kadıköy",
  address: "Moda Cad. 1 Kadıköy",
  phone: "0216 123 45 67",
});
set("company.mersisNo", "0123456789000015");
set("company.licenceNo", "34-1234");
const eco = save("rates.vehicle-class", {
  code: "EKO",
  name: "Ekonomi",
  daily_km_limit: 300,
  extra_km_price: price(2),
});
const draft = call("rates.tariff.save", {
  effectiveFrom: "2026-12-22",
  version: null,
  lines: [
    {
      classId: eco.id,
      season: null,
      prices: [1000, 950, 900, 850, 800].map(tl),
      weekend: null,
    },
  ],
});
call("rates.tariff.publish", { revision: draft.id, version: draft.version });
let n = 0;
const car = () =>
  save("vehicles.vehicle", {
    plate: `34 KRL ${101 + ++n}`,
    make: "Renault",
    model: "Clio",
    vehicle_class: eco.id,
    km: 40000,
  });
const man = (name, more = {}) =>
  save("party.account", {
    name,
    phone: `0532 555 00 ${10 + ++n}`,
    id_kind: "tckn",
    id_no: "10000000146",
    address: "Lale Sokak 5",
    birth_date: "1990-05-01",
    licence_no: "123456",
    licence_class: "B",
    licence_issued_on: "2012-01-01",
    ...more,
  });
const rent = (more) => {
  const who = man(more.name);
  delete more.name;
  return call("rental.contract.save", {
    isConsumer: false,
    customer: who.id,
    drivers: [{ customer: who.id }],
    coverKind: "kasko",
    vehicle: car().id,
    startsAt: "2026-12-22T12:00",
    endsAt: "2026-12-26T12:00",
    kmLimitMode: "daily",
    kmLimit: 300,
    extraKmPrice: price(2),
    ...more,
  }).id;
};
const give = (id) => {
  call("rental.handover.sign", {
    handover: call("rental.handover.out", {
      contract: id,
      km: 40000,
      fuel: 8,
      isDepositSkipped: true,
    }).handover,
    givenAs: "paper",
  });
};
const pay = (type, id, lira) =>
  call("billing.collect", {
    source: { type, id },
    amount: tl(lira),
    method: "card",
  });
const C = "trip.rental_contract";
const drafted = rent({ name: "Bekleyen Kiracı" });
const manual = rent({
  name: "Pazarlıklı Kiracı",
  total: tl(3333.33),
  manualReason: "Anlaştık",
});
const cut = rent({ name: "Erken Dönen" });
const paid = rent({ name: "Ödeyen Kiracı" });
const long = rent({
  name: "Uzun Dönem",
  kind: "long_term",
  total: tl(20000),
  endsAt: "2027-03-22T12:00",
});
for (const id of [manual, cut, paid, long]) give(id);
pay(C, manual, 1000);
save("rental.reservation", {
  contact_name: "Rezerve Eden",
  phone: "0532 610 44 18",
  vehicle_class: eco.id,
  pickup_at: "2026-12-28T10:00",
  return_at: "2027-01-02T10:00",
  channel: "phone",
});
const { id: res } = call("rental.reservation:list", {}).rows[0];
pay("trip.reservation", res, 500);
go("2026-12-24T12:00");
for (const id of [cut, paid])
  call("rental.handover.sign", {
    handover: call("rental.handover.in", { contract: id, km: 40500, fuel: 8 })
      .handover,
    givenAs: "paper",
  });
call("rental.return.close", {
  contract: cut,
  rentCut: { amount: tl(777.77), reason: "Erken döndü" },
});
call("rental.return.close", {
  contract: paid,
  items: [{ kind: "cleaning", amount: tl(300), note: "Yıkama" }],
});
pay(C, paid, 2000);
const attach = (stock, category) => {
  const now = engine.data.now();
  const r = {
    id: randomUUID(),
    created_at: now,
    updated_at: now,
    entity_type: "trip.stock_vehicle",
    entity_id: stock,
    category,
    title: category,
    file_name: "belge.pdf",
    issued_on: "2026-12-23",
    number: "EKS-7",
  };
  engine.data.db
    .prepare(
      `INSERT INTO attachment_document (${Object.keys(r)}) VALUES (${Object.keys(r).map(() => "?")})`
    )
    .run(...Object.values(r));
};
const stock = (plate) => {
  const s = save("stock.vehicle", {
    plate,
    make: "Fiat",
    model: "Egea",
    model_year: 2021,
    km: 90000,
    acquired_on: "2026-12-22",
    purchase_price: tl(800000),
    purchase_document: "notary",
    min_price: tl(850000),
  });
  for (const k of ["Ruhsat", "Fotoğraf", "Ekspertiz raporu"]) attach(s.id, k);
  return s;
};
const sell = (plate, lira) =>
  save("deals.deal", {
    vehicle: stock(plate).id,
    buyer: man(`Alıcı ${plate}`).id,
    price: tl(lira),
  });
const open = sell("34 ABC 123", 900000),
  sold = sell("34 ABC 124", 925000.55);
for (const d of [open, sold]) pay("trip.deal", d.id, 50000);
call("deals.deliver", {
  deal: sold.id,
  day: "2026-12-24",
  notaryOn: "2026-12-24",
});
const pick = (row, ...keys) => Object.fromEntries(keys.map((k) => [k, row[k]]));
const rows = (c) => call(`${c}:list`, { limit: 200 }).rows;
const said = {
  contracts: rows("rental.contract").map((r) => {
    const d = call("rental.contract.detail", { contract: r.id });
    return {
      ...pick(r, "id", "code", "total"),
      own: d.money.own,
      open: d.money.open,
      version: r.version,
    };
  }),
  reservations: rows("rental.reservation").map((r) =>
    pick(r, "id", "code", "quoted_total")
  ),
  deals: rows("deals.deal").map((r) =>
    pick(r, "id", "code", "price", "paid", "left")
  ),
  invoices: rows("billing.invoice").map((r) => pick(r, "id", "payable")),
  customers: rows("party.account").map((r) => pick(r, "id", "name", "balance")),
  shares: call("deals.distribution.preview", { deal: sold.id }),
  ids: {
    drafted,
    manual,
    cut,
    paid,
    long,
    open: open.id,
    sold: sold.id,
    reservation: res,
  },
};
console.log(JSON.stringify(said, null, 1));
const tmp = join(out, "v1.sqlite");
rmSync(tmp, { force: true });
const d = new DatabaseSync(join(w.directory, "data", "data.sqlite"), {
  readOnly: true,
});
d.exec(`VACUUM INTO '${tmp}'`);
d.close();
const z = gzipSync(readFileSync(tmp), { level: 9 });
writeFileSync(join(out, "published-1.0.8.sqlite.gz"), z);
writeFileSync(
  join(out, "published-1.0.8.json"),
  JSON.stringify(said, null, 2) + "\n"
);
console.log("gz", z.length);
w.close();
