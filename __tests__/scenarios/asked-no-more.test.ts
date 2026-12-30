// What a form asks no more is not lost when the record is saved again; a mark kept on a customer is said where it matters.
import { expect, it } from "vitest";

import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { openTrip, tl } from "../support/trip";

it("keeps a vehicle's ownership as an earlier version wrote it, and a new one is ours", () => {
  const trip = openTrip();
  const car = trip.vehicle(trip.vehicleClass("Ekonomi"));
  expect(trip.get("vehicles.vehicle", car.id)["ownership"]).toBe("owned");
  trip
    .engine()
    .data.db.prepare(
      "UPDATE trip_vehicle SET ownership = 'partner' WHERE id = ?"
    )
    .run(car.id);
  trip.change("vehicles.vehicle", trip.get("vehicles.vehicle", car.id), {
    color: "Beyaz",
  });
  expect(trip.get("vehicles.vehicle", car.id)).toMatchObject({
    color: "Beyaz",
    ownership: "partner",
  });
});

it("keeps the folder of the photos written on a stock vehicle", () => {
  const trip = openTrip();
  const car = trip.stock();
  trip
    .engine()
    .data.db.prepare(
      "UPDATE trip_stock_vehicle SET photo_folder = 'D:\\Foto' WHERE id = ?"
    )
    .run(car.id);
  trip.change("stock.vehicle", trip.get("stock.vehicle", car.id), {
    list_price: tl(500_000),
  });
  expect(trip.get("stock.vehicle", car.id)["photo_folder"]).toBe("D:\\Foto");
});

it.each([true, false])(
  "issues the invoice either way and says whether the customer takes e-invoices (%s)",
  (isPayer) => {
    const rental = openRental();
    const { id: firm } = rental.customer("Yılmaz Ltd.", {
      kind: "company",
      e_invoice: isPayer,
    });
    const { id } = rental.save({
      customer: firm,
      isConsumer: false,
      drivers: [{ customer: rental.driver("Ali Demir").id }],
      total: tl(4_000),
      manualReason: "Anlaşma",
    });
    rental.sign(rental.out(id));
    const draft = rental.call<{ id: string; version: number }>(
      "billing.invoice.draft",
      { source: rental.contractRef(id) }
    );
    // The draft says it, before the invoice is issued.
    expect(
      rental.call("billing.invoice.detail", { invoice: draft.id })
    ).toMatchObject({ isEInvoicePayer: isPayer });
    expect(
      rental.call("billing.invoice.issue", {
        invoice: draft.id,
        version: draft.version,
      })
    ).toMatchObject({ number: expect.any(String) as string });
  }
);

it("a sale without money ahead says so on its protocol, not 0,00 TL", () => {
  const g = openGallery();
  const deal = g.open(g.bought(), g.customer("Ali Demir"), 900_000);
  const text = g.text(g.print("sale-protocol", deal.id).html);
  expect(text).toContain("Alınan kapora Yok");
  expect(text).not.toMatch(/(^|[^\d.])0,00 TL/);
});
