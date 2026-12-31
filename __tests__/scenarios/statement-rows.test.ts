// Each line of an account says what it is, its number, the vehicle and what was done.
import { expect, it } from "vitest";

import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { DAY, tl } from "../support/trip";
import type { Trip, Values } from "../support/trip";

type Line = {
  type: string;
  no: string;
  about: { label: string } | null;
  description: string;
  debit: number;
  credit: number;
};
const linesOf = (trip: Pick<Trip, "call">, customer: string) =>
  trip
    .call<{ rows: Line[] }>("party.account.statement", { customer })
    .rows.map(({ type, no, about, description, debit, credit }) => [
      type,
      no,
      about?.label ?? "",
      description,
      debit - credit,
    ]);

it("a renter's account names the rental, its charge, its cut deposit and the money", () => {
  const rental = openRental();
  const firm = rental.customer("Demir Ltd.", {
    kind: "company",
    opening_balance: tl(250),
  });
  const { id, code } = rental.save({
    customer: firm.id,
    isConsumer: false,
    drivers: [{ customer: rental.driver("Ali Demir").id }],
    total: tl(4_000),
    manualReason: "Anlaşma",
    discount: { rate: 1_000 },
  });
  const source = rental.contractRef(id);
  const { deposit } = rental.call<{ deposit: string }>("billing.deposit.take", {
    source,
    amount: tl(1_000),
    kind: "cash",
  });
  rental.sign(rental.out(id));
  const { number } = rental.call<{ number: string }>("billing.collect", {
    source,
    amount: tl(3_000),
    method: "wire_transfer",
  });
  rental.call("party.charge", {
    customer: firm.id,
    amount: tl(80),
    date: DAY,
    description: "Eski defterden",
  });
  rental.sign(rental.back(id));
  rental.call("billing.deposit.capture", {
    deposit,
    amount: tl(200),
    reason: "Ödenmeyen kira",
    isTold: true,
  });
  const lines = linesOf(rental, firm.id);
  const days = "22.12.2026 – 26.12.2026";
  expect(lines[0]).toEqual(["Devir", "", "", "Önceki borç", tl(250)]);
  expect(lines).toContainEqual([
    "Kiralama",
    code,
    "34 KRL 101",
    `${days} · Ara toplam 4.000,00 TL, İskonto (%10) -400,00 TL`,
    tl(3_600),
  ]);
  expect(lines).toContainEqual([
    "Tahsilat",
    number,
    "34 KRL 101",
    "Havale",
    -tl(3_000),
  ]);
  expect(lines).toContainEqual(["Borç", "", "", "Eski defterden", tl(80)]);
  expect(lines).toContainEqual([
    "Teminattan kesinti",
    code,
    "",
    "Ödenmeyen kira",
    -tl(200),
  ]);
  const paper = rental.text(rental.print("account-statement", firm.id).html);
  expect(paper).toContain("Tarih Tür No Plaka Açıklama");
  expect(paper).toContain(`Kiralama ${code} 34 KRL 101 ${days}`);
});

it("a gallery's accounts name the vehicle bought, sold and paid for", () => {
  const g = openGallery();
  const seller = g.customer("Satan Kişi");
  const stock = g.bought({ seller: seller.id, purchase_price: tl(600_000) });
  g.file(stock);
  const buyer = g.customer("Ece Kaya", {
    id_no: "10000000146",
    address: "Lale Sokak 5",
  });
  const deal = g.open(stock, buyer, 900_000);
  g.call("billing.collect", {
    source: g.dealRef(deal),
    amount: tl(50_000),
    method: "cash",
  });
  g.deliver(deal);
  const { plate, code } = g.get("deals.deal", deal.id);
  expect(linesOf(g, seller.id)).toContainEqual([
    "Araç alışı",
    "",
    plate,
    "",
    -tl(600_000),
  ]);
  const lines = linesOf(g, buyer.id);
  expect(lines).toContainEqual(["Araç satışı", code, plate, "", tl(900_000)]);
  expect(lines).toContainEqual([
    "Kapora",
    expect.any(String),
    plate,
    "Nakit",
    -tl(50_000),
  ]);
});

it("a reservation's row is what was kept of its money, a debt without words still a debt", () => {
  const r = openRental();
  r.vehicle(r.economy, { km: 10_000 });
  const firm = r.customer("Demir Ltd.", { kind: "company" });
  const book = (more: Values = {}) =>
    r.add("rental.reservation", {
      contact_name: "Demir Ltd.",
      phone: "0532 111 22 33",
      customer: firm.id,
      vehicle_class: r.economy.id,
      pickup_at: "2027-01-10T12:00",
      return_at: "2027-01-12T12:00",
      channel: "phone",
      ...more,
    });
  const take = (id: string, lira: number) =>
    r.call<{ id: string }>("billing.collect", {
      source: { type: "trip.reservation", id },
      amount: tl(lira),
      method: "card",
    }).id;
  const booked = book({ vehicle: r.clio.id });
  const receipts = [take(booked.id, 1_000), take(booked.id, 500)];
  // Its receipt is of the vehicle put aside; of a class alone, of none.
  const receipt = (id: string) => r.text(r.print("payment", id).html);
  expect(receipt(receipts[0] as string)).toContain("34 KRL 101");
  const other = book();
  expect(receipt(take(other.id, 100))).not.toContain("Plaka");

  r.call("rental.reservation.cancel", {
    reservation: booked.id,
    cut: tl(1_000),
    giveBack: true,
  });
  const lines = linesOf(r, firm.id);
  expect(lines).toContainEqual([
    "Rezervasyon",
    booked["code"],
    "34 KRL 101",
    "10.01.2027 – 12.01.2027",
    tl(1_000),
  ]);
  // The last money taken went back; the first is what was kept.
  expect(
    lines.filter(([type]) => type === "Ödeme").map((line) => line.at(-1))
  ).toEqual([tl(500)]);
  expect(r.balance(firm)).toBe(-tl(100));

  const { charge } = r.call<{ charge: string }>("party.charge", {
    customer: firm.id,
    amount: tl(80),
    date: DAY,
  });
  expect(linesOf(r, firm.id)).toContainEqual(["Borç", "", "", "", tl(80)]);
  r.days(1);
  r.call("party.charge.reverse", { charge, accept: ["collected"] });
  // Deleted on a later day it stays in the statement with the row that took it back.
  expect(
    linesOf(r, firm.id)
      .filter(([type]) => type === "Borç")
      .map((line) => line.slice(1))
  ).toEqual([
    ["", "", "", tl(80)],
    ["", "", "", -tl(80)],
  ]);
  expect(r.balance(firm)).toBe(-tl(100));
});
