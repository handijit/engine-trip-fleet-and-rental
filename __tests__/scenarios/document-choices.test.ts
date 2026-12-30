// Ayarlar › Belge seçenekleri: the company switches the logo, the phone, the signature boxes and a
// note; what the law wants on a paper prints whatever it chose, and a paper issued stays as it was.
import { expect, it } from "vitest";

import { DOCUMENT_RULES } from "../../lib/sqlite/document-rules";
import { openRental } from "../support/rental";
import { tl } from "../support/trip";

const NOTE = "Bizi tercih ettiğiniz için teşekkürler";
const PHONE = /216\D*123\D*45\D*67/u;

type Choices = Readonly<Record<string, unknown>>;

it("prints what the company chose, never less than the law wants", () => {
  const rental = openRental();
  rental.prices([[rental.economy, [900, 900, 900, 900, 900]]]);
  const renter = rental.driver("Ali Kiracı");
  const { id } = rental.save({
    customer: renter.id,
    drivers: [{ customer: renter.id }],
  });
  const paid = (): string =>
    rental.call<{ id: string }>("billing.collect", {
      customer: renter.id,
      amount: tl(100),
      method: "card",
      accept: ["over_debt"],
    }).id;
  const issued = paid();
  const page = (output: string, record: string) => {
    const { html } = rental.print(output, record);
    const root = /<body[^>]*>\s*<[^>]*>/u.exec(html)?.[0] ?? "";
    return {
      isSigned: !root.includes("hd-without-signs"),
      hasNote: html.includes(NOTE),
      hasPhone: PHONE.test(html),
    };
  };
  const whole = { isSigned: true, hasNote: false, hasPhone: true };
  expect(page("payment", issued)).toEqual(whole);
  const read = () =>
    rental.call<{ choices: Choices; offered: string[] }>(
      "core.document.choices",
      null as never
    );
  const { choices, offered } = read();
  // The VAT of an invoice is not the company's to leave out, and no paper prints photos.
  expect(offered).toEqual(["logo", "phone", "signs", "note"]);

  rental.call("core.document.choices.save", {
    ...choices,
    phone: false,
    signs: false,
    note: NOTE,
  });
  expect(page("payment", paid())).toEqual({
    isSigned: false,
    hasNote: true,
    hasPhone: false,
  });
  for (const output of ["rental-contract", "pre-information"])
    expect(page(output, id)).toEqual(whole);
  // The receipt given before the change is the one the customer holds.
  expect(page("payment", issued)).toEqual(whole);
});

it("names only documents the engine prints", () => {
  const rental = openRental();
  const saidOf = (output: string): string => {
    try {
      rental.call("outputs.render", { output, record: "yok" });
      return "";
    } catch (error) {
      return String(error).replaceAll(output, "");
    }
  };
  const unknown = saidOf("no-such-paper");
  expect(unknown).not.toBe("");
  for (const code of Object.keys(DOCUMENT_RULES))
    expect(saidOf(code), code).not.toBe(unknown);
});
