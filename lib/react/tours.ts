import { tourTargets } from "@handijitcom/app-kit/react";
import type { GuidedTour } from "@handijitcom/app-kit/react";
import type {
  MenuItemId,
  TripProgramDefinition,
} from "@handijitcom/engine-trip-fleet-and-rental";

import type { Route } from "./routes";

const { listRow, menu, nextStep, recordHeader, tab } = tourTargets;

/** What the general tour says of each item of the sidebar. */
const ITEMS: Readonly<
  Record<MenuItemId, { readonly route: Route; readonly text: string }>
> = {
  today: {
    route: { view: "today" },
    text: "Bugün yapılacaklar ve bekleyen işler burada. Bir kutuya tıklayınca listesi açılır.",
  },
  calendar: {
    route: { view: "calendar" },
    text: "Hangi araç hangi gün kimde, bir bakışta görünür. Boş bir güne tıklayınca o araçla yeni kiralama başlar.",
  },
  rentals: {
    route: { view: "rentals" },
    text: "Rezervasyondan iadeye her kiralama buradadır. Sayfasının sağ üstündeki düğme sıradaki adımı gösterir.",
  },
  vehicles: {
    route: { view: "vehicles" },
    text: "Her aracın masrafı, hasarı, bakımı ve belgeleri kendi sayfasındadır.",
  },
  charges: {
    route: { view: "charges" },
    text: "HGS dökümünü ya da ceza listesini yükleyin; program her satırı o gün aracı kullanan kiracıyla eşleştirir.",
  },
  stock: {
    route: { view: "stock" },
    text: "Satıştaki araçlar, maliyetleri ve kaç gündür beklediği burada. Araca tıklayınca masrafı, belgesi ve ilanı açılır.",
  },
  appraisals: {
    route: { view: "appraisals" },
    text: "Alınacak ya da takasa gelen aracı burada değerlendirir, teklifi yazdırırsınız.",
  },
  deals: {
    route: { view: "deals" },
    text: "Kaporadan teslime kadar her satış hangi aşamadaysa o sütundadır.",
  },
  wanted: {
    route: { view: "wanted" },
    text: "Araç arayan müşterileri yazın; uyan araç gelince program haber verir.",
  },
  customers: {
    route: { view: "customers" },
    text: "Müşterinin borcu, ödemeleri ve geçmişi kendi sayfasında durur.",
  },
  till: {
    route: { view: "till" },
    text: "Tahsilatlar, faturalar ve kasa burada. Akşam Kasa sekmesinden gün sonunu yaparsınız.",
  },
  prices: {
    route: { view: "prices" },
    text: "Günlük kira bedellerini, ek hizmetleri ve sezonları burada yazarsınız; kiralamaya kendiliğinden gelir.",
  },
  staff: {
    route: { view: "staff" },
    text: "Çalışanlarınızı yazın; satışta kimin yaptığını buradan seçersiniz.",
  },
  reports: {
    route: { view: "reports" },
    text: "Kârınızı, borçluları ve yaklaşan evrakları buradan görür, yazdırır ya da Excel’e aktarırsınız.",
  },
};

/** The tours of the tasks every program of the engine has (ux K9, K10, G9). */
const TASKS: readonly GuidedTour<Route>[] = [
  {
    id: "collect",
    title: "Borçludan tahsilat yapın",
    summary: "Borçluyu bulun, ödemesini alın, makbuzunu yazdırın.",
    steps: [
      {
        id: "debtors",
        target: tab("Borçlular"),
        title: "Borçlular",
        content:
          "Borcu olan müşteriler bu sekmededir; ne kadar borçlu olduğu satırda yazar.",
        route: { view: "customers", tab: "debtors" },
      },
      {
        id: "row",
        target: listRow,
        title: "Müşteriyi açın",
        content:
          "Satıra tıklayınca müşterinin sayfası açılır: borcu ve hesabı oradadır.",
        route: { view: "customers", tab: "debtors" },
      },
      {
        id: "collect",
        target: nextStep,
        title: "Tahsil et",
        content:
          "Tutar borç kadar hazır gelir. Ödeme türünü seçip kaydedin; makbuzu hemen yazdırabilirsiniz.",
        route: { view: "customers", tab: "debtors" },
        open: listRow,
      },
    ],
  },
  {
    id: "invoice",
    title: "Fatura kesin",
    summary: "Hazırlanan taslağı kontrol edin, kesin, yazdırın.",
    steps: [
      {
        id: "list",
        target: tab("Faturalar"),
        title: "Faturalar",
        content:
          "İş bitince faturanın taslağı kendiliğinden hazırlanır ve bu sekmede bekler.",
        route: { view: "till", tab: "invoices" },
      },
      {
        id: "invoice",
        target: recordHeader,
        title: "Kontrol edip kesin",
        content:
          "Taslağın sağ üstündeki “Faturayı kes” numarayı verir. Kesilen faturayı buradan yazdırır, e-Fatura dosyasını kaydedersiniz.",
        route: { view: "till", tab: "invoices" },
        open: listRow,
      },
    ],
  },
];

/**
 * The program's guided tours (TASARIM section 11): the general one over its own sidebar, which the
 * first start offers, the tasks every program has, then the program's own.
 */
const toursOf = (
  { menu: items }: Pick<TripProgramDefinition, "menu">,
  labels: Readonly<Record<string, string>>,
  own: readonly GuidedTour<Route>[]
): readonly GuidedTour<Route>[] => [
  {
    id: "general",
    title: "Programı tanıyın",
    summary: "Bölümler ve günlük işin sırası.",
    steps: [
      ...items.map((id) => ({
        id,
        target: menu(labels[id] ?? ""),
        title: labels[id] ?? "",
        content: ITEMS[id].text,
        route: ITEMS[id].route,
      })),
      {
        id: "settings",
        target: menu("Ayarlar"),
        title: "Ayarlar",
        content:
          "Firma bilgileriniz, yedekleme ve Excel’den içe aktarma buradadır.",
        placement: "right",
        route: { view: "settings" } as const,
      },
      {
        id: "help",
        target: menu("Yardım"),
        title: "Yardım",
        content:
          "Takıldığınızda buraya ya da F1’e basın. Açık sayfanın konusu önce gelir; bu turlar da oradadır.",
        placement: "right",
        route: { view: "today" } as const,
      },
    ],
  },
  ...(items.includes("customers") && items.includes("till") ? TASKS : []),
  ...own,
];

export { toursOf };
