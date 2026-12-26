import type { TripSampleScript } from "@handijitcom/engine-trip-fleet-and-rental/sqlite";

import {
  closeTills,
  issueInvoices,
  lira,
  nationalId,
  sampleTools,
} from "./parts";
import type { SampleRow, Values } from "./parts";

const FLEET = [
  ["Renault", "Clio", "EKO", "hatchback"],
  ["Fiat", "Egea", "ORT", "sedan"],
  ["Hyundai", "i20", "EKO", "hatchback"],
  ["Dacia", "Duster", "SUV", "suv"],
  ["Renault", "Megane", "ORT", "sedan"],
  ["Volkswagen", "Caddy", "TIC", "van"],
  ["Opel", "Corsa", "EKO", "hatchback"],
  ["Toyota", "Corolla", "ORT", "sedan"],
  ["Peugeot", "2008", "SUV", "suv"],
  ["Fiat", "Doblo", "TIC", "van"],
] as const;
const COLORS = ["Beyaz", "Gri", "Siyah", "Kırmızı", "Mavi"] as const;
const PEOPLE = [
  "Ayşe Yılmaz",
  "Mehmet Kaya",
  "Zeynep Demir",
  "Emre Çelik",
  "Elif Şahin",
  "Burak Aydın",
  "Derya Koç",
  "Onur Arslan",
  "Seda Kurt",
  "Tolga Özkan",
  "Hatice Polat",
  "Kerem Doğan",
  "Gizem Yalçın",
  "Murat Aksu",
  "Sevgi Acar",
  "Hakan Erdem",
  "Pelin Uslu",
  "Cenk Bozkurt",
] as const;
type Paper = { readonly id: string; readonly givenAs: string };
/** The renters out now and next; those of the past go round the rest too. */
const OUT = 8;
/** The days whose till was counted in the evening, back from yesterday. */
const COUNTED_DAYS = 90;
const DEPOSITS = { EKO: 2_000, ORT: 3_000, SUV: 4_000, TIC: 3_000 } as const;
const DAY_PRICES = { EKO: 1_450, ORT: 1_950, SUV: 3_200, TIC: 2_400 } as const;
const PAST = 28;
/** The rentals that came back since this day have their invoices to be cut. */
const DRAFTS_SINCE = -16;
/** The vehicles past rentals go round; the last ones are the long rental's and the workshop's. */
const TURN = 14;
const START_KM = 20_000;
const START_TIME = "10:00";

/**
 * The rental program's sample (engine document section 10): 20 vehicles of 4 classes and 40
 * contracts, past, out, long and to come, with a month's tolls read from a file.
 */
const RENTAL_SAMPLE: TripSampleScript = (call, context) => {
  const tools = sampleTools(call, context);
  const { add, day, plan, run } = tools;
  const at = (offset: number, time = START_TIME): string =>
    `${day(offset)}T${time}`;

  call("rates.setup");
  const classes = call<{ rows: (SampleRow & { readonly code: string })[] }>(
    "rates.vehicle-class:list",
    { limit: 20 }
  ).rows;
  const classOf = (code: string): string =>
    (classes.find((one) => one.code === code) as SampleRow).id;
  for (const { id, version, code } of classes)
    add("rates.vehicle-class", {
      id,
      version,
      daily_km_limit: 400,
      extra_km_price: 60_000,
      ...(Object.hasOwn(DEPOSITS, code)
        ? { deposit_amount: lira(DEPOSITS[code as keyof typeof DEPOSITS]) }
        : {}),
    });
  const [seat, driver] = ["Bebek koltuğu", "Ek sürücü"].map((name, index) => {
    const row = call<{ rows: SampleRow[] }>("rates.extra:list", {
      search: name,
      limit: 1,
    }).rows[0] as SampleRow;
    return add("rates.extra", {
      id: row.id,
      version: row.version,
      sale_price: (index === 0 ? 120 : 150) * 10_000,
      active: true,
    }).id;
  }) as [string, string];
  call("core.settings.save", {
    key: "rates.seasons",
    value: [{ code: "yaz", name: "Yaz", from: "06-15", to: "09-15" }],
  });
  const vehicles: SampleRow[] = [];
  const people: SampleRow[] = [];
  let firm: SampleRow;
  let owing: SampleRow;

  plan(-100, "09:00", () => {
    const line = (code: keyof typeof DAY_PRICES, season: string | null) => ({
      classId: classOf(code),
      season,
      prices: [1, 0.92, 0.85, 0.75, 0.65].map((rate) =>
        lira(
          Math.round(
            (DAY_PRICES[code] * rate * (season === null ? 1 : 1.4)) / 10
          ) * 10
        )
      ),
      weekend: season === null ? lira(150) : null,
    });
    const codes = Object.keys(DAY_PRICES) as (keyof typeof DAY_PRICES)[];
    const draft = call<SampleRow>("rates.tariff.save", {
      effectiveFrom: day(-100),
      lines: codes.flatMap((code) => [line(code, null), line(code, "yaz")]),
    });
    call("rates.tariff.publish", {
      revision: draft.id,
      version: draft.version,
    });
    for (let index = 0; index < 20; index += 1) {
      const [make, model, code, body] = FLEET[
        index % FLEET.length
      ] as (typeof FLEET)[number];
      vehicles.push(
        add("vehicles.vehicle", {
          plate: `34 KRL ${String(101 + index)}`,
          make,
          model,
          body,
          vehicle_class: classOf(code),
          color: COLORS[index % COLORS.length],
          model_year: 2022 + (index % 4),
          fuel: code === "TIC" ? "diesel" : "petrol",
          transmission: index % 3 === 0 ? "automatic" : "manual",
          km: START_KM + index * 1_500,
          hgs_tag_no: String(1_002_003_000 + index),
          // One in the yard is due soon.
          inspection_on: day(index === 19 ? 12 : 60 + index * 17),
          insurance_on: day(40 + index * 13),
          casco_on: day(90 + index * 11),
        })
      );
    }
    PEOPLE.forEach((name, index) => {
      people.push(
        add("party.account", {
          name,
          phone: `0532 610 40 ${String(10 + index)}`,
          address: `Lale Sokak No: ${String(index + 3)}`,
          district: "Kadıköy",
          city: "İstanbul",
          id_kind: "tckn",
          id_no: nationalId(100_000_000 + index * 7),
          birth_date: `19${String(75 + index)}-04-12`,
          licence_no: String(210_400 + index),
          licence_class: "B",
          licence_issued_on: "2010-05-20",
          licence_valid_until: "2032-05-20",
        })
      );
    });
    firm = add("party.account", {
      name: "Demir Lojistik Ltd. Şti.",
      kind: "company",
      phone: "0216 555 10 20",
      tax_number: "1234567890",
      tax_office: "Ümraniye",
      address: "Sanayi Caddesi No: 14",
      district: "Ümraniye",
      city: "İstanbul",
    });
    owing = add("party.account", {
      name: "Akın Elektrik Ltd. Şti.",
      kind: "company",
      phone: "0216 555 34 60",
      tax_number: "2345678909",
      tax_office: "Kadıköy",
      address: "Usta Sokak No: 8",
      district: "Kadıköy",
      city: "İstanbul",
      opening_balance: lira(4_800),
    });
    for (const index of [0, 15, 17, 19])
      call("upkeep.plan.set", {
        vehicle: (vehicles[index] as SampleRow).id,
        name: "Periyodik bakım",
        everyMonths: 12,
        everyKm: 15_000,
        startOn: day(-200 - index * 5),
        startKm: START_KM + index * 1_500 - 6_000,
      });
    for (const [index, partCode, kind] of [
      [0, "left_front_door", "scratched"],
      [3, "rear_bumper", "dented"],
    ] as const)
      call("vehicles.damage.mark", {
        vehicle: (vehicles[index] as SampleRow).id,
        marks: [{ partCode, kind, size: "small" }],
      });
  });

  const kms = new Map<string, number>();
  const kmOf = (vehicle: SampleRow): number =>
    kms.get(vehicle.id) ?? (vehicle["km"] as number);
  /** The rental's notices to the police are given, by hand. */
  const giveNotice = (contract: string): void => {
    const { notices } = call<{ notices: SampleRow[] }>(
      "rental.contract.detail",
      { contract }
    );
    call("rental.notice.markManual", { notices: notices.map(({ id }) => id) });
  };
  /** The renter has their copies of the handovers' papers. */
  const givePapers = (contract: string): void => {
    const { lines } = call<{ lines: Record<"in" | "out", Paper | null>[] }>(
      "rental.contract.detail",
      { contract }
    );
    context.withoutPapers(() => {
      for (const line of lines)
        for (const paper of [line.out, line.in])
          if (paper?.givenAs === "")
            call("rental.handover.sign", {
              handover: paper.id,
              givenAs: "paper",
            });
    });
  };
  /** Cuts the invoice whose draft the rental left. */
  const issueOf = (contract: string): void => {
    const { invoices } = call<{ invoices: SampleRow[] }>(
      "rental.contract.detail",
      { contract }
    );
    issueInvoices(tools, invoices);
  };
  /** One rental: its contract at the start, its return at the end when that day has come. */
  const rent = (
    index: number,
    from: number,
    to: number,
    more: {
      readonly values?: () => Values;
      readonly isBack?: boolean;
      /** Who rents it, by their place among the customers. */
      readonly who?: number;
      /** Its deposit is taken, its vehicle is given later today. */
      readonly isWaiting?: boolean;
    } = {}
  ): void => {
    let contract = "";
    const isFuture = from > 0;
    const vehicle = (): SampleRow => vehicles[index] as SampleRow;
    const person = (): SampleRow => people[more.who ?? index] as SampleRow;
    plan(isFuture || more.isWaiting === true ? -2 : from, START_TIME, () => {
      contract = call<{ id: string }>("rental.contract.save", {
        customer: person().id,
        isConsumer: true,
        coverKind: "kasko",
        vehicle: vehicle().id,
        startsAt: at(from),
        endsAt: at(to),
        kmLimitMode: "daily",
        kmLimit: 500,
        extraKmPrice: 60_000,
        drivers: [{ customer: person().id }],
        ...more.values?.(),
      }).id;
      if (isFuture) return;
      const { money } = call<{ money: { depositAsked: number } }>(
        "rental.contract.detail",
        { contract }
      );
      call("billing.deposit.take", {
        source: { type: "trip.rental_contract", id: contract },
        kind: "card_hold",
        amount: money.depositAsked,
        holdRef: `PRV-${String(4_100 + index)}`,
        holdExpiresOn: day(Math.max(to + 5, from + 25)),
      });
      if (more.isWaiting === true) return;
      context.withoutPapers(() => {
        call("rental.handover.out", {
          contract,
          km: kmOf(vehicle()),
          fuel: 8,
        });
        givePapers(contract);
        // One of those out now still waits for its notice.
        if (index !== 7) giveNotice(contract);
      });
    });
    if (more.isBack !== true) return;
    plan(to, START_TIME, () => {
      const km = kmOf(vehicle()) + 180 * (to - from);
      kms.set(vehicle().id, km);
      call("rental.handover.in", { contract, km, fuel: 8 });
      giveNotice(contract);
      givePapers(contract);
      const { money } = call<{ money: { open: number } }>(
        "rental.contract.detail",
        { contract }
      );
      call("rental.return.close", {
        contract,
        deposit: { giveBack: true },
        collect: {
          amount: money.open,
          method: index % 2 === 0 ? "card" : "wire_transfer",
        },
      });
      if (to < DRAFTS_SINCE) issueOf(contract);
    });
  };
  for (let past = 0; past < PAST; past += 1) {
    const vehicle = past % TURN;
    const from = -62 + Math.floor(past / TURN) * 28 + vehicle;
    rent(vehicle, from, from + 2 + (past % 6), {
      isBack: true,
      who: (past * 5 + 3) % PEOPLE.length,
      ...(past % 4 === 0
        ? { values: () => ({ extras: [{ extra: seat, qty: 1 }] }) }
        : {}),
    });
  }
  // Out now: the first is late, the second comes back today.
  for (let out = 0; out < OUT; out += 1) rent(out, -4 - (out % 3), out - 1);
  rent(16, -47, 133, {
    values: () => ({
      customer: firm.id,
      isConsumer: false,
      kind: "long_term",
      total: lira(42_000),
    }),
  });
  // The company's first month is paid; the second is on its account since it began.
  plan(-40, "11:00", () => {
    call("billing.collect", {
      customer: firm.id,
      amount: lira(42_000),
      method: "wire_transfer",
    });
    issueInvoices(
      tools,
      call<{ rows: SampleRow[] }>("billing.invoice:list", {
        search: String(firm["name"]),
        limit: 1,
      }).rows
    );
  });
  plan(-17, "06:00", () => {
    call("rental.longTerm.accrue");
  });
  for (let next = 0; next < 3; next += 1)
    rent(8 + next, next === 0 ? 0 : 2 + next, 6 + next, {
      isWaiting: next === 0,
      values: () => ({ extras: [{ extra: driver, qty: 1 }] }),
    });
  ["phone", "office", "web", "agency", "phone"].forEach((channel, index) => {
    plan(-1, `1${String(index)}:30`, () => {
      const person = people[index + OUT + 3] as SampleRow;
      add("rental.reservation", {
        contact_name: person["name"],
        phone: person["phone"],
        customer: person.id,
        // The first still waits for its vehicle; the others have one of their class.
        ...(index === 0
          ? {}
          : { vehicle: (vehicles[TURN - index] as SampleRow).id }),
        vehicle_class: classOf(
          index === 1 ? "SUV" : index % 2 === 0 ? "EKO" : "ORT"
        ),
        pickup_at: at(8 + index, "11:00"),
        return_at: at(11 + index, "11:00"),
        channel,
      });
    });
  });
  plan(-20, "15:00", () => {
    const garage = add("party.account", {
      name: "Yıldız Oto Servis",
      kind: "supplier",
      phone: "0212 444 11 22",
    });
    for (const [index, kind, amount, note] of [
      [0, "tyre", 9_600, "Dört kış lastiği"],
      [2, "maintenance", 5_400, "Yağ ve filtreler"],
      [5, "repair", 7_250, "Fren balatası"],
    ] as const)
      add("vehicles.expense", {
        vehicle: (vehicles[index] as SampleRow).id,
        expense_kind: kind,
        spent_on: day(-20),
        amount: lira(amount),
        vat_amount: lira(amount * 0.2),
        supplier: garage.id,
        note,
      });
  });
  plan(-1, "16:00", () => {
    call("upkeep.send", {
      vehicle: (vehicles[18] as SampleRow).id,
      note: "Ön tampon onarımı",
      until: at(2, "18:00"),
    });
  });
  closeTills(tools, context, COUNTED_DAYS);
  // The month's tolls as the HGS file has them; the last vehicle's was the company's own way.
  plan(0, "08:00", () => {
    const dots = (offset: number): string =>
      day(offset).split("-").toReversed().join(".");
    call("charges.import", {
      file: "toll",
      headers: ["Plaka", "Geçiş tarihi", "Giriş", "Çıkış", "Tutar"],
      rows: [0, 1, 2, 3, 4, 5, 6, 7, 0, 3, 16, 19].map((index, row) => [
        (vehicles[index] as SampleRow)["plate"],
        `${dots(row < 8 ? -3 : -2)} ${String(8 + row).padStart(2, "0")}:12:40`,
        "Kurtköy",
        row % 2 === 0 ? "Gebze" : "Çamlıca",
        `${String(48 + row * 7)},50`,
      ]),
    });
    const fined = vehicles[3] as SampleRow;
    add("charges.chargeback", {
      charge_kind: "traffic_fine",
      vehicle: fined.id,
      occurred_at: at(-3, "17:40"),
      amount: lira(2_720),
      place: "D-100 Bostancı",
      document_no: "MA 41250817",
      notified_on: day(-1),
      due_on: day(14),
    });
    const { rows } = call<{ rows: SampleRow[] }>("charges.chargeback:list", {
      search: String(fined["plate"]),
      limit: 10,
    });
    call("charges.charge", {
      charges: rows.map(({ id }) => id),
    });
  });
  // Today's money: a consumer pays by card or through the bank; the cash is a company's old debt.
  plan(0, "08:30", () => {
    for (const [customer, method] of [
      [people[1], "card"],
      [people[4], "wire_transfer"],
      [owing, "cash"],
    ] as const) {
      const { id } = customer as SampleRow;
      const { balance } = call<{ balance: number }>("party.account.state", {
        customer: id,
      });
      call("billing.collect", { customer: id, amount: balance, method });
    }
  });
  run();
};

export { RENTAL_SAMPLE };
