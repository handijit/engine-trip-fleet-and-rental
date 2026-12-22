/** What a contract's general terms depend on. */
type TermsBasis = {
  /** A consumer's short rental: the regulation of 1 January 2027 holds. */
  readonly isRegulated: boolean;
  readonly isConsumer: boolean;
  readonly isKasko: boolean;
  /** A commercial renter's contract with a deductible of the kasko policy. */
  readonly hasDeductible: boolean;
  readonly graceMinutes: number;
};

type Term = {
  readonly title: string;
  readonly text: string;
  /** The cases listed under it, each with its letter. */
  readonly items: readonly string[];
};

/** What the owner's cover leaves out (Kiralama Yön. md. 16/10). */
const NOT_COVERED = [
  "a) alkol ya da uyuşturucu etkisinde sürüş; kırmızı ışıkta geçme; emniyet şeridini usulsüz kullanma; ters şeritten gitme; yarış ya da hız denemesi; zorunluluk yokken el freniyle ya da başka yolla aracın bilerek aniden döndürülmesi gibi ciddi güvenlik riski doğuran trafik kuralı ihlalleri;",
  "b) kiracının, sürücünün ya da bunların sorumlu olduğu veya birlikte yaşadığı kişilerin bilerek verdiği zarar;",
  "c) kiracının ya da sürücünün kusuru yüzünden aracı yetkisiz kişinin kullanması;",
  "ç) aracın yasa dışı işte kullanılması;",
  "d) kimlik tespitini engellemek için kaza yerinin terk edilmesi ya da resmî kaza tespit tutanağının düzenlenmemesi. Tedavi ve can güvenliği gibi mücbir sebepler bunun dışındadır.",
] as const;

/** Where a consumer's dispute goes (6502 md. 68, 73). */
const DISPUTE =
  "Bu sözleşmeden doğan uyuşmazlıkta, kanundaki parasal sınıra göre yerleşim yerinizdeki ya da işlemin yapıldığı yerdeki tüketici hakem heyetine ya da tüketici mahkemesine başvurabilirsiniz.";

/** The parts a condition does not leave out, as one text. */
const say = (...parts: readonly (string | false)[]): string =>
  parts.filter((part) => part !== false).join(" ");

/**
 * The rental contract's general terms, in their order. They are the company's to sign and the
 * program's to keep by the law: the user writes only the contract's own special terms.
 */
const generalTerms = ({
  isRegulated,
  isConsumer,
  isKasko,
  hasDeductible,
  graceMinutes,
}: TermsBasis): readonly Term[] => {
  const term = (
    title: string,
    text: string,
    items: readonly string[] = []
  ): Term => ({ title, text, items });
  return [
    term(
      "Kullanım",
      "Aracı yalnız bu sözleşmede yazılı sürücüler kullanabilir. Sürücünün ehliyeti araca uygun ve geçerli olmalıdır. Araç; yarışta, sürücü eğitiminde, başka aracı çekmekte, yük ya da yolcu taşımacılığında ve suç sayılan işlerde kullanılamaz, başkasına kiraya verilemez. Yurt dışına çıkış için kiraya verenin yazılı izni gerekir."
    ),
    term(
      "Teslim ve iade",
      say(
        "Teslimde ve iadede aracın km'si, enerji seviyesi ve görünen hasarları bir belgeye yazılır; bir nüshası kiracıya verilir ya da elektronik olarak gönderilir.",
        isRegulated &&
          "Araç, görevliyle karşılaşmadan bırakılırsa iade belgesi kiraya verenin aracı fiilen aldığı gün düzenlenip elektronik olarak gönderilir; aracın sözleşmeye uygun bırakılmasından sonra doğan hasar ve arızadan kiracı sorumlu değildir."
      )
    ),
    term(
      "Süre ve geç iade",
      `Araç yazılı gün ve saatte iade edilir. ${String(graceMinutes)} dakikaya kadar gecikmede bedel istenmez. Daha uzun gecikmede ön yüzdeki geç teslim bedeli uygulanır; bir günün geç teslim bedeli o günün kira bedelini geçmez. Süre, iki tarafın yazılı ya da elektronik onayıyla aynı koşullarla uzatılabilir.`
    ),
    term(
      "Km, enerji ve geçişler",
      say(
        "Km sınırı aşılırsa ön yüzdeki km bedeli ödenir. Araç teslim alındığı enerji seviyesinde iade edilir; eksikse eksik kısmın iade günündeki satış fiyatı ödenir. Otoyol, köprü ve tünel geçişlerinde yalnız gerçek geçiş ücreti istenir.",
        isRegulated && "Kiracı isterse hızlı geçiş etiketi bedelsiz verilir.",
        "Belgesi olmayan ve bu sözleşmede yazmayan hiçbir masraf istenmez."
      )
    ),
    term(
      "Depozito",
      "Depozitodan yalnız şunlar kesilebilir: ödenmemiş kira ve hizmet bedeli, geç teslim ve km aşımı bedeli, geçiş ücreti ve kiracıya ait trafik cezası, eksik enerji bedeli, kiracının kusuruyla doğan ve kasko ya da kiraya verenin güvencesi dışında kalan hasar. Kesinti, yapılmadan önce kiracıya kalem kalem bildirilir. Olağan yıpranma ile teslimde kolayca fark edilemeyen arıza, çizik ve göçük için kesinti yapılmaz, başka bir bedel de istenmez. Kalan tutar, sözleşmenin sona erdiği ve aracın iade edildiği günü izleyen 7 gün içinde geri verilir. Çek, senet, teminat mektubu ya da kefalet alınmaz."
    ),
    term(
      "Trafik cezaları",
      "Kiralama süresinde kiracının ya da sürücünün kural ihlalinden doğan cezalar kiracıya aittir. Kiraya veren, kiracının ve sürücünün bilgilerini yetkili kuruma bildirir. Araçtan ya da kiraya verenden kaynaklanan cezalar kiraya verene aittir."
    ),
    term(
      "Bakım ve yol yardımı",
      say(
        "Aracın olağan bakımı kiraya verene aittir. Kiracı uyarı ışığı yanarsa aracı güvenli yerde durdurur ve ön yüzdeki numarayı arar.",
        isRegulated &&
          "Bakımda geçen süre, ek bedel alınmadan kira süresine eklenir.",
        "Kiraya verenin onayı olmadan onarım yaptırılmaz."
      )
    ),
    term(
      "Kaza, hasar ve arıza",
      say(
        "Kiracı kaza, hasar, arıza ya da hırsızlığı gecikmeden bildirir; kazada gereken tutanağı düzenletir. Güvenliği etkileyen hasar ve arızada kiraya veren aracı güvenle onarım yerine ulaştırır ya da bunun için kiracıya destek verir. Kiracı, kendisinin ya da izin verdiği kişinin kusuruyla doğan ve güvence dışında kalan zarardan sorumludur. Kiraya veren ispat etmedikçe arıza kiracıdan kaynaklanmamış sayılır. Kiracıdan kaynaklanmayan hasar ve arızada onarım, değer kaybı ve kira kaybı istenmez.",
        isRegulated &&
          "Hasar ve arıza bedeli ancak teslim ve iade belgeleri düzenlenmişse, hasar iade belgesinde yazılıysa ve hasar ile tutarı, kiraya verenle bağlantısı olmayan yetkili bir eksperin raporuyla belgelenmişse istenebilir. Değer kaybı ancak iki taraf anlaşırsa ya da sigorta tahkim kararı veya ilam niteliğinde bir karar varsa istenebilir. Kiracıdan kaynaklanmadığı açık olan ve güvenliği etkileyen hasar ve arızada en kısa sürede dengi bir araç verilir. Verilemezse olay günü dahil kalan sürenin kirası ve hizmet bedelleri ile depozito, olayı izleyen 7 gün içinde iade edilir."
      )
    ),
    term(
      "Güvence",
      say(
        "Araç zorunlu trafik sigortalıdır. Kiracının ve sürücünün hasardan doğan sorumluluğu, kira bedeli dışında bir bedel ya da koşul aranmadan kasko ya da kiraya verenin güvencesi altındadır. Kiracı ek sigorta, kasko ya da güvence almaya zorlanamaz. Güvence kapsamındaki hasarda onarım, değer kaybı ve kira kaybı istenmez.",
        isConsumer &&
          isKasko &&
          "Kasko poliçesindeki muafiyet kiracıdan istenmez.",
        hasDeductible &&
          "Kiracının kusuruyla doğan hasarda kasko poliçesindeki muafiyet bedeli (ön yüzde) istenebilir; bunu aşan tutar yalnız aşağıdaki hallerde istenir.",
        "Kiraya veren, yalnız şu nedenlerle doğan zararı güvence altına almaz:"
      ),
      NOT_COVERED
    ),
    term(
      "Kiracının feshi ve erken iade",
      "Kiracı aracı süresinden önce iade ederek sözleşmeyi sona erdirebilir. Kira borcu, aracın benzer koşullarla yeniden kiraya verilebileceği makul süreyle sınırlı olarak sürer. Kiraya veren, yapmaktan kurtulduğu giderleri ve aracı yeniden kiralayarak elde ettiği geliri kalan kira bedelinden indirir ve fazla ödenen tutarı geri verir."
    ),
    term(
      "Kiraya verenin feshi",
      say(
        "Kiraya veren, sözleşmeyi yalnız şu hallerde süresinden önce sona erdirebilir: aracın 1. maddeye aykırı kullanılması; kimlik ya da ehliyet bilgisinin gerçeğe aykırı olması; sürücünün ehliyetinin geçerliliğini yitirmesi; kira borcunun yazılı bildirimle verilen en az 10 günlük sürede ödenmemesi. Fesih gecikmeden yazılı ya da elektronik olarak bildirilir. Kullanılmayan günlerin bedeli 10. maddeye göre hesaplanır.",
        isRegulated &&
          "Kiraya veren, sözleşme kurulduktan sonra ancak kaza, hırsızlık, teknik arıza, doğal afet ya da zorlayıcı hal gibi kusuru olmayan bir nedenle aracı teslimden kaçınabilir; aldığı bütün bedeli ve depozitoyu geri verir."
      )
    ),
    term(
      "Unutulan eşya",
      "Araçta bulunan eşya aynı gün kiracıya bildirilir ve bildirimden başlayarak en az bir ay kiraya verenin iş yerinde saklanır. Kiraya veren, bu sürede alınmayan eşyadan sorumlu değildir."
    ),
    term(
      "Konum kaydı",
      "Araçta konum cihazı vardır. Konum kaydı 1774 sayılı Kanun gereği üç yıl saklanır ve yetkili kolluğa sunulur."
    ),
    term(
      "Uyuşmazlık",
      isRegulated ? DISPUTE : "Uyuşmazlıkta genel hükümler uygulanır."
    ),
    ...(isRegulated
      ? [
          term(
            "Aracın alınmaması",
            "Ön ödemeli rezervasyonda kiracı aracı mazeret bildirmeden almazsa araç 1–6 günlük kiralamada 12 saat, 7 gün ve üzerinde 1 gün bekletilir. Bu süre sonunda rezervasyon iptal edilirse ön ödemeden sırasıyla bir ya da üç günlük kira kesilir; kalan tutar ve depozito, iptali izleyen 7 gün içinde geri verilir. Araç bekleme süresi dolmadan başkasına kiralanırsa kesinti yapılmaz."
          ),
        ]
      : []),
  ];
};

/** What the reservation's form says beside its facts (Kiralama Yön. md. 11). */
const RESERVATION_TERMS: readonly string[] = Object.freeze([
  "Rezervasyonu neden göstermeden değiştirebilir ya da iptal edebilirsiniz. Alış saatine 24 saatten çok varsa kesinti yapılmaz; 24 saatten az kaldıysa iptalde bir günlük kira kesilir. Kalan tutar ve alınmışsa depozito, iptali izleyen 7 gün içinde iade edilir.",
  "Aracı mazeretsiz almazsanız araç sizin için 1–6 günlük kiralamada 12 saat, 7 gün ve üzerinde 1 gün bekletilir. Sonra rezervasyon iptal edilirse ön ödemeden sırasıyla bir ya da üç günlük kira kesilir; kalanı 7 gün içinde iade edilir. Araç bu süre dolmadan başkasına kiralanırsa kesinti yapılmaz.",
  "Ayırttığınız sınıfta araç yoksa ek bedel almadan dengi ya da üst sınıf araç verilir. Alt sınıf araç yalnız yazılı ya da elektronik onayınızla verilir ve fark 7 gün içinde iade edilir; istemezseniz ücretsiz iptal edersiniz ve ödediğiniz tutar 7 gün içinde geri verilir.",
  "Kiraya veren rezervasyonu iptal edemez ve bu formdaki koşulları tek taraflı değiştiremez. Kaza, hırsızlık, teknik arıza, doğal afet ya da zorlayıcı hal gibi kusuru olmayan nedenler bunun dışındadır; bu durumda gecikmeden bilgilendirilirsiniz.",
]);
/** What a renter is told before any contract, with a reservation or without one (md. 10/2). */
const PICKUP_TERMS: readonly string[] = Object.freeze([
  "Çocuk koltuğu isteğinizi alıştan en az 2 gün önce bildiriniz. Mevsim gerektiriyorsa araç kış lastiğiyle verilir.",
  "Teslimde sürücünün kimliği ve araca uygun, geçerli ehliyeti görülür; ehliyet gösterilmezse araç verilemez.",
  "Tarafların öteki hak ve yükümlülükleri ile fesih koşulları ekteki kira sözleşmesi genel koşullarındadır.",
]);

/** What a company tells about the personal data it keeps (6698 md. 10), by its trade. */
type PrivacyText = {
  readonly data: string;
  readonly why: string;
  readonly how: string;
  readonly whom: string;
};
const RENTAL_PRIVACY: PrivacyText = Object.freeze({
  data: "Kimlik, iletişim ve ehliyet bilgileriniz; kiralama, ödeme ve borç kayıtlarınız; aracın konumu, km'si, geçiş, ceza ve hasar kayıtları; teslimde ve iadede çekilen araç fotoğrafları.",
  why: "Sözleşmeyi kurmak ve yürütmek (6698 md. 5/2-c). Kiracıyı, aracı ve konum kaydını kolluğa bildirmek, faturayı düzenlemek (md. 5/2-ç; 1774 ek 3; vergi mevzuatı). Alacak, hasar ve cezaları izlemek (md. 5/2-e). Geçmiş kiralamalardaki ödeme ve hasar durumunu yeni kiralamada değerlendirmek (md. 5/2-f).",
  how: "Sizden ve belgelerinizden, bilgisayar kaydıyla; araçtaki konum cihazından otomatik yolla.",
  whom: "Kimlik ve kiralama bilgileri kolluğa ve trafik cezası için yetkili kuruma; fatura bilgileri Gelir İdaresi Başkanlığı'na ve mali müşavire; hasar dosyası sigorta şirketine ve ekspere; denetimde istenen sözleşme ve belgeler Ticaret Bakanlığı'na.",
});
const GALLERY_PRIVACY: PrivacyText = Object.freeze({
  data: "Kimlik ve iletişim bilgileriniz; araç, satış, ödeme ve borç kayıtlarınız.",
  why: "Alım satım ve aracılık işini yürütmek (md. 5/2-c). Fatura düzenlemek, belge saklamak (md. 5/2-ç). Alacağı izlemek ve garanti başvurularını karşılamak (md. 5/2-e).",
  how: "Sizden ve belgelerinizden, bilgisayar kaydıyla.",
  whom: "Satış için noter; kredi istediyseniz seçtiğiniz banka; fatura için Gelir İdaresi Başkanlığı ve mali müşavir; araç sahibine ya da ortağına yalnız satış bedeli.",
});

export type { PrivacyText, Term, TermsBasis };
export {
  GALLERY_PRIVACY,
  generalTerms,
  PICKUP_TERMS,
  RENTAL_PRIVACY,
  RESERVATION_TERMS,
};
