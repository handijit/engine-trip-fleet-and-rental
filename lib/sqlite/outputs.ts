import { periodFileDetail } from "@handijitcom/app-kit";
import {
  accountStatementData,
  accountStatementFile,
  accountStatementTemplate,
} from "@handijitcom/domain-party";
import { customerStatement } from "@handijitcom/domain-party/sqlite";
import type { AccountId } from "@handijitcom/domain-party";
import { damageRows, damageSketchImage } from "@handijitcom/domain-vehicle";
import type { ObjectId } from "@handijitcom/domain-asset";
import type { RecordServiceRow } from "@handijitcom/engine-kit";
import {
  CUSTOMER,
  OUTPUT_NAMES,
  SUPPLIER_KINDS,
  FUELS,
  GEARS,
  STOCK_VEHICLE,
  tripError,
  VEHICLE,
  VEHICLE_CLASS,
} from "@handijitcom/engine-trip-fleet-and-rental";

import type { Charges } from "./charges";
import type { Contracts } from "./contracts";
import type { Deals } from "./deals";
import { money } from "./money";
import { labelOf, paintText } from "./modules/stock";
import { registerBillingOutputs } from "./outputs-billing";
import {
  registerAppraisalOutput,
  registerDealOutputs,
} from "./outputs-gallery";
import {
  registerChargeOutputs,
  registerPrivacyOutput,
  registerRentalOutputs,
} from "./outputs-rental";
import { statementSources } from "./statement";
import {
  CONSIGNMENT_SLIP,
  PLATE_LABEL,
  PRICE_CARD,
  SMALL_PLATE_LABEL,
  VEHICLE_CARD,
} from "./templates";
import type { TripWorld } from "./world";

type Params = Readonly<Record<string, unknown>>;

const text = (value: unknown): string => String(value ?? "");
/** What the user wrote, or that nothing was said: never a "no" the user did not write. */
const said = (value: unknown): string => text(value) || "Belirtilmedi";
const kmText = (value: unknown): string =>
  typeof value === "number" ? `${value.toLocaleString("tr")} km` : "";

/** The engine's printed outputs (engine document section 6.4), each with what it reads. */
const registerOutputs = (
  world: TripWorld,
  {
    charges,
    contracts,
    deals,
  }: {
    readonly charges: Charges;
    readonly contracts: Contracts;
    readonly deals: Deals;
  }
): void => {
  const { clock, outputs, program, services, setting } = world;
  const need = (record: string, id: string, message: string) => {
    const row = world.record(record).get(id);
    if (row === null) throw tripError("NOT_FOUND", message);
    return row;
  };
  const heading = (title: string, subtitle = "") => ({
    document: { title: title.toLocaleUpperCase("tr-TR"), subtitle },
  });

  if (program.isModuleOn("party")) {
    const statementOf = (id: string, { from, to }: Params) => {
      const customer = need(CUSTOMER.id, id, "Müşteri bulunamadı.");
      return {
        statement: customerStatement(
          {
            ledger: services.party.ledger,
            sources: statementSources(world),
          },
          id as AccountId,
          {
            ...(typeof from === "string" ? { from } : {}),
            ...(typeof to === "string" ? { to } : {}),
          }
        ),
        customer: {
          name: customer["name"] as string,
          phone: customer["phone"] as string | null,
          taxNumber: (customer["tax_number"] ?? null) as string | null,
          address: (customer["address"] ?? null) as string | null,
        },
        isSupplier: SUPPLIER_KINDS.includes(customer["kind"] as string),
        today: clock.today(),
      };
    };
    outputs.register({
      code: "account-statement",
      layouts: {
        A4: accountStatementTemplate({
          supplierLabel: "Hesap sahibi",
          aboutLabel: "Plaka",
        }),
      },
      fileName: (id, { from, to }) => ({
        of: text(need(CUSTOMER.id, id, "Müşteri bulunamadı.")["name"]),
        document: OUTPUT_NAMES["account-statement"] as string,
        // Its days; every day's statement has the day it was taken on.
        detail: periodFileDetail(
          {
            from: (from ?? null) as string | null,
            to: (to ?? null) as string | null,
          },
          clock.today()
        ),
      }),
      data: (id, company, params) => ({
        company,
        ...accountStatementData(statementOf(id, params)),
      }),
      excel: (id, params) => ({
        tables: accountStatementFile({
          ...statementOf(id, params),
          aboutLabel: "Plaka",
        }).tables,
      }),
    });
  }

  if (program.isModuleOn("party")) registerPrivacyOutput(world);
  if (program.isModuleOn("billing")) registerBillingOutputs(world);
  if (program.isModuleOn("rental")) registerRentalOutputs(world, contracts);
  if (program.isModuleOn("charges"))
    registerChargeOutputs(world, contracts, charges);

  if (program.isModuleOn("stock")) registerAppraisalOutput(world);
  if (program.isModuleOn("deals")) registerDealOutputs(world, deals);

  if (program.isModuleOn("vehicles")) {
    const vehicleOf = (id: string) =>
      need(VEHICLE.id, id, "Araç bulunamadı; silinmiş olabilir.");
    outputs.register({
      code: "vehicle-card",
      layouts: { A4: VEHICLE_CARD },
      title: (id) => `Araç kartı ${text(vehicleOf(id)["plate"])}`,
      fileName: (id) => ({
        of: text(vehicleOf(id)["plate"]),
        document: OUTPUT_NAMES["vehicle-card"] as string,
      }),
      data: (id, company) => {
        const row = vehicleOf(id);
        const { bodyType } = world.cards.profile(row["object_id"] as string);
        const marks = services.cars.damage.list({
          objectId: row["object_id"] as ObjectId,
          withClosed: false,
        });
        const vehicleClass = row["vehicle_class"] as string | null;
        return {
          company,
          ...heading("Araç kartı", text(row["plate"])),
          vehicle: {
            plate: row["plate"],
            title: `${text(row["make"])} ${text(row["model"])}`,
            year: text(row["model_year"]),
            vin: row["vin"],
            color: row["color"],
            drive: [
              labelOf(FUELS, row["fuel"]),
              labelOf(GEARS, row["transmission"]),
            ]
              .filter(Boolean)
              .join(", "),
            km: kmText(row["km"]),
            class:
              vehicleClass === null
                ? ""
                : world.record(VEHICLE_CLASS.id).get(vehicleClass)?.["name"],
            tag: row["hgs_tag_no"],
            inspection: row["inspection_on"],
            insurance: row["insurance_on"],
            casco: row["casco_on"],
          },
          sketch: damageSketchImage(bodyType, marks),
          damage: damageRows(bodyType, marks),
        };
      },
    });
    /** A plate's label, for a vehicle of the fleet or of the stock. */
    outputs.register({
      code: "plate-label",
      layouts: { "60x40": PLATE_LABEL, "40x30": SMALL_PLATE_LABEL },
      title: (_id, _params, { plate }) => `Plaka etiketi ${text(plate)}`,
      fileName: (_id, _params, { plate }) => ({
        of: text(plate),
        document: OUTPUT_NAMES["plate-label"] as string,
      }),
      data: (id) => {
        const row =
          world.record(VEHICLE.id).get(id) ??
          (program.isModuleOn("stock")
            ? world.record(STOCK_VEHICLE.id).get(id)
            : null);
        if (row === null) throw tripError("NOT_FOUND", "Araç bulunamadı.");
        return { plate: row["plate"], title: row["title"] };
      },
    });
  }

  if (program.isModuleOn("stock")) {
    const stockOf = (id: string): RecordServiceRow =>
      need(STOCK_VEHICLE.id, id, "Stok araç bulunamadı; silinmiş olabilir.");
    const paintOf = (row: RecordServiceRow): string =>
      paintText(world, row["object_id"] as string) || "Belirtilmedi";
    const licenceNo = (): string => setting<string>("company.licenceNo");

    outputs.register({
      code: "price-card",
      layouts: { A5: PRICE_CARD },
      title: (id) => `Taşıt tanıtım kartı ${text(stockOf(id)["plate"])}`,
      fileName: (id) => ({
        of: text(stockOf(id)["plate"]),
        document: OUTPUT_NAMES["price-card"] as string,
      }),
      data: (id, company) => {
        const row = stockOf(id);
        if (row["list_price"] === null)
          throw tripError(
            "INVALID",
            "Tanıtım kartında fiyat yazar; önce liste fiyatını girin."
          );
        return {
          company,
          ...heading("Taşıt tanıtım kartı"),
          licenceNo: licenceNo(),
          vehicle: {
            title: [row["make"], row["model"], row["trim_level"]]
              .filter(Boolean)
              .join(" "),
            line: [row["vehicle_kind"], row["equipment"]]
              .filter(Boolean)
              .join(" · "),
            plate: row["plate"],
            year: text(row["model_year"]),
            vinEnd: text(row["vin"]).slice(-6),
            fuel: labelOf(FUELS, row["fuel"]),
            km: kmText(row["km"]),
            warranty: said(row["warranty_left"]),
            paint: paintOf(row),
            damage: said(row["damage_record"]),
            restriction: said(row["restriction"]),
            price: money(row["list_price"] as number),
          },
        };
      },
    });
    outputs.register({
      code: "consignment-slip",
      layouts: { A4: CONSIGNMENT_SLIP },
      title: (id) => `Taşıt teslim belgesi ${text(stockOf(id)["plate"])}`,
      fileName: (id) => ({
        of: text(stockOf(id)["plate"]),
        document: OUTPUT_NAMES["consignment-slip"] as string,
      }),
      // Its record no longer changes once the vehicle has left: nor does its paper. A vehicle that
      // came back from a sale and leaves again has a new one.
      frozen: (id) => {
        const { left_on: leftOn, version } = stockOf(id);
        return leftOn !== null && String(version);
      },
      data: (id, company) => {
        const row = stockOf(id);
        if (row["ownership"] !== "consignment")
          throw tripError(
            "WRONG_STATUS",
            "Taşıt teslim belgesi yalnız konsinye araç için basılır."
          );
        const owner = need(
          CUSTOMER.id,
          row["consignor"] as string,
          "Aracın sahibi bulunamadı."
        );
        return {
          company,
          ...heading("Taşıt teslim belgesi"),
          licenceNo: licenceNo(),
          copies: ["Araç sahibinin nüshası", "İşletmenin nüshası"],
          today: clock.today(),
          owner: {
            name: owner["name"],
            idNo: owner["id_no"] ?? owner["tax_number"],
            phone: owner["phone"],
            address: [owner["address"], owner["district"], owner["city"]]
              .filter(Boolean)
              .join(", "),
          },
          vehicle: {
            plate: row["plate"],
            title: [
              row["make"],
              row["model"],
              row["trim_level"],
              row["model_year"],
            ]
              .filter(Boolean)
              .join(" "),
            vin: row["vin"],
            registration: row["registration_no"],
            km: kmText(row["km_at_intake"]),
            paint: paintOf(row),
            statement: said(row["owner_statement"]),
            restriction: said(row["restriction"]),
          },
          price: money(row["consignor_price"] as number),
          until: row["consigned_until"],
        };
      },
    });
  }
};

export { registerOutputs };
