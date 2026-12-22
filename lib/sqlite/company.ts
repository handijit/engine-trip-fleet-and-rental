import { readCompany } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";

import type { TripWorld } from "./world";

/** The last day a rental company may work without its certificate (Kiralama Yön. geçici md. 1). */
const CERTIFICATE_BY = "2027-07-01";
/** The digits of a natural person's number: the company is a tradesman's. */
const PERSON_NO = /^\d{11}$/;

/** What a rental's papers say of the company (Kiralama Yön. md. 10/3-a). */
type RentalCompany = {
  readonly owner: string;
  readonly ownerNo: string;
  readonly mersisNo: string;
  readonly licenceNo: string;
  readonly roadsidePhone: string;
  /** What of it is not written, by its name; a consumer's papers are not printed without it. */
  readonly missing: readonly string[];
};

const rentalCompany = ({
  clock,
  data,
  setting,
}: Pick<TripWorld, "clock" | "setting"> & {
  readonly data: DataContext;
}): RentalCompany => {
  const company = readCompany(data);
  const said = (value: string | null | undefined): string => value ?? "";
  const taxNumber = said(company?.tax_number);
  const isTradesman = PERSON_NO.test(taxNumber);
  const owner = isTradesman
    ? [company?.first_name, company?.last_name].filter(Boolean).join(" ")
    : "";
  const mersisNo = setting<string>("company.mersisNo");
  const licenceNo = setting<string>("company.licenceNo");
  const needed: readonly (readonly [string, string])[] = [
    ["vergi no", taxNumber],
    ["adres", said(company?.address)],
    ["telefon", said(company?.phone)],
    isTradesman
      ? ["işletme sahibinin adı ve soyadı", owner]
      : ["MERSİS no", mersisNo],
    ...(clock.today() > CERTIFICATE_BY
      ? ([["yetki belgesi no", licenceNo]] as const)
      : []),
  ];
  return {
    owner,
    ownerNo: isTradesman ? taxNumber : "",
    mersisNo,
    licenceNo,
    roadsidePhone: setting<string>("company.roadsidePhone"),
    missing: needed.filter(([, value]) => value === "").map(([name]) => name),
  };
};

export { rentalCompany };
