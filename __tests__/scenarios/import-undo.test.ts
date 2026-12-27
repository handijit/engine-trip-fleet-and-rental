// An import taken back after its records were used: what sales, rentals and papers name stays, for
// the reason "Sil" gives, and the unused rows go. Every kind the import offers has its cases here.
import { describe, expect, it } from "vitest";

import { ALL_RECORDS, isImported } from "../../lib/shared/records";
import { openGallery } from "../support/gallery";
import type { Gallery } from "../support/gallery";
import { wholeReads } from "../support/plans";
import { contract, DAY, insert, tl } from "../support/trip";
import type { Row } from "../support/trip";

type Case = {
  readonly channel: string;
  /** What uses the first row. */
  readonly by: string;
  readonly use: (gallery: Gallery, row: Row) => void;
  /** What "Sil" says of it. */
  readonly refusal: string;
};
type File = {
  readonly mapping: Readonly<Record<string, number>>;
  readonly rows: readonly (readonly string[])[];
};

const FILES: Readonly<Record<string, File>> = {
  "party.account": {
    mapping: { name: 0, phone: 1, opening_balance: 2 },
    rows: [
      ["Ece Karaca", "0532 610 44 18", ""],
      ["Can Demir", "0532 610 44 19", "1.250,50"],
    ],
  },
  "vehicles.vehicle": {
    mapping: { plate: 0, make: 1, model: 2, vehicle_class: 3 },
    rows: [
      ["34 VUR 98", "Fiat", "Egea", "Ekonomi"],
      ["34 VUR 99", "Fiat", "Egea", "Ekonomi"],
    ],
  },
  "vehicles.expense": {
    mapping: { vehicle: 0, spent_on: 1, expense_kind: 2, amount: 3 },
    rows: [
      ["34 ABC 123", "20.12.2026", "Lastik", "1.000"],
      ["34 ABC 123", "20.12.2026", "Lastik", "500"],
    ],
  },
  "rates.price": {
    mapping: { vehicle_class: 0, days_1: 1 },
    rows: [
      ["Ekonomi", "1.470"],
      ["Orta", "3.000"],
    ],
  },
  "rental.reservation": {
    mapping: {
      contact_name: 0,
      phone: 1,
      vehicle_class: 2,
      pickup_at: 3,
      return_at: 4,
    },
    rows: [
      [
        "Ece",
        "0532 610 44 18",
        "Ekonomi",
        "05.03.2030 10:00",
        "08.03.2030 10:00",
      ],
      [
        "Can",
        "0532 610 44 19",
        "Ekonomi",
        "05.03.2030 10:00",
        "08.03.2030 10:00",
      ],
    ],
  },
  "stock.vehicle": {
    mapping: { plate: 0, make: 1, model: 2, acquired_on: 3, purchase_price: 4 },
    rows: [
      ["06 GLR 401", "Fiat", "Egea", "01.12.2026", "500.000"],
      ["06 GLR 402", "Fiat", "Egea", "01.12.2026", "500.000"],
    ],
  },
  "staff.employee": {
    mapping: { name: 0 },
    rows: [["Hakan Usta"], ["Berna Kılıç"]],
  },
};

const CASES: readonly Case[] = [
  {
    channel: "party.account",
    by: "a sale",
    use: (g, row) => g.open(g.bought(), row, 900_000),
    refusal: "Satışta adı geçen müşteri silinmez.",
  },
  {
    channel: "party.account",
    by: "an appraisal",
    use: (g, row) => g.appraise(row),
    refusal: "Değerlendirmede adı geçen müşteri silinmez.",
  },
  {
    channel: "party.account",
    by: "a vehicle waited for",
    use: (g, row) =>
      g.add("wanted.wanted", { customer: row.id, make: "Fiat", model: "Egea" }),
    refusal: "Arayışta adı geçen müşteri silinmez.",
  },
  {
    channel: "party.account",
    by: "a reservation",
    use: (g, row) => {
      const large = g.vehicleClass("Büyük");
      g.vehicle(large);
      g.add("rental.reservation", {
        customer: row.id,
        contact_name: "Ece Karaca",
        phone: "0532 610 44 18",
        vehicle_class: large.id,
        pickup_at: "2030-03-05T10:00",
        return_at: "2030-03-08T10:00",
      });
    },
    refusal: "Rezervasyonda adı geçen müşteri silinmez.",
  },
  {
    channel: "party.account",
    by: "a rental",
    use: (g, row) => contract(g.trip, row, g.vehicle(g.vehicleClass("Büyük"))),
    refusal: "Kiralamada adı geçen müşteri silinmez.",
  },
  {
    channel: "party.account",
    by: "a rental they only drive in",
    use: (g, row) => {
      const vehicle = g.vehicle(g.vehicleClass("Büyük"));
      const { contact } = g
        .engine()
        .data.db.prepare(
          "SELECT contact_id AS contact FROM party_account WHERE id = ?"
        )
        .get(row.id) as { contact: string };
      insert(g.trip, "trip_rental_driver", {
        contract_id: contract(g.trip, g.customer("Asıl Kiracı"), vehicle),
        contact_id: contact,
        role: "additional",
        id_kind: "tckn",
        id_no: "10000000146",
        address: "Lale Sokak 5",
        birth_on: "1990-05-01",
        licence_no: "123456",
        licence_class: "B",
        licence_issued_on: "2012-01-01",
        eligible: 1,
        override_reason: "",
      });
    },
    refusal: "Kiralamada adı geçen müşteri silinmez.",
  },
  {
    channel: "vehicles.vehicle",
    by: "an expense",
    use: (g, row) =>
      g.add("vehicles.expense", {
        vehicle: row.id,
        expense_kind: "paint",
        spent_on: DAY,
        amount: tl(100),
      }),
    refusal: "Masrafı olan araç silinmez; durumunu Hizmet dışı yapın.",
  },
  {
    channel: "rental.reservation",
    by: "its cancelling",
    use: (g, row) =>
      g.call("rental.reservation.cancel", {
        reservation: row.id,
        reason: "Vazgeçti",
      }),
    refusal: "Ödemesi alınan ya da biten rezervasyon silinmez; iptal edin.",
  },
  {
    channel: "stock.vehicle",
    by: "a sale",
    use: (g, row) => g.open(row, g.customer("Alan Kişi"), 900_000),
    refusal: "Kaporalı, satılan ya da sahibine dönen araç silinmez.",
  },
  {
    channel: "staff.employee",
    by: "a sale",
    use: (g, row) =>
      g.open(g.bought(), g.customer("Alan Kişi"), 900_000, {
        salesperson: row.id,
      }),
    refusal:
      "Satışta adı geçen personel silinmez; “Çalışıyor” işaretini kaldırın.",
  },
];

/** The file of a kind, brought in; the rows it made in the file's order. */
const brought = (channel: string) => {
  const gallery = openGallery();
  const economy = gallery.vehicleClass("Ekonomi");
  gallery.vehicleClass("Orta");
  gallery.vehicle(economy, { plate: "34 ABC 123" });
  gallery.vehicle(economy);
  const { batchId, report } = gallery.call<{
    batchId: number;
    report: { rows: { id: string }[] };
  }>(`${channel}:import-commit`, {
    fileName: "liste.xlsx",
    ...(FILES[channel] as File),
  });
  const ids = report.rows.map(({ id }) => id);
  return {
    gallery,
    ids,
    first: gallery.list(channel).rows.find(({ id }) => id === ids[0]) as Row,
    undo: () =>
      gallery.answer<{ done: number; skipped: { reason: string }[] }>(
        `${channel}:import-undo`,
        batchId
      ),
    left: () =>
      gallery
        .list(channel)
        .rows.map(({ id }) => id)
        .filter((id) => ids.includes(id)),
  };
};

it("has every kind the import offers", () => {
  // An expense and a price are named by nothing: their own cases are below.
  expect(
    [
      ...new Set(CASES.map(({ channel }) => channel)),
      "rates.price",
      "vehicles.expense",
    ].sort()
  ).toEqual(
    ALL_RECORDS.filter(isImported)
      .map(({ channel }) => channel)
      .sort()
  );
});

describe("an import taken back after its first row was used", () => {
  it.each(CASES)("leaves $channel by $by", ({ channel, use, refusal }) => {
    const { gallery, first, undo, left } = brought(channel);
    use(gallery, first);
    const said = gallery.answer<{ error?: { message: string } }>(
      `${channel}:remove`,
      { id: first.id, version: gallery.get(channel, first.id).version }
    );
    expect(JSON.stringify(said)).toContain(refusal);
    expect(undo()).toMatchObject({
      done: 1,
      skipped: [{ reason: expect.any(String) }],
    });
    expect(left()).toEqual([first.id]);
  });

  it("says the same as Sil for the staff member and the customer a sale names", () => {
    for (const channel of ["staff.employee", "party.account"]) {
      const one = CASES.find((each) => each.channel === channel) as Case;
      const { gallery, first, undo } = brought(channel);
      one.use(gallery, first);
      expect(undo().skipped).toEqual([
        expect.objectContaining({ reason: one.refusal }),
      ]);
    }
  });

  it("does not take an expense back a second time", () => {
    const { gallery, first, undo } = brought("vehicles.expense");
    gallery.call("vehicles.expense.reverse", { expense: first.id });
    expect(undo()).toMatchObject({ done: 1, skipped: [expect.anything()] });
    const { expense } = gallery.call<{ expense: number }>("vehicles.profit", {
      vehicle: first["vehicle"],
    });
    expect(expense).toBe(0);
  });

  it("leaves the prices in force, and takes them out of the next list", () => {
    const { gallery, undo } = brought("rates.price");
    type Lists = {
      current: { rows: unknown[] } | null;
      draft: { id: string; version: number } | null;
    };
    const lists = () => gallery.call<Lists>("rates.tariff.read");
    const { draft } = lists();
    gallery.call("rates.tariff.publish", {
      revision: draft?.id,
      version: draft?.version,
    });
    const before = lists().current;
    expect(undo()).toMatchObject({ done: 2 });
    expect(lists().current).toEqual(before);
  });
});

/** Records that named the first row and were removed since: their rows are no use of it. */
const REMOVED: readonly {
  readonly channel: string;
  readonly by: string;
  readonly use: (gallery: Gallery, row: Row) => void;
}[] = [
  ...["wanted", "appraisal", "reservation"].map((by) => ({
    channel: "party.account",
    by: `a removed ${by}`,
    use: (g: Gallery, row: Row) => {
      const large = g.vehicleClass("Büyük");
      g.vehicle(large);
      const channel = {
        wanted: "wanted.wanted",
        appraisal: "stock.appraisal",
        reservation: "rental.reservation",
      }[by] as string;
      const named =
        by === "appraisal"
          ? g.appraise(row)
          : g.add(channel, {
              customer: row.id,
              ...(by === "wanted"
                ? { make: "Fiat", model: "Egea" }
                : {
                    contact_name: "Ece Karaca",
                    phone: "0532 610 44 18",
                    vehicle_class: large.id,
                    pickup_at: "2030-03-05T10:00",
                    return_at: "2030-03-08T10:00",
                  }),
            });
      expect(g.remove(channel, named)).toBeUndefined();
    },
  })),
  {
    channel: "party.account",
    by: "their share of a removed stock vehicle",
    use: (g, row) => {
      const shared = g.bought({
        ownership: "partnership",
        shares: [{ partner: row.id, share: 4_000 }],
      });
      expect(g.remove("stock.vehicle", shared)).toBeUndefined();
    },
  },
  {
    channel: "vehicles.vehicle",
    by: "a maintenance of a removed plan",
    use: (g, row) => {
      g.call("upkeep.plan.set", {
        vehicle: row.id,
        name: "Periyodik bakım",
        everyMonths: 12,
        everyKm: null,
      });
      const [plan] = g.call<Row[]>("upkeep.plan.list", { vehicle: row.id });
      g.call("upkeep.record", { vehicle: row.id, plan: plan?.id, doneOn: DAY });
      const [done] = g.call<Row[]>("upkeep.plan.list", { vehicle: row.id });
      g.call("upkeep.plan.remove", { plan: done?.id, version: done?.version });
    },
  },
];

it.each(REMOVED)("takes $channel back over $by", ({ channel, use }) => {
  const { gallery, first, undo, left } = brought(channel);
  use(gallery, first);
  expect(undo()).toMatchObject({ done: 2, skipped: [] });
  expect(left()).toEqual([]);
});

it("still opens a sale whose staff member an earlier version removed", () => {
  const { gallery, first } = brought("staff.employee");
  const deal = gallery.open(
    gallery.bought(),
    gallery.customer("Alan Kişi"),
    900_000,
    { salesperson: first.id }
  );
  const { data } = gallery.engine();
  data.db
    .prepare("UPDATE employee_staff SET deleted_at = ? WHERE id = ?")
    .run(data.now(), first.id);
  expect(gallery.get("deals.deal", deal.id)["salesperson"]).toBe(first.id);
  expect(gallery.detail(deal).deal.id).toBe(deal.id);
});

/**
 * What is read whole and does not grow with the file: a value given, a subquery's own rows, an
 * object's ancestors, the journal's last line, a text index asked by its row, the vehicle classes;
 * and what the packages read: the few ties between people and the maintenance plans in force.
 */
const SMALL =
  /^SCAN (?:\(subquery-\d+\)|\d+ CONSTANT ROWS?|CONSTANT ROW|\w+ VIRTUAL TABLE INDEX .*|up|data_journal|sqlite_schema|trip_vehicle_class|party_contact_link|asset_plan_rule)$/u;

// Guard: every account, deposit, expense and sale was read again for each row, so that 1,000
// customers took four minutes to take back.
describe("what uses a record is asked by the record, however large the file is", () => {
  it.each(Object.keys(FILES))("by the Geri al of %s", (channel) => {
    const { gallery, undo } = brought(channel);
    const read = wholeReads(gallery.engine().data.db, () => {
      expect(undo()).toMatchObject({ done: 2 });
    });
    expect(read.filter((step) => !SMALL.test(step))).toEqual([]);
  });

  it("by Sil", () => {
    const gallery = openGallery();
    const rows: readonly (readonly [string, Row])[] = [
      ["party.account", gallery.customer("Ece Karaca")],
      ["staff.employee", gallery.add("staff.employee", { name: "Can Demir" })],
      ["vehicles.vehicle", gallery.vehicle(gallery.vehicleClass("Ekonomi"))],
      ["stock.vehicle", gallery.stock()],
      ["rates.vehicle-class", gallery.vehicleClass("Boş")],
    ];
    // What a page has read of them is not the check's.
    const taken = rows.map(([channel, { id }]) => ({
      channel,
      row: { id, version: gallery.get(channel, id).version },
    }));
    const read = wholeReads(gallery.engine().data.db, () => {
      for (const { channel, row } of taken)
        gallery.call(`${channel}:remove`, row);
    });
    expect(read.filter((step) => !SMALL.test(step))).toEqual([]);
  });

  it("by the search of a card like the one written", () => {
    const gallery = openGallery();
    const { id } = gallery.customer("Ece Karaca");
    const read = wholeReads(gallery.engine().data.db, () => {
      expect(
        gallery.call("party.duplicates.find", { name: "Ece Karaca" })
      ).toEqual([expect.objectContaining({ id })]);
    });
    expect(read).not.toContain("SCAN a");
  });
});
