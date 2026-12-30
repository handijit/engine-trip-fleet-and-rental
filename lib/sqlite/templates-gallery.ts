import type { TemplateDefinition } from "@handijitcom/doc-template";

import { field, FULL, OWN_MONEY, WIDE } from "./templates";

const signs = (left: string, right: string): string =>
  `<div class="hd-signs"><div><div class="hd-sign__title">${left}</div><div class="hd-sign__caption">{{company.legalName | default:company.name}}</div></div>
<div><div class="hd-sign__title">${right}</div><div class="hd-sign__caption">{{buyer.name}}</div></div></div>`;

/**
 * Araç satışı ön protokolü: no sale's contract, which only the notary makes (KTK md. 20/d). The
 * report's fee and the warranty are the regulation's (Ticaret Yön. md. 16–18).
 */
const SALE_PROTOCOL: TemplateDefinition = {
  key: "trip.sale-protocol",
  name: "Araç satışı ön protokolü",
  kind: "contract",
  paper: "A4",
  source: `{{> letterhead}}
{{#if stamp}}<p><strong>{{stamp}}</strong></p>{{/if}}
<p>No: <strong>{{code}}</strong> · Tarih: {{today | day}}</p>
<p><strong>İşletme:</strong> {{company.legalName | default:company.name}}, {{company.address | default:"........................"}}, {{company.phone | default:"........................"}}, yetki belgesi no {{licenceNo | default:"........................"}}</p>
<p><strong>Alıcı adayı:</strong> {{buyer.name}}, {{buyer.idNo | default:"........................"}}, {{buyer.address | default:"........................"}}, {{buyer.phone | phone | default:"........................"}}</p>
<p><strong>Araç:</strong> {{vehicle.plate}}, {{vehicle.title}}, şasi {{vehicle.vin | default:"........................"}}, {{vehicle.km | default:"........................"}}</p>
<div class="hd-boxes hd-boxes--3">
{{#if discount}}
${field("Satış fiyatı", "{{discount.gross | money}}")}
${field("{{discount.name}}", "{{discount.amount | money}}")}
{{/if}}
${field("Satış bedeli", "{{price | money}}", " hd-field--key")}
${field("Ödeme yolu", "{{paymentWay}}")}
${field("Takas", '{{tradein | default:"Yok"}}')}
${field("Alınan kapora", "{{#if paid}}{{paid | money}}{{else}}Yok{{/if}}")}
${field("Kalan", "{{left | money}}")}
${field("Öngörülen noter günü", '{{notaryOn | day | default:"........................"}}')}
</div>
<ol>
<li><strong>Bu belge satış sözleşmesi değildir ve aracın mülkiyetini devretmez. Satış yalnız noterde yapılır.</strong></li>
<li>Kapora satış bedelinden düşülür. Cayma parası değildir.</li>
<li>Araç, öngörülen noter gününe kadar başkasına satılmaz.</li>
<li>Satış noterde yapılmazsa kapora alıcı adayına iade edilir. Satış alıcı adayından kaynaklanan nedenle yapılmazsa işletme, yalnız belgesini gösterdiği ekspertiz ücretini isteyebilir.</li>
<li>Aracın bilinen boya, değişen ve hasar bilgisi: {{damage}}. Ekspertiz raporu: {{report}}.</li>
{{#if exemption}}
<li>Araç Yönetmelikteki garantinin kapsamı dışındadır; nedeni: {{exemption}}. Alıcının 6502 sayılı Kanundan doğan hakları saklıdır.</li>
{{else}}
<li>Motor, şanzıman ve elektrik sistemi, satıştan sonra 3 ay ya da 5.000 kilometre işletmenin garantisindedir. Alıcının 6502 sayılı Kanundan doğan hakları saklıdır.</li>
{{/if}}
</ol>
${signs("İşletme", "Alıcı adayı")}
{{> payment}}
{{> footer}}`,
};

const DELIVERY_SLIP: TemplateDefinition = {
  key: "trip.delivery-slip",
  name: "Araç teslim tutanağı",
  kind: "form",
  paper: "A4",
  source: `{{> letterhead}}
<p>Dosya: <strong>{{code}}</strong></p>
<p>{{vehicle.plate}} plakalı araç, {{notaryOn | day}} tarihli noter satışından sonra {{deliveredOn | day}} günü {{km | default:"–"}} km'de alıcıya teslim edilmiştir.</p>
<p>Teslim edilenler: {{handed | default:"–"}}.</p>
<div class="hd-boxes">
${field("Plaka", "{{vehicle.plate}}", " hd-field--key")}
${field("Marka, model ve yıl", "{{vehicle.title}}", FULL)}
${field("Şasi no", '{{vehicle.vin | default:"–"}}', WIDE)}
${field("Alıcı", "{{buyer.name}}", WIDE)}
{{#if buyer.phone}}${field("Telefon", "{{buyer.phone | phone}}")}{{/if}}
</div>
${OWN_MONEY}
${signs("Teslim eden", "Teslim alan")}
{{> payment}}
{{> footer}}`,
};

const APPRAISAL_FORM: TemplateDefinition = {
  key: "trip.appraisal-form",
  name: "Araç değerlendirme formu",
  kind: "report",
  paper: "A4",
  source: `{{> letterhead}}
<p>No: <strong>{{code}}</strong> · Tarih: {{on | day}}</p>
<div class="hd-section">01 · ARAÇ</div>
<div class="hd-boxes">
${field("Plaka", '{{vehicle.plate | default:"–"}}', " hd-field--key")}
${field("Marka, model ve yıl", "{{vehicle.title}}", WIDE)}
${field("Km", '{{vehicle.km | default:"–"}}')}
${field("Şasi no", '{{vehicle.vin | default:"–"}}', WIDE)}
${field("Araç sahibi", "{{buyer.name}}", WIDE)}
{{#if buyer.phone}}${field("Telefon", "{{buyer.phone | phone}}")}{{/if}}
</div>
<div class="hd-section">02 · HASAR VE BOYA</div>
<div class="hd-keep"><img alt="Hasar krokisi" style="display:block;width:100%;max-height:85mm" src="{{sketch | image}}"></div>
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
{{#if note}}<p style="white-space:pre-line">{{note}}</p>{{/if}}
<p>Verilen değer <strong>{{offered | money}}</strong>, {{until | day}} gününe kadar geçerlidir. Bu form ekspertiz raporu değildir ve alım taahhüdü doğurmaz; araçta yeni bir hasar bulunursa değer yeniden belirlenir.</p>
${signs("İşletme", "Araç sahibi")}
{{> footer}}`,
};

const PROFIT_STATEMENT: TemplateDefinition = {
  key: "trip.profit-statement",
  name: "Kâr ve ortak payı dökümü",
  kind: "report",
  paper: "A4",
  source: `{{> letterhead}}
<p>Dosya: <strong>{{code}}</strong> · {{vehicle.plate}} · {{vehicle.title}}{{#if deliveredOn}} · Teslim: {{deliveredOn | day}}{{else}} · Teslim edilmedi; tutarlar bugünkü maliyete göredir{{/if}}<br>
Alıcı: {{buyer.name}}</p>
<table class="hd-table">
<tbody>
{{#each lines as line}}
<tr><td>{{line.label}}</td><td class="num">{{line.amount | money}}</td></tr>
{{/each}}
</tbody>
</table>
<div class="hd-section">DAĞITIM</div>
<table class="hd-table">
<thead><tr><th>Kime</th><th>Ne</th><th class="num">Tutar</th></tr></thead>
<tbody>
{{#each shares as share}}
<tr><td>{{share.name}}</td><td>{{share.role}}</td><td class="num">{{share.amount | money}}</td></tr>
{{/each}}
</tbody>
</table>
{{> footer}}`,
};

export { APPRAISAL_FORM, DELIVERY_SLIP, PROFIT_STATEMENT, SALE_PROTOCOL };
