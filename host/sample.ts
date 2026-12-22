import type { SampleScript } from "@handijitcom/engine-kit/sqlite";

type Row = { readonly id: string; readonly version: number };

/** `day` moved by whole days. */
const daysFrom = (day: string, count: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + count * 86_400_000)
    .toISOString()
    .slice(0, 10);

/** Kuruş of a lira amount. */
const kurus = (lira: number): number => lira * 100;

/** The host's sample: a small rental fleet and a gallery's stock, so that no screen opens empty. */
export const SAMPLE: SampleScript = (call, { today, on }) => {
  const add = (channel: string, values: Record<string, unknown>): Row =>
    call<{ row: Row }>(`${channel}:save`, values).row;
  const customer = (name: string, phone: string, more = {}): Row =>
    add("party.account", { name, phone, ...more });

  /** Does something as it was done some days ago, and answers it. */
  const ago = <T>(days: number, work: () => T): T => {
    let made: T | undefined;
    on(daysFrom(today, -days), () => {
      made = work();
    });
    return made as T;
  };

  call("rates.setup");
  const classes = call<{ rows: (Row & { code: string })[] }>(
    "rates.vehicle-class:list",
    { limit: 20 }
  ).rows;
  const classOf = (code: string): string =>
    (classes.find((one) => one.code === code) as Row).id;

  call("core.settings.save", {
    key: "rates.seasons",
    value: [{ code: "yaz", name: "Yaz", from: "06-15", to: "09-15" }],
  });
  const line = (code: string, lira: number, season: string | null = null) => ({
    classId: classOf(code),
    season,
    prices: [1, 0.92, 0.85, 0.75, 0.65].map((rate) =>
      kurus(Math.round((lira * rate) / 10) * 10)
    ),
    weekend: season === null ? kurus(150) : null,
  });
  const draft = call<Row>("rates.tariff.save", {
    effectiveFrom: today,
    lines: [
      line("EKO", 1_450),
      line("EKO", 2_100, "yaz"),
      line("ORT", 1_950),
      line("ORT", 2_800, "yaz"),
      line("SUV", 3_200),
      line("SUV", 4_500, "yaz"),
    ],
  });
  call("rates.tariff.publish", { revision: draft.id, version: draft.version });

  const garage = customer("Yıldız Oto Servis", "0212 444 11 22", {
    kind: "supplier",
  });
  const vehicle = (
    plate: string,
    make: string,
    model: string,
    code: string,
    km: number,
    more: Record<string, unknown> = {}
  ): Row =>
    add("vehicles.vehicle", {
      plate,
      make,
      model,
      vehicle_class: classOf(code),
      km,
      body: "sedan",
      model_year: 2024,
      fuel: "petrol",
      transmission: "manual",
      inspection_on: daysFrom(today, 400),
      insurance_on: daysFrom(today, 210),
      casco_on: daysFrom(today, 210),
      ...more,
    });
  const clio = ago(40, () =>
    vehicle("34 KRL 101", "Renault", "Clio", "EKO", 41_200, {
      body: "hatchback",
      vin: "VF1RJA00123456789",
      color: "Beyaz",
      hgs_tag_no: "1002003004",
      insurance_on: daysFrom(today, 12),
    })
  );
  const egea = ago(39, () =>
    vehicle("34 KRL 102", "Fiat", "Egea", "ORT", 63_500, {
      inspection_on: daysFrom(today, -3),
    })
  );
  const duster = ago(38, () =>
    vehicle("34 KRL 103", "Dacia", "Duster", "SUV", 28_900, { body: "suv" })
  );
  ago(37, () => vehicle("34 KRL 104", "Hyundai", "i20", "EKO", 19_750));
  ago(36, () =>
    vehicle("34 KRL 105", "Volkswagen", "Caddy", "TIC", 88_400, {
      body: "van",
      fuel: "diesel",
    })
  );
  for (const one of [clio, egea, duster])
    call("upkeep.plan.set", {
      vehicle: one.id,
      name: "Periyodik bakım",
      everyMonths: 12,
      everyKm: 15_000,
      startOn: daysFrom(today, one.id === egea.id ? -370 : -200),
      startKm: 25_000,
    });
  ago(20, () =>
    add("vehicles.expense", {
      vehicle: clio.id,
      expense_kind: "tyre",
      spent_on: daysFrom(today, -20),
      amount: kurus(9_600),
      vat_amount: kurus(1_920),
      supplier: garage.id,
      note: "Dört kış lastiği",
    })
  );
  ago(5, () =>
    call("vehicles.damage.mark", {
      vehicle: clio.id,
      marks: [
        { partCode: "left_front_door", kind: "scratched", size: "medium" },
        { partCode: "hood", kind: "painted", note: "Eski boya" },
      ],
    })
  );
  ago(1, () =>
    call("upkeep.send", { vehicle: duster.id, note: "Ön tampon onarımı" })
  );

  customer("Ayşe Yılmaz", "0533 214 56 78", {
    opening_balance: kurus(4_250),
    id_kind: "tckn",
    id_no: "10000000146",
    licence_no: "123456",
    licence_class: "B",
    licence_issued_on: "2015-04-20",
    licence_valid_until: "2030-04-20",
  });
  customer("Mehmet Kaya", "0532 610 44 18", {
    risky: true,
    risk_reason: "Aracı iki kez geç getirdi.",
  });
  customer("Demir Lojistik Ltd. Şti.", "0216 555 10 20", {
    kind: "company",
    opening_balance: kurus(18_900),
  });
  const partner = customer("Kemal Arslan", "0535 700 12 34", {
    kind: "partner",
  });
  const owner = customer("Selin Öztürk", "0536 812 90 01", { kind: "owner" });
  const seller = customer("Hasan Polat", "0537 220 31 45");

  const stock = (
    plate: string,
    make: string,
    model: string,
    days: number,
    more: Record<string, unknown>
  ): Row =>
    ago(days, () =>
      add("stock.vehicle", {
        plate,
        make,
        model,
        body: "sedan",
        acquired_on: daysFrom(today, -days),
        fuel: "diesel",
        transmission: "automatic",
        ...more,
      })
    );
  const passat = stock("06 GLR 401", "Volkswagen", "Passat", 74, {
    model_year: 2021,
    km: 96_000,
    color: "Gri",
    vin: "WVWZZZ3CZME012345",
    trim_level: "1.5 TSI Elegance",
    purchase_price: kurus(1_180_000),
    seller: seller.id,
    purchase_document: "notary",
    list_price: kurus(1_365_000),
    min_price: kurus(1_320_000),
    location: "Ön vitrin",
    equipment: "Cam tavan, geri görüş kamerası, ısıtmalı koltuk",
    damage_record: "Yok",
  });
  stock("06 GLR 402", "Toyota", "Corolla", 18, {
    model_year: 2022,
    km: 54_000,
    ownership: "partnership",
    purchase_price: kurus(980_000),
    list_price: kurus(1_095_000),
    shares: [{ partner: partner.id, share: 4_000, invested: kurus(392_000) }],
  });
  stock("06 GLR 403", "Ford", "Focus", 9, {
    model_year: 2019,
    km: 121_000,
    ownership: "consignment",
    consignor: owner.id,
    consignor_price: kurus(720_000),
    commission: 300,
    consigned_until: daysFrom(today, 50),
    list_price: kurus(765_000),
  });
  const passatCard = call<{ row: { vehicle: string } }>(
    "stock.vehicle:get",
    passat.id
  ).row.vehicle;
  ago(60, () =>
    add("vehicles.expense", {
      vehicle: passatCard,
      expense_kind: "paint",
      spent_on: daysFrom(today, -60),
      amount: kurus(14_000),
      vat_amount: kurus(2_800),
      note: "Sağ arka çamurluk",
    })
  );
  call("vehicles.damage.mark", {
    vehicle: passatCard,
    marks: [
      { partCode: "right_rear_fender", kind: "painted", thicknessUm: 180 },
    ],
  });
  call("stock.interest.add", {
    vehicle: passat.id,
    name: "Burak Şen",
    phone: "0538 401 77 20",
    source: "listing",
    note: "Cumartesi görmeye gelecek.",
  });
};
