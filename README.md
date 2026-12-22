# @handijitcom/engine-trip-fleet-and-rental

The Sefer, filo ve kiralama engine of Han Dijit desktop programs. A program on it is a sector file and four
one-line entries; everything a user sees and every rule of the data comes from here.

| Entry         | Where it runs    | What it has                                                 |
| ------------- | ---------------- | ----------------------------------------------------------- |
| `.`           | everywhere       | `defineTripProgram`, records, words, channels, output names |
| `/sqlite`     | the data process | `createTripDataHost`, the migration chain                   |
| `/react`      | the page         | `TripProgram`, the whole program                            |
| `/main`       | the main process | `tripProgramOptions` for app-kit's `startProgram`           |
| `/preload`    | the preload      | `exposeTripProgramBridge`                                   |
| `/sample`     | data process     | `RENTAL_SAMPLE`, `GALLERY_SAMPLE`                           |
| `/testing`    | tests            | `createTestWorld`                                           |
| `/styles.css` | the page         | the one stylesheet a program imports                        |

`host/src` is a whole program on the engine and shows each entry's use.

## Commands

- `npm run dev`: the host program (every module on), its screens reloading as they change.
- `npm run verify`: lint, layers, types, tests at 100 %, build, build checks, sizes and the
  smoke test of the packed package.
- `npm run test:host`: the host built and driven in Electron: its tasks and the QA gates.
- `VOLUME=1 npx vitest run volume`: 100,000 contracts, 500,000 tolls and 20,000 cards of stock, each
  read held to its limit. By hand only.
- `npm run dist:dir`: the host as an installed program would be, in `host/dist` (not packed).

## When you change it

- A button that writes is a `WriteButton` or carries `isWrite`; `host/tests/shell.e2e.ts` lists them
  in a program without a valid license: add the new ones there.
- A table that keeps files names them to the backup (`defineEngineModule({ files })`);
  `__tests__/scenarios/backup.test.ts` guards it.
- A form is keyed by its loaded data, never by the counter that asks for the load.
- The general tour follows the program's own sidebar and the tasks every program shares have theirs
  (`lib/react/tours.ts`); a program writes the tours of its own tasks and gives them to
  `TripProgram tours`. "QA guided tours" walks each one: a step without its target fails.
- The SQL of the first migration may change until 1.0.0; a data file of an older build is then
  thrown away.

The version stays 0.x while the engine is written; a push to `master` is then verified and never
published. Version 1.0.0 is the first release.
