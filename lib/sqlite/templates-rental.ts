import type { TemplateDefinition } from "@handijitcom/doc-template";

import { OWN_MONEY } from "./templates";

/**
 * A consumer's contract is printed in 12 points at the least (6502 md. 4/1): the theme's smaller
 * labels and table heads are brought up to it inside `trip-contract`, and the boxes grow with them:
 * the room between the two lines is for the signature.
 */
const CONTRACT_CSS = `.trip-contract,.trip-contract p,.trip-contract li,.trip-contract td,.trip-contract th,.trip-contract .hd-section,.trip-contract .hd-sign__title,.trip-contract .hd-sign__caption{font-size:12pt;line-height:1.35}
.trip-contract p{margin:0 0 1.6mm}
.trip-contract .hd-signs>*{min-height:36mm}
.trip-contract .trip-items{margin:0 0 1.6mm 5mm}
.trip-sign{height:16mm;max-width:60mm;object-fit:contain;display:block}`;

/** The two who sign, the renter's signature drawn when it was taken on the screen. */
const signs = (left: string, right: string): string => `<div class="hd-signs">
<div><div class="hd-sign__title">${left}</div><div class="hd-sign__caption">{{firm}}</div></div>
<div><div class="hd-sign__title">${right}</div><div class="hd-sign__caption">{{renter.name}}</div>{{#if signature}}<img class="trip-sign" alt="İmza" src="{{signature | image}}">{{/if}}</div>
</div>`;

const FIRM = `<p><strong>Kiraya veren:</strong> {{firmLine}}, {{company.address}}, {{company.phone}}<br>
Vergi no: {{company.taxNumber}} · Yetki belgesi no: {{owner.licenceNo | default:"–"}}{{#if owner.mersisNo}} · MERSİS: {{owner.mersisNo}}{{/if}}{{#if owner.name}} · {{owner.name}}, kimlik no {{owner.idNo}}{{/if}}</p>`;

const TERMS = `<div class="hd-section">GENEL KOŞULLAR</div>
{{#each terms as term}}
<p><strong>{{term.no}}. {{term.title}}.</strong> {{term.text}}</p>
{{#each term.items as item}}<p class="trip-items">{{item}}</p>{{/each}}
{{/each}}`;

/** What comes off the price before its total; nothing is written without a discount. */
const DISCOUNT =
  "{{#if discount}}ara toplam {{discount.gross | money}}; {{discount.name}} {{discount.amount | money}}; {{/if}}";

/** Kiralama sözleşmesi (Kiralama Yön. md. 10), a copy for each side. */
const RENTAL_CONTRACT: TemplateDefinition = {
  key: "trip.rental-contract",
  name: "Kiralama sözleşmesi",
  kind: "contract",
  paper: "A4",
  css: CONTRACT_CSS,
  source: `{{#each copies as copy}}
<div class="hd-sheet trip-contract">
{{> letterhead}}
{{#if stamp}}<p><strong>{{stamp}}</strong></p>{{/if}}
<p>No: <strong>{{code}}</strong> · Düzenleme: {{today | day}} · {{copy}}</p>
${FIRM}
<p><strong>Kiracı:</strong> {{renter.name}}, {{renter.idNo | default:"........................"}}, {{renter.address | default:"........................"}}, {{renter.phone | phone | default:"........................"}}{{#if renter.email}}, {{renter.email}}{{/if}}</p>
<p><strong>Sürücüler:</strong></p>
{{#each drivers as driver}}
<p>{{driver.role}}: {{driver.name}} · {{driver.idKind}} {{driver.idNo}}{{#if driver.country}} ({{driver.country}}){{/if}} · doğum {{driver.birthOn | day}} · ehliyet {{driver.licenceNo}}, sınıf {{driver.licenceClass}}, veriliş {{driver.issuedOn | day}}{{#if driver.validUntil}}, geçerlilik {{driver.validUntil | day}}{{/if}} · {{driver.address}}{{#if driver.phone}} · {{driver.phone | phone}}{{/if}}</p>
{{/each}}
<p><strong>Araç:</strong> {{vehicle.plate}} · {{vehicle.title}} · {{vehicle.year | default:"........"}} · {{vehicle.gear | default:"........"}} · {{vehicle.fuel | default:"........"}} · teslim km {{vehicle.km | default:"teslimde yazılır"}} · enerji {{vehicle.level | default:"teslimde yazılır"}}</p>
{{#if changes}}{{#each changes as change}}<p>{{change}}</p>{{/each}}{{/if}}
<p><strong>Süre:</strong> {{from}} – {{to}} · Teslim: {{pickupPlace | default:"kiraya verenin adresi"}} · İade: {{returnPlace | default:"kiraya verenin adresi"}}</p>
{{#if extension}}<p><strong>{{extension}}</strong></p>{{/if}}
<p><strong>Km sınırı:</strong> {{kmLimit}} · Aşan her km: {{extraKm}}</p>
<p><strong>Bedel</strong> (KDV dahil): {{rentText}}{{#each extras as extra}}; {{extra}}{{/each}}; ${DISCOUNT}<strong>{{totalLabel}} {{total | money}}</strong></p>
<p><strong>Depozito:</strong> {{deposit}}<br>
<strong>Geç teslim bedeli:</strong> {{lateFee}}<br>
<strong>Güvence:</strong> {{cover}}, bedelsiz{{#if deductible}} · muafiyet: {{deductible | money}}{{/if}} · güvence dışı haller 9. koşuldadır · ferdi kaza sigortası: {{accident}}<br>
<strong>Yol yardımı ve hasar bildirimi:</strong> {{owner.roadsidePhone | default:company.phone}}</p>
${OWN_MONEY}
${TERMS}
{{#if specialTerms}}<p style="white-space:pre-line"><strong>Özel şartlar:</strong> {{specialTerms}}</p>{{/if}}
<div class="hd-keep">
{{#if hasDeposit}}<p>Depozitodan 5. koşulda yazılı tutarların karşılanmasını onaylıyorum. Kiracı imza ........</p>{{/if}}
<p>Sözleşmenin bir nüshasını araç teslim edilmeden aldım.</p>
${signs("Kiraya veren", "Kiracı")}
</div>
{{> payment}}
{{> footer}}
</div>
{{/each}}`,
};

/** Araç teslim ve iade belgesi (Kiralama Yön. md. 12, 16/6). */
const HANDOVER_SLIP: TemplateDefinition = {
  key: "trip.handover-slip",
  name: "Teslim ve iade belgesi",
  kind: "contract",
  paper: "A4",
  css: CONTRACT_CSS,
  source: `{{#each copies as copy}}
<div class="hd-sheet trip-contract">
{{> letterhead}}
<p>Sözleşme: <strong>{{code}}</strong> · {{copy}}</p>
<p>Kiracı: {{renter.name}}{{#if renter.phone}}, {{renter.phone | phone}}{{/if}}<br>
Araç: {{vehicle.plate}}, {{vehicle.title}} · Tarih ve saat: {{at}} · Yer: {{place | default:"kiraya verenin adresi"}}<br>
Km: {{km}} · Enerji: {{level}} · Temizlik: {{clean}}</p>
{{#if checklist}}<p>Kontrol listesi: {{checklist}}</p>{{/if}}
{{#if note}}<p>Not: {{note}}</p>{{/if}}
{{#if damage}}
<div class="hd-keep"><img alt="Hasar krokisi" style="display:block;width:100%;max-height:80mm" src="{{sketch | image}}"></div>
<table class="hd-table">
<thead><tr><th>No</th><th>Parça</th><th>Hasar ve arızalar</th><th>Boyut</th><th>Not</th><th>Durum</th></tr></thead>
<tbody>
{{#each damage as mark}}
<tr><td>{{mark.sign}}</td><td>{{mark.part}}</td><td>{{mark.kind}}</td><td>{{mark.size}}</td><td>{{mark.note}}</td><td>{{mark.state}}</td></tr>
{{/each}}
</tbody>
</table>
{{else}}
<p>Araçta görünen hasar ya da arıza yoktur.</p>
{{/if}}
{{#if isOut}}
<p>Araç yukarıdaki durumda kiracıya teslim edilmiştir. Belgede olmayan bir hasarı fark ederseniz hemen bildiriniz.</p>
{{else}}
<p>Araç yukarıdaki durumda geri alınmıştır. Teslim belgesine göre yeni hasar: {{newDamage}}.</p>
{{#if leftAt}}<p>Araç {{leftAt}} anında {{place | default:"kiraya verenin adresi"}} yerine bırakılmış, kiraya veren tarafından {{at}} anında fiilen teslim alınmıştır. Bu belge aynı gün elektronik olarak gönderilir.</p>{{/if}}
<p>Farklar: {{differences}}. İmza, bedeli kabul anlamına gelmez.</p>
{{/if}}
${OWN_MONEY}
{{#if held}}<p>Tutulan depozito: {{held | money}}</p>{{/if}}
<div class="hd-keep">
<p>Bu belgenin bir nüshasını aldım.</p>
${signs("Kiraya veren", "Kiracı ya da sürücü")}
</div>
{{> payment}}
{{> footer}}
</div>
{{/each}}`,
};

/** Ön bilgilendirme ve rezervasyon formu (Kiralama Yön. md. 10/2, 11). */
const preContract = (key: string, name: string): TemplateDefinition => ({
  key,
  name,
  kind: "contract",
  paper: "A4",
  css: CONTRACT_CSS,
  source: `<div class="trip-contract">
{{> letterhead}}
<p>{{#if code}}No: <strong>{{code}}</strong> · {{/if}}Tarih: {{today | day}}</p>
<p><strong>Kiraya veren:</strong> {{firm}}, {{company.address}}, {{company.phone}}, yetki belgesi no {{owner.licenceNo | default:"–"}}</p>
<p><strong>Kiracı:</strong> {{renter.name}}{{#if renter.idNo}}, {{renter.idNo}}{{/if}}{{#if renter.phone}}, {{renter.phone | phone}}{{/if}}{{#if renter.email}}, {{renter.email}}{{/if}}</p>
{{#if additionalDriver}}<p><strong>Ek sürücü:</strong> {{additionalDriver}}</p>{{/if}}
<p><strong>Araç sınıfı:</strong> {{class}}{{#if vehicle}} · {{vehicle}}{{/if}} · km sınırı {{kmLimit}}</p>
<p><strong>Alış:</strong> {{from}}, {{pickupPlace | default:"kiraya verenin adresi"}} · <strong>Dönüş:</strong> {{to}}, {{returnPlace | default:"kiraya verenin adresi"}}</p>
<p><strong>Bedel:</strong> {{priceText}} · ${DISCOUNT}<strong>Toplam (KDV dahil):</strong> {{total | money}}{{#if hasPayment}} · <strong>Ön ödeme:</strong> {{paid | money}}{{/if}} · <strong>Depozito:</strong> {{deposit}}</p>
{{#if hasPayment}}<p><strong>Bu formu onayladığınızda {{paid | money}} ön ödeme yapma yükümlülüğü altına girersiniz.</strong></p>{{/if}}
<ul>
{{#each notes as note}}<li>{{note}}</li>{{/each}}
</ul>
<p>Ek: kira sözleşmesi genel koşulları.</p>
<div class="hd-signs"><div><div class="hd-sign__title">Kiracı</div><div class="hd-sign__caption">{{renter.name}}</div></div></div>
${TERMS}
{{> payment}}
{{> footer}}
</div>`,
});
const RESERVATION_FORM = preContract(
  "trip.reservation-confirm",
  "Rezervasyon formu"
);
const PRE_INFORMATION = preContract(
  "trip.pre-information",
  "Ön bilgilendirme formu"
);

/** The letter that asks for a fine to be written to the one who drove (2918 md. 116). */
const DRIVER_NOTICE: TemplateDefinition = {
  key: "trip.driver-notice",
  name: "Sürücü bildirim yazısı",
  kind: "report",
  paper: "A4",
  source: `{{> letterhead}}
<p style="margin-top:8mm"><strong>{{office}}</strong></p>
<p><strong>Konu:</strong> {{documentNo}} sayılı trafik cezası tutanağı</p>
<p>{{plate}} plakalı aracımız, {{at}} tarihinde {{place}} yerindeki ihlal sırasında {{code}} sayılı sözleşmeyle kiradaydı. Araç {{from}} ile {{to}} arasında aşağıdaki kiracıdaydı:</p>
<p>{{renter.name}}, {{renter.idNo | default:"–"}}, {{renter.address}}, sürücü belgesi {{renter.licenceNo | default:"–"}}</p>
<p>2918 sayılı Karayolları Trafik Kanununun 116. maddesinin son fıkrası gereğince idari para cezası karar tutanağının kiracı adına düzenlenmesini talep ederiz.</p>
<p>Ekler: kira sözleşmesi, teslim ve iade belgesi.</p>
<div class="hd-signs"><div><div class="hd-sign__title">{{today | day}}</div><div class="hd-sign__caption">{{firm}}, kaşe ve imza</div></div></div>
{{> footer}}`,
};

/** Aydınlatma metni (6698 md. 10): read, never agreed to. */
const PRIVACY_NOTICE: TemplateDefinition = {
  key: "trip.privacy-notice",
  name: "Aydınlatma metni",
  kind: "report",
  paper: "A4",
  source: `{{> letterhead}}
<p><strong>Veri sorumlusu:</strong> {{firm}}, {{company.address}}, {{company.phone}}</p>
<p><strong>Hangi verileriniz:</strong> {{text.data}}</p>
<p><strong>Neden ve hangi hukuki sebeple:</strong> {{text.why}}</p>
<p><strong>Nasıl topluyoruz:</strong> {{text.how}}</p>
<p><strong>Kimlerle, neden paylaşıyoruz:</strong> {{text.whom}}</p>
<p><strong>Haklarınız (6698 sayılı Kanun, madde 11):</strong> Bize başvurarak;</p>
<ul>
<li>verinizin işlenip işlenmediğini öğrenebilir, işlenmişse bilgi isteyebilirsiniz,</li>
<li>neden işlendiğini ve amacına uygun kullanılıp kullanılmadığını öğrenebilirsiniz,</li>
<li>yurt içinde ya da yurt dışında kimlere aktarıldığını öğrenebilirsiniz,</li>
<li>eksik ya da yanlış verinin düzeltilmesini isteyebilirsiniz,</li>
<li>kanundaki koşullar oluşmuşsa silinmesini ya da yok edilmesini isteyebilirsiniz,</li>
<li>düzeltme ve silmenin, verinin aktarıldığı kişilere bildirilmesini isteyebilirsiniz,</li>
<li>yalnız otomatik sistemlerle yapılan bir inceleme sonucunda aleyhinize çıkan sonuca itiraz edebilirsiniz,</li>
<li>kanuna aykırı işleme yüzünden zarar gördüyseniz zararınızın giderilmesini isteyebilirsiniz.</li>
</ul>
<p>Başvurunuzu yukarıdaki adrese yazılı olarak yapabilirsiniz.</p>
<p>Bu metni okudum, bilgilendirildim.</p>
<div class="hd-signs"><div><div class="hd-sign__title">{{person}}</div><div class="hd-sign__caption">Tarih: {{today | day}}</div></div></div>
{{> footer}}`,
};

export {
  DRIVER_NOTICE,
  HANDOVER_SLIP,
  PRE_INFORMATION,
  PRIVACY_NOTICE,
  RENTAL_CONTRACT,
  RESERVATION_FORM,
};
