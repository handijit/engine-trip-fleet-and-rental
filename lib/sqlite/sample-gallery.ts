import { lira, nationalId, sampleTools } from "./sample-parts";
import type { SampleRow, TripSampleScript, Values } from "./sample-parts";

const CARS = [
  ["Volkswagen", "Passat", "sedan", 1_180_000],
  ["Toyota", "Corolla", "sedan", 980_000],
  ["Ford", "Focus", "hatchback", 720_000],
  ["Renault", "Megane", "sedan", 810_000],
  ["Fiat", "Egea", "sedan", 690_000],
  ["Peugeot", "408", "hatchback", 1_420_000],
  ["Hyundai", "Tucson", "suv", 1_510_000],
  ["Opel", "Astra", "hatchback", 760_000],
] as const;
const PEOPLE = [
  "Hasan Polat",
  "Burak Şen",
  "Gizem Aksoy",
  "Murat Yıldız",
  "Nazlı Erdem",
  "Serkan Acar",
  "Pınar Tekin",
  "Volkan Güneş",
  "Esra Bulut",
  "Kaan Doğan",
] as const;
/** Who the vehicles were bought from; they are paid the day the vehicle comes. */
const SELLERS = [
  "Orhan Eren",
  "Leyla Taş",
  "Yavuz Kara",
  "Sibel Uçar",
] as const;
/** The vehicles on the lot at the end; as many more are sold before it. */
const STOCK = 25;
const DELIVERED = 8;
const SEARCHES = [
  ["Fiat", "Egea", 800_000],
  ["Toyota", "Corolla", 1_150_000],
  ["Renault", "Clio", 650_000],
  ["Honda", "Civic", 1_250_000],
  ["Peugeot", "408", 1_700_000],
  ["BMW", "3.20", 1_900_000],
  ["Opel", "Astra", 700_000],
  ["Skoda", "Octavia", 1_300_000],
] as const;

/**
 * The gallery's sample (engine document section 10): 25 vehicles in stock, three of them shared
 * and three consigned, 10 appraisals, 8 wanted vehicles and 12 sales, most of them delivered.
 */
const GALLERY_SAMPLE: TripSampleScript = (call, context) => {
  const { add, day, plan, run } = sampleTools(call, context);
  const people: SampleRow[] = [];
  const sellers: SampleRow[] = [];
  const staff: SampleRow[] = [];
  const stock: SampleRow[] = [];
  let partner: SampleRow;
  let owner: SampleRow;
  const at = <T>(rows: readonly T[], index: number): T =>
    rows[index % rows.length] as T;

  plan(-140, "09:00", () => {
    PEOPLE.forEach((name, index) => {
      people.push(
        add("party.account", {
          name,
          phone: `0537 220 31 ${String(40 + index)}`,
          address: `Çınar Caddesi No: ${String(index + 11)}`,
          district: "Ataşehir",
          city: "İstanbul",
          id_kind: "tckn",
          id_no: nationalId(200_000_000 + index * 9),
        })
      );
    });
    SELLERS.forEach((name, index) => {
      sellers.push(
        add("party.account", {
          name,
          phone: `0538 401 77 ${String(20 + index)}`,
        })
      );
    });
    partner = add("party.account", {
      name: "Kemal Arslan",
      kind: "partner",
      phone: "0535 700 12 34",
    });
    owner = add("party.account", {
      name: "Selin Öztürk",
      kind: "owner",
      phone: "0536 812 90 01",
    });
    for (const name of ["Cem Uysal", "Berna Kılıç"])
      staff.push(add("staff.employee", { name }));
  });

  /** A vehicle taken in that many days ago; its place in the list says how it is owned. */
  const intake = (index: number): void => {
    const [make, model, body, price] = at(CARS, index);
    const days = 130 - index * 4;
    const isShared = [10, 17, 24].includes(index);
    const isConsigned = [12, 20, 28].includes(index);
    const owned: Values = isConsigned
      ? {
          ownership: "consignment",
          consignor: owner.id,
          consignor_price: lira(price),
          commission: 300,
          consigned_until: day(60),
        }
      : {
          purchase_price: lira(price),
          purchase_document: index % 7 === 3 ? "invoice" : "notary",
          seller: at(sellers, index).id,
          ...(isShared
            ? {
                ownership: "partnership",
                shares: [
                  {
                    partner: partner.id,
                    share: 4_000,
                    invested: lira(price * 0.4),
                  },
                ],
              }
            : {}),
        };
    stock[index] = add("stock.vehicle", {
      plate: `06 GLR ${String(401 + index)}`,
      make,
      model,
      body,
      model_year: 2019 + (index % 6),
      km: 38_000 + index * 3_100,
      color: at(["Gri", "Beyaz", "Siyah", "Mavi"], index),
      fuel: index % 2 === 0 ? "diesel" : "petrol",
      transmission: index % 3 === 0 ? "manual" : "automatic",
      acquired_on: day(-days),
      list_price: lira(price * 1.14),
      min_price: lira(price * 1.08),
      location: at(["Ön vitrin", "Açık alan", "Depo"], index),
      equipment: "Geri görüş kamerası, ısıtmalı koltuk",
      damage_record: index % 4 === 0 ? "2.450 TL" : "Yok",
      ...owned,
    });
    if (!isConsigned)
      call("billing.pay", {
        customer: at(sellers, index).id,
        amount: lira(price),
        method: "wire_transfer",
      });
    add("vehicles.expense", {
      vehicle: (stock[index] as SampleRow)["vehicle"],
      expense_kind: index % 2 === 0 ? "paint" : "cleaning",
      spent_on: day(-days),
      amount: lira(1_500 + index * 220),
      vat_amount: lira((1_500 + index * 220) * 0.2),
    });
  };
  for (let index = 0; index < STOCK + DELIVERED; index += 1)
    plan(index * 4 - 130, "11:00", () => {
      intake(index);
    });

  const sell = (index: number, deal: Values = {}): SampleRow => {
    const vehicle = stock[index] as SampleRow;
    const sale = add("deals.deal", {
      vehicle: vehicle.id,
      buyer: at(people, index + 4).id,
      salesperson: at(staff, index).id,
      price: Math.round((vehicle["list_price"] as number) * 0.98),
      ...deal,
    });
    call("billing.collect", {
      source: { type: "trip.deal", id: sale.id },
      amount: lira(20_000),
      method: "wire_transfer",
    });
    return sale;
  };
  // Sold and delivered, some to be collected still.
  for (let sold = 0; sold < DELIVERED; sold += 1) {
    const offset = -80 + sold * 9;
    const index = sold === 5 ? 10 : sold === 6 ? 12 : sold;
    plan(offset, "14:00", () => {
      const sale = sell(index);
      context.withoutPapers(() => {
        call("deals.deliver", {
          deal: sale.id,
          day: day(offset),
          notaryOn: day(offset),
          handed: "2 anahtar, ruhsat, ekspertiz raporu",
        });
      });
      const { money } = call<{ money: { open: number } }>("deals.detail", {
        deal: sale.id,
      });
      if (sold < DELIVERED - 1)
        call("billing.collect", {
          source: { type: "trip.deal", id: sale.id },
          amount: money.open,
          method: "wire_transfer",
        });
    });
  }
  plan(-3, "15:00", () => {
    sell(14);
  });
  plan(-2, "15:00", () => {
    const sale = sell(18, {
      payment_way: "credit",
      credit_bank: "Örnek Banka",
      credit_amount: lira(400_000),
      credit_status: "applied",
    });
    call("deals.stage", { deal: sale.id, stage: "credit_pending" });
  });
  plan(-2, "16:00", () => {
    const sale = sell(21, { notary_on: day(1) });
    call("deals.stage", { deal: sale.id, stage: "notary" });
  });
  plan(-6, "12:00", () => {
    const sale = sell(16);
    call("deals.cancel", { deal: sale.id, reason: "Alıcı vazgeçti" });
  });

  for (let index = 0; index < 10; index += 1)
    plan(-18 + index * 2, "13:00", () => {
      const [make, model, body, price] = at(CARS, index + 3);
      const appraisal = add("stock.appraisal", {
        customer: at(people, index + 2).id,
        plate: `34 TKS ${String(501 + index)}`,
        make,
        model,
        body,
        model_year: 2016 + index,
        km: 142_000 - index * 9_000,
        asked_price: lira(price * 0.95),
        offered_price: lira(price * 0.88),
        valid_until: day(-11 + index * 2),
        findings: JSON.stringify([
          {
            partCode: index % 2 === 0 ? "hood" : "left_front_door",
            kind: index % 3 === 0 ? "replaced" : "painted",
          },
        ]),
      });
      if (index === 2)
        call("stock.appraisal.reject", {
          appraisal: appraisal.id,
          reason: "Fiyatta anlaşılamadı",
        });
    });
  SEARCHES.forEach(([make, model, budget], index) => {
    plan(-12 + index, "17:00", () => {
      const wanted = add("wanted.wanted", {
        customer: at(people, index).id,
        make,
        model,
        budget_max: lira(budget),
        year_min: 2018,
        expires_on: day(30 + index),
      });
      if (index === 3)
        call("wanted.close", {
          wanted: wanted.id,
          reason: "Başka yerden aldı",
        });
    });
  });
  plan(-1, "18:00", () => {
    call("stock.interest.add", {
      vehicle: (stock[15] as SampleRow).id,
      name: "Burak Şen",
      phone: "0537 220 31 41",
      source: "listing",
      note: "Cumartesi görmeye gelecek.",
    });
  });
  run();
};

export { GALLERY_SAMPLE };
