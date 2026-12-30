import type { Kurus, Pct2 } from "@handijitcom/decimal";
import { readCompany } from "@handijitcom/data/sqlite";
import { createAssetService } from "@handijitcom/domain-asset/sqlite";
import type { AssetService } from "@handijitcom/domain-asset/sqlite";
import { createAttachmentStore } from "@handijitcom/domain-attachment/sqlite";
import { BILLING_SCHEDULE_MOVEMENT_KINDS } from "@handijitcom/domain-billing-schedule";
import { createBillingScheduleService } from "@handijitcom/domain-billing-schedule/sqlite";
import type { BillingScheduleService } from "@handijitcom/domain-billing-schedule/sqlite";
import { SALES_INVOICE_TYPES } from "@handijitcom/domain-commercial-document";
import {
  createCommercialDocumentService,
  createSalesInvoices,
} from "@handijitcom/domain-commercial-document/sqlite";
import type {
  CommercialDocumentService,
  SalesInvoices,
} from "@handijitcom/domain-commercial-document/sqlite";
import { COMMERCIAL_DOCUMENT_TABLES } from "@handijitcom/domain-commercial-document/sqlite";
import { createEmployeeService } from "@handijitcom/domain-employee/sqlite";
import type { EmployeeService } from "@handijitcom/domain-employee/sqlite";
import { createPartyStore } from "@handijitcom/domain-party/sqlite";
import type { PartyStore } from "@handijitcom/domain-party/sqlite";
import { createPricingService } from "@handijitcom/domain-pricing/sqlite";
import { createProductService } from "@handijitcom/domain-product/sqlite";
import type { ProductService } from "@handijitcom/domain-product/sqlite";
import {
  createFollowupService,
  createSqliteReminderStore,
  createTaskService,
} from "@handijitcom/domain-reminder/sqlite";
import type {
  FollowupService,
  TaskService,
} from "@handijitcom/domain-reminder/sqlite";
import { createTreasuryService } from "@handijitcom/domain-treasury/sqlite";
import type { TreasuryService } from "@handijitcom/domain-treasury/sqlite";
import { createVehicleService } from "@handijitcom/domain-vehicle/sqlite";
import type { VehicleService } from "@handijitcom/domain-vehicle/sqlite";
import {
  PER_DAY,
  PRICE_DIMENSIONS,
  SETTING_DEFAULTS,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type {
  CompanyClock,
  EngineContext,
} from "@handijitcom/engine-kit/sqlite";

import type { TripHooks } from "./hooks";
import { buyerOf, cardOf } from "./card-name";
import { contactUse } from "./customer-use";
import { factsOf } from "./facts";
import {
  createCardMove,
  foldCustomer,
  foldDrivers,
  foldShares,
  moveReferences,
  referencesTo,
} from "./merge";
import { TRIP_TABLE, TRIP_TABLES } from "./schema";

/** The till's count is asked about once it is this far off (1.000,00 TL). */
const LARGE_DIFFERENCE = 100_000 as Kurus;

/** The engine's own columns that name a contact, and those that name an account. */
const CONTACT_REFERENCES = referencesTo(TRIP_TABLES, "party_contact");
const ACCOUNT_REFERENCES = referencesTo(TRIP_TABLES, "party_account");

const CUSTOMER_HAS_MOVEMENTS = "Hesabında hareket olan müşteri silinmez.";

/** A wanted vehicle came in: its customer is told. */
const WANTED_TASK = "trip.wanted_match";

/** The domain packages' services of one open file. */
type TripServices = {
  readonly party: PartyStore;
  readonly treasury: TreasuryService;
  readonly billingSchedule: BillingScheduleService;
  readonly documents: CommercialDocumentService;
  /** The rental's and the sale's invoices: numbered, returned and, for a rental, GİB's file. */
  readonly invoices: SalesInvoices;
  readonly followups: FollowupService;
  /** The engine's own tasks: a customer to call about a vehicle that came in. */
  readonly tasks: TaskService;
  readonly employee: EmployeeService;
  readonly products: ProductService;
  readonly pricing: ReturnType<typeof createPricingService>;
  readonly assets: AssetService;
  readonly cars: VehicleService;
  readonly attachments: ReturnType<typeof createAttachmentStore>;
};

/** Makes the domain packages' services over the file, each told what the others need. */
const createServices = (
  { data, events }: EngineContext,
  clock: CompanyClock,
  hooks: TripHooks,
  {
    hasEInvoice,
    vatRate,
  }: {
    readonly hasEInvoice: boolean;
    /** The company's VAT rate now. */
    readonly vatRate: () => number;
  }
): TripServices => {
  const onEvent = events.emit;
  const facts = factsOf({ clock, data });

  /** Every package in the chain that names a card: a new one is added here with its tables. */
  const moveCard = createCardMove(() => ({
    subjects: [assets, attachments, employee, followups, pricing, products],
    accounts: [treasury, documents, billingSchedule],
  }));

  const treasury = createTreasuryService(facts, {
    ledger: () => party.ledger,
    onEvent,
    requireReversalReason: true,
    // What may be a slip of the hand is asked before it is written: more than is owed, a count that
    // is a thousand lira off; no money is written for a day to come.
    ask: {
      overDebt: true,
      largeDifference: LARGE_DIFFERENCE,
      futureDate: true,
    },
  });
  const followups = createFollowupService({ context: data, triggers: [] });
  const party = createPartyStore(data, {
    cash: treasury.cashBridge,
    kinds: BILLING_SCHEDULE_MOVEMENT_KINDS,
    onEvent,
    // The package's own sentences send to a passive card, which no screen here has.
    texts: {
      errors: {
        contactHasMovements: CUSTOMER_HAS_MOVEMENTS,
        accountHasMovements: CUSTOMER_HAS_MOVEMENTS,
      },
    },
    isContactInUse: (contact) => contactUse(data, contact),
    // What says a customer's name and moves with the card: found by its own words once it is back.
    tables: [TRIP_TABLE.reservation, COMMERCIAL_DOCUMENT_TABLES.document],
    onContactMerge: (from, to) => {
      moveCard("party.contact", from, to);
      foldDrivers(data, from, to);
      moveReferences(data, CONTACT_REFERENCES, from, to);
    },
    onAccountMerge: (from, to) => {
      moveCard("party.account", from, to);
      foldCustomer(data, from, to);
      foldShares(data, from, to);
      moveReferences(data, ACCOUNT_REFERENCES, from, to);
      hooks.events.emit({ type: "trip.customer.merged", from, to });
    },
  });
  const billingSchedule = createBillingScheduleService(data, {
    ledger: party.ledger,
    onEvent,
  });
  const documents = createCommercialDocumentService(data, {
    ledger: () => party.ledger,
    partyOf: (accountId) => buyerOf(cardOf({ party }, accountId)),
    unpostedTypes: [...SALES_INVOICE_TYPES, "proforma"],
    onEvent,
  });
  const invoices = createSalesInvoices(documents, {
    contactOf: (accountId) => buyerOf(cardOf({ party }, accountId)),
    company: () => readCompany(data),
    eInvoice: hasEInvoice,
  });
  const tasks = createTaskService({
    store: createSqliteReminderStore({ context: data }),
    taskKinds: [{ id: WANTED_TASK, singleOpen: true }],
    now: clock.now,
  });
  const employee = createEmployeeService(data, {
    contacts: party.contacts,
    onEvent,
  });
  const products = createProductService(data, {
    flags: [PER_DAY],
    companyRate: () => vatRate() as Pct2,
    onEvent,
  });
  const pricing = createPricingService(facts, {
    dimensions: PRICE_DIMENSIONS,
    onEvent,
  });
  const assets = createAssetService(facts, { onEvent });
  const attachments = createAttachmentStore(data);
  const cars = createVehicleService(facts, {
    asset: assets,
    // A slip that was signed or given to the renter says what it says: its marks no longer change.
    isDamageFinal: ({ type, id }) =>
      type === TRIP_RECORD_TYPES.handover &&
      data.db
        .prepare(
          "SELECT 1 FROM trip_handover WHERE id = ? AND deleted_at IS NULL AND (given_as <> '' OR signature <> '')"
        )
        .get(id) !== undefined,
    warnDays: SETTING_DEFAULTS["vehicles.docWarnDays"],
  });
  return {
    party,
    treasury,
    billingSchedule,
    documents,
    invoices,
    followups,
    tasks,
    employee,
    products,
    pricing,
    assets,
    cars,
    attachments,
  };
};

export type { TripServices };
export { createServices, WANTED_TASK };
