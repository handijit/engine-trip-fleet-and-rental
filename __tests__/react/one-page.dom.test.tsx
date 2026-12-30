import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { PROGRAM } from "../../host/program";
import { SAMPLE } from "../../host/sample";
import type { Route } from "../../lib/react/routes";
import { pick } from "../support/late";
import { openRental } from "../support/rental";
import { openTrip, tl } from "../support/trip";
import { show } from "../support/window";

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
  useLicense: () => ({ status: "active" }),
}));

const press = (name: string): void => {
  fireEvent.click(screen.getByRole("button", { name }));
};
const box = (name: RegExp): HTMLInputElement =>
  screen.getByRole("textbox", { name });
const isClosed = (name: string): boolean =>
  screen.getByText(name).closest("details")?.open === false;

/** A company's rental of four days, 4.000 TL, with 1.000 TL held in cash. */
const rented = () => {
  const rental = openRental({ program: PROGRAM });
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const firm = rental.customer("Demir Ltd.", {
    kind: "company",
    tax_number: "9876543217",
  });
  const { id } = rental.save({
    customer: firm.id,
    isConsumer: false,
    drivers: [{ customer: rental.driver("Ali Demir").id }],
  });
  rental.call("billing.deposit.take", {
    source: rental.contractRef(id),
    kind: "cash",
    amount: tl(1_000),
  });
  return { ...rental, firm, id };
};

describe("one page", { timeout: 60_000 }, () => {
  afterEach(cleanup);

  it.each([
    ["on the vehicle's page", (id: string): Route => ({ view: "vehicle", id })],
    ["in its row", (): Route => ({ view: "vehicles", tab: "off" })],
  ] as const)(
    "says a press %s is taken and takes no second one until its answer",
    async (_, route) => {
      const trip = openTrip({ program: PROGRAM });
      const { id } = trip.vehicle(trip.vehicleClass("Ekonomi"), {
        status: "damaged",
      });
      const waiting: (() => void)[] = [];
      show(trip, route(id as string), (channel) =>
        channel === "upkeep.back"
          ? new Promise((resolve) => {
              waiting.push(resolve);
            })
          : undefined
      );
      const back = await screen.findByRole("button", { name: "Müsait yap" });
      fireEvent.click(back);
      expect(back.getAttribute("aria-busy")).toBe("true");
      fireEvent.click(back);
      await waitFor(() => expect(waiting).toHaveLength(1));
      waiting[0]?.();
      await screen.findByText(/ müsait\.$/);
      expect(waiting).toHaveLength(1);
    }
  );

  it("closes a rental's account as it proposes", async () => {
    const { back, detail, go, id, out, world } = rented();
    out(id);
    go("2026-12-26T12:00");
    // 300 km over at 2 TL.
    back(id, { km: 41_500 });
    show({ world }, { view: "return", id });
    await screen.findByTestId("return-account");
    expect(box(/^Teminattan düşülecek/).value).toBe("1.000,00");
    expect(box(/^Tahsil edilecek/).value).toBe("3.600,00");
    fireEvent.click(screen.getByRole("radio", { name: "Kart" }));
    press("Hesabı kapat");
    await waitFor(() => {
      expect(detail(id)).toMatchObject({
        status: "closed",
        money: { open: 0, held: 0 },
      });
    });
  });

  it("says what goes back of a rent paid ahead, and gives it on the same page", async () => {
    const {
      back,
      balance,
      call,
      contractRef,
      detail,
      firm,
      go,
      id,
      out,
      world,
    } = rented();
    out(id);
    call("billing.collect", {
      source: contractRef(id),
      amount: tl(4_000),
      method: "wire_transfer",
    });
    go("2026-12-25T12:00");
    back(id);
    show({ world }, { view: "return", id });
    await screen.findByTestId("return-account");
    expect(
      screen.queryByRole("textbox", { name: /^Müşteriye geri verilecek/ })
    ).toBeNull();
    fireEvent.change(box(/^Kiradan indirim/), { target: { value: "1000" } });
    fireEvent.change(box(/^İndirimin nedeni/), {
      target: { value: "Erken iade" },
    });
    expect(box(/^Müşteriye geri verilecek/).value).toBe("1.000,00");
    press("Hesabı kapat");
    await waitFor(() => {
      expect(detail(id).status).toBe("closed");
    });
    expect(balance(firm)).toBe(0);
  });

  it("gives and takes the vehicle with its km and fuel, the damage only when asked", async () => {
    const { detail, id, world } = rented();
    show({ world }, { view: "handover", id, kind: "out" });
    await screen.findByTestId("handover");
    expect(isClosed("Diğer bilgiler")).toBe(true);
    expect(screen.queryByText(/Ön tampon/)).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Dolu" }));
    press("Teslim et");
    await waitFor(() => {
      expect(detail(id).status).toBe("open");
    });
  });

  it("appraises on one page; the sketch and the seldom asked open when wanted", async () => {
    const trip = openTrip({ program: PROGRAM });
    const owner = trip.customer("Satan Kişi");
    const old = trip.add("stock.appraisal", {
      customer: owner.id,
      purpose: "purchase",
      make: "Renault",
      model: "Clio",
      offered_price: tl(300_000),
      valid_until: "2026-12-29",
      note: "Telefonla",
    });
    show(trip, { view: "appraisal", id: old.id, isEditing: true });
    await screen.findByTestId("appraisal-form");
    expect(isClosed("Diğer bilgiler")).toBe(true);
    // The last day is asked for where it stands.
    const day = screen.getByLabelText(/^Geçerli olduğu son gün/);
    fireEvent.change(day, { target: { value: "" } });
    fireEvent.blur(day);
    press("Kaydet");
    await screen.findByText("İşaretli alanları doldurun.");
    expect(isClosed("Diğer bilgiler")).toBe(false);
    fireEvent.change(day, { target: { value: "2027-01-05" } });
    fireEvent.blur(day);
    press("Hasar ekle");
    expect(screen.queryByRole("button", { name: "Kaydet" })).toBeTruthy();
    fireEvent.change(box(/^Verilen değer/), { target: { value: "310000" } });
    fireEvent.blur(box(/^Verilen değer/));
    press("Kaydet");
    await waitFor(() => {
      expect(trip.get("stock.appraisal", old.id)).toMatchObject({
        offered_price: tl(310_000),
        valid_until: "2027-01-05",
        note: "Telefonla",
        status: "open",
      });
    });
    // It is decided on its page, with the reason beside the note.
    await screen.findByRole("button", { name: "Stoğa al" });
    expect(screen.queryByRole("radio", { name: "Alınmayacak" })).toBeNull();
  });

  it("asks a new rental what it lacks, the prefilled terms closed", async () => {
    const { world } = rented();
    show({ world }, { view: "rental-new" });
    await screen.findByTestId("rental-new");
    expect(isClosed("Ek kalemler ve diğer koşullar")).toBe(true);
    // It takes the press once what it is written from is read.
    await waitFor(() => {
      const save = screen.getByRole("button", { name: "Sözleşmeyi kaydet" });
      expect(save.getAttribute("aria-disabled")).not.toBe("true");
      expect((save as HTMLButtonElement).disabled).toBe(false);
    });
    press("Sözleşmeyi kaydet");
    await screen.findByText("Araç sınıfını seçin.");
    screen.getByText("Kiracıyı seçin.");
    screen.getByText("Güvencenin türünü seçin.");
  });

  const byHand = () => {
    const rental = openRental({ program: PROGRAM });
    rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
    const man = rental.driver("Ali Demir");
    const { id } = rental.save({
      customer: man.id,
      drivers: [{ customer: man.id }],
      endsAt: "2026-12-25T12:00",
      total: tl(2_700),
      manualReason: "Pazarlık",
    });
    return { ...rental, id };
  };

  it("keeps a total typed before the list's price is there", async () => {
    const { id, out, world } = byHand();
    out(id);
    show({ world }, { view: "rental", id });
    fireEvent.click(await screen.findByRole("button", { name: "Uzat" }));
    // No answer has come yet: the field is empty.
    expect(box(/^Yeni toplam/).value).toBe("");
    fireEvent.change(box(/^Yeni toplam/), { target: { value: "23" } });
    await screen.findByText(/^4 gün; /);
    expect(box(/^Yeni toplam/).value).toMatch(/^23/);
    expect(screen.queryByText(/silindi/)).toBeNull();
  });

  it("lets go of a typed total when the days change, and says so before saving", async () => {
    const { detail, id, world } = byHand();
    show({ world }, { view: "rental-new", contract: id });
    await screen.findByTestId("rental-new");
    expect(box(/^Toplam/).value).toBe("2.700,00");
    // An hour later is the same three days.
    const end = screen.getByLabelText(/^Dönüş/);
    fireEvent.change(end, { target: { value: "2026-12-25T13:00" } });
    expect(box(/^Toplam/).value).toBe("2.700,00");
    fireEvent.change(end, { target: { value: "2027-01-01T12:00" } });
    const said = await screen.findByText(/Yeni tutar/);
    expect(said.textContent).toMatch(
      /3 günden 10 güne.*2\.700,00.*silindi.*10\.000,00/
    );
    expect(box(/^Toplam/).value).toBe("10.000,00");
    expect(screen.queryByLabelText(/^Fiyat neden değişti/)).toBeNull();
    // Typed again, it is of the ten days and asks its own reason.
    fireEvent.change(box(/^Toplam/), { target: { value: "8000" } });
    expect(screen.queryByText(/Yeni tutar/)).toBeNull();
    expect(box(/^Fiyat neden değişti/).value).toBe("");
    fireEvent.change(end, { target: { value: "2027-01-02T12:00" } });
    await screen.findByText(/10 günden 11 güne.*11\.000,00/);
    press("Sözleşmeyi kaydet");
    await waitFor(() => {
      expect(detail(id)).toMatchObject({
        total: tl(11_000),
        isPriceManual: false,
      });
    });
  });

  it("lets go of an extension's typed total when its end changes again", async () => {
    const { detail, id, out, sign, world } = byHand();
    sign(out(id));
    show({ world }, { view: "rental", id });
    fireEvent.click(await screen.findByRole("button", { name: "Uzat" }));
    await waitFor(() => {
      expect(box(/^Yeni toplam/).value).toBe("3.700,00");
    });
    fireEvent.change(box(/^Yeni toplam/), { target: { value: "3500" } });
    fireEvent.change(screen.getByLabelText(/^Yeni dönüş/), {
      target: { value: "2026-12-27T12:00" },
    });
    await screen.findByText(/4 günden 5 güne.*3\.500,00.*4\.700,00/);
    fireEvent.click(screen.getAllByRole("button", { name: "Uzat" }).at(-1)!);
    await waitFor(() => {
      expect(detail(id)).toMatchObject({ total: tl(4_700) });
    });
  });

  it("keeps an extension's typed total when its days change and the list has no price", async () => {
    const rental = openRental({ program: PROGRAM });
    const man = rental.driver("Ali Demir");
    const { id } = rental.save({
      customer: man.id,
      drivers: [{ customer: man.id }],
      endsAt: "2026-12-25T12:00",
      total: tl(3_000),
      manualReason: "Liste yok",
    });
    rental.sign(rental.out(id));
    show(rental, { view: "rental", id });
    fireEvent.click(await screen.findByRole("button", { name: "Uzat" }));
    const end = await screen.findByLabelText(/^Yeni dönüş/);
    fireEvent.change(end, { target: { value: "2026-12-27T12:00" } });
    await screen.findByText("5 gün; liste fiyatı yok, tutarı yazın");
    const type = (total: string): void => {
      fireEvent.change(box(/^Yeni toplam/), { target: { value: total } });
      fireEvent.change(box(/^Fiyat neden değişti/), {
        target: { value: "Anlaşma" },
      });
    };
    type("5000");
    fireEvent.change(end, { target: { value: "2027-01-01T12:00" } });
    // Nothing would stand in its place: it stays, with the days it was typed for.
    await screen.findByText("Bu tutar 5 gün için yazılmıştı, şimdi 10 gün.");
    expect(box(/^Yeni toplam/).value).toBe("5000");
    const extend = (): void => {
      fireEvent.click(screen.getAllByRole("button", { name: "Uzat" }).at(-1)!);
    };
    type("9000");
    expect(screen.queryByText(/için yazılmıştı/)).toBeNull();
    extend();
    await waitFor(() => {
      expect(rental.detail(id)).toMatchObject({
        total: tl(9_000),
        price: { days: 10 },
      });
    });
  });

  it("takes a merge back from the menu; its message goes with it", async () => {
    const rental = openRental({ program: PROGRAM });
    const [id = ""] = ["Veli Can", "Veli Cann"].map(
      (name) => rental.customer(name, { phone: "0532 610 44 18" }).id
    );
    show(rental, { view: "customer", id });
    fireEvent.click(
      await screen.findByRole("button", { name: "Diğer işlemler" })
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Aynı kişiyi birleştir" })
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Bunu kullan: Veli Cann" })
    );
    press("Birleştir");
    await screen.findByText("İki kayıt birleştirildi.");
    fireEvent.click(screen.getByRole("button", { name: "Diğer işlemler" }));
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Birleştirmeyi geri al" })
    );
    await screen.findByText(/^Veli Cann yeniden açılır/);
    press("Birleştirmeyi geri al");
    await screen.findByText(/Birleştirme geri alındı; Veli Cann/);
    await waitFor(() => {
      expect(screen.queryByText("İki kayıt birleştirildi.")).toBeNull();
    });
    expect(rental.list("party.account").total).toBe(2);
  });

  it("draws ten lines of Bugün, then all; the papers' line opens their tab, there only while open", async () => {
    const trip = openTrip({ program: PROGRAM, sector: { sample: SAMPLE } });
    trip.call("sample.load");
    const { rows } = trip.list("rental.contract", {
      filters: { state: ["open"] },
      limit: 2,
    });
    for (const { id } of rows) {
      const { lines } = trip.call<{ lines: { out: { id: string } }[] }>(
        "rental.contract.detail",
        { contract: id }
      );
      trip.call("rental.handover.ungive", { handover: lines.at(-1)?.out.id });
    }
    expect(trip.today().items).toHaveLength(15);
    show(trip, { view: "today" });
    const waiting = within(
      await screen.findByRole("region", { name: "Bekleyenler" })
    );
    expect(waiting.getAllByRole("listitem")).toHaveLength(10);
    const text = "2 kiralamada belge verilmedi";
    expect(waiting.queryByText(text)).toBeNull();
    fireEvent.click(waiting.getByRole("button", { name: /^Daha fazla/ }));
    expect(waiting.getAllByRole("listitem")).toHaveLength(15);
    const line = waiting.getByText(text);
    expect(line.closest("li")?.textContent).toContain("Bekliyor");
    fireEvent.click(line);
    const papers = { name: /^Belgesi verilmeyen/ };
    expect(
      (await screen.findByRole("tab", papers)).getAttribute("aria-selected")
    ).toBe("true");
    fireEvent.click(screen.getByRole("tab", { name: /^Kirada/ }));
    await waitFor(() => {
      expect(screen.queryByRole("tab", papers)).toBeNull();
    });
    expect(screen.getByRole("tab", { name: "Kurallar" })).toBeTruthy();
  });

  it("shows on a customer's statement an old debt as it opens, and carries it before a chosen day", async () => {
    const rental = openRental({ program: PROGRAM });
    const { id } = rental.customer("Veli Can", { opening_balance: tl(750) });
    rental.days(70);
    vi.useFakeTimers({ now: rental.clock.now, toFake: ["Date"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    show(rental, { view: "customer", id, tab: "account" });
    await screen.findByText("22.12.2026");
    const carried = { name: /^Önceki dönemden devreden/ };
    expect(screen.queryByRole("row", carried)).toBeNull();
    await pick(/^Dönem/, /^Tarih seç/);
    const [from] =
      document.querySelectorAll<HTMLInputElement>(".hd-period input");
    fireEvent.change(from as HTMLInputElement, {
      target: { value: "2027-02-01" },
    });
    expect((await screen.findByRole("row", carried)).textContent).toContain(
      "750,00"
    );
  });
});
