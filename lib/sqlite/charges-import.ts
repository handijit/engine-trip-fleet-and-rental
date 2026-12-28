import { parseKurus } from "@handijitcom/app-kit";
import type {
  ColumnMapping,
  ImportField,
  ImportProfileSettings,
  WireCell,
} from "@handijitcom/data";
import {
  carryMapping,
  missingRequired,
  suggestMapping,
  toImportProfile,
} from "@handijitcom/data";
import { createImportProfiles } from "@handijitcom/data/sqlite";
import { formatPlate, plateKey } from "@handijitcom/domain-vehicle";
import { stayAt } from "@handijitcom/engine-trip-fleet-and-rental";
import type { Stay } from "@handijitcom/engine-trip-fleet-and-rental";
import { parseDateTr } from "@handijitcom/tr";

import type { TripWorld } from "./world";

/** What a file of the road brings: the toll account's passages, or a list of fines. */
type RoadFile = "fine" | "toll";

const field = (
  key: string,
  label: string,
  required: boolean,
  aliases: readonly string[],
  type: ImportField["type"] = "text"
): ImportField => ({ key, label, type, required, aliases });

const PLATE = field("plate", "Plaka", true, [
  "plaka no",
  "araç plakası",
  "araç plaka",
  "plaka numarası",
]);
/** The columns a file may have, by what it is; the time stands beside its day or in it. */
const ROAD_FIELDS: Readonly<Record<RoadFile, readonly ImportField[]>> =
  Object.freeze({
    toll: [
      PLATE,
      field("at", "Geçiş tarihi", true, [
        "tarih",
        "işlem tarihi",
        "geçiş zamanı",
        "çıkış tarihi",
        "tarih saat",
      ]),
      field("time", "Saat", false, ["geçiş saati", "çıkış saati"]),
      field("from", "Giriş yeri", false, [
        "giriş istasyonu",
        "giriş gişesi",
        "giriş",
      ]),
      field("place", "Çıkış yeri", false, [
        "çıkış istasyonu",
        "çıkış gişesi",
        "geçiş yeri",
        "istasyon",
        "gişe",
        "tesis",
        "çıkış",
        "yer",
      ]),
      field(
        "amount",
        "Tutar",
        true,
        ["geçiş ücreti", "geçiş tutarı", "ücret", "işlem tutarı"],
        "money"
      ),
      field("documentNo", "Belge no", false, ["işlem no", "referans no"]),
    ],
    fine: [
      PLATE,
      field("at", "Ceza tarihi", true, [
        "tarih",
        "ihlal tarihi",
        "tutanak tarihi",
        "düzenleme tarihi",
      ]),
      field("time", "Saat", false, ["ihlal saati", "ceza saati"]),
      field("documentNo", "Tutanak no", true, [
        "ceza no",
        "seri sıra no",
        "tutanak seri sıra no",
        "belge no",
      ]),
      field("place", "Yer", false, ["ihlal yeri", "ceza yeri", "il"]),
      field("amount", "Tutar", true, ["ceza tutarı", "ceza miktarı"], "money"),
      field("notifiedOn", "Tebliğ günü", false, ["tebliğ tarihi", "tebliğ"]),
      field("dueOn", "Son gün", false, ["son ödeme tarihi", "vade"]),
      field("note", "Açıklama", false, ["madde", "ceza maddesi", "not"]),
    ],
  });
const PROFILE_NAMES: Readonly<Record<RoadFile, string>> = {
  toll: "HGS dökümü",
  fine: "Ceza listesi",
};

type RoadRequest = {
  readonly file: RoadFile;
  readonly headers: readonly string[];
  readonly rows: readonly (readonly WireCell[])[];
  /** The file's row number of the first of `rows`. */
  readonly firstRow: number;
  /** The columns the user chose; without them those of the last file, else a guess. */
  readonly mapping?: ColumnMapping | undefined;
};

/** What becomes of a row of the file. */
type RoadState = "duplicate" | "failed" | "matched" | "office";
type RoadRow = {
  readonly row: number;
  readonly state: RoadState;
  /** Why a row is not taken. */
  readonly text: string;
  readonly plate: string;
  readonly at: string;
  readonly amount: number;
  readonly place: string;
  readonly renter: string;
  /** The row as it is written; null for one that is not taken. */
  readonly values: Readonly<Record<string, unknown>> | null;
};

const MOMENT =
  /^(\d{4}-\d{2}-\d{2}|\d{1,2}[./]\d{1,2}[./]\d{4})[T ]*(?:(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?.*)?$/u;
const TIME = /^(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?/u;

/** A day as a file writes it, `12.3.2026` or ISO, its time left out; null when it is none. */
const dayOf = (cell: string): string | null => {
  const text = MOMENT.exec(cell)?.[1] ?? "";
  if (/^\d{4}-\d{2}-\d{2}$/u.test(text)) return text;
  if (parseDateTr(text) === undefined) return null;
  const [day = "", month = "", year = ""] = text.split(/[./]/u);
  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
};

/** A moment as a file writes it, with its seconds beside; null when a part of it is missing. */
const momentOf = (
  text: string,
  time: string
): { readonly at: string; readonly seconds: string } | null => {
  const parts = MOMENT.exec(text);
  const day = dayOf(text);
  // A file without seconds is the same passage as one that writes them as nought.
  const [, hour, minute, seconds = "00"] =
    TIME.exec(time) ??
    (parts?.[2] === undefined
      ? []
      : ["", parts[2], parts[3] as string, parts[4]]);
  if (day === null || hour === undefined || Number(hour) > 23) return null;
  return { at: `${day}T${hour.padStart(2, "0")}:${minute as string}`, seconds };
};

/** A stay of a vehicle with a renter, by the renter's name. */
type NamedStay = Stay & { readonly renter: string };
type RoadImport = {
  readonly staysOf: (vehicle: string) => NamedStay[];
  /** The rows of a file with what becomes of each; none while a needed column is not chosen. */
  readonly preview: (request: RoadRequest) => {
    readonly mapping: ColumnMapping;
    readonly missing: readonly string[];
    readonly rows: RoadRow[];
  };
  /** The columns of this file are those of the next one. */
  readonly remember: (request: RoadRequest, mapping: ColumnMapping) => void;
};

/** Which column is which field, whatever order they were chosen in. */
const columnsOf = ({ mapping }: ImportProfileSettings): string =>
  JSON.stringify(Object.entries(mapping).sort());

/** Reads the road's files: which column is what, whose each row is, and what is in it already. */
const createRoadImport = ({ cards, data }: TripWorld): RoadImport => {
  const profiles = createImportProfiles(data);
  const kindOf = (file: RoadFile): string => `charges.${file}`;

  const mappingOf = ({
    file,
    headers,
    mapping,
  }: RoadRequest): ColumnMapping => {
    const fields = ROAD_FIELDS[file];
    if (mapping !== undefined) return mapping;
    const [profile] = profiles.list(kindOf(file));
    return profile === undefined
      ? suggestMapping(headers, fields)
      : carryMapping(profile.settings.mapping, headers, fields);
  };
  /** The columns of this file are those of the next one. */
  const remember = (file: RoadFile, settings: ImportProfileSettings): void => {
    const [profile] = profiles.list(kindOf(file));
    if (profile === undefined)
      profiles.save({
        kind: kindOf(file),
        name: PROFILE_NAMES[file],
        settings,
      });
    else if (columnsOf(profile.settings) !== columnsOf(settings))
      profiles.update(profile.id, profile.version, { settings });
  };

  const staysOf = (vehicle: string): NamedStay[] =>
    data.db
      .prepare(
        `SELECT l.id AS line, h.at AS "from", l.returned_at AS "to", c.name AS renter
         FROM trip_rental_line l
         JOIN trip_handover h ON h.line_id = l.id AND h.kind = 'out' AND h.deleted_at IS NULL
         JOIN trip_rental_contract t ON t.id = l.contract_id
         JOIN party_account a ON a.id = t.account_id JOIN party_contact c ON c.id = a.contact_id
         WHERE l.vehicle_id = ? AND l.deleted_at IS NULL ORDER BY h.at DESC`
      )
      .all(vehicle) as NamedStay[];

  const read = (request: RoadRequest, mapping: ColumnMapping): RoadRow[] => {
    const { file, rows, firstRow } = request;
    const vehicles = new Map<
      string,
      { id: string; stays: NamedStay[] } | null
    >();
    const vehicleOf = (plate: string) => {
      const key = plateKey(plate);
      const known = vehicles.get(key);
      if (known !== undefined) return known;
      const id = key === "" ? null : (cards.byPlate(plate)?.vehicleId ?? null);
      const found = id === null ? null : { id, stays: staysOf(id) };
      vehicles.set(key, found);
      return found;
    };
    const kept = data.db.prepare(
      "SELECT 1 FROM trip_chargeback WHERE source_hash = ? AND deleted_at IS NULL"
    );
    const inFile = new Set<string>();

    return rows.flatMap((cells, index): RoadRow[] => {
      const cell = (key: string): WireCell => cells[mapping[key] ?? -1] ?? null;
      const text = (key: string): string => String(cell(key) ?? "").trim();
      if (cells.every((each) => String(each ?? "").trim() === "")) return [];
      const plate = text("plate");
      const moment = momentOf(text("at"), text("time"));
      const money = cell("amount");
      const amount =
        typeof money === "number"
          ? Math.round(money * 100)
          : (parseKurus(text("amount")) ?? 0);
      const documentNo = text("documentNo").slice(0, 60);
      const place = [text("from"), text("place")]
        .filter(Boolean)
        .join(" – ")
        .slice(0, 200);
      const vehicle = vehicleOf(plate);
      const row = {
        row: firstRow + index,
        plate: plate === "" ? "" : formatPlate(plate),
        at: moment?.at ?? text("at"),
        amount,
        place,
        renter: "",
      };
      const failed = (why: string): RoadRow[] => [
        { ...row, state: "failed", text: why, values: null },
      ];
      if (plate === "") return failed("Plaka yazılmamış");
      if (vehicle === null) return failed("Bu plakalı araç programda yok");
      if (moment === null) return failed("Tarih ya da saat okunamadı");
      if (amount <= 0) return failed("Tutar okunamadı");
      const notifiedOn = text("notifiedOn");
      const dueOn = text("dueOn");
      if ([notifiedOn, dueOn].some((day) => day !== "" && dayOf(day) === null))
        return failed("Tebliğ günü ya da son gün okunamadı");
      const hash = (
        file === "fine"
          ? ["fine", plateKey(plate), documentNo]
          : [
              "toll",
              plateKey(plate),
              moment.at,
              moment.seconds,
              String(amount),
              place,
              documentNo,
            ]
      ).join("|");
      if (inFile.has(hash) || kept.get(hash) !== undefined)
        return [
          { ...row, state: "duplicate", text: "Önce yazılmış", values: null },
        ];
      inFile.add(hash);
      const line = stayAt(vehicle.stays, moment.at);
      return [
        {
          ...row,
          state: line === null ? "office" : "matched",
          text: line === null ? "Araç ofisteydi" : "",
          renter:
            vehicle.stays.find((stay) => stay.line === line)?.renter ?? "",
          values: {
            kind: file === "fine" ? "traffic_fine" : "toll",
            vehicle_id: vehicle.id,
            occurred_at: moment.at,
            amount,
            place,
            document_no: documentNo,
            notified_on: dayOf(notifiedOn),
            due_on: dayOf(dueOn),
            note: text("note").slice(0, 500),
            source: "file",
            source_hash: hash,
            line_id: line,
            status: line === null ? "unmatched" : "matched",
          },
        },
      ];
    });
  };

  return {
    staysOf,
    preview: (request: RoadRequest) => {
      const mapping = mappingOf(request);
      const missing = missingRequired(mapping, ROAD_FIELDS[request.file]);
      return {
        mapping,
        missing,
        rows: missing.length > 0 ? [] : read(request, mapping),
      };
    },
    remember: (
      { file, headers }: RoadRequest,
      mapping: ColumnMapping
    ): void => {
      // A field left out is remembered so only where this file had a column for it; what this file
      // did not have, the next one may.
      const offered = suggestMapping(headers, ROAD_FIELDS[file]);
      const chosen = Object.fromEntries(
        Object.entries(mapping).filter(
          ([key, column]) => column !== null || offered[key] !== null
        )
      );
      remember(file, toImportProfile({ mapping: chosen, headers }));
    },
  };
};

export type { RoadRequest, RoadState };
export { createRoadImport, ROAD_FIELDS };
