/** Each output's name, on screen and as a file, by the code a page asks for it with. */
const OUTPUT_NAMES: Readonly<Record<string, string>> = Object.freeze({
  "account-statement": "Hesap dökümü",
  "vehicle-card": "Araç kartı",
  "plate-label": "Plaka etiketi",
  "price-card": "Taşıt tanıtım kartı",
  "consignment-slip": "Taşıt teslim belgesi",
});

export { OUTPUT_NAMES };
