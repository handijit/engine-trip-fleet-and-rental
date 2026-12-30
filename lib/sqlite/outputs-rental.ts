import type { ObjectId } from "@handijitcom/domain-asset";
import type { AccountId } from "@handijitcom/domain-party";
import { damageRows, damageSketchImage } from "@handijitcom/domain-vehicle";
import type { DocumentCompany } from "@handijitcom/document-theme";
import type { RecordServiceRow } from "@handijitcom/engine-kit";
import {
  askedDeposit,
  CONTRACT,
  COVER_KINDS,
  CUSTOMER,
  daysOfRent,
  DRIVER_ROLES,
  FUELS,
  GALLERY_PRIVACY,
  discountShown,
  GEARS,
  generalTerms,
  ID_KINDS,
  minDailyKm,
  OUTPUT_NAMES,
  PICKUP_TERMS,
  RENTAL_PRIVACY,
  RESERVATION,
  RESERVATION_TERMS,
  tripError,
  TRIP_RECORD_TYPES,
  VEHICLE,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type { TermsBasis } from "@handijitcom/engine-trip-fleet-and-rental";

import type { Charges } from "./charges";
import { rentalCompany } from "./company";
import {
  finalSlip,
  grossOf,
  isUnderRegulation,
  rentBasis,
  shownDiscount,
} from "./contracts";
import { columnsOf, discountOf } from "./discount";
import type { ContractRow, Contracts, HandoverRow, LineRow } from "./contracts";
import { money, unitPriceText } from "./money";
import { labelOf } from "./modules/stock";
import { momentText } from "./day-text";
import { driverName } from "./modules/rental";
import type { OwnMoney } from "./own-money";
import { bookedOf, isReservationRegulated } from "./rental-money";
import { createComparison, momentOf } from "./rental/compare";
import { depositAskedOf, depositText } from "./rental/deposit";
import { classOf } from "./rental/plan";
import { paidFor } from "./rental/reservations";
import {
  DRIVER_NOTICE,
  HANDOVER_SLIP,
  PRE_INFORMATION,
  PRIVACY_NOTICE,
  RENTAL_CONTRACT,
  RESERVATION_FORM,
} from "./templates-rental";
import type { TripWorld } from "./world";

const COPIES = ["Kiracının nüshası", "Kiraya verenin nüshası"] as const;

const text = (value: unknown): string => String(value ?? "");
const kmText = (km: number): string => km.toLocaleString("tr");
const numbered = (basis: TermsBasis) =>
  generalTerms(basis).map((term, index) => ({ no: index + 1, ...term }));

/** What of the company the papers begin with. */
const firmOf = ({ name, legalName }: DocumentCompany) => ({
  firm: legalName || name,
  firmLine: legalName && legalName !== name ? `${legalName} (${name})` : name,
});
/** A customer's card as a paper names them. */
const personOf = (row: RecordServiceRow) => ({
  name: row["name"] as string,
  idNo: row["id_no"] ?? row["tax_number"],
  address: [row["address"], row["district"], row["city"]]
    .filter(Boolean)
    .join(", "),
  phone: row["phone"],
  email: row["email"],
});

/** The information about personal data, by what the program does (6698 md. 10). */
const registerPrivacyOutput = ({
  clock,
  outputs,
  program,
  record,
}: TripWorld): void => {
  const nameOf = (id: string): string => {
    const row = record(CUSTOMER.id).get(id);
    if (row === null) throw tripError("NOT_FOUND", "Müşteri bulunamadı.");
    return row["name"] as string;
  };
  outputs.register({
    code: "privacy-notice",
    layouts: { A4: PRIVACY_NOTICE },
    fileName: (id) => ({
      of: nameOf(id),
      document: OUTPUT_NAMES["privacy-notice"] as string,
    }),
    data: (id, company) => ({
      company,
      ...firmOf(company),
      document: {
        title: "KİŞİSEL VERİLERİNİZ HAKKINDA BİLGİLENDİRME",
        subtitle: "",
      },
      text: program.isModuleOn("rental") ? RENTAL_PRIVACY : GALLERY_PRIVACY,
      person: nameOf(id),
      today: clock.today(),
    }),
  });
};

/** The rental's papers: the contract, the handover's slip, what is told beforehand. */
const registerRentalOutputs = (
  world: TripWorld,
  contracts: Contracts
): void => {
  const { cards, clock, deposits, outputs, record, services, setting } = world;
  const { compare, damageOf } = createComparison(world, contracts);

  /** A consumer's paper is not printed with a part the law asks for missing (md. 10/3-a). */
  const ownerOf = (isRegulated: boolean) => {
    const { missing, owner, ownerNo, ...company } = rentalCompany(world);
    if (isRegulated && missing.length > 0)
      throw tripError(
        "INVALID",
        `Belge basılamıyor; Ayarlar › Firma'da eksik: ${missing.join(", ")} (Kiralama Yön. md. 10/3-a).`
      );
    return { ...company, name: owner, idNo: ownerNo };
  };
  /** A long rental's months are not written before the vehicle leaves: there is no total yet. */
  const ownOf = (contract: ContractRow): OwnMoney | null =>
    contract.kind === "long_term" && contract.status === "draft"
      ? null
      : contracts.moneyFor(contract);
  /** The same on a slip, which has no price of its own above it: the subtotal and the discount too. */
  const ownInFull = (contract: ContractRow) => {
    const own = ownOf(contract);
    const discount =
      contract.kind === "long_term" ? null : shownDiscount(contract);
    return own === null || discount === null
      ? own
      : {
          ...own,
          discount: { ...discount, gross: own.total - discount.amount },
        };
  };
  /** The price as a paper adds it up: before the discount. */
  const pricedAt = (contract: ContractRow) =>
    rentBasis({ ...contract, total: grossOf(contract) });
  /** A long rental's debt is written month by month: its total is of the months so far. */
  const ownLabelOf = ({ kind }: ContractRow): string =>
    kind === "long_term" ? "Bugüne kadarki toplam" : "Toplam";
  const newTotal = (contract: ContractRow): string => {
    const discount = shownDiscount(contract);
    return discount === null
      ? money(contract.total)
      : `ara toplam ${money(discount.gross)}, ${discount.name} ${money(discount.amount)}, toplam ${money(contract.total)}`;
  };
  const kmLimitText = ({
    km_limit_mode: mode,
    km_limit: limit,
  }: ContractRow): string =>
    mode === "unlimited"
      ? "sınırsız"
      : `${mode === "daily" ? "günlük" : "toplam"} ${kmText(limit as number)} km`;
  const contractOf = (id: string): ContractRow => contracts.need(id);
  const firstLine = (id: string): LineRow =>
    contracts.linesOf(contractOf(id).id)[0] as LineRow;
  const plateOf = (vehicleId: string): string =>
    cards.profile(cards.keysOf(vehicleId).objectId).plate;
  const firstOut = (id: string): HandoverRow | null =>
    contracts.handoverOf(firstLine(id).id, "out");

  outputs.register({
    code: "rental-contract",
    layouts: { A4: RENTAL_CONTRACT },
    title: (id) => `Kiralama sözleşmesi ${contractOf(id).code}`,
    fileName: (id) => ({
      of: plateOf(firstLine(id).vehicle_id),
      document: OUTPUT_NAMES["rental-contract"] as string,
      detail: contractOf(id).code,
    }),
    // Signed and given to the renter with the vehicle, it no longer changes.
    frozen: (id) => finalSlip(firstOut(id)),
    live: (id) => {
      const contract = contractOf(id);
      return {
        extension:
          contract.extended_from === null
            ? ""
            : `Süre iki tarafın onayıyla ${momentText(contract.ends_at)} gününe ${contract.ends_at > contract.extended_from ? "uzatıldı" : "kısaltıldı"}. Yeni toplam: ${newTotal(contract)}.`,
        stamp: contract.status === "cancelled" ? "İPTAL EDİLDİ" : "",
      };
    },
    data: (id, company) => {
      const contract = contractOf(id);
      const isRegulated = isUnderRegulation(contract);
      const owner = ownerOf(isRegulated);
      const isConsumer = contract.renter_is_consumer === 1;
      const { vehicle_id: vehicleId } = firstLine(id);
      const card = cards.profile(cards.keysOf(vehicleId).objectId);
      const vehicle = record(VEHICLE.id).get(vehicleId) as RecordServiceRow;
      const out = firstOut(id);
      const { rent, days } = pricedAt(contract);
      const held = deposits.ofSource({
        type: TRIP_RECORD_TYPES.contract,
        id,
      });
      const asked = depositAskedOf(world, contracts, contract);
      return {
        company,
        ...firmOf(company),
        document: { title: "ARAÇ KİRALAMA SÖZLEŞMESİ", subtitle: "" },
        copies: COPIES,
        stamp: "",
        extension: "",
        code: contract.code,
        today: clock.today(),
        owner,
        renter: personOf(
          record(CUSTOMER.id).get(contract.account_id) as RecordServiceRow
        ),
        drivers: contracts.driversOf(id).map((driver) => ({
          role: labelOf(DRIVER_ROLES, driver.role),
          name: driverName(world, driver.contact_id),
          idKind: labelOf(ID_KINDS, driver.id_kind),
          idNo: driver.id_no,
          country: driver.passport_country,
          birthOn: driver.birth_on,
          licenceNo: driver.licence_no,
          licenceClass: driver.licence_class,
          issuedOn: driver.licence_issued_on,
          validUntil: driver.licence_valid_until,
          address: driver.address,
          phone: services.party.contacts.get(driver.contact_id as never)
            ?.phoneE164,
        })),
        vehicle: {
          plate: vehicle["plate"],
          title: `${card.make} ${card.model}`,
          year: text(card.modelYear),
          gear: labelOf(GEARS, vehicle["transmission"]),
          fuel: labelOf(FUELS, vehicle["fuel"]),
          km: out === null ? "" : kmText(out.km),
          level: out === null ? "" : `${String(out.fuel_eighths)}/8`,
        },
        from: momentText(contract.starts_at),
        to: momentText(contract.extended_from ?? contract.ends_at),
        pickupPlace: contract.pickup_place,
        returnPlace: contract.return_place,
        kmLimit: kmLimitText(contract),
        extraKm:
          contract.extra_km_price === null
            ? "bedel istenmez"
            : unitPriceText(contract.extra_km_price),
        rentText:
          contract.kind === "long_term"
            ? `aylık kira ${money(rent)}`
            : rent % days === 0
              ? `kira ${String(days)} × ${money(rent / days)} = ${money(rent)}`
              : `kira ${String(days)} gün = ${money(rent)}`,
        extras: contract.price.extras.map(
          ({ name, qty, per, unitPrice, amount }) =>
            amount === 0
              ? `${name}: bedelsiz`
              : `${name}: ${per === "day" ? `${String(days)} gün × ` : ""}${String(qty)} × ${unitPriceText(unitPrice)} = ${money(amount)}`
        ),
        totalLabel: contract.kind === "long_term" ? "Aylık toplam" : "Toplam",
        discount: shownDiscount(contract),
        total: contract.total,
        // What it may be used for is agreed to where there is one, taken already or not.
        hasDeposit: isRegulated && (held.length > 0 || asked > 0),
        deposit: depositText(asked, held),
        lateFee: `geciken her gün için ${money(daysOfRent(rentBasis(contract).rent, days, 1))}`,
        cover: labelOf(COVER_KINDS, contract.cover_kind),
        deductible: contract.cover_deductible || null,
        accident: contract.personal_accident_cover === 1 ? "var" : "yok",
        own: ownOf(contract),
        ownLabel: ownLabelOf(contract),
        terms: numbered({
          isRegulated,
          isConsumer,
          isKasko: contract.cover_kind === "kasko",
          hasDeductible: contract.cover_deductible > 0,
          graceMinutes: contracts.graceOf(),
        }),
        specialTerms: contract.special_terms,
        isRegulated,
        signature: out?.signature || null,
      };
    },
  });

  // --- The handover's slip -----------------------------------------------------------------------
  const slipOf = (id: string): HandoverRow => {
    const row = contracts.handovers.get(id);
    if (row === undefined) throw tripError("NOT_FOUND", "Tutanak bulunamadı.");
    return row as unknown as HandoverRow;
  };
  const slipName = (kind: string): string =>
    `Araç ${kind === "out" ? "teslim" : "iade"} belgesi`;
  outputs.register({
    code: "handover-slip",
    layouts: { A4: HANDOVER_SLIP },
    title: (id) => {
      const { kind, line_id: line } = slipOf(id);
      const { code } = contractOf(
        contracts.lines.require(line)["contract_id"] as string
      );
      return `${slipName(kind)} ${code}`;
    },
    fileName: (id) => {
      const { kind, line_id: slipLine } = slipOf(id);
      const line = contracts.lines.require(slipLine);
      return {
        of: plateOf(line["vehicle_id"] as string),
        document: slipName(kind),
        detail: contractOf(line["contract_id"] as string).code,
      };
    },
    frozen: (id) => finalSlip(slipOf(id)),
    data: (id, company) => {
      const slip = slipOf(id);
      const line = contracts.lines.require(slip.line_id);
      const contract = contractOf(line["contract_id"] as string);
      const { objectId } = cards.keysOf(line["vehicle_id"] as string);
      const card = cards.profile(objectId);
      const out = contracts.handoverOf(slip.line_id, "out") as HandoverRow;
      const added = new Set(
        slip.kind === "out"
          ? []
          : damageOf(objectId, out, slip).added.map((mark) => mark.id)
      );
      const marks = services.cars.damage
        .list({ objectId: objectId as ObjectId, asOf: momentOf(slip) })
        .map((mark) => ({ ...mark, isNew: added.has(mark.id) }));
      const rows = damageRows(card.bodyType, marks);
      const isLast = contracts.lastLine(contract.id).id === slip.line_id;
      const differences =
        slip.kind === "in" && isLast && line["returned_at"] !== null
          ? compare(contract).differences.filter(
              ({ kind }) => kind !== "damage"
            )
          : [];
      const checklist = JSON.parse(slip.checklist_json) as {
        name: string;
        isThere: boolean;
      }[];
      return {
        company,
        ...firmOf(company),
        document: {
          title: `ARAÇ ${slip.kind === "out" ? "TESLİM" : "İADE"} BELGESİ`,
          subtitle: "",
        },
        copies: COPIES,
        code: contract.code,
        renter: personOf(
          record(CUSTOMER.id).get(contract.account_id) as RecordServiceRow
        ),
        vehicle: { plate: card.plate, title: `${card.make} ${card.model}` },
        at: momentText(slip.at),
        leftAt: slip.left_at === null ? "" : momentText(slip.left_at),
        place:
          slip.kind === "out" ? contract.pickup_place : contract.return_place,
        km: kmText(slip.km),
        level: `${String(slip.fuel_eighths)}/8`,
        clean: slip.clean === 1 ? "temiz" : "kirli",
        checklist: checklist
          .map(({ name, isThere }) => `${name}: ${isThere ? "var" : "yok"}`)
          .join(" · "),
        note: slip.note,
        sketch: damageSketchImage(card.bodyType, marks),
        damage: rows,
        isOut: slip.kind === "out",
        newDamage:
          rows
            .filter(({ isNew }) => isNew)
            .map(({ part, kind }) => `${part}: ${kind}`)
            .join(", ") || "yok",
        differences:
          differences
            .map(({ text: what, amount }) =>
              amount === null ? what : `${what} (${money(amount)})`
            )
            .join("; ") || "yok",
        own: ownInFull(contract),
        ownLabel: ownLabelOf(contract),
        held:
          deposits.heldOf({
            type: TRIP_RECORD_TYPES.contract,
            id: contract.id,
          }) || null,
        signature: slip.signature || null,
      };
    },
  });

  // --- What is told before the contract ----------------------------------------------------------
  const termsBefore = (isRegulated: boolean, isConsumer: boolean) =>
    numbered({
      isRegulated,
      isConsumer,
      isKasko: true,
      hasDeductible: false,
      graceMinutes: contracts.graceOf(),
    });
  outputs.register({
    code: "reservation-confirm",
    layouts: { A4: RESERVATION_FORM },
    title: (id) =>
      `Rezervasyon formu ${text(record(RESERVATION.id).get(id)?.["code"])}`,
    fileName: (id) => {
      const row = record(RESERVATION.id).get(id);
      return {
        of: text(row?.["contact_name"]),
        document: OUTPUT_NAMES["reservation-confirm"] as string,
        detail: text(row?.["code"]),
      };
    },
    // The paper of a reservation that ended or became a contract stays as it was; one opened again
    // has a new paper.
    frozen: (id) => {
      const row = record(RESERVATION.id).get(id);
      return row?.["is_open"] === false && String(row.version);
    },
    data: (id, company) => {
      const row = record(RESERVATION.id).get(id);
      if (row === null) throw tripError("NOT_FOUND", "Rezervasyon bulunamadı.");
      if (row["quoted_total"] === null)
        throw tripError(
          "INVALID",
          "Rezervasyonun fiyatı yok; Fiyatlar'a bu sınıfın fiyatını yazın."
        );
      const isRegulated = isReservationRegulated(world, row);
      const vehicleClass = classOf(world, row["vehicle_class"] as string);
      const { days } = bookedOf(row);
      const rent = row["quoted_gross"] as number;
      const columns = columnsOf(row);
      const limit = (vehicleClass["daily_km_limit"] ??
        setting("rental.dailyKmLimit")) as number;
      const paid = paidFor(world, id);
      return {
        company,
        ...firmOf(company),
        document: { title: "REZERVASYON FORMU", subtitle: "" },
        owner: ownerOf(isRegulated),
        code: row["code"],
        today: clock.today(),
        renter: {
          name: row["contact_name"],
          idNo: row["contact_id_no"],
          phone: row["phone"],
          email: row["contact_email"],
        },
        additionalDriver: row["additional_driver"],
        class: [
          vehicleClass["name"],
          labelOf(GEARS, vehicleClass["transmission"]).toLocaleLowerCase("tr"),
        ]
          .filter(Boolean)
          .join(", "),
        vehicle: row["vehicle"] === null ? "" : row["vehicle_name"],
        kmLimit: `günlük ${kmText(isRegulated ? Math.max(limit, minDailyKm(days)) : limit)} km`,
        from: momentText(row["pickup_at"] as string),
        to: momentText(row["return_at"] as string),
        pickupPlace: row["pickup_place"],
        returnPlace: row["return_place"],
        priceText: `kira ${String(days)} gün = ${money(rent)}`,
        discount: discountShown(row["quoted_total"] as number, {
          discount: discountOf(columns),
          amount: columns.discount_amount,
        }),
        total: row["quoted_total"],
        paid,
        hasPayment: paid > 0,
        deposit: depositText(
          askedDeposit({
            asked: (vehicleClass["deposit_amount"] ?? 0) as number,
            days,
            isRegulated,
            rent,
          })
        ),
        notes: [...(isRegulated ? RESERVATION_TERMS : []), ...PICKUP_TERMS],
        terms: termsBefore(isRegulated, isRegulated),
      };
    },
  });
  /** The same told of a contract made without a reservation (md. 10/2). */
  outputs.register({
    code: "pre-information",
    layouts: { A4: PRE_INFORMATION },
    title: (id) => `Ön bilgilendirme formu ${contractOf(id).code}`,
    fileName: (id) => ({
      of: plateOf(firstLine(id).vehicle_id),
      document: OUTPUT_NAMES["pre-information"] as string,
      detail: contractOf(id).code,
    }),
    data: (id, company) => {
      const contract = contractOf(id);
      const isRegulated = isUnderRegulation(contract);
      const { rent, days } = pricedAt(contract);
      const { price } = contract;
      const vehicleClass = classOf(world, price.vehicleClass);
      const row = record(CONTRACT.id).get(id) as RecordServiceRow;
      return {
        company,
        ...firmOf(company),
        document: { title: "ÖN BİLGİLENDİRME FORMU", subtitle: "" },
        owner: ownerOf(isRegulated),
        code: contract.code,
        today: clock.today(),
        renter: personOf(
          record(CUSTOMER.id).get(contract.account_id) as RecordServiceRow
        ),
        additionalDriver: contracts
          .driversOf(id)
          .filter(({ role }) => role === "additional")
          .map(({ contact_id: contact }) => driverName(world, contact))
          .join(", "),
        class: vehicleClass["name"],
        vehicle: `${text(row["plate"])} ${text(row["vehicle_name"])}`,
        kmLimit: kmLimitText(contract),
        from: momentText(contract.starts_at),
        to: momentText(contract.ends_at),
        pickupPlace: contract.pickup_place,
        returnPlace: contract.return_place,
        priceText: [
          contract.kind === "long_term"
            ? `aylık kira ${money(rent)}`
            : `kira ${String(days)} gün = ${money(rent)}`,
          ...price.extras.map(
            ({ name, amount }) =>
              `${name}: ${amount === 0 ? "bedelsiz" : money(amount)}`
          ),
        ].join("; "),
        discount: shownDiscount(contract),
        total: contract.total,
        paid: 0,
        hasPayment: false,
        deposit: depositText(
          depositAskedOf(world, contracts, contract),
          deposits.ofSource({ type: TRIP_RECORD_TYPES.contract, id })
        ),
        notes: PICKUP_TERMS,
        terms: numbered({
          isRegulated,
          isConsumer: contract.renter_is_consumer === 1,
          isKasko: contract.cover_kind === "kasko",
          hasDeductible: contract.cover_deductible > 0,
          graceMinutes: contracts.graceOf(),
        }),
      };
    },
  });
};

/** The letter of a fine's driver; written once its office is known (`charges.driverNotice`). */
const registerChargeOutputs = (
  world: TripWorld,
  contracts: Contracts,
  charges: Charges
): void => {
  const { cards, clock, outputs, record, services } = world;
  outputs.register({
    code: "driver-notice",
    layouts: { A4: DRIVER_NOTICE },
    title: (id) =>
      `Sürücü bildirim yazısı ${charges.need(id).document_no || momentText(charges.need(id).occurred_at)}`,
    fileName: (id) => {
      const row = charges.need(id);
      return {
        of: cards.profile(cards.keysOf(row.vehicle_id).objectId).plate,
        document: OUTPUT_NAMES["driver-notice"] as string,
        detail: row.document_no || row.occurred_at.slice(0, 10),
      };
    },
    data: (id, company) => {
      const row = charges.need(id);
      if (row.driver_notice_to === "" || row.line_id === null)
        throw tripError(
          "WRONG_STATUS",
          "Önce “Bildirim yazısı” ile kurumu yazın."
        );
      const contract = charges.contractOf(row.line_id);
      const out = contracts.handoverOf(row.line_id, "out") as HandoverRow;
      const back = contracts.handoverOf(row.line_id, "in");
      const [driver] = contracts.driversOf(contract.id);
      const renter = record(CUSTOMER.id).get(
        contract.account_id
      ) as RecordServiceRow;
      const { objectId } = cards.keysOf(row.vehicle_id);
      return {
        company,
        ...firmOf(company),
        document: { title: "SÜRÜCÜ BİLDİRİMİ", subtitle: "" },
        office: row.driver_notice_to,
        documentNo: row.document_no,
        plate: cards.profile(objectId).plate,
        at: momentText(row.occurred_at),
        place: row.place || "tutanakta yazılı",
        code: contract.code,
        from: momentText(out.at),
        to: momentText(back?.at ?? contract.ends_at),
        renter: {
          ...personOf(renter),
          licenceNo:
            driver !== undefined &&
            services.party.accounts.get(contract.account_id as AccountId)
              ?.contactId === driver.contact_id
              ? driver.licence_no
              : renter["licence_no"],
        },
        today: clock.today(),
      };
    },
  });
};

export { registerChargeOutputs, registerPrivacyOutput, registerRentalOutputs };
