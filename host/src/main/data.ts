// The host's data process (Electron's utility process).
import { serveDataProcess } from "@handijitcom/data/electron";
import { createTripDataHost } from "@handijitcom/engine-trip-fleet-and-rental/sqlite";

import { PROGRAM } from "../../program";

declare const __DOCUMENT_CSS__: string;

serveDataProcess(
  process.parentPort,
  createTripDataHost({ program: PROGRAM, stylesheet: __DOCUMENT_CSS__ })
);
