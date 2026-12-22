import {
  ENGINE_KIT_INTERNAL_CHANNELS,
  ENGINE_KIT_OPERATIONS,
  engineChannels,
} from "@handijitcom/engine-kit";
import type { ChannelAccess } from "@handijitcom/engine-kit";

import { RECORDS, SERVICE_RECORDS } from "./records";

/** The outputs main asks the data process for, never a page. */
const TRIP_OUTPUT_CHANNELS = Object.freeze([
  "outputs.render",
  "outputs.merge",
  "outputs.excel",
] as const);

/** The hand-written operations (engine document section 5.2), each with its access. */
const TRIP_OPERATIONS: Readonly<Record<string, ChannelAccess>> = Object.freeze({
  "party.duplicates.find": "read",
  "party.duplicates.merge": "write",
  "party.risk.flag": "write",
  "party.account.state": "read",
  "party.account.statement": "read",
  "party.account.debtors": "read",
  "billing.collect": "write",
  "billing.collect.reverse": "write",
  "billing.pay": "write",
  "billing.payment.detail": "read",
  "billing.deposit.take": "write",
  "billing.deposit.detail": "read",
  "billing.deposit.capture": "write",
  "billing.deposit.release": "write",
  "billing.deposit.refund": "write",
  "billing.deposit.reverse": "write",
  "billing.invoice.draft": "write",
  "billing.invoice.return": "write",
  "billing.invoice.issue": "write",
  "billing.invoice.detail": "read",
  "billing.invoice.eInvoice.check": "read",
  "billing.invoice.eInvoice": "read",
  "billing.invoice.eArchive.portal": "read",
  "billing.invoice.eDocument": "write",
  "treasury.session.read": "write",
  "treasury.session.close": "write",
  "treasury.session.list": "read",
  "vehicles.meter.record": "write",
  "vehicles.meter.confirm": "write",
  "vehicles.meter.void": "write",
  "vehicles.meter.history": "read",
  "vehicles.damage.read": "read",
  "vehicles.damage.mark": "write",
  "vehicles.damage.repair": "write",
  "vehicles.damage.reopen": "write",
  "vehicles.expense.reverse": "write",
  "vehicles.docs.due": "read",
  "upkeep.plan.list": "read",
  "upkeep.plan.set": "write",
  "upkeep.plan.remove": "write",
  "upkeep.due": "read",
  "upkeep.record": "write",
  "upkeep.send": "write",
  "upkeep.back": "write",
  "rental.availability.grid": "read",
  "rental.availability.check": "read",
  "rental.availability.ask": "read",
  "rental.eligibility.check": "read",
  "rental.reservation.confirm": "write",
  "rental.reservation.ending": "read",
  "rental.reservation.cancel": "write",
  "rental.reservation.noShow": "write",
  "rental.contract.preview": "read",
  "rental.contract.save": "write",
  "rental.contract.detail": "read",
  "rental.contract.cancel": "write",
  "rental.contract.close": "write",
  "rental.handover.out": "write",
  "rental.handover.in": "write",
  "rental.handover.sign": "write",
  "rental.swap": "write",
  "rental.longTerm.accrue": "write",
  "rental.return.compare": "read",
  "rental.return.close": "write",
  "rental.extend.preview": "read",
  "rental.extend": "write",
  "rental.notice.text": "read",
  "rental.notice.markManual": "write",
  "charges.import.preview": "read",
  "charges.import": "write",
  "charges.match": "write",
  "charges.charge": "write",
  "charges.driverNotice": "write",
  "charges.dispute": "write",
  "charges.waive": "write",
  "rates.tariff.read": "read",
  "rates.tariff.save": "write",
  "rates.tariff.publish": "write",
  "rates.tariff.discard": "write",
  "rates.tariff.raisePreview": "read",
  "rates.tariff.bulkRaise": "write",
  "rates.quote": "read",
  "rates.setup": "write",
  "stock.summary": "read",
  "stock.listing.text": "read",
  "stock.feed.export": "read",
  "stock.returnToOwner": "write",
  "stock.interest.add": "write",
  "stock.interest.list": "read",
  "dashboard.today": "read",
  "dashboard.report.list": "read",
  "dashboard.report.get": "read",
  "dashboard.report.page": "read",
});

/** The one channel of the attachments' page service: main answers it, the files are there. */
const ATTACHMENTS_CHANNEL = "attachments:call";

/** The data channel main's attachment service keeps its records over, never a page. */
const ATTACHMENT_RECORDS_CHANNEL = "attachment-records";

/** The engine's channels: the records', the shared operations and its own. */
const TRIP_CHANNELS = engineChannels({
  records: [...RECORDS, ...SERVICE_RECORDS],
  operations: { ...ENGINE_KIT_OPERATIONS, ...TRIP_OPERATIONS },
  internal: [
    ...ENGINE_KIT_INTERNAL_CHANNELS,
    ...TRIP_OUTPUT_CHANNELS,
    ATTACHMENT_RECORDS_CHANNEL,
  ],
});

export {
  ATTACHMENT_RECORDS_CHANNEL,
  ATTACHMENTS_CHANNEL,
  TRIP_CHANNELS,
  TRIP_OPERATIONS,
  TRIP_OUTPUT_CHANNELS,
};
