import { randomUUID } from "node:crypto";

import { createTestWorld } from "@handijitcom/engine-trip-fleet-and-rental/testing";
import type {
  TestWorld,
  TestWorldOptions,
} from "@handijitcom/engine-trip-fleet-and-rental/testing";
import type { TripWorld } from "@handijitcom/engine-trip-fleet-and-rental/sqlite";
import { expect, onTestFinished } from "vitest";

import { isDayTold } from "./today-line";
import type { TodayLine } from "./today-line";

type Row = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly version: number;
};
type Values = Readonly<Record<string, unknown>>;

const DAY = "2026-12-22";
const DAY_MS = 86_400_000;

/** An amount in kuruş. */
const tl = (lira: number): number => Math.round(lira * 100);
/** A unit price, in ten-thousandths. */
const price = (lira: number): number => Math.round(lira * 10_000);

/** A company to test: the engine over a file, a clock to move and short ways to its records. */
const openTrip = (options: TestWorldOptions = {}) => {
  // Midday in Istanbul: 22 December 2026, 12:00.
  const clock = { now: Date.parse(`${DAY}T09:00:00Z`) };
  let engine: TripWorld | undefined;
  const world: TestWorld = createTestWorld({
    // Every row a moment of its own, as in life.
    now: () => clock.now++,
    ...options,
    sector: {
      ...options.sector,
      operations: (opened) => {
        engine = opened;
        return options.sector?.operations?.(opened) ?? {};
      },
    },
  });
  onTestFinished(world.close);
  const { call } = world;

  const add = (channel: string, values: Values): Row =>
    call<Row>(`${channel}:save`, { ...values });
  const get = (channel: string, id: string): Row =>
    call<Row>(`${channel}:get`, id);
  const change = (channel: string, row: Row, values: Values): Row => {
    const { version } = get(channel, row.id);
    return call<Row>(`${channel}:save`, { id: row.id, version, ...values });
  };
  const list = (channel: string, query: Values = {}) =>
    call<{ rows: Row[]; total: number }>(`${channel}:list`, query);
  const remove = (channel: string, row: Row): string | undefined =>
    world.refusal(`${channel}:remove`, {
      id: row.id,
      version: get(channel, row.id).version,
    });

  let count = 0;
  const customer = (name: string, more: Values = {}): Row =>
    add("party.account", {
      name,
      phone: `0532 ${String(1_550_000 + ++count).replace(/^(\d{3})(\d{2})(\d{2})$/, "$1 $2 $3")}`,
      ...more,
    });
  const vehicleClass = (name: string, more: Values = {}): Row =>
    add("rates.vehicle-class", { code: name.slice(0, 3), name, ...more });
  const plate = (): string => `34 KRL ${String(100 + ++count)}`;
  const vehicle = (kind: Row, more: Values = {}): Row =>
    add("vehicles.vehicle", {
      plate: plate(),
      make: "Renault",
      model: "Clio",
      vehicle_class: kind.id,
      ...more,
    });
  const stock = (more: Values = {}): Row =>
    add("stock.vehicle", {
      plate: plate(),
      make: "Fiat",
      model: "Egea",
      acquired_on: DAY,
      purchase_price: tl(500_000),
      ...more,
    });
  const setting = (key: string, value: unknown): void => {
    const [kept] = Object.values(
      call<Record<string, { version?: number }>>("core.settings.get", {
        keys: [key],
      })
    );
    call("core.settings.save", {
      key,
      value,
      ...(kept?.version ? { version: kept.version } : {}),
    });
  };
  const balance = (who: Row): number =>
    call<{ balance: number }>("party.account.state", { customer: who.id })
      .balance;
  const print = (output: string, record: string, layout?: string) =>
    call<{ html: string; title?: string; widthMm: number }>("outputs.render", {
      output,
      record,
      ...(layout === undefined ? {} : { layout }),
    });
  /** The text of a printout, its spaces as one. */
  const text = (html: string): string =>
    html
      .replace(/<style[\s\S]*?<\/style>/gu, "")
      .replace(/<svg[\s\S]*?<\/svg>/gu, "")
      .replace(/<[^>]+>/gu, " ")
      .replace(/\s+/gu, " ")
      .trim();
  /** Bugün as its page reads it; no line of any test is late or coming near without a day. */
  const today = () => {
    const read = call<{
      day: string;
      figures: Record<string, number>;
      items: TodayLine[];
      total: number;
    }>("dashboard.today");
    expect(read.items.filter((item) => !isDayTold(item))).toEqual([]);
    return read;
  };

  return {
    ...world,
    world,
    add,
    balance,
    change,
    clock,
    customer,
    days: (many: number) => {
      clock.now += many * DAY_MS;
    },
    /** The open file's services, for what only a later module does. */
    engine: () => engine as TripWorld,
    get,
    list,
    print,
    remove,
    setting,
    stock,
    text,
    today,
    vehicle,
    vehicleClass,
  };
};

type Trip = ReturnType<typeof openTrip>;

/** Writes a row of a table whose operations a later module brings. */
const insert = (trip: Trip, table: string, values: Values): string => {
  const { data } = trip.engine();
  const id = randomUUID();
  const now = data.now();
  const row = { id, created_at: now, updated_at: now, ...values };
  data.db
    .prepare(
      `INSERT INTO ${table} (${Object.keys(row).join(", ")})
       VALUES (${Object.keys(row)
         .map(() => "?")
         .join(", ")})`
    )
    .run(...(Object.values(row) as string[]));
  return id;
};

/** A contract as the rental module will write it. */
const contract = (
  trip: Trip,
  renter: Row,
  vehicle: Row,
  more: Values = {}
): string =>
  insert(trip, "trip_rental_contract", {
    code: `K${randomUUID().slice(0, 8)}`,
    code_key: randomUUID().slice(0, 8),
    account_id: renter.id,
    vehicle_id: vehicle.id,
    kind: "short",
    renter_is_consumer: 1,
    cover_kind: "kasko",
    cover_deductible: 0,
    status: "open",
    starts_at: "2026-12-20T10:00",
    ends_at: "2026-12-24T10:00",
    km_limit_mode: "unlimited",
    price_json: "{}",
    total: 0,
    ...more,
  });

/** A vehicle rented out or promised, as the rental module will write it. */
const rent = (
  trip: Trip,
  vehicle: Row,
  [starts_at, ends_at]: readonly [string, string],
  status = "reserved"
): string =>
  insert(trip, "trip_rental_line", {
    contract_id: contract(trip, trip.customer("Kiracı"), vehicle, {
      starts_at,
      ends_at,
    }),
    vehicle_id: vehicle.id,
    starts_at,
    ends_at,
    status,
  });

/** A file kept beside a record, as main's attachment service writes it. */
const attach = (
  trip: Trip,
  entity_type: string,
  entity_id: string,
  category: string,
  more: Values = {}
): string =>
  insert(trip, "attachment_document", {
    entity_type,
    entity_id,
    category,
    title: category,
    file_name: "belge.pdf",
    ...more,
  });

export type { Row, Trip, Values };
export { attach, contract, DAY, insert, openTrip, rent, price, tl };
