import "@handijitcom/engine-trip-fleet-and-rental/styles.css";

import type { ProgramBridge } from "@handijitcom/app-kit";
import { createClient } from "@handijitcom/electron/renderer";
import { TripProgram } from "@handijitcom/engine-trip-fleet-and-rental/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { PROGRAM } from "../../program";

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <TripProgram
      program={PROGRAM}
      bridge={createClient() as unknown as ProgramBridge}
    />
  </StrictMode>
);
