// Every "Geri al" a screen offers works: each act that has one is done here with real rows and
// taken back, and what it changed is as it was. What cannot be taken back is not offered: the
// screens read `undo` of a payment and `canTakeBack` of a sale. The last test reads the screens'
// own source, so a new "Geri al" joins this list.
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { openGallery } from "../support/gallery";
import type { Gallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { DAY, tl } from "../support/trip";
import type { Row, Trip, Values } from "../support/trip";

const EXPENSE = "vehicles.expense";
const REVERSE = "deals.deliver.reverse";

type Undo = {
  /** What the screen calls when "Geri al" is pressed. */
  readonly channel: string;
  /** Does the act, and answers how it is read and how it is taken back. */
  readonly open: () => {
    readonly read: () => unknown;
    readonly run: () => void;
    readonly back: () => void;
  };
};

const paymentOf = (trip: Trip, movement: string) =>
  trip.call<{ undo: unknown; isTakenBack: boolean }>("billing.payment.detail", {
    movement,
  });
/** Takes back money as its dialog does: only while the dialog has the button. */
const reversePayment = (trip: Trip, movement: string): void => {
  expect(paymentOf(trip, movement).undo).not.toBeNull();
  trip.call("billing.collect.reverse", { movement, reason: "Yanlış" });
  expect(paymentOf(trip, movement)).toMatchObject({
    undo: null,
    isTakenBack: true,
  });
};

const rented = () => {
  const rental = openRental();
  rental.prices([[rental.economy, [900, 900, 900, 900, 900]]]);
  const renter = rental.driver("Ali Kiracı");
  const { id } = rental.save({
    customer: renter.id,
    drivers: [{ customer: renter.id }],
  });
  return { ...rental, renter, id };
};
const forSale = (more: Values = {}) => {
  const gallery = openGallery();
  const buyer = gallery.customer("Alan Kişi");
  const car = gallery.bought();
  gallery.file(car);
  const tradein = gallery.appraise(buyer);
  const deal = gallery.open(car, buyer, 900_000, {
    tradein: tradein.id,
    tradein_value: tl(300_000),
    ...more,
  });
  return { ...gallery, buyer, car, deal };
};
const canTakeBack = (gallery: Gallery, deal: Row): boolean =>
  gallery.call<{ canTakeBack: boolean }>("deals.detail", { deal: deal.id })
    .canTakeBack;

const CASES: Readonly<Record<string, Undo>> = {
  "a rental's payment": {
    channel: "billing.collect.reverse",
    open: () => {
      const rental = rented();
      let movement = "";
      return {
        read: () => [
          rental.balance(rental.renter),
          rental.detail(rental.id).money.advance,
        ],
        run: () => {
          movement = rental.call<{ id: string }>("billing.collect", {
            source: rental.contractRef(rental.id),
            amount: tl(1_000),
            method: "card",
          }).id;
        },
        back: () => reversePayment(rental, movement),
      };
    },
  },
  "a deposit given back": {
    channel: "billing.deposit.reverse",
    open: () => {
      const rental = rented();
      const { deposit } = rental.call<{ deposit: string }>(
        "billing.deposit.take",
        {
          source: rental.contractRef(rental.id),
          kind: "card_hold",
          amount: tl(500),
          holdRef: "P-1",
        }
      );
      return {
        read: () => rental.detail(rental.id).money.held,
        run: () => {
          rental.call("billing.deposit.release", { deposit });
        },
        back: () => {
          rental.call("billing.deposit.reverse", { deposit, reason: "Yanlış" });
        },
      };
    },
  },
  "a customer's collection": {
    channel: "billing.collect.reverse",
    open: () => {
      const rental = rented();
      let movement = "";
      return {
        read: () => rental.balance(rental.renter),
        run: () => {
          movement = rental.call<{ id: string }>("billing.collect", {
            customer: rental.renter.id,
            amount: tl(500),
            method: "wire_transfer",
            accept: ["over_debt"],
          }).id;
        },
        back: () => reversePayment(rental, movement),
      };
    },
  },
  "a payment made": {
    channel: "billing.collect.reverse",
    open: () => {
      const gallery = openGallery();
      const seller = gallery.customer("Satan Kişi");
      gallery.bought({ seller: seller.id });
      let movement = "";
      return {
        read: () => gallery.balance(seller),
        run: () => {
          movement = gallery.call<{ id: string }>("billing.pay", {
            customer: seller.id,
            amount: tl(200_000),
            method: "wire_transfer",
          }).id;
        },
        back: () => reversePayment(gallery, movement),
      };
    },
  },
  "a sale's down payment": {
    channel: "billing.collect.reverse",
    open: () => {
      const sale = forSale();
      let movement = "";
      return {
        read: () => sale.detail(sale.deal).money,
        run: () => {
          movement = sale.call<{ id: string }>("billing.collect", {
            source: sale.dealRef(sale.deal),
            amount: tl(50_000),
            method: "wire_transfer",
          }).id;
        },
        back: () => reversePayment(sale, movement),
      };
    },
  },
  "an expense paid at once": {
    channel: "vehicles.expense.reverse",
    open: () => {
      const { trip, clio } = openRental();
      return {
        read: () => [
          trip.list(EXPENSE).total,
          trip.call<{ net: number }>("vehicles.profit", { vehicle: clio.id })
            .net,
        ],
        run: () => {
          trip.add(EXPENSE, {
            vehicle: clio.id,
            expense_kind: "repair",
            spent_on: DAY,
            amount: tl(900),
            paid_from: "wire_transfer",
          });
        },
        back: () => {
          const [row] = trip.list(EXPENSE).rows as [Row];
          trip.call("vehicles.expense.reverse", { expense: row.id });
        },
      };
    },
  },
  // What was paid to the garage stays on its account, as paid too much.
  "an expense its supplier was paid for": {
    channel: "vehicles.expense.reverse",
    open: () => {
      const { trip, clio } = openRental();
      const garage = trip.customer("Usta Oto");
      return {
        read: () => trip.list(EXPENSE).total,
        run: () => {
          trip.add(EXPENSE, {
            vehicle: clio.id,
            expense_kind: "repair",
            spent_on: DAY,
            amount: tl(900),
            supplier: garage.id,
          });
          trip.call("billing.pay", {
            customer: garage.id,
            amount: tl(900),
            method: "wire_transfer",
          });
        },
        back: () => {
          const [row] = trip.list(EXPENSE).rows as [Row];
          trip.call("vehicles.expense.reverse", { expense: row.id });
        },
      };
    },
  },
  "a delivery, with its trade-in and its draft invoice": {
    channel: REVERSE,
    open: () => {
      const sale = forSale();
      return {
        read: () => ({
          balance: sale.balance(sale.buyer),
          vehicle: sale.get("stock.vehicle", sale.car.id)["status"],
          stock: sale.list("stock.vehicle").total,
          offers: sale.list("stock.appraisal").rows.map((row) => row["state"]),
          invoices: sale.detail(sale.deal).invoices,
          isShared: sale.sharesOf(sale.deal).isWritten,
        }),
        run: () => {
          // The sale waits for its delivery, as it does again after it.
          sale.deliver(sale.deal);
        },
        back: () => {
          expect(canTakeBack(sale, sale.deal)).toBe(true);
          sale.call(REVERSE, { deal: sale.deal.id, reason: "Yanlış" });
          expect(canTakeBack(sale, sale.deal)).toBe(false);
        },
      };
    },
  },
  "a rental's delivery": {
    channel: "rental.handover.reverse",
    open: () => {
      const rental = rented();
      return {
        read: () => [
          rental.balance(rental.renter),
          rental.detail(rental.id).status,
          rental.detail(rental.id).lines,
        ],
        run: () => rental.sign(rental.out(rental.id)),
        back: () => {
          rental.call("rental.handover.reverse", {
            contract: rental.id,
            kind: "out",
          });
        },
      };
    },
  },
  "a rental cancelled": {
    channel: "rental.contract.reopen",
    open: () => {
      const rental = rented();
      return {
        read: () => rental.detail(rental.id).status,
        run: () => {
          rental.call("rental.contract.cancel", { contract: rental.id });
        },
        back: () => {
          rental.call("rental.contract.reopen", { contract: rental.id });
        },
      };
    },
  },
  "a reservation cancelled": {
    channel: "rental.reservation.reopen",
    open: () => {
      const rental = rented();
      const { id } = rental.add("rental.reservation", {
        contact_name: "Veli Kaya",
        phone: "0532 111 22 33",
        vehicle_class: rental.economy.id,
        pickup_at: "2027-01-10T12:00",
        return_at: "2027-01-12T12:00",
        channel: "phone",
      });
      return {
        read: () => rental.get("rental.reservation", id)["status"],
        run: () => {
          rental.call("rental.reservation.cancel", { reservation: id });
        },
        back: () => {
          rental.call("rental.reservation.reopen", { reservation: id });
        },
      };
    },
  },
  "a sale cancelled": {
    channel: "deals.reopen",
    open: () => {
      const sale = forSale();
      return {
        read: () => [
          sale.get("deals.deal", sale.deal.id)["stage"],
          sale.get("stock.vehicle", sale.car.id)["status"],
        ],
        run: () => {
          sale.call("deals.cancel", { deal: sale.deal.id });
        },
        back: () => {
          sale.call("deals.reopen", { deal: sale.deal.id });
        },
      };
    },
  },
  "a customer removed": {
    channel: "party.account:restore",
    open: () => {
      const { trip } = openRental();
      const row = trip.customer("Silinen Kişi");
      let gone = 0;
      return {
        read: () => trip.list("party.account").rows.map(({ id }) => id),
        run: () => {
          gone = trip.call<{ version: number }>("party.account:remove", {
            id: row.id,
            version: row.version,
          }).version;
        },
        back: () => {
          trip.call("party.account:restore", { id: row.id, version: gone });
        },
      };
    },
  },
  "a debt written by hand": {
    channel: "party.charge.reverse",
    open: () => {
      const { trip } = openRental();
      const customer = trip.customer("Ayşe Kaya");
      let charge = "";
      return {
        read: () => trip.balance(customer),
        run: () => {
          ({ charge } = trip.call<{ charge: string }>("party.charge", {
            customer: customer.id,
            amount: tl(750),
            date: DAY,
          }));
        },
        back: () => {
          trip.call("party.charge.reverse", { charge });
        },
      };
    },
  },
  "a vehicle set aside": {
    channel: "upkeep.back",
    open: () => {
      const { trip, clio } = openRental();
      return {
        read: () => trip.get("vehicles.vehicle", clio.id)["state"],
        run: () => {
          trip.call("upkeep.send", { vehicle: clio.id, note: "Bakım" });
        },
        back: () => {
          trip.call("upkeep.back", { vehicle: clio.id });
        },
      };
    },
  },
  "a damage repaired": {
    channel: "vehicles.damage.reopen",
    open: () => {
      const { trip, clio } = openRental();
      const marks = (withClosed: boolean) =>
        trip.call<{ marks: Row[] }>("vehicles.damage.read", {
          vehicle: clio.id,
          withClosed,
        }).marks;
      trip.call("vehicles.damage.mark", {
        vehicle: clio.id,
        marks: [{ partCode: "hood", kind: "scratched" }],
      });
      return {
        read: () => marks(false).map(({ id }) => id),
        run: () => {
          const [{ id, version }] = marks(false) as [Row];
          trip.call("vehicles.damage.repair", { mark: id, version });
        },
        back: () => {
          const [{ id, version }] = marks(true) as [Row];
          trip.call("vehicles.damage.reopen", { mark: id, version });
        },
      };
    },
  },
};

it.each(Object.entries(CASES))("%s is taken back", (_, { open }) => {
  const { read, run, back } = open();
  const was = read();
  run();
  expect(read()).not.toEqual(was);
  back();
  expect(read()).toEqual(was);
});

describe("a delivery that stands offers no reversal", () => {
  const refused = (gallery: Gallery, deal: Row): void => {
    expect(canTakeBack(gallery, deal)).toBe(false);
    expect(gallery.refusal(REVERSE, { deal: deal.id, reason: "x" })).toBe(
      "BLOCKED"
    );
  };

  it("once its invoice was issued", () => {
    const sale = forSale();
    const { invoice } = sale.deliver(sale.deal);
    const { version } = sale.get("billing.invoice", invoice as string);
    sale.call("billing.invoice.issue", { invoice, version });
    refused(sale, sale.deal);
  });

  it("once its vehicle was bought back, and sold again too", () => {
    const sale = forSale();
    sale.deliver(sale.deal);
    const again = sale.bought({ plate: sale.car["plate"] });
    refused(sale, sale.deal);
    sale.file(again);
    const next = sale.open(again, sale.customer("Yeni Alıcı"), 950_000);
    sale.deliver(next);
    refused(sale, sale.deal);
    expect(canTakeBack(sale, next)).toBe(true);
  });

  it("while money was spent on the trade-in, or it is being sold", () => {
    const sale = forSale();
    const taken = sale.get(
      "stock.vehicle",
      sale.deliver(sale.deal).stock as string
    );
    const spent = sale.spend(taken, 1_000);
    refused(sale, sale.deal);
    sale.call("vehicles.expense.reverse", { expense: spent.id });
    expect(canTakeBack(sale, sale.deal)).toBe(true);
    sale.open(taken, sale.customer("Yeni Alıcı"), 350_000);
    refused(sale, sale.deal);
  });
});

it("knows every reversal the screens offer", () => {
  const root = resolve(import.meta.dirname, "../../lib/react");
  const source = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/u.test(file))
    .map((file) => readFileSync(resolve(root, file), "utf8"))
    .join("\n");
  const offered = new Set(
    [
      ...source.matchAll(
        /"([a-zA-Z.-]+(?:\.reverse|\.back|\.reopen|\.restore|:restore|\.undo))"/gu
      ),
    ].map(([, channel]) => channel)
  );
  expect([...offered].sort()).toEqual(
    [...new Set(Object.values(CASES).map(({ channel }) => channel))].sort()
  );
  // The undo stack of the open file is no screen's: a ledger row it meets refuses it.
  expect(source).not.toMatch(/UndoButton|onUndone/u);
});
