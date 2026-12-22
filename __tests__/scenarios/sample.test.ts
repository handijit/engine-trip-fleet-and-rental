import { expect, it } from "vitest";

import { SAMPLE } from "../../host/sample";
import { openTrip } from "../support/trip";

it("fills every screen, and goes away without a trace", () => {
  const trip = openTrip({ sector: { sample: SAMPLE } });
  trip.call("sample.load");
  expect(trip.list("vehicles.vehicle").total).toBe(5);
  expect(trip.list("stock.vehicle").total).toBe(3);
  expect(trip.list("party.account").total).toBe(7);
  expect(trip.today().items.length).toBeGreaterThan(3);
  trip.call("sample.clear");
  for (const record of ["vehicles.vehicle", "stock.vehicle", "party.account"])
    expect(trip.list(record).total).toBe(0);
});
