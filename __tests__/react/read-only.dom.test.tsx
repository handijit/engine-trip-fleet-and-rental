// A program whose license is over: what is read opens, what is a form does not.
import {
  defineTripProgram,
  MODULE_LIST,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { LICENSE_TEXTS } from "@handijitcom/license";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { PROGRAM } from "../../host/program";
import { TripProgram } from "../../lib/react/program";
import type { TripProgramProps } from "../../lib/react/program";
import { isWriteRoute } from "../../lib/react/routes";
import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";

const license = vi.hoisted(() => ({ status: "active" }));

// The frame around a program's screens: its updates and licence are other packages' screens.
vi.mock("@handijitcom/electron/renderer", () => ({
  syncTheme: () => () => undefined,
  updateClient: {},
}));
vi.mock("@handijitcom/electron/update-ui", () => ({
  UpdateGate: ({ children }: { children: ReactNode }) => children,
  UpdateBanner: () => null,
}));
vi.mock("@handijitcom/license/react", () => ({
  LicenseGate: ({ children }: { children: ReactNode }) => children,
  LicenseBanner: () => null,
  LicenseSettings: () => null,
  useLicense: () => license,
}));

afterEach(cleanup);

/** The whole program over the world's own channels. */
const start = async (
  status: string,
  program: TripProgramProps["program"] = PROGRAM
): Promise<void> => {
  license.status = status;
  const { world } = program.isModuleOn("rental")
    ? openRental({ program })
    : openGallery({ program });
  const answers: Readonly<Record<string, unknown>> = {
    "program:info": { name: "Program", version: "1.0.0", readOnly: false },
    "program:seen": ["first-run", "tour-offer"],
    "encryption:state": { status: "off" },
  };
  const bridge = {
    invoke: (channel: string, input: { channel: string; input: unknown }) =>
      Promise.resolve(
        channel === "program:invoke"
          ? world.answer(input.channel, input.input)
          : (answers[channel] ?? [])
      ),
  } as never;
  Object.assign(window, {
    desktop: {
      invoke: () => Promise.resolve(null),
      on: () => () => undefined,
      platform: "win32",
    },
  });
  render(<TripProgram program={program} bridge={bridge} />);
  await screen.findByRole("heading", { level: 1, name: "Bugün" });
};
const press = (key: string, more: KeyboardEventInit = {}): void => {
  fireEvent.keyDown(document.body, { key, ...more });
};

it("opens a new rental with Ctrl+N while it is licensed", async () => {
  await start("active");
  press("n", { ctrlKey: true });
  expect(await screen.findByTestId("rental-new")).toBeTruthy();
});

// Their buttons say "Araç değerlendir" and "Yeni arayış": the engine's own key knows both.
it("opens what the open list's button does with Ctrl+N where nothing is rented", async () => {
  const gallery = defineTripProgram({
    id: "galeri",
    name: "Galeri",
    glyph: "program-frame",
    modules: MODULE_LIST.filter(
      (module) =>
        !["rental", "reservations", "rates", "charges"].includes(module)
    ),
  });
  for (const [menu, heading] of [
    ["Alım ve takas", "Araç değerlendir"],
    ["Arayışlar", "Yeni arayış"],
  ] as const) {
    await start("active", gallery);
    fireEvent.click(screen.getByRole("link", { name: menu }));
    await screen.findByRole("heading", { level: 1, name: menu });
    press("n", { ctrlKey: true });
    expect(await screen.findByRole("heading", { name: heading })).toBeTruthy();
    cleanup();
  }
});

it("opens no form once the license is over, and still answers F2", async () => {
  await start("expired");
  press("n", { ctrlKey: true });
  await screen.findByText(LICENSE_TEXTS.readOnlyTooltip);
  expect(screen.queryByTestId("rental-new")).toBeNull();
  expect(screen.getByRole("heading", { level: 1, name: "Bugün" })).toBeTruthy();
  press("F2");
  expect(await screen.findByRole("dialog")).toBeTruthy();
});

it("locks the forms alone", () => {
  for (const route of [
    { view: "rental-new" },
    { view: "handover", id: "a", kind: "out" },
    { view: "charges-import" },
    { view: "stock-new" },
    { view: "import" },
    { view: "appraisal", id: null },
    { view: "appraisal", id: "a", isEditing: true },
    { view: "customers", isAdding: true },
    { view: "deals", isAdding: true },
    { view: "staff", isAdding: true },
    { view: "wanted", isAdding: true },
  ] as const)
    expect(isWriteRoute(route)).toBe(true);
  for (const route of [
    { view: "appraisal", id: "a" },
    { view: "customers" },
    { view: "deals" },
    { view: "return", id: "a" },
    { view: "rental", id: "a" },
    { view: "calendar", isAsking: true },
  ] as const)
    expect(isWriteRoute(route)).toBe(false);
});
