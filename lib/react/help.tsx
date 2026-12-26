import type { HelpArticle } from "@handijitcom/app-kit/react";

import type { TripModule } from "@handijitcom/engine-trip-fleet-and-rental";

import type { Route } from "./routes";

/** The help panel's articles (TASARIM section 11): one per main task, the open screen's first. */
const ARTICLES: readonly HelpArticle<Route>[] = [
  {
    id: "rental",
    title: "Araç kiralamak ve teslim etmek",
    summary: "Kiralamalar > Yeni kiralama; sonra sayfadaki Teslim et.",
    body: (
      <p>
        Yeni kiralama&apos;da kiracıyı, sürücüleri, aracı ve tarihleri yazın;
        fiyat listeden gelir. Km sınırı, yakıt ve özel şart gibi koşullar dolu
        gelir; kapalı bölümü açıp değiştirebilirsiniz. Sınıfta teminat
        alınıyorsa önce Teminat al&apos;a, sonra Teslim et&apos;e basıp
        km&apos;yi ve yakıtı yazın; hasar varsa Hasar ekle&apos;ye basın. İmza
        aynı ekranın altındadır.
      </p>
    ),
    keywords: ["kiralama", "sözleşme", "teslim", "sürücü", "teminat"],
    screens: ["rentals", "calendar"],
    route: { view: "rentals" },
  },
  {
    id: "return",
    title: "Aracı iade almak ve kiralamayı kapatmak",
    summary: "Kiralama > İade al, sonra açılan ekranda farkları onaylayın.",
    body: (
      <p>
        İade al&apos;da dönüş km&apos;sini, yakıtı ve yeni hasarı yazın. Program
        km aşımını, eksik yakıtı ve gecikmeyi kendisi bulur. Sonra açılan
        ekranda farkları, teminattan düşüleni, geri verileni ve kalan tahsilatı
        birlikte onaylarsınız. Borç ve teminat kalmayınca kiralama kendiliğinden
        kapanır; fark, borç ve teminat yoksa bu ekran hiç açılmaz.
      </p>
    ),
    keywords: ["iade", "dönüş", "km aşımı", "gecikme", "yakıt", "depozito"],
    screens: ["rentals", "calendar"],
    route: { view: "rentals" },
  },
  {
    id: "charges",
    title: "HGS geçişlerini ve cezaları kiracıya yansıtmak",
    summary: "Ceza ve geçişler > Dosya yükle; sonra Hepsini yansıt.",
    body: (
      <p>
        HGS dökümünü ya da ceza listesini Dosya yükle ile seçin. Program her
        satırı o gün aracı kullanan kiracıyla eşleştirir; daha önce yazılmış
        satırı ikinci kez almaz. Kiracıya yansıtılacak sekmesinde Hepsini
        yansıt&apos;a basınca tutarlar kiracının hesabına yazılır.
      </p>
    ),
    keywords: ["hgs", "ogs", "ceza", "geçiş", "yansıt", "köprü"],
    screens: ["charges"],
    route: { view: "charges" },
  },
  {
    id: "till",
    title: "Tahsilat ve gün sonu",
    summary: "Kasa ve faturalar: Tahsil et, Ödeme yap, Gün sonu.",
    body: (
      <p>
        Bir kiralamanın ya da satışın parasını kendi sayfasındaki Tahsil et ile
        alın; makbuzu hemen yazdırabilirsiniz. Akşam Gün sonu&apos;nda kasadaki
        parayı sayıp yazın: fark varsa nedenini sorar. Kapanan günün hareketleri
        artık değişmez.
      </p>
    ),
    keywords: ["kasa", "tahsilat", "makbuz", "gün sonu", "sayım"],
    screens: ["till"],
    route: { view: "till" },
  },
  {
    id: "deal",
    title: "Araç satmak: kapora, noter, teslim",
    summary: "Satışlar > Satış aç; sayfa sıradaki adımı gösterir.",
    body: (
      <p>
        Aracı, alıcıyı ve fiyatı yazın, Kapora al ile ödemeyi alıp makbuzu ve ön
        protokolü yazdırın. Satış sözleşmesi noterde yapılır; ruhsat, fotoğraf
        ve ekspertiz raporu tamamsa Teslim et&apos;e basıp noter gününü yazın.
        Kâr ve ortak payları teslimde kendiliğinden dağıtılır. Yanlış teslimi
        Teslimi geri al ile düzeltin; faturası kesildiyse önce faturayı iptal
        edin.
      </p>
    ),
    keywords: ["satış", "kapora", "noter", "kredi", "takas", "ortak"],
    screens: ["deals"],
    route: { view: "deals" },
  },
  {
    id: "appraisal",
    title: "Alınacak ya da takasa gelen aracı değerlendirmek",
    summary: "Alım ve takas > Araç değerlendir: araç ve vereceğiniz fiyat.",
    body: (
      <p>
        Plakayı yazınca aracın önceki değerlendirmeleri görünür. Boyalı ve
        değişen parçaları Hasar ekle ile krokide işaretleyebilirsiniz. Teklifin
        son günü Diğer bilgiler bölümündedir. Kaydettikten sonra anlaşırsanız
        kaydın sayfasında Stoğa al&apos;a basın: bilgiler stok kartına geçer.
        Anlaşamazsanız Reddet&apos;i seçin. Takasa gelen araç, satışta seçilir
        ve satış teslim edilince stoğa girer.
      </p>
    ),
    keywords: ["takas", "değerlendirme", "ekspertiz", "teklif", "alım"],
    screens: ["appraisals"],
    route: { view: "appraisals" },
  },
  {
    id: "wanted",
    title: "Araç arayan müşteriye haber vermek",
    summary: "Arayışlar > Arayış ekle; uyan araç gelince Bugün'de görünür.",
    body: (
      <p>
        Müşterinin aradığı markayı, modeli ve bütçesini yazın. Stoğa uyan bir
        araç girince arayış Bugün ekranında haber verilecekler arasına düşer;
        oradan müşteriye hazır metinle WhatsApp&apos;tan yazabilirsiniz.
      </p>
    ),
    keywords: ["arayış", "talep", "haber ver", "bekleyen"],
    screens: ["wanted"],
    route: { view: "wanted" },
  },
  {
    id: "documents",
    title: "Muayene, sigorta ve kasko bitişleri",
    summary: "Araçlar > Evrakı yaklaşan; tarih aracın Özet sekmesinde değişir.",
    body: (
      <p>
        Aracın Özet sekmesinde Tarihleri değiştir&apos;e basıp bitiş günlerini
        yazın. Bitmek üzere olanlar Bugün ekranında ve Araçlar &gt; Evrakı
        yaklaşan sekmesinde görünür. Kaç gün önce görüneceğini aynı sayfanın
        Kurallar sekmesinden değiştirirsiniz.
      </p>
    ),
    keywords: ["muayene", "sigorta", "kasko", "evrak", "ruhsat"],
    screens: ["vehicles"],
    route: { view: "vehicles", tab: "documents" },
  },
  {
    id: "upkeep",
    title: "Bakım planı ve aracı bakıma almak",
    summary: "Araç > Bakım: plan, yapılan bakım ve km kayıtları.",
    body: (
      <p>
        Bakım sekmesinde Plan ekle ile kaç ayda ya da kaç km&apos;de bir bakım
        yapılacağını yazın. Aracı servise verirken Bakıma al&apos;a basın; o
        sürede müsait görünmez. Bakım bitince Bakımı kaydet&apos;te günü,
        km&apos;yi ve tutarı yazın: plan bu günden saymaya başlar, tutar masrafa
        eklenir.
      </p>
    ),
    keywords: ["bakım", "servis", "km", "periyodik"],
    screens: ["vehicles"],
    route: { view: "vehicles", tab: "off" },
  },
  {
    id: "damage",
    title: "Hasar krokisi",
    summary: "Araç > Hasar > Krokiyi düzenle: parçaya tıklayın, türünü seçin.",
    body: (
      <p>
        Hasar sekmesinde Krokiyi düzenle&apos;ye basın, çizimde parçaya tıklayıp
        çizik, göçük ya da boya durumunu seçin ve Krokiyi kaydet&apos;e basın.
        Giderilen hasarda Onarıldı&apos;ya basın; krokiden kalkar, geçmişte
        durur.
      </p>
    ),
    keywords: ["hasar", "kroki", "boya", "çizik", "göçük", "değişen"],
    screens: ["vehicles", "stock"],
  },
  {
    id: "prices",
    title: "Fiyatları yazmak ve toplu değiştirmek",
    summary:
      "Fiyatlar: günlük fiyatlar, ek kalemler; sezonlar Kurallar sekmesinde.",
    body: (
      <p>
        Her sınıfın günlük fiyatını kiralama süresine ve sezona göre yazın.
        Değişiklik önce taslak olur; Yürürlüğe koy&apos;a basınca seçtiğiniz
        günden sonra geçerlidir. Toplu değiştir ile bütün fiyatları oranla ya da
        tutarla artırıp indirebilir, sonucu yazmadan önce görebilirsiniz.
      </p>
    ),
    keywords: ["fiyat", "zam", "sezon", "tarife", "indirim", "hafta sonu"],
    screens: ["prices"],
    route: { view: "prices" },
  },
  {
    id: "stock",
    title: "Satılacak aracı stoğa almak",
    summary: "Stok araçlar > Araç al: bilgisi, sahipliği, fiyatı.",
    body: (
      <p>
        Araç al&apos;da plakayı ve araç bilgilerini, aracın sizin mi, ortaklı mı
        yoksa konsinye mi olduğunu ve fiyatları yazın. Fotoğraf, ruhsat ve
        ekspertiz raporunu Belgeler sekmesine ekleyin. Masrafları yazdıkça
        güncel maliyet ve kalan kâr Özet ve kâr sekmesinde görünür.
      </p>
    ),
    keywords: ["stok", "alış", "konsinye", "ortak", "maliyet", "kâr"],
    screens: ["stock"],
    route: { view: "stock" },
  },
  {
    id: "listing",
    title: "İlan metni ve tanıtım kartı",
    summary: "Stok araç > İlan: metni kopyalayın, tanıtım kartını yazdırın.",
    body: (
      <p>
        İlan sekmesindeki metin araç bilgilerinden hazırlanır; Kopyala&apos;ya
        basıp ilan sitesine yapıştırın. Metnin kalıbını Stok araçlar &gt;
        Kurallar&apos;dan değiştirirsiniz. Araca konacak tanıtım kartını Diğer
        işlemler &gt; Taşıt tanıtım kartını yazdır&apos;dan alırsınız.
      </p>
    ),
    keywords: ["ilan", "kopyala", "tanıtım kartı", "fiyat kartı"],
    screens: ["stock"],
    route: { view: "stock" },
  },
  {
    id: "merge",
    title: "Aynı kişinin iki kaydını birleştirmek",
    summary: "Müşteri > Diğer işlemler > Aynı kişiyi birleştir.",
    body: (
      <p>
        Kalacak müşterinin sayfasını açın, Diğer işlemler&apos;den Aynı kişiyi
        birleştir&apos;i seçin ve öteki kaydı gösterin. Borcu, alacağı, araçları
        ve belgeleri kalan kayda geçer; öteki kayıt silinir. Yanlış kaydı
        seçtiyseniz, kalan kayda yeni bir işlem yazılana kadar aynı menüdeki
        Birleştirmeyi geri al ile dönersiniz.
      </p>
    ),
    keywords: ["birleştir", "mükerrer", "çift kayıt"],
    screens: ["customers"],
    route: { view: "customers" },
  },
  {
    id: "document-choices",
    title: "Belgede ne görüneceğini seçmek",
    summary:
      "Ayarlar > Belge seçenekleri: logo, telefon, imza yeri ve alt not.",
    body: (
      <p>
        Seçtikleriniz bundan sonra kesilen belgelerde geçerlidir; kesilmiş belge
        olduğu gibi kalır. Sözleşmede, tutanakta ve bilgilendirme yazısında imza
        yeri ile telefon hep basılır; faturada KDV hep yazar.
      </p>
    ),
    keywords: ["logo", "imza", "kaşe", "not", "belge", "telefon"],
    screens: ["settings"],
    route: { view: "settings", section: "documents" },
  },
  {
    id: "import",
    title: "Excel listesini içe aktarmak",
    summary: "Ayarlar > İçe ve dışa aktarma: araç, müşteri, stok ve fiyat.",
    body: (
      <p>
        Dosyanızı seçin, sütunları eşleştirin ve önizlemeye bakın. Yanlış
        aktarılan listeyi aktarım mesajındaki Geri al ile kaldırabilirsiniz.
      </p>
    ),
    keywords: ["excel", "içe aktar", "liste", "geri al"],
    screens: ["settings"],
    route: { view: "settings", section: "transfer" },
  },
  {
    id: "backup",
    title: "Yedek almak ve geri yüklemek",
    summary: "Ayarlar > Yedekleme: otomatik yedek, şimdi yedek al, geri yükle.",
    body: (
      <p>
        Program her gün bir kez ve kapanırken yedek alır. Ayarlar &gt;
        Yedekleme&apos;den hemen yedek alabilir, bir USB belleği ikinci klasör
        seçebilir ve eski bir yedeği geri yükleyebilirsiniz.
      </p>
    ),
    keywords: ["yedek", "geri yükle", "usb"],
    screens: ["settings"],
    route: { view: "settings", section: "backup" },
  },
];

/** The module an article's page is of; one without is of every program. */
const MODULE_OF: Readonly<Record<string, TripModule>> = {
  rental: "rental",
  return: "rental",
  charges: "charges",
  prices: "rates",
  till: "billing",
  deal: "deals",
  appraisal: "stock",
  wanted: "wanted",
  stock: "stock",
  listing: "stock",
  documents: "rates",
  upkeep: "rates",
};

/** The articles of the program's own pages. */
const helpOf = (
  isModuleOn: (module: string) => boolean
): readonly HelpArticle<Route>[] =>
  ARTICLES.filter(({ id }) => isModuleOn(MODULE_OF[id] ?? "core"));

export { helpOf };
