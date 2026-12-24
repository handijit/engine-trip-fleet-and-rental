/** Each output's name, on screen and as a file, by the code a page asks for it with. */
const OUTPUT_NAMES: Readonly<Record<string, string>> = Object.freeze({
  "account-statement": "Hesap dökümü",
  payment: "Makbuz",
  "down-payment": "Kapora makbuzu",
  invoice: "Fatura",
  "cash-close": "Gün sonu",
  "rental-contract": "Kiralama sözleşmesi",
  "handover-slip": "Teslim ve iade belgesi",
  "reservation-confirm": "Rezervasyon formu",
  "pre-information": "Ön bilgilendirme formu",
  "driver-notice": "Sürücü bildirim yazısı",
  "privacy-notice": "Aydınlatma metni",
  "vehicle-card": "Araç kartı",
  "plate-label": "Plaka etiketi",
  "appraisal-form": "Değerlendirme formu",
  "sale-protocol": "Araç satışı ön protokolü",
  "delivery-slip": "Araç teslim tutanağı",
  "profit-statement": "Kâr ve ortak payı dökümü",
  "price-card": "Taşıt tanıtım kartı",
  "consignment-slip": "Taşıt teslim belgesi",
});

/**
 * The columns of an account's statement, on screen, on paper and in Excel. What stands against a
 * debt is not always a payment: the price of a vehicle the company owes its owner is one too.
 */
const STATEMENT_WORDS = Object.freeze({
  credit: "Alacak",
  creditTotal: "Alacak toplamı",
  balance: "Bakiye",
} as const);

export { OUTPUT_NAMES, STATEMENT_WORDS };
