// A rate made 0 by hand is without VAT for a reason only the company knows: the program writes no
// code of its own on the line and issues nothing until one is chosen.
import { VAT_RATE_SETTING } from "@handijitcom/app-kit";
import { expect, it } from "vitest";

import { drafted } from "../support/untaxed";
import type { Rental } from "../support/untaxed";

const codes = (rental: Rental, invoice: string): (string | null)[] =>
  rental
    .call<{
      document: { lines: { exemptionCode: string | null }[] };
    }>("billing.invoice.detail", { invoice })
    .document.lines.map((line) => line.exemptionCode);

it.each([
  ["an extra's card", 0, undefined, [2_000, 0]],
  [
    "the company's rate",
    null,
    (rental: Rental) => {
      rental.setting(VAT_RATE_SETTING, 0);
    },
    [0, 0],
  ],
] as const)(
  "asks why a line has no VAT, by %s",
  (_name, extraRate, prepare, rates) => {
    const { rental, invoice, document } = drafted(extraRate, prepare);
    expect(document.lines.map(({ vatRate }) => vatRate)).toEqual(rates);
    expect(document.lines.map((line) => line.exemptionCode)).toEqual([
      null,
      null,
    ]);
    const { version } = document;
    expect(
      rental.answer("billing.invoice.issue", { invoice, version })
    ).toMatchObject({ ok: false, details: { reason: "EXEMPTION_MISSING" } });
    expect(rental.get("billing.invoice", invoice)["status"]).toBe("draft");

    rental.call("billing.invoice.issue", {
      invoice,
      version,
      exemption: "325",
    });
    expect(codes(rental, invoice)).toEqual(
      rates.map((rate) => (rate === 0 ? "325" : null))
    );
    expect(rental.get("billing.invoice", invoice)["status"]).not.toBe("draft");
  }
);

it("keeps a line's own reason when the others are asked", () => {
  const { rental, invoice, document } = drafted(null, (r) => {
    r.setting(VAT_RATE_SETTING, 0);
  });
  const [rent, extra] = document.lines;
  const { version } = rental.call<{ version: number }>(
    "billing.invoice.exemption",
    {
      invoice,
      version: document.version,
      exemption: "350",
      lines: [extra?.id],
    }
  );
  expect(rent?.exemptionCode).toBeNull();
  expect(codes(rental, invoice)).toEqual([null, "350"]);
  rental.call("billing.invoice.issue", { invoice, version, exemption: "325" });
  expect(codes(rental, invoice)).toEqual(["325", "350"]);
});
