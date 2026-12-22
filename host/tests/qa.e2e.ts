// The design standard's acceptance gates (TASARIM section 12) on the built host, with
// @handijitcom/qa: every screen, tab and dialog in both themes and the size set. The report goes
// to host/qa-report. The engine adds its screens, dialogs and tasks (program-docs ux/) here.
import { join } from "node:path";

import {
  assertQaPassed,
  DEFAULT_ALLOW,
  defineQa,
  electronHooks,
  runQa,
} from "@handijitcom/qa";
import type { QaPage } from "@handijitcom/qa";
import { test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { PROGRAM } from "../program";
import { menu, openRow, settings } from "./drive";
import { launchHost, launchReadOnlyHost, passFirstStart } from "./launch";

/** qa hands its structural page; the program's page is Playwright's. */
const asPage = (page: QaPage): Page => page as unknown as Page;

const section = (name: string) => ({
  name: `Ayarlar: ${name}`,
  open: (page: QaPage) => settings(asPage(page), name),
});

const click = (page: Page, name: string | RegExp) =>
  page
    .getByRole("button", { name, exact: typeof name === "string" })
    .first()
    .click();
const tab = (page: Page, name: RegExp) =>
  page.getByRole("tab", { name }).click();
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
const openPrices = async (qaPage: QaPage): Promise<void> => {
  await settings(asPage(qaPage), "Fiyatlar");
  await click(asPage(qaPage), "Fiyat listesini aç");
};

const CLIO = /34 KRL 101/;
const PASSAT = /06 GLR 401/;

/** Every screen of the engine; the read-only turn opens no dialog, its ways in are greyed. */
const routes = ({ hasDialogs }: { readonly hasDialogs: boolean }) =>
  [
    { name: "Bugün", open: { menu: "Bugün" } },
    {
      name: "Araçlar",
      open: { menu: "Araçlar" },
      tabs: [
        "Müsait",
        "Kirada",
        "Bakımda ve hasarlı",
        "Evrakı yaklaşan",
        "Tümü",
      ],
      dialogs: [dialog("Yeni araç")],
    },
    {
      name: "Araç",
      open: opening("Araçlar", CLIO),
      tabs: ["Özet", "Masraflar", "Hasar", "Bakım", "Belgeler"],
      dialogs: [
        dialog("Bakıma al"),
        dialog("Tarihleri değiştir"),
        more("Düzenle"),
        more("Masraf ekle"),
        more("Km yaz"),
        more("Sil"),
      ],
    },
    {
      name: "Araç: Bakım",
      open: opening("Araçlar", CLIO, /^Tümü/, /^Bakım/),
      dialogs: [dialog("Plan ekle"), dialog("Bakımı kaydet")],
    },
    { name: "Bakımdaki araç", open: opening("Araçlar", /34 KRL 103/) },
    ...(hasDialogs
      ? [
          {
            name: "Hasar krokisi",
            open: async (page: QaPage) => {
              await opening("Araçlar", CLIO, /^Tümü/, /^Hasar/)(page);
              await click(asPage(page), "Krokiyi düzenle");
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
        ]
      : []),
    {
      name: "Stok araçlar",
      open: { menu: "Stok araçlar" },
      tabs: ["Satışta", "Kaporalı", "Konsinye", "Ortaklı", "Satılan", "Tümü"],
    },
    {
      name: "Stok araç",
      open: opening("Stok araçlar", PASSAT),
      tabs: [
        "Özet ve kâr",
        "Masraflar",
        "Hasar ve boya",
        "İlgilenenler",
        "Belgeler",
        "İlan",
      ],
      dialogs: [
        dialog("Masraf ekle"),
        more("Araç bilgilerini düzenle"),
        more("Alış ve sahipliği düzenle"),
        more("Fiyatı değiştir"),
        more("İlgi kaydı ekle"),
      ],
    },
    { name: "Ortaklı araç", open: opening("Stok araçlar", /06 GLR 402/) },
    {
      name: "Konsinye araç",
      open: opening("Stok araçlar", /06 GLR 403/),
      dialogs: [more("Sahibine geri ver")],
    },
    {
      name: "Müşteriler",
      open: { menu: "Müşteriler" },
      tabs: ["Bireysel", "Kurumsal", "Borçlular", "Riskli", "Tümü"],
      dialogs: [dialog("Yeni müşteri")],
    },
    {
      name: "Müşteri",
      open: opening("Müşteriler", /Ayşe Yılmaz/),
      tabs: ["Özet", "Hesap", "Belgeler"],
      dialogs: [
        dialog("Düzenle"),
        more("Kimlik ve ehliyet"),
        more("Riskli işaretle"),
        more("Aynı kişiyi birleştir"),
      ],
    },
    { name: "Riskli müşteri", open: opening("Müşteriler", /Mehmet Kaya/) },
    {
      name: "Fiyat listesi",
      open: openPrices,
      dialogs: [dialog("Toplu değiştir")],
    },
    { name: "Raporlar", open: { menu: "Raporlar" } },
    ...[
      "Evrak bitişleri",
      "Araç masrafları",
      "Stok",
      "Borçlular ve yaşlandırma",
    ].map((name) => ({
      name: `Rapor: ${name}`,
      open: async (page: QaPage) => {
        await menu(asPage(page), "Raporlar");
        await click(asPage(page), new RegExp(`^${name}`));
      },
    })),
    ...[
      ["Firma"],
      ["Araç sınıfları", "Araç sınıfı ekle"],
      ["Fiyatlar"],
      ["Ek kalemler", "Ek kalem ekle"],
      ["Kiralama kuralları"],
      ["Evrak ve bakım"],
      ["Stok araçlar"],
      ["İçe ve dışa aktarma"],
      ["Örnek veri"],
      ["Yedekleme"],
      ["Lisans"],
    ].map(([name = "", ...dialogs]) => ({
      ...section(name),
      dialogs: dialogs.map((each) => dialog(each)),
    })),
  ].map((route) => (hasDialogs ? route : { ...route, dialogs: [] }));

/** Papers the law and the engine's document name, and a listing's price as listings write it. */
const allow = [
  ...DEFAULT_ALLOW,
  /[Tt]anıtım kartı/u,
  /[Aa]raç kartı/u,
  /Fiyat: [\d.]+ TL/u,
];

/** Where a tile of Bugün lands: the list its number counts. */
const TARGETS = {
  "Stoktaki araç 3 Listeyi gör →": "Stok araçlar",
  "Stok günü eşiği aşan 1 Listeyi gör →": "Stok araçlar",
};

test("QA gates", async () => {
  test.setTimeout(60 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  const qa = defineQa({
    app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
    allow,
    routes: routes({ hasDialogs: true }),
  });
  const report = await runQa(page, qa, {
    out: join(import.meta.dirname, "../qa-report"),
    checks: ["tour"],
  });
  await app.close();
  assertQaPassed(report);
});

// Every button of every screen, a few screens at a time: pressing them changes the data, so each
// group starts on a sample of its own. What a button does depends on neither theme nor size.
const GROUP = 5;
const ALL = routes({ hasDialogs: true });
for (let from = 0; from < ALL.length; from += GROUP) {
  const group = ALL.slice(from, from + GROUP);
  test(`QA buttons: ${group.map(({ name }) => name).join(", ")}`, async () => {
    test.setTimeout(30 * 60_000);
    const { app, page } = await launchHost();
    await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
    const qa = defineQa({
      app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
      allow,
      routes: group,
      targets: TARGETS,
      viewports: [{ width: 1280, height: 800 }],
      themes: ["light"],
    });
    const report = await runQa(page, qa, {
      out: join(import.meta.dirname, `../qa-report/buttons-${from / GROUP}`),
      checks: ["buttons"],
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
    routes: routes({ hasDialogs: false }),
  });
  const report = await runQa(page, qa, {
    out: join(import.meta.dirname, "../qa-report/read-only"),
    // Its buttons are the shell test's: which are greyed, which stay open.
    checks: ["tour"],
  });
  await app.close();
  assertQaPassed(report);
});
