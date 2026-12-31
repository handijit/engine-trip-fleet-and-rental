// The design standard's acceptance gates (TASARIM section 12) on the built host, with
// @handijitcom/qa: every screen, tab and dialog in both themes and the size set. The report goes
// to host/qa-report. The engine adds its screens, dialogs and tasks (program-docs ux/) here.
import { join } from "node:path";

import {
  assertQaPassed,
  DEFAULT_ALLOW,
  defineQa,
  electronHooks,
  engineOf,
  keepScreenList,
  runQa,
} from "@handijitcom/qa";
import type { QaPage } from "@handijitcom/qa";
import { test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { PROGRAM } from "../program";
import { pressedOf } from "./buttons";
import { ask, menu as press, openRow, settings } from "./drive";
import { launchHost, launchReadOnlyHost, passFirstStart } from "./launch";

/** The engine's own folder, and the folder of the runs' reports. */
const ROOT = join(import.meta.dirname, "../..");
const REPORTS_FOLDER = join(import.meta.dirname, "../qa-report");
const ENGINE = engineOf(ROOT);

/** Leaves a half-filled screen; it names no screen itself, as "Aç" does not. */
const LEAVE = ["Sil ve çık", "Sil ve kapat"];
const LEAVES = /^Sil ve (?:çık|kapat)$/;

/** qa hands its structural page; the program's page is Playwright's. */
const asPage = (page: QaPage): Page => page as unknown as Page;

/** Leaves what is half written, when the program asks. */
const answerLeave = async (page: Page): Promise<void> => {
  // The question is drawn with the next frame.
  await page.waitForTimeout(50);
  const leave = page.getByRole("button", { name: LEAVES });
  if (await leave.isVisible()) await leave.click();
};
/** A menu item; a screen left with something entered on it asks first. */
const menu = async (page: Page, item: string): Promise<void> => {
  await press(page, item);
  await answerLeave(page);
};

const section = (name: string) => ({
  name: `Ayarlar: ${name}`,
  open: async (page: QaPage) => {
    await menu(asPage(page), "Ayarlar");
    await settings(asPage(page), name);
  },
});

const click = (page: Page, name: string | RegExp) =>
  page
    .getByRole("button", { name, exact: typeof name === "string" })
    .first()
    .click();
const tab = (page: Page, name: RegExp) =>
  page.getByRole("tab", { name }).click();
/** What a button wrote on the page stays in its tab, and keeps "Toplu değiştir" waiting for a save. */
const leaveUnsaved = async (page: Page, item: string): Promise<void> => {
  const waits = page
    .getByTitle("Önce yazdıklarınızı kaydedin.")
    .filter({ visible: true });
  if ((await waits.count()) === 0) return;
  await click(page, `${item} sekmesini kapat`);
  await click(page, LEAVES);
  await menu(page, item);
};
/** Draws the damage sketch; one left open in the vehicle's tab is open already. */
const openSketch = async (page: Page): Promise<void> => {
  const either = page
    .getByRole("button", { name: /^Krokiyi (?:düzenle|kaydet)$/ })
    .filter({ visible: true })
    .first();
  await either.waitFor();
  if ((await either.innerText()).includes("düzenle")) await either.click();
};
/** Opens the page of the row with `text` in the list of a menu item, on one of its tabs. */
const opening =
  (item: string, text: RegExp, listTab = /^Tümü/, recordTab?: RegExp) =>
  async (qaPage: QaPage): Promise<void> => {
    const page = asPage(qaPage);
    await menu(page, item);
    await tab(page, listTab);
    await openRow(page, text);
    if (recordTab !== undefined) await tab(page, recordTab);
  };
const dialog = (name: string, ...steps: readonly string[]) => ({
  name,
  open: async (qaPage: QaPage): Promise<void> => {
    const page = asPage(qaPage);
    const [first = name, item] = steps;
    await click(page, first);
    if (item !== undefined)
      await page.getByRole("menuitem", { name: item, exact: true }).click();
  },
});
/** A dialog under the record's "Diğer işlemler". */
const more = (name: string) => dialog(name, "Diğer işlemler", name);
/** A screen under a list's "Diğer işlemler". */
const under =
  (item: string, name: string) =>
  async (qaPage: QaPage): Promise<void> => {
    const page = asPage(qaPage);
    await menu(page, item);
    await click(page, "Diğer işlemler");
    await page.getByRole("menuitem", { name, exact: true }).click();
  };

const REPORTS = [
  "Doluluk",
  "Kiralama geliri",
  "Satış ve kâr",
  "Stok",
  "Araç kârlılığı",
  "Evrak ve bakım",
  "Araç masrafları",
  "Ceza ve geçiş",
  "Arayış",
  "Gün sonu kasa özeti",
  "Teminat durumu",
  "Borçlular ve yaşlandırma",
];
const RENTED = /KS-000035/;
const CLIO = /34 KRL 101/;

/**
 * A rental whose vehicle is back and whose differences wait. The sample settles its own, and the
 * turn settles this one too: another vehicle comes back, far over its km, when none waits.
 */
const waiting = async (page: Page): Promise<string> => {
  const { rows } = await ask<{
    rows: { id: string; code: string; status: string }[];
  }>(page, "rental.contract:list", { limit: 100 });
  const back = rows.find(({ status }) => status === "returned");
  if (back !== undefined) return back.code;
  const out = rows.find(
    ({ code, status }) =>
      (status === "open" || status === "overdue") && !RENTED.test(code)
  );
  if (out === undefined) throw new Error("No rental is out in the sample.");
  const { lines } = await ask<{ lines: { out: { km: number } }[] }>(
    page,
    "rental.contract.detail",
    { contract: out.id }
  );
  await ask(page, "rental.handover.in", {
    contract: out.id,
    km: (lines.at(-1)?.out.km ?? 0) + 9_000,
    fuel: 4,
    isKmSure: true,
  });
  return out.code;
};
const STOCKED = /06 GLR 406/;

type Dialog = ReturnType<typeof dialog>;
/** A page stays on the tab it was left on: its dialogs are opened from the first, where their buttons are. */
const fromFirstTab = <
  R extends {
    readonly tabs?: readonly string[];
    readonly dialogs?: readonly Dialog[];
  },
>(
  route: R
): R => {
  const [first] = route.tabs ?? [];
  if (first === undefined || route.dialogs === undefined) return route;
  return {
    ...route,
    dialogs: route.dialogs.map(({ name, open }) => ({
      name,
      open: async (page: QaPage): Promise<void> => {
        await tab(asPage(page), new RegExp(`^${first}`));
        // A rule or a line half written on the tab that is left is asked about.
        await answerLeave(asPage(page));
        await open(page);
      },
    })),
  };
};

/** A way in that gets stuck leaves a picture of what stood in its way (`qa-report/stuck`). */
const pictured =
  (name: string, open: (page: QaPage) => Promise<void>) =>
  async (page: QaPage): Promise<void> => {
    try {
      await open(page);
    } catch (cause) {
      await asPage(page).screenshot({
        path: join(
          REPORTS_FOLDER,
          "stuck",
          `${name.replace(/\W+/gu, "-")}.png`
        ),
      });
      throw cause;
    }
  };

/** Every screen of the engine; the read-only turn opens no dialog, its ways in are greyed. */
const routes = ({ hasDialogs }: { readonly hasDialogs: boolean }) =>
  [
    { name: "Bugün", open: { menu: "Bugün" } },
    {
      name: "Takvim",
      open: { menu: "Takvim" },
      dialogs: [dialog("Müsaitlik sor")],
    },
    {
      name: "Kiralamalar",
      open: { menu: "Kiralamalar" },
      tabs: [
        "Rezervasyon",
        "Teslim bekleyen",
        "Kirada",
        "Dönüşü geçen",
        "Kapanacak",
        "Tümü",
        "Kurallar",
      ],
      dialogs: [more("Rezervasyon yap"), more("Müsaitlik sor")],
    },
    {
      name: "Rezervasyon",
      open: opening("Kiralamalar", /RZ-000001/, /^Rezervasyon/),
      dialogs: [more("Ön ödeme al"), more("Plaka ata")],
    },
    {
      name: "Kiralama",
      open: opening("Kiralamalar", RENTED),
      tabs: [
        "Özet",
        "Sürücüler",
        "Teslim ve iade",
        "Hesap",
        "Bildirim",
        "Belgeler",
        "Geçmiş",
      ],
      dialogs: [
        more("Tahsil et"),
        dialog("Uzat"),
        more("Araç değiştir"),
        more("Teminat al"),
      ],
    },
    {
      name: "Teslim bekleyen kiralama",
      open: opening("Kiralamalar", /KS-000039/),
      dialogs: [more("Kiralamayı iptal et")],
    },
    ...(hasDialogs
      ? [
          {
            name: "Yeni kiralama",
            open: async (page: QaPage) => {
              await menu(asPage(page), "Kiralamalar");
              await click(asPage(page), "Yeni kiralama");
            },
          },
          {
            name: "İade",
            open: async (page: QaPage) => {
              await opening("Kiralamalar", RENTED)(page);
              await click(asPage(page), "İade al");
            },
          },
        ]
      : []),
    {
      name: "Araçlar",
      open: { menu: "Araçlar" },
      tabs: [
        "Müsait",
        "Kirada",
        "Bakımda ve hasarlı",
        "Evrakı yaklaşan",
        "Tümü",
        "Araç sınıfları",
        "Kontrol listesi",
        "Kurallar",
      ],
      dialogs: [dialog("Yeni araç")],
    },
    {
      name: "Araçlar: Araç sınıfları",
      open: async (qaPage: QaPage) => {
        await menu(asPage(qaPage), "Araçlar");
        await tab(asPage(qaPage), /^Araç sınıfları/);
      },
      dialogs: [dialog("Yeni araç sınıfı")],
    },
    {
      name: "Araç",
      open: opening("Araçlar", CLIO),
      tabs: ["Özet", "Masraflar", "Hasar", "Bakım", "Belgeler"],
      dialogs: [
        dialog("Tarihleri değiştir"),
        more("Düzenle"),
        more("Masraf ekle"),
        more("Km yaz"),
      ],
    },
    {
      name: "Araç: Bakım",
      open: opening("Araçlar", CLIO, /^Tümü/, /^Bakım/),
      dialogs: [dialog("Plan ekle"), dialog("Bakımı kaydet")],
    },
    { name: "Bakımdaki araç", open: opening("Araçlar", /34 KRL 119/) },
    {
      name: "Ceza ve geçişler",
      open: { menu: "Ceza ve geçişler" },
      tabs: [
        "Eşleşmeyen",
        "Kiracıya yansıtılacak",
        "Tahsil bekleyen",
        "İtirazlı",
        "Tümü",
      ],
      dialogs: [more("Yeni ceza ya da geçiş")],
    },
    ...(hasDialogs
      ? [
          {
            name: "Dosya yükle",
            open: async (page: QaPage) => {
              await menu(asPage(page), "Ceza ve geçişler");
              await tab(asPage(page), /^Eşleşmeyen/);
              await click(asPage(page), "Dosya yükle");
            },
          },
          {
            name: "Hasar krokisi",
            open: async (page: QaPage) => {
              await opening("Araçlar", CLIO, /^Tümü/, /^Hasar/)(page);
              await openSketch(asPage(page));
            },
            dialogs: [dialog("Hasar ekle")],
          },
          {
            name: "Araç al",
            open: async (page: QaPage) => {
              await menu(asPage(page), "Stok araçlar");
              await click(asPage(page), "Araç al");
            },
          },
          {
            name: "Araç değerlendir",
            open: async (page: QaPage) => {
              await menu(asPage(page), "Alım ve takas");
              await click(asPage(page), "Araç değerlendir");
            },
          },
        ]
      : []),
    {
      name: "Stok araçlar",
      open: { menu: "Stok araçlar" },
      tabs: [
        "Satışta",
        "Kaporalı",
        "Konsinye",
        "Ortaklı",
        "Satılan",
        "Tümü",
        "Kurallar",
      ],
    },
    {
      name: "Stok araç",
      open: opening("Stok araçlar", STOCKED),
      tabs: [
        "Özet ve kâr",
        "Masraflar",
        "Hasar ve boya",
        "İlgilenenler",
        "Belgeler",
        "İlan",
      ],
      dialogs: [
        dialog("Satış aç"),
        more("Masraf ekle"),
        more("Araç bilgilerini düzenle"),
        more("Alış ve sahipliği düzenle"),
        more("Fiyatı değiştir"),
      ],
    },
    {
      name: "Ortaklı araç",
      open: opening("Stok araçlar", /06 GLR 425/),
      // With a partner's row filled in.
      dialogs: [more("Alış ve sahipliği düzenle")],
    },
    {
      name: "Konsinye araç",
      open: opening("Stok araçlar", /06 GLR 421/),
      dialogs: [more("Sahibine geri ver")],
    },
    {
      name: "Alım ve takas",
      open: { menu: "Alım ve takas" },
      tabs: ["Açık", "Alındı", "Reddedildi", "Süresi doldu"],
    },
    {
      name: "Değerlendirme",
      open: opening("Alım ve takas", /DG-000010/, /^Açık/),
      tabs: ["Özet", "Belgeler"],
      dialogs: [more("Reddet")],
    },
    {
      name: "Satışlar",
      open: { menu: "Satışlar" },
      tabs: ["Pano", "Liste"],
      dialogs: [dialog("Satış aç")],
    },
    {
      name: "Satış",
      open: opening("Satışlar", /SD-000011/, /^Liste/),
      tabs: ["Özet", "Tahsilat", "Takas", "Belgeler", "Kâr dağıtımı"],
      dialogs: [
        dialog("Kredi sonucu"),
        more("Tahsil et"),
        more("Düzenle"),
        more("Satışı iptal et"),
      ],
    },
    {
      name: "Noterdeki satış",
      open: opening("Satışlar", /SD-000012/, /^Liste/),
      dialogs: [dialog("Teslim et")],
    },
    {
      name: "Arayışlar",
      open: { menu: "Arayışlar" },
      tabs: ["Eşleşen var", "Açık", "Kapalı"],
      dialogs: [
        dialog("Yeni arayış"),
        {
          name: "Eşleşen arayış",
          open: (page: QaPage) => openRow(asPage(page), /Hasan Polat/),
        },
      ],
    },
    {
      name: "Müşteriler",
      open: { menu: "Müşteriler" },
      tabs: [
        "Bireysel",
        "Kurumsal",
        "Alıcılar",
        "Satıcılar",
        "Ortaklar ve araç sahipleri",
        "Borçlular",
        "Riskli",
        "Tümü",
      ],
      dialogs: [dialog("Yeni müşteri")],
    },
    // Beside a gallery's tabs this one is added when the bar opens it.
    {
      name: "Borcumuz olanlar",
      open: (qaPage: QaPage) =>
        asPage(qaPage)
          .getByLabel("Durum çubuğu", { exact: true })
          .getByRole("button", { name: /^Borç / })
          .click(),
    },
    {
      name: "Müşteri",
      open: opening("Müşteriler", /Derya Koç/),
      tabs: ["Özet", "Hesap", "Belgeler"],
      dialogs: [
        dialog("Tahsil et"),
        more("Düzenle"),
        more("Ödeme yap"),
        more("Kimlik ve ehliyet"),
        more("Riskli işaretle"),
        more("Aynı kişiyi birleştir"),
      ],
    },
    {
      name: "Kasa ve faturalar",
      open: { menu: "Kasa ve faturalar" },
      tabs: ["Kasa", "Kaporalar", "Teminatlar", "Faturalar"],
      dialogs: [dialog("Tahsil et"), more("Ödeme yap")],
    },
    {
      name: "Fatura",
      open: async (qaPage: QaPage) => {
        await menu(asPage(qaPage), "Kasa ve faturalar");
        await tab(asPage(qaPage), /^Faturalar/);
        await openRow(asPage(qaPage), /Taslak/);
      },
    },
    {
      name: "Gün sonu",
      // A button of the till itself; on the other tabs it is under "Diğer işlemler".
      open: async (qaPage: QaPage) => {
        await menu(asPage(qaPage), "Kasa ve faturalar");
        await tab(asPage(qaPage), /^Kasa/);
        await click(asPage(qaPage), "Gün sonu");
      },
    },
    {
      name: "Geçmiş gün sonları",
      open: under("Kasa ve faturalar", "Geçmiş gün sonları"),
    },
    {
      name: "Fiyatlar",
      open: { menu: "Fiyatlar" },
      tabs: ["Fiyatlar", "Ek kalemler", "Kurallar"],
      dialogs: [
        {
          name: "Toplu değiştir",
          open: async (qaPage: QaPage): Promise<void> => {
            await leaveUnsaved(asPage(qaPage), "Fiyatlar");
            await click(asPage(qaPage), "Toplu değiştir");
          },
        },
      ],
    },
    {
      name: "Fiyatlar: Ek kalemler",
      open: async (qaPage: QaPage) => {
        await menu(asPage(qaPage), "Fiyatlar");
        await tab(asPage(qaPage), /^Ek kalemler/);
      },
      dialogs: [dialog("Yeni ek kalem")],
    },
    {
      name: "Personel",
      open: { menu: "Personel" },
      tabs: ["Çalışan", "Ayrılan", "Tümü"],
      dialogs: [dialog("Yeni personel")],
    },
    { name: "Raporlar", open: { menu: "Raporlar" } },
    ...REPORTS.map((name) => ({
      name: `Rapor: ${name}`,
      open: async (page: QaPage) => {
        await menu(asPage(page), "Raporlar");
        await click(asPage(page), new RegExp(`^${name}`));
      },
    })),
    ...[
      "Firma",
      "Mesaj metinleri",
      "Belge seçenekleri",
      "Görünüm",
      "İçe ve dışa aktarma",
      "Yedekleme",
      "Örnek veri",
      "Lisans",
    ].map((name) => ({ ...section(name), dialogs: [] })),
    // Last: it brings a vehicle back, and the screens before it show the sample as it came.
    ...(hasDialogs
      ? [
          {
            name: "Hesabı kapat",
            open: async (qaPage: QaPage) => {
              const page = asPage(qaPage);
              const code = await waiting(page);
              await opening("Kiralamalar", new RegExp(code))(qaPage);
              await click(page, "Hesabı kapat");
            },
          },
        ]
      : []),
  ].map((route) =>
    hasDialogs ? fromFirstTab(route) : { ...route, dialogs: [] }
  );

/** Papers the law and the engine's document name, and a listing's price as listings write it. */
const allow = [
  ...DEFAULT_ALLOW,
  // The way to pay, with the currency the day end counts it in ("Kart" alone is the kit's own).
  "Kart (TL)",
  /[Tt]anıtım kartı/u,
  /[Aa]raç kartı/u,
  /Fiyat: [\d.]+ TL/u,
  // The regulation's own word for a consumer's deposit (Kiralama Yön. md. 14/3).
  /[Kk]art provizyonu/u,
  // The screen that settles a rental with its renter (ux document); a customer's account is free.
  "Hesabı kapat",
];
/** A till's money that went out and a vehicle's loss are signed; neither is an account's debt. */
const rules = {
  balanceExempt: ["Kasa ve faturalar", "Rapor: Araç kârlılığı"],
};

/** Where a button lands whose own words are not the screen's name. */
const NAMED: Readonly<Record<string, string>> = {
  // A tile of Bugün lands on the list its number counts, whatever the number is.
  ...Object.fromEntries(
    Object.entries({
      "Bugün teslim edilecek": "Kiralamalar",
      "Bugün dönecek": "Kiralamalar",
      Geciken: "Kiralamalar",
      "Bekleyen bildirim": "Kiralamalar",
      "Stoktaki araç": "Stok araçlar",
      "Stok günü eşiği aşan": "Stok araçlar",
      "Açık satış": "Satışlar",
      "Haber verilecek arayış": "Arayışlar",
    }).flatMap(([tile, list]) =>
      Array.from({ length: 100 }, (_, count) => [
        `${tile} ${String(count)} Listeyi gör →`,
        list,
      ])
    )
  ),
  // A line of Bugün that gathers many lands on their list.
  ...Object.fromEntries(
    Object.entries({
      "ceza ya da geçiş kiralamaya bağlanmadı": "Ceza ve geçişler",
      "ceza ya da geçiş kiracıya yansıtılacak": "Ceza ve geçişler",
      "kiralamada belge verilmedi": "Kiralamalar",
    }).flatMap(([line, list]) =>
      Array.from({ length: 100 }, (_, count) => [
        `${String(count)} ${line}`,
        list,
      ])
    )
  ),
  // A rental's page is headed by its renter.
  "KS-000034": "Onur Arslan",
  "KS-000037": "Derya Koç",
  // A free class of Müsaitlik sor starts a rental of it.
  "Ekonomi: kirala": "Yeni kiralama",
  "Orta: kirala": "Yeni kiralama",
  "Üst: kirala": "Yeni kiralama",
  "SUV: kirala": "Yeni kiralama",
  "Ticari: kirala": "Yeni kiralama",
  // What was appraised is bought on the purchase's own screen.
  "Stoğa al": "Araç al",
};
/** Where a figure of the bar lands: on its list, whatever it reads that day or if it is hidden. */
const FIGURES: readonly (readonly [RegExp, string])[] = [
  [/^(?:Kirada|Boşta) \d/u, "Araçlar"],
  [/^Bugün dönecek \d/u, "Kiralamalar"],
  [/^Stoktaki araç \d/u, "Stok araçlar"],
  [/^(?:Alacak|Borç) [\d−•-]/u, "Müşteriler"],
  [/^(?:Kasa|Banka) [\d−•-]/u, "Kasa ve faturalar"],
];
const TARGETS = new Proxy<Record<string, string>>(NAMED, {
  get: (named, label) =>
    named[String(label)] ??
    FIGURES.find(([begins]) => begins.test(String(label)))?.[1],
});

test("QA gates", async () => {
  test.setTimeout(60 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  const qa = defineQa({
    app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
    engine: ENGINE,
    allow,
    rules,
    routes: routes({ hasDialogs: true }),
  });
  const report = await runQa(page, qa, {
    out: join(REPORTS_FOLDER, "gates"),
    checks: ["tour"],
  });
  await app.close();
  assertQaPassed(report);
});

test("QA guided tours", async () => {
  test.setTimeout(15 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  const report = await runQa(
    page,
    defineQa({
      app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
      engine: ENGINE,
      allow,
      rules,
      routes: [{ name: "Bugün", open: { menu: "Bugün" } }],
      viewports: [{ width: 1280, height: 800 }],
      themes: ["light"],
      tours: {
        open: (qaPage: QaPage): Promise<void> =>
          asPage(qaPage).getByText("Yardım", { exact: true }).first().click(),
      },
    }),
    {
      out: join(REPORTS_FOLDER, "tours"),
      checks: ["tours"],
    }
  );
  await app.close();
  assertQaPassed(report);
});

// Every button of every screen, a few screens at a time: pressing them changes the data, so each
// group starts on a sample of its own. What a button does depends on neither theme nor size.
const GROUP = 5;
// Its menu screens are opened past the question, too; the tour keeps them as the menu's own, which
// is how qa knows where Back must return to.
const ALL = routes({ hasDialogs: true }).map((route) => {
  const { open } = route;
  return {
    ...route,
    open: pictured(
      route.name,
      typeof open === "object"
        ? (page: QaPage) => menu(asPage(page), open.menu)
        : open
    ),
    dialogs: (route.dialogs ?? []).map((each) => ({
      ...each,
      open: pictured(`${route.name} ${each.name}`, each.open),
    })),
  };
});
for (const [at, { buttons, routes: group }] of pressedOf(ALL).entries()) {
  test(`QA buttons: ${group.map(({ name }) => name).join(", ")}`, async () => {
    test.setTimeout(30 * 60_000);
    const { app, page } = await launchHost();
    await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
    const qa = defineQa({
      app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
      engine: ENGINE,
      allow,
      rules,
      routes: group,
      buttons,
      targets: TARGETS,
      viewports: [{ width: 1280, height: 800 }],
      themes: ["light"],
    });
    const verbs = [...qa.genericVerbs, ...LEAVE];
    const report = await runQa(
      page,
      { ...qa, genericVerbs: verbs },
      {
        out: join(REPORTS_FOLDER, `buttons-${String(at)}`),
        checks: ["buttons"],
      }
    );
    await app.close();
    assertQaPassed(report);
  });
}

// Every field of every screen typed in, a few screens at a time.
for (let from = 0; from < ALL.length; from += GROUP) {
  const group = ALL.slice(from, from + GROUP);
  test(`QA typing: ${group.map(({ name }) => name).join(", ")}`, async () => {
    test.setTimeout(30 * 60_000);
    const { app, page } = await launchHost();
    await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
    const qa = defineQa({
      app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
      engine: ENGINE,
      allow,
      rules,
      routes: group,
      viewports: [{ width: 1280, height: 800 }],
      themes: ["light"],
    });
    const report = await runQa(page, qa, {
      out: join(REPORTS_FOLDER, `typing-${from / GROUP}`),
      checks: ["typing"],
    });
    await app.close();
    assertQaPassed(report);
  });
}

test("QA gates of the read-only program", async () => {
  test.setTimeout(30 * 60_000);
  const { app, page } = await launchReadOnlyHost("Demir Ticaret");
  const qa = defineQa({
    app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
    allow,
    rules,
    routes: routes({ hasDialogs: false }),
  });
  const report = await runQa(page, qa, {
    out: join(REPORTS_FOLDER, "read-only"),
    // Its buttons are the shell test's: which are greyed, which stay open.
    checks: ["tour"],
  });
  await app.close();
  assertQaPassed(report);
});

// Last: what passed above, for the programs of this engine to leave out of their own runs.
test("QA screen list", () => {
  keepScreenList({
    reports: REPORTS_FOLDER,
    engine: ENGINE,
    program: PROGRAM,
    file: join(ROOT, "qa-screens.json"),
  });
});
