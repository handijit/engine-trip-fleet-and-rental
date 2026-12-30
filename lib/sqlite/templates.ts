import type { TemplateDefinition } from "@handijitcom/doc-template";

/** A labelled box of the theme (`hd-field`). */
const field = (label: string, value: string, look = ""): string =>
  `<div class="hd-field${look}"><div class="hd-field__label">${label}</div><div class="hd-field__value">${value}</div></div>`;
/**
 * A record's own money at the end of its paper (ORTAK section 17): its total, what was paid for it
 * and what is left; the customer's other debts are on the account's statement alone. The data's
 * `own` is `OwnMoney`. A paper kept by an earlier version prints by the template it was given with.
 */
const ownMoneyBox = (first: string): string => `{{#if own}}
<table class="hd-totals">
${first}{{#if own.paid}}<tr><td>Ödenen</td><td class="num">{{own.paid | money}}</td></tr>{{/if}}
{{#if own.back}}<tr><td>Geri verilecek</td><td class="num">{{own.back | money}}</td></tr>{{else}}<tr><td>Kalan</td><td class="num">{{own.left | money}}</td></tr>{{/if}}
</table>
{{/if}}`;
const OWN_MONEY = ownMoneyBox(
  `{{#if own.discount}}<tr><td>Ara toplam</td><td class="num">{{own.discount.gross | money}}</td></tr>
<tr><td>{{own.discount.name}}</td><td class="num">{{own.discount.amount | money}}</td></tr>{{/if}}
<tr><td>{{ownLabel | default:"Toplam"}}</td><td class="num">{{own.total | money}}</td></tr>
`
);
/** The same under an invoice, whose own totals end with "Genel toplam" just above it. */
const OWN_PAID = ownMoneyBox("");
const WIDE = " hd-field--2";
const FULL = " hd-field--4";

/** A vehicle's own card: what it is, its papers' end days, its damage. */
const VEHICLE_CARD: TemplateDefinition = {
  key: "trip.vehicle-card",
  name: "Araç kartı",
  kind: "report",
  paper: "A4",
  source: `{{> letterhead}}
<div class="hd-section">01 · ARAÇ</div>
<div class="hd-boxes">
${field("Plaka", "{{vehicle.plate}}", " hd-field--key")}
${field("Marka ve model", "{{vehicle.title}}", WIDE)}
${field("Model yılı", '{{vehicle.year | default:"–"}}')}
${field("Şasi no", '{{vehicle.vin | default:"–"}}', WIDE)}
${field("Renk", '{{vehicle.color | default:"–"}}')}
${field("Yakıt ve vites", '{{vehicle.drive | default:"–"}}')}
${field("Km", '{{vehicle.km | default:"–"}}')}
${field("Sınıf", '{{vehicle.class | default:"–"}}')}
${field("HGS etiket no", '{{vehicle.tag | default:"–"}}', WIDE)}
</div>
<div class="hd-section">02 · EVRAK BİTİŞLERİ</div>
<div class="hd-boxes hd-boxes--3">
${field("Muayene", "{{vehicle.inspection | day}}")}
${field("Trafik sigortası", "{{vehicle.insurance | day}}")}
${field("Kasko", "{{vehicle.casco | day}}")}
</div>
<div class="hd-section">03 · HASAR VE BOYA</div>
<div class="hd-keep"><img alt="Hasar krokisi" style="display:block;width:100%;max-height:90mm" src="{{sketch | image}}"></div>
{{#if damage}}
<table class="hd-table">
<thead><tr><th>No</th><th>Parça</th><th>Durum</th><th>Boyut</th><th>Not</th></tr></thead>
<tbody>
{{#each damage as mark}}
<tr><td>{{mark.sign}}</td><td>{{mark.part}}</td><td>{{mark.kind}}</td><td>{{mark.size}}</td><td>{{mark.note}}</td></tr>
{{/each}}
</tbody>
</table>
{{else}}
<p>Kayıtlı hasar, boya ya da değişen parça yok.</p>
{{/if}}
{{> footer}}`,
};

/** Taşıt tanıtım kartı (Ticaret Yön. md. 20): stands on the vehicle, read from a step away. */
const PRICE_CARD: TemplateDefinition = {
  key: "trip.price-card",
  name: "Taşıt tanıtım kartı",
  kind: "card",
  paper: "A5",
  css: `.trip-name{font-size:17pt;font-weight:700;line-height:1.2;margin:3mm 0 1mm}
.trip-price{font-size:25pt;font-weight:700;margin:5mm 0 0;text-align:right}`,
  source: `{{> letterhead}}
<div class="trip-name">{{vehicle.title}}</div>
<p>{{vehicle.line}}</p>
<div class="hd-boxes">
${field("Plaka", "{{vehicle.plate}}", " hd-field--key")}
${field("Model yılı", '{{vehicle.year | default:"–"}}')}
${field("Şasi son 6 hane", '{{vehicle.vinEnd | default:"–"}}', WIDE)}
${field("Yakıt", '{{vehicle.fuel | default:"–"}}')}
${field("Km", '{{vehicle.km | default:"–"}}')}
${field("Kalan garanti", "{{vehicle.warranty}}", WIDE)}
${field("Boyalı ve değişen", "{{vehicle.paint}}", FULL)}
${field("Hasar kaydı", "{{vehicle.damage}}", FULL)}
${field("Rehin ya da haciz", "{{vehicle.restriction}}", FULL)}
</div>
<div class="trip-price">{{vehicle.price}}</div>
<p>{{company.name}} · Yetki belgesi no {{licenceNo | default:"–"}}</p>`,
};

/** The plate with its QR code, for the key's tag or the back of a file. */
const plateLabel = (
  key: string,
  paper: "label-60x40" | "label-40x30",
  [plate, code, title]: readonly [string, string, string]
): TemplateDefinition => ({
  key,
  name: "Plaka etiketi",
  kind: "label",
  paper,
  css: `.trip-plate{font-size:${plate};font-weight:700;text-align:center;white-space:nowrap;line-height:1.15}
.trip-code{display:flex;gap:2mm;align-items:center;margin-top:1mm}
.trip-code img{width:${code};height:${code};flex:none}
.trip-code div{font-size:${title};line-height:1.25;overflow-wrap:anywhere}`,
  source: `<div class="trip-plate">{{plate}}</div>
<div class="trip-code"><img alt="" src="{{plate | qr}}"><div>{{title}}</div></div>`,
});
const PLATE_LABEL = plateLabel("trip.plate-label-60x40", "label-60x40", [
  "21pt",
  "22mm",
  "9.5pt",
]);
const SMALL_PLATE_LABEL = plateLabel("trip.plate-label-40x30", "label-40x30", [
  "14pt",
  "16mm",
  "7pt",
]);

const SLIP_TERMS = [
  "Araç satılmak üzere işletmeye bırakılmıştır; mülkiyeti sahibinde kalır. Satış noterde yapılır.",
  "Araç satılırsa yukarıdaki tutar, noter satışından sonra sahibine ödenir; aracılık ücreti bu tutardan düşülmez.",
  "Süre bitince araç, sahibine geri verilir. Sahibi aracı daha önce de isteyebilir.",
  "İşletme aracı özenle saklar; deneme sürüşü dışında kullanmaz. Araç işletmedeyken doğan arıza ve hasardan işletme sorumludur.",
  "Tarafların bu belgedeki adresleri tebligat adresidir.",
] as const;

/** Taşıt teslim belgesi (Ticaret Yön. md. 19), a copy for each side, each on its own page. */
const CONSIGNMENT_SLIP: TemplateDefinition = {
  key: "trip.consignment-slip",
  name: "Taşıt teslim belgesi",
  kind: "contract",
  paper: "A4",
  source: `{{#each copies as copy}}
<div class="hd-sheet">
{{> letterhead}}
<p class="hd-muted">{{copy}} · Tarih: {{today | day}}</p>
<div class="hd-section">01 · İŞLETME</div>
<div class="hd-boxes">
${field("Unvan", "{{company.legalName | default:company.name}}", WIDE)}
${field("Vergi no", '{{company.taxNumber | default:"........................"}}')}
${field("Yetki belgesi no", '{{licenceNo | default:"........................"}}')}
${field("Adres", '{{company.address | default:"........................"}}', " hd-field--3")}
${field("Telefon", '{{company.phone | default:"........................"}}')}
</div>
<div class="hd-section">02 · ARAÇ SAHİBİ</div>
<div class="hd-boxes">
${field("Ad soyad", "{{owner.name}}", WIDE)}
${field("Kimlik ya da vergi no", '{{owner.idNo | default:"........................"}}')}
${field("Telefon", '{{owner.phone | phone | default:"........................"}}')}
${field("Adres", '{{owner.address | default:"........................"}}', FULL)}
</div>
<div class="hd-section">03 · ARAÇ</div>
<div class="hd-boxes">
${field("Plaka", "{{vehicle.plate}}", " hd-field--key")}
${field("Marka, tip ve model yılı", "{{vehicle.title}}", WIDE)}
${field("Km", '{{vehicle.km | default:"........................"}}')}
${field("Şasi no", '{{vehicle.vin | default:"........................"}}', WIDE)}
${field("Tescil belgesi", '{{vehicle.registration | default:"........................"}}', WIDE)}
${field("Boyalı ve değişen parçalar", "{{vehicle.paint}}", FULL)}
${field("Sahibinin bildirdiği arıza, hasar ve donanım", "{{vehicle.statement}}", FULL)}
${field("Rehin, haciz ve benzeri kısıtlama", "{{vehicle.restriction}}", FULL)}
${field("Sahibine ödenecek tutar", "{{price}}", WIDE)}
${field("İşletmede kalacağı son gün", "{{until | day}}", WIDE)}
${field("Aracılık ücreti", "Satış bedelinin sahibine ödenecek tutarı aşan kısmı. Sahibinden ayrıca ücret alınmaz.", FULL)}
</div>
<div class="hd-section">04 · KOŞULLAR</div>
<ol>
${SLIP_TERMS.map((term) => `<li>${term}</li>`).join("\n")}
</ol>
<div class="hd-signs">
<div><div class="hd-sign__title">İşletme</div><div class="hd-sign__caption">{{company.legalName | default:company.name}}</div></div>
<div><div class="hd-sign__title">Araç sahibi</div><div class="hd-sign__caption">{{owner.name}}</div></div>
</div>
{{> footer}}
</div>
{{/each}}`,
};

export {
  OWN_MONEY,
  OWN_PAID,
  CONSIGNMENT_SLIP,
  field,
  FULL,
  PLATE_LABEL,
  PRICE_CARD,
  SMALL_PLATE_LABEL,
  VEHICLE_CARD,
  WIDE,
};
