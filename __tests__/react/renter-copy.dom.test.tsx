// A slip printed or saved on the rental's page is given to the renter, and the page says so; one
// whose print was cancelled or failed is not.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { PROGRAM } from "../../host/program";
import { TripProgram } from "../../lib/react/program";
import { openRental } from "../support/rental";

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
  useLicense: () => ({ status: "active" }),
}));

afterEach(cleanup);

it("is given by what came out, and taken back", async () => {
  const rental = openRental({ program: PROGRAM });
  rental.prices([[rental.economy, [900, 900, 900, 900, 900]]]);
  const renter = rental.driver("Veli Kaya");
  const { id, code } = rental.save({
    customer: renter.id,
    drivers: [{ customer: renter.id }],
  });
  rental.out(id);
  const givenAs = (): unknown =>
    (rental.detail(id).lines[0]?.out as { givenAs?: string }).givenAs;
  const prints = [
    { printed: false, error: null },
    { printed: false, error: "Yazıcı kapalı." },
    { printed: true, error: null },
  ];
  const files = [{ fileName: null }, { fileName: "Teslim.pdf" }];
  const answers: Readonly<Record<string, () => unknown>> = {
    "program:info": () => ({
      name: "Program",
      version: "1.0.0",
      readOnly: false,
    }),
    "program:seen": () => ["first-run", "tour-offer"],
    "encryption:state": () => ({ status: "off" }),
    "document:preview": () => ({ url: "about:blank" }),
    "document:print": () => prints.shift(),
    "document:save-pdf": () => ({ ...files.shift(), error: null }),
  };
  const invoke = (
    channel: string,
    input: { channel: string; input: unknown; items: readonly object[] }
  ): Promise<unknown> => {
    if (channel === "program:invoke")
      return Promise.resolve(rental.world.answer(input.channel, input.input));
    if (channel === "outputs:render")
      return Promise.resolve({
        document: rental.call("outputs.merge", { items: input.items }),
        error: null,
      });
    return Promise.resolve(answers[channel]?.() ?? []);
  };
  Object.assign(window, {
    desktop: {
      invoke: () => Promise.resolve(null),
      on: () => () => undefined,
      platform: "win32",
    },
  });
  render(<TripProgram program={PROGRAM} bridge={{ invoke } as never} />);
  await screen.findByRole("heading", { level: 1, name: "Bugün" });
  // The copy waits before the notice of the same rental: its line opens the slips.
  const [paper] = await screen.findAllByText(code);
  fireEvent.click(paper as HTMLElement);
  await screen.findByRole("button", { name: "Teslim belgesini yazdır" });
  // Bugün, behind the rental's tab, says it of its own lines too.
  await within(await screen.findByTestId("rental")).findByText("Bekliyor");
  const open = async (): Promise<HTMLElement> => {
    fireEvent.click(
      screen.getByRole("button", { name: "Teslim belgesini yazdır" })
    );
    return screen.findByRole("dialog");
  };
  const press = (dialog: HTMLElement, name: string): void => {
    // "Kapat" is the corner's too.
    const [button] = within(dialog).getAllByRole("button", { name });
    fireEvent.click(button as HTMLElement);
  };
  const close = async (dialog: HTMLElement): Promise<void> => {
    press(dialog, "Kapat");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  };

  const first = await open();
  // The print window is cancelled, the printer fails, no file is chosen.
  press(first, "Yazdır");
  await waitFor(() => expect(prints).toHaveLength(2));
  await waitFor(() =>
    expect(
      within(first)
        .getByRole("button", { name: "Yazdır" })
        .hasAttribute("disabled")
    ).toBe(false)
  );
  press(first, "Yazdır");
  await screen.findByText("Yazıcı kapalı.");
  press(first, "PDF kaydet");
  await waitFor(() => expect(files).toHaveLength(1));
  await close(first);
  expect(givenAs()).toBe("");
  expect(
    within(screen.getByTestId("rental")).getByText("Bekliyor")
  ).toBeTruthy();

  const second = await open();
  press(second, "Yazdır");
  await screen.findByText("Basılı verildi");
  await close(second);
  expect(screen.queryByRole("button", { name: "İmzalat" })).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Verilmedi say" }));
  await within(screen.getByTestId("rental")).findByText("Bekliyor");
  expect(givenAs()).toBe("");
  const third = await open();
  press(third, "PDF kaydet");
  await screen.findByText("Elektronik verildi");
});
