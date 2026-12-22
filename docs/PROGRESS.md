# Progress of engine-trip-fleet-and-rental

Deleted when the engine is ready for its first release. The contract is program-docs
`engines/engine-trip-fleet-and-rental-doc.md`, the screens `ux/trip-fleet-and-rental.md`.

## Done

`core`, `party`, `vehicles`, `rates`, `attachments`, `upkeep`, the vehicle part of `stock` (card,
costs, interests, listing, introduction card, consignment slip) and the share of `outputs`,
`dashboard`, `transfer`, `sample` and `shell` these need: records, operations, screens. Every
table of section 3.1 and the domain packages' chain are in the first migration. The rules of
availability, extension, driver eligibility, days, late return and the casco deductible are pure
functions with their tests; no screen reaches them yet.

## Hooks the next modules plug into

- `hooks` of the world: `todayItems`, `todayFigures` (Bugün), `events` (`trip.stock.changed` for the
  wanted list, `trip.customer.merged`).
- `fleet.planOf(class, range)` and `linesOf(vehicle, range)`: what `checkAvailability`,
  `freeVehicles` and `checkExtension` read; the tables they read are the contract's own.
- `quoteRental` (`rates.quote`): the answer is what `price_json` keeps.
- `setPayable` (`lib/sqlite/account.ts`): one live credit per source; a debt goes through
  `ledger.setSourceDebt`.
- `STATEMENT_SOURCES` (`lib/sqlite/outputs.ts`): how a source is named on a statement.
- The world already opens `documents`, `treasury`, `billingSchedule` and `employee`; no operation
  or screen reaches them yet.

## Next, in this order

1. `billing`: collection, deposit, invoice, the closing of the day (as engine-salon has the till);
   then an expense and a purchase are paid from the till, where they are only owed today. The lock
   of a closed day also goes to `createEngineDataHost({ beforeWrite })`, else "Geri al" gets round
   it; its test: an undo in a closed day is refused.
2. `rental`: reservation → contract → handover → return, with the calendar over `fleet.planOf`; the
   handover's signature is an attachment (`signature_file_id` names its document), so that the
   backup has it.
3. `charges` (the HGS and fine files), then `messaging`, `appraisals`, `wanted`, `deals`, `staff`.
4. With `rental` and `deals`: the vehicles' profit report. With `messaging`: the scheduled reminders
   of papers and upkeep; today they are derived when Bugün is read.

## Volume

`VOLUME=1 npx vitest run volume`: 300 vehicles, 100,000 contracts, 20,000 cards of stock, 5,000
customers. The limits are in the test, held by the middle of three reads.

| Read                                          | Middle               | Limit    |
| --------------------------------------------- | -------------------- | -------- |
| search: a plate / a name / a phone / a model  | 94 / 74 / 65 / 85 ms | 150 ms   |
| calendar, 31 days of every class              | 31 ms                | 300 ms   |
| vehicles / stock / stock searched / customers | 42 / 40 / 49 / 26 ms | 300 ms   |
| a vehicle                                     | 0.3 ms               | 100 ms   |
| today                                         | 270 ms               | 1,000 ms |
| stock report                                  | 55 ms                | 2,000 ms |

1,000 customers imported among 5,000: 64 to 134 s, by how busy the machine is. The time is domain-party's and engine-kit's: each row's
matching lists the cards, and `get` finds a card by an expression no index holds, a scan each.

## Screens

`npx playwright test --config host/playwright.config.ts qa`: the tour of every screen, tab and dialog
in both themes and the size set, every button in groups of five screens, and the read-only program.

## Pitfalls

- A write's button is `WriteButton` or carries `isWrite`; `host/tests/shell.e2e.ts` lists them all in
  a program without a valid license: add the new ones there.
- domain-party reads a card's kind back from what only one kind has: see `kinds` in
  `lib/sqlite/modules/party.ts` before adding one.
- A form is keyed by its loaded data, never by the counter that asks for the load: the data comes
  later than the counter (`PricesPage`).
- The attachments' module names its own files to the backup; a table of the engine's own that keeps
  files must too (`defineEngineModule({ files })`). `__tests__/scenarios/backup.test.ts` guards it.
- The SQL of the first migration may change until 1.0.0; a data file of an older build is then
  thrown away.
