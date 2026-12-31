// Papers printed at an unusual moment: before the day is closed, before the vehicle leaves.
import { expect, it } from "vitest";

import { openRental } from "../support/rental";
import { DAY, tl } from "../support/trip";

it("the till's report before the day is closed is named by today", () => {
  const { call, print, text } = openRental();
  const { tills } = call<{
    tills: { summary: { session: { id: string } } }[];
  }>("treasury.session.read");
  const record = tills[0]?.summary.session.id as string;
  expect(
    call("outputs.render", { output: "cash-close", record })
  ).toMatchObject({ fileName: { detail: DAY } });
  expect(text(print("cash-close", record).html)).toContain("22.12.2026");
});

it("a long rental's contract before the delivery says its month, and no total so far", () => {
  const rental = openRental();
  const firm = rental.customer("Demir Ltd.", { kind: "company" });
  const { id } = rental.save({
    customer: firm.id,
    isConsumer: false,
    drivers: [{ customer: rental.driver("Ali Demir").id }],
    kind: "long_term",
    total: tl(20_000),
    endsAt: "2027-12-22T12:00",
  });
  const paper = () => rental.text(rental.print("rental-contract", id).html);
  expect(paper()).toContain("20.000,00");
  expect(paper()).not.toContain("Bugüne kadarki toplam");
  rental.sign(rental.out(id));
  expect(
    rental.text(
      rental.print("handover-slip", rental.detail(id).lines[0]?.out?.id ?? "")
        .html
    )
  ).toContain("Bugüne kadarki toplam");
});
