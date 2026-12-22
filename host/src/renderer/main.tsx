import "@handijitcom/engine-trip-fleet-and-rental/styles.css";

import type { ProgramBridge } from "@handijitcom/app-kit";
import { tourTargets } from "@handijitcom/app-kit/react";
import { createClient } from "@handijitcom/electron/renderer";
import { TripProgram } from "@handijitcom/engine-trip-fleet-and-rental/react";
import type { TripProgramProps } from "@handijitcom/engine-trip-fleet-and-rental/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { PROGRAM } from "../../program";

/** A tour of the program's own, as a program on the engine writes one. */
const TOURS: NonNullable<TripProgramProps["tours"]> = [
  {
    id: "host",
    title: "Müsaitlik sorun",
    summary: "Telefonla soran müşteriye boş sınıfı ve fiyatı söyleyin.",
    steps: [
      {
        id: "ask",
        target: tourTargets.button("Müsaitlik sor"),
        title: "Müsaitlik sor",
        content: "Alış ve dönüşü yazın; boş sınıflar ve fiyatları görünür.",
        route: { view: "calendar" },
      },
    ],
  },
];

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <TripProgram
      program={PROGRAM}
      tours={TOURS}
      bridge={createClient() as unknown as ProgramBridge}
    />
  </StrictMode>
);
