import { describe, expect, it } from "vitest";

import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { attach, DAY, openTrip, tl } from "../support/trip";

type Refusal = {
  readonly fields: readonly { readonly field: string }[];
  readonly message: string;
};
/** The field a refusal stands at. */
const at = (field: string) => ({
  fields: [expect.objectContaining({ field }) as unknown],
});

describe("a km written wrong", () => {
  it("is written right on a vehicle for sale, up or down", () => {
    const trip = openTrip();
    const car = trip.stock({ km: 480_000 });
    for (const km of [48_000, 95_000, 94_500]) {
      trip.change("stock.vehicle", car, { km });
      expect(trip.get("stock.vehicle", car.id)["km"]).toBe(km);
    }
  });

  it("of a sale is asked about at its field, then taken as it is", () => {
    const g = openGallery();
    const vehicle = g.bought();
    g.file(vehicle);
    const deal = g.open(vehicle, g.customer("Alan Kişi"), 900_000);
    const deliver = { deal: deal.id, day: DAY, notaryOn: DAY, km: 9_100 };
    expect(g.answer<Refusal>("deals.deliver", deliver)).toMatchObject({
      ...at("km"),
      message:
        "Km, karttaki 90.000 km'den küçük; doğruysa yanındaki kutuyu işaretleyin.",
    });
    g.deliver(deal, { km: 9_100, isKmSure: true });
    expect(g.get("stock.vehicle", vehicle.id)["km"]).toBe(9_100);
  });

  it("of a rented vehicle's card still goes by its readings", () => {
    const rental = openRental();
    const { version } = rental.get("vehicles.vehicle", rental.clio.id);
    expect(
      rental.answer<Refusal>("vehicles.vehicle:save", {
        id: rental.clio.id,
        version,
        km: 30_000,
      }).message
    ).toBeTruthy();
    expect(rental.get("vehicles.vehicle", rental.clio.id)["km"]).toBe(40_000);
  });
});

describe("a sale's delivery", () => {
  it("takes the purchase paper in the same step, and the later papers later", () => {
    const g = openGallery();
    const vehicle = g.bought({ purchase_document: null });
    attach(g.trip, "trip.stock_vehicle", vehicle.id, "Ekspertiz raporu", {
      issued_on: DAY,
      number: "EKS-7",
    });
    const deal = g.open(vehicle, g.customer("Alan Kişi"), 900_000);
    const asked = { deal: deal.id, day: DAY, notaryOn: DAY };
    expect(g.answer("deals.deliver", asked)).toMatchObject(
      at("purchaseDocument")
    );
    const known = { ...asked, purchaseDocument: "notary" };
    expect(g.answer("deals.deliver", known)).toMatchObject(
      at("arePapersSkipped")
    );
    // A refused delivery left nothing behind.
    expect(g.get("stock.vehicle", vehicle.id)["purchase_document"]).toBeNull();
    g.deliver(deal, { purchaseDocument: "notary", arePapersSkipped: true });
    expect(g.get("deals.deal", deal.id)["stage"]).toBe("delivered");
    expect(g.get("stock.vehicle", vehicle.id)["purchase_document"]).toBe(
      "notary"
    );
  });

  it("never goes without the expert's report the law asks for", () => {
    const g = openGallery();
    const deal = g.open(g.bought(), g.customer("Alan Kişi"), 900_000);
    expect(
      g.answer<Refusal>("deals.deliver", {
        deal: deal.id,
        day: DAY,
        notaryOn: DAY,
        arePapersSkipped: true,
      }).message
    ).toBe("Araç dosyasında eksik var: Ekspertiz raporu.");
  });
});

it("a rental of a class with a deposit is given without one when the user says so", () => {
  const rental = openRental({ classMore: { deposit_amount: tl(3_000) } });
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const ali = rental.driver("Ali Demir").id;
  const { id } = rental.save({ customer: ali, drivers: [{ customer: ali }] });
  expect(
    rental.answer("rental.handover.out", {
      contract: id,
      km: 40_000,
      fuel: 8,
    })
  ).toMatchObject(at("isDepositSkipped"));
  rental.sign(rental.out(id, { isDepositSkipped: true }));
  expect(rental.detail(id).status).toBe("open");
});

it("an account says how its last payment came", () => {
  const trip = openTrip();
  const who = trip.customer("Ece Karaca");
  const last = () =>
    trip.call<{ lastMethod: string | null }>("party.account.state", {
      customer: who.id,
    }).lastMethod;
  expect(last()).toBeNull();
  for (const method of ["wire_transfer", "cash"]) {
    trip.call("billing.collect", {
      customer: who.id,
      amount: tl(100),
      method,
      accept: ["over_debt"],
    });
    expect(last()).toBe(method);
  }
});

it("a fine of “1,500” in a file is 1.500 TL", () => {
  const rental = openRental();
  const plate = String(rental.clio["plate"]);
  rental.call("charges.import", {
    file: "fine",
    headers: ["Plaka", "Ceza Tarihi", "Saat", "Tutanak No", "Ceza Tutarı"],
    rows: [[plate, "20.12.2026", "14:30", "A-1", "1,500"]],
  });
  expect(rental.list("charges.chargeback").rows).toMatchObject([
    { amount: tl(1_500) },
  ]);
});

describe("a vehicle bought", () => {
  it("is paid at once to its seller, out of the till today", () => {
    const trip = openTrip();
    const seller = trip.customer("Satan Kişi");
    trip.call("billing.collect", {
      customer: trip.customer("Alan Kişi").id,
      amount: tl(600_000),
      method: "cash",
      accept: ["over_debt"],
    });
    const car = trip.stock({ seller: seller.id, paid_from: "cash" });
    expect(trip.balance(seller)).toBe(0);
    expect(trip.get("stock.vehicle", car.id)["paid_from"]).toBeNull();
    // Another price is still the seller's account's: nothing is paid twice.
    trip.change("stock.vehicle", car, { purchase_price: tl(510_000) });
    expect(trip.balance(seller)).toBe(-tl(10_000));
    expect(
      trip.list("billing.payment", { search: "Satan Kişi" }).rows
    ).toMatchObject([{ amount: -tl(500_000), method: "cash" }]);
  });

  it("asks whose the money is, and is owed when it is not paid", () => {
    const trip = openTrip();
    expect(
      trip.answer("stock.vehicle:save", {
        plate: "34 ODM 01",
        make: "Fiat",
        model: "Egea",
        acquired_on: DAY,
        purchase_price: tl(500_000),
        paid_from: "cash",
      })
    ).toMatchObject(at("seller"));
    const seller = trip.customer("Satan Kişi");
    trip.stock({ seller: seller.id });
    expect(trip.balance(seller)).toBe(-tl(500_000));
  });
});
