import type { DataContext } from "@handijitcom/data/sqlite";
import { createAssetService } from "@handijitcom/domain-asset/sqlite";
import type { AssetService } from "@handijitcom/domain-asset/sqlite";
import { createAttachmentStore } from "@handijitcom/domain-attachment/sqlite";
import { BILLING_SCHEDULE_MOVEMENT_KINDS } from "@handijitcom/domain-billing-schedule";
import { createBillingScheduleService } from "@handijitcom/domain-billing-schedule/sqlite";
import type { BillingScheduleService } from "@handijitcom/domain-billing-schedule/sqlite";
import { SALES_INVOICE_TYPES } from "@handijitcom/domain-commercial-document";
import { createCommercialDocumentService } from "@handijitcom/domain-commercial-document/sqlite";
import type { CommercialDocumentService } from "@handijitcom/domain-commercial-document/sqlite";
import { createEmployeeService } from "@handijitcom/domain-employee/sqlite";
import type { EmployeeService } from "@handijitcom/domain-employee/sqlite";
import type { AccountId, Contact } from "@handijitcom/domain-party";
import { createPartyStore } from "@handijitcom/domain-party/sqlite";
import type { PartyStore } from "@handijitcom/domain-party/sqlite";
import { createPricingService } from "@handijitcom/domain-pricing/sqlite";
import { createProductService } from "@handijitcom/domain-product/sqlite";
import type { ProductService } from "@handijitcom/domain-product/sqlite";
import { createFollowupService } from "@handijitcom/domain-reminder/sqlite";
import type { FollowupService } from "@handijitcom/domain-reminder/sqlite";
import { createTreasuryService } from "@handijitcom/domain-treasury/sqlite";
import type { TreasuryService } from "@handijitcom/domain-treasury/sqlite";
import { createVehicleService } from "@handijitcom/domain-vehicle/sqlite";
import type { VehicleService } from "@handijitcom/domain-vehicle/sqlite";
import {
  PER_DAY,
  PRICE_DIMENSIONS,
  SETTING_DEFAULTS,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type {
  CompanyClock,
  EngineContext,
} from "@handijitcom/engine-kit/sqlite";

import type { TripHooks } from "./hooks";
import {
  createCardMove,
  foldCustomer,
  foldDrivers,
  foldShares,
  moveReferences,
  referencesTo,
} from "./merge";
import { TRIP_TABLES } from "./schema";

/** The engine's own columns that name a contact, and those that name an account. */
const CONTACT_REFERENCES = referencesTo(TRIP_TABLES, "party_contact");
const ACCOUNT_REFERENCES = referencesTo(TRIP_TABLES, "party_account");

/** The domain packages' services of one open file. */
type TripServices = {
  readonly party: PartyStore;
  readonly treasury: TreasuryService;
  readonly billingSchedule: BillingScheduleService;
  readonly documents: CommercialDocumentService;
  readonly followups: FollowupService;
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
  hooks: TripHooks
): TripServices => {
  const onEvent = events.emit;
  // Whose moments are business facts (a till's day): they read the company's moment, which a
  // sample moves to its past; every other row keeps the file's own stamp.
  const facts: DataContext = { ...data, now: clock.now };

  /** Every package in the chain that names a card: a new one is added here with its tables. */
  const moveCard = createCardMove(() => ({
    subjects: [assets, attachments, employee, followups, pricing, products],
    accounts: [treasury, documents, billingSchedule],
  }));

  const contactOf = (accountId: string): Contact =>
    party.contacts.get(
      (
        party.accounts.get(accountId as AccountId) as {
          contactId: Contact["id"];
        }
      ).contactId
    ) as Contact;

  const treasury = createTreasuryService(facts, {
    ledger: () => party.ledger,
    onEvent,
    requireReversalReason: true,
  });
  const followups = createFollowupService({ context: data, triggers: [] });
  const party = createPartyStore(data, {
    cash: treasury.cashBridge,
    kinds: BILLING_SCHEDULE_MOVEMENT_KINDS,
    onEvent,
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
    partyOf: (accountId) => {
      const contact = contactOf(accountId);
      return { ...contact, phone: contact.phoneE164 };
    },
    unpostedTypes: [...SALES_INVOICE_TYPES, "proforma"],
    onEvent,
  });
  const employee = createEmployeeService(data, {
    contacts: party.contacts,
    onEvent,
  });
  const products = createProductService(data, {
    flags: [PER_DAY],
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
    warnDays: SETTING_DEFAULTS["vehicles.docWarnDays"],
  });
  return {
    party,
    treasury,
    billingSchedule,
    documents,
    followups,
    employee,
    products,
    pricing,
    assets,
    cars,
    attachments,
  };
};

export type { TripServices };
export { createServices };
