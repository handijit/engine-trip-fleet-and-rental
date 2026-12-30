import { TRIP_RECORD_TYPES } from "@handijitcom/engine-trip-fleet-and-rental";
import type { TripSampleScript } from "@handijitcom/engine-trip-fleet-and-rental/sqlite";

import { attachSample } from "./files";
import type { Rgb } from "./files";
import {
  closeTills,
  issueInvoices,
  lira,
  nationalId,
  sampleTools,
} from "./parts";
import type { SampleRow, Values } from "./parts";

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
const STAFF = [
  ["Cem Uysal", "Satış danışmanı", "0532 415 62 18", "2023-03-01"],
  ["Berna Kılıç", "Satış ve evrak sorumlusu", "0533 268 40 75", "2024-09-16"],
] as const;
const PAINTS: readonly (readonly [string, Rgb])[] = [
  ["Gri", [128, 134, 143]],
  ["Beyaz", [250, 250, 250]],
  ["Siyah", [48, 51, 58]],
  ["Mavi", [44, 92, 168]],
];
/** Those whose papers are still being collected. */
const PAPERS_MISSING = [15, 26, 31];
/** The vehicles on the lot at the end; as many more are sold before it. */
const STOCK = 25;
const DELIVERED = 8;
/** The evenings the till was counted, back from yesterday. */
const COUNTED_DAYS = 90;
const BANK_AT_FIRST = lira(30_000_000);
/** The appraisal whose vehicle its owner gives for the one they buy. */
const TRADEIN = 6;
const SEARCHES = [
  ["Fiat", "Egea", 800_000],
  ["Toyota", "Corolla", 1_150_000],
  ["Renault", "Clio", 650_000],
  ["Honda", "Civic", 1_250_000],
  ["BMW", "3.20", 1_900_000],
  ["Peugeot", "408", 1_700_000],
  ["Opel", "Astra", 700_000],
  ["Skoda", "Octavia", 1_300_000],
] as const;

/** How many days ago a vehicle was taken in: the first ones long ago, the rest within weeks. */
const heldFor = (index: number): number =>
  index < DELIVERED ? 130 - index * 4 : 74 - (index - DELIVERED) * 3;

/**
 * The gallery's sample (engine document section 10): 25 vehicles in stock, three of them shared
 * and three consigned, 10 appraisals, 8 wanted vehicles and 12 sales, most of them delivered.
 */
const GALLERY_SAMPLE: TripSampleScript = (call, context) => {
  const tools = sampleTools(call, context);
  const { add, day, plan, run } = tools;
  const people: SampleRow[] = [];
  const sellers: SampleRow[] = [];
  const staff: SampleRow[] = [];
  const stock: SampleRow[] = [];
  const appraisals: SampleRow[] = [];
  const searches: SampleRow[] = [];
  let partner: SampleRow;
  let owner: SampleRow;
  const at = <T>(rows: readonly T[], index: number): T =>
    rows[index % rows.length] as T;

  // The vehicles below are paid for by transfer: a gallery has the money for its stock.
  context.openBank(BANK_AT_FIRST, day(-141));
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
    for (const [name, title, phone, hiredOn] of STAFF)
      staff.push(
        add("staff.employee", { name, title, phone, hired_on: hiredOn })
      );
  });

  /** A vehicle taken in that many days ago; its place in the list says how it is owned. */
  const intake = (index: number): void => {
    const [make, model, body, price] = at(CARS, index);
    const days = heldFor(index);
    const isShared = [10, 17, 24].includes(index);
    const isConsigned = [12, 20, 28].includes(index);
    const owned: Values = isConsigned
      ? {
          ownership: "consignment",
          consignor: owner.id,
          consignor_price: lira(price),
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
    const [color, paint] = at(PAINTS, index);
    const card = add("stock.vehicle", {
      plate: `06 GLR ${String(401 + index)}`,
      make,
      model,
      body,
      model_year: 2019 + (index % 6),
      km: 38_000 + index * 3_100,
      color,
      fuel: index % 2 === 0 ? "diesel" : "petrol",
      transmission: index % 3 === 0 ? "manual" : "automatic",
      acquired_on: day(-days),
      list_price: lira(price * 1.14),
      min_price: lira(price * 1.08),
      inspection_on: day(index === 9 ? 12 : 60 + index * 19),
      insurance_on: day(20 + index * 9),
      location: at(["Ön vitrin", "Açık alan", "Depo"], index),
      equipment: "Geri görüş kamerası, ısıtmalı koltuk",
      damage_record: index % 4 === 0 ? "2.450 TL" : "Yok",
      ...owned,
    });
    stock[index] = card;
    for (const category of ["Ruhsat", "Ekspertiz raporu", "Fotoğraf"])
      if (!PAPERS_MISSING.includes(index) || category === "Ruhsat")
        attachSample(context, {
          entity: { type: TRIP_RECORD_TYPES.stockVehicle, id: card.id },
          category,
          subject: [
            String(card["plate"]),
            category === "Fotoğraf" ? "Foto" : category,
          ],
          // The report of the one at the notary is of these days.
          issuedOn: day(
            index === 21 && category === "Ekspertiz raporu" ? -2 : -days
          ),
          ...(category === "Fotoğraf" ? { paint } : {}),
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
    plan(-heldFor(index), "11:00", () => {
      intake(index);
    });

  const sales = new Map<number, SampleRow>();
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
      method: index % 2 === 0 ? "card" : "wire_transfer",
    });
    sales.set(index, sale);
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
      if (sold >= DELIVERED - 2) return;
      const { invoices } = call<{ invoices: SampleRow[] }>("deals.detail", {
        deal: sale.id,
      });
      issueInvoices(tools, invoices);
    });
  }
  plan(-3, "15:00", () => {
    const offer = appraisals[TRADEIN] as SampleRow;
    sell(14, {
      tradein: offer.id,
      tradein_value: offer["offered_price"],
    });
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
    call("wanted.close", {
      wanted: (searches[5] as SampleRow).id,
      reason: "Aradığı aracı bizden aldı",
    });
  });
  plan(-6, "12:00", () => {
    const sale = sell(16);
    call("deals.cancel", { deal: sale.id, reason: "Alıcı vazgeçti" });
  });

  for (let index = 0; index < 10; index += 1)
    plan(-18 + index * 2, "13:00", () => {
      const [make, model, body, price] = at(CARS, index + 3);
      const appraisal = add("stock.appraisal", {
        purpose: index === TRADEIN ? "tradein" : "purchase",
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
      appraisals[index] = appraisal;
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
      searches[index] = wanted;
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
  closeTills(tools, context, COUNTED_DAYS);
  // Today's money: some of what the last delivered one still owes, and more of two down payments.
  plan(0, "08:30", () => {
    for (const [index, amount, method] of [
      [DELIVERED - 1, 15_000, "cash"],
      [14, 25_000, "card"],
      [21, 60_000, "wire_transfer"],
    ] as const)
      call("billing.collect", {
        source: { type: "trip.deal", id: (sales.get(index) as SampleRow).id },
        amount: lira(amount),
        method,
      });
  });
  run();
};

export { GALLERY_SAMPLE };
