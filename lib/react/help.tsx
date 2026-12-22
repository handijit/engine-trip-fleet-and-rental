import type { HelpArticle } from "@handijitcom/app-kit/react";

import type { Route } from "./routes";

/** The help panel's articles (TASARIM section 11): one per main task, the open screen's first. */
const HELP: readonly HelpArticle<Route>[] = [
  {
    id: "documents",
    title: "Muayene, sigorta ve kasko bitişleri",
    summary: "Araçlar > Evrakı yaklaşan; tarih aracın Özet sekmesinde değişir.",
    body: (
      <p>
        Aracın Özet sekmesinde Tarihleri değiştir&apos;e basıp bitiş günlerini
        yazın. Bitmek üzere olanlar Bugün ekranında ve Araçlar &gt; Evrakı
        yaklaşan sekmesinde görünür. Kaç gün önce görüneceğini Ayarlar &gt;
        Evrak ve bakım&apos;dan değiştirirsiniz.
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
    route: { view: "vehicles" },
  },
  {
    id: "prices",
    title: "Fiyatları yazmak ve toplu değiştirmek",
    summary: "Ayarlar > Fiyatlar > Fiyat listesini aç.",
    body: (
      <p>
        Her sınıfın günlük fiyatını kiralama süresine ve sezona göre yazın.
        Değişiklik önce taslak olur; Yürürlüğe koy&apos;a basınca seçtiğiniz
        günden sonra geçerlidir. Toplu değiştir ile bütün fiyatları oranla ya da
        tutarla artırıp indirebilir, sonucu yazmadan önce görebilirsiniz.
      </p>
    ),
    keywords: ["fiyat", "zam", "sezon", "tarife", "indirim", "hafta sonu"],
    screens: ["settings"],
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
        basıp ilan sitesine yapıştırın. Metnin kalıbını Ayarlar &gt; Stok
        araçlar&apos;dan değiştirirsiniz. Araca konacak tanıtım kartını Diğer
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
        birleştir&apos;i seçin ve öteki kaydı gösterin. Hesabı, araçları ve
        belgeleri kalan kayda geçer; öteki kayıt silinir.
      </p>
    ),
    keywords: ["birleştir", "mükerrer", "çift kayıt"],
    screens: ["customers"],
    route: { view: "customers" },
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
    route: { view: "settings", section: "import" },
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

export { HELP };
