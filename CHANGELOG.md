# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the package follows
[Semantic Versioning](https://semver.org/).

## [1.1.1] - 2027-01-02

### Changed

- Needs app-kit 8.40.1, ui 4.36.3, domain-treasury 3.21.2 and domain-commercial-document 2.32.2.

### Fixed

- A long name, vehicle, place or description takes a second line in every list and record with amounts: rentals, fines
  and tolls, customers, vehicles, appraisals, sales, wanted vehicles, expenses, the till's payments and the deposits. At
  1280 pixels the amounts beside it stay in the window.

## [1.1.0] - 2026-12-31

### Added

- Every screen opens in a tab of its own over the page and stays as it was left; a record's tab is named by it ("34 ABC
  123 · Ahmet"), a new rental's by what it starts from. A record that is deleted gives its tab back to its list.
- The bottom bar: how many vehicles are rented and free and how many come back today, the stock and its value, what is
  owed to us and by us, the till and the bank, each opening its list (`barFiguresOf`, `dashboard.bar`).
- What waits on Bugün says its amount at the end of the row: a deposit to give back, an instalment, a charge, a sale.
- A discount of a whole reservation, rental or sale (`rental.reservation.discount`, `rental.contract.discount`,
  `deals.discount`): an amount or a percent, taken over from the reservation by its contract, off what is owed at once
  and written by every paper, list and Excel file with the price before it. It is refused with its reason once the
  invoice is issued, the record cancelled or a sale delivered; a long rental's is a percent, given before the delivery.
  The deposit asked and a vehicle's purchase price do not change with it. It is typed in the "İskonto" cell of the
  lists, in the new rental's form and by "İskonto uygula" on the record's page, "250" or "%10"; what is left is said
  before it is saved (`billing.discounted`).
- "Kalanı taksitle" on a sale (`deals.installments`): so many parts from a day, filled and typed over; the one whose day
  has come stands on Bugün. A discount given later comes off the last ones. No bond is printed.
- "Borç yaz" (`party.charge`, `party.charge.change`, `party.charge.reverse`): a debt of a customer written by hand. It is
  collected as any other, stands in the statement as "Borç", and touches no till, invoice or turnover. Opened from the
  statement it is corrected or deleted; "Geri al" of the notice writes a deleted one again.
- A row of the statement says what the movement is, its number, the plate it is about and what was done, on the screen,
  the paper and in Excel, and opens its record; money opens its receipt, to print or take back.
- "Rezervasyon yap" finds the registered customers while the name or the phone is typed and takes their details; what
  is typed and not taken is a new caller's.
- "Rezervasyon yap" on a customer's page, with their name and phone in it.
- The handover's paper names the renter with their phone, a sale's delivery slip and an appraisal the phone, a down
  payment's receipt the payer's phone, the profit statement the buyer.
- What may be a slip of the hand is asked about before the till writes it: more taken than is owed, money going out that
  the till or the bank does not hold, a count a thousand lira off. The operations that move money take the yes as
  `accept`; an answer of "Düzelt" writes nothing.
- "Ödeme için": the bank accounts of Ayarlar › Firma stand on the rental contract, the pre-information and reservation
  forms, the handover's and the sale's delivery slips and the preliminary protocol.
- Every output names its file by whose it is, what it is and its number or days (`fileName`).
- Müşteriler has "Borcumuz olanlar" (the record's `creditor` filter; a gallery opens it from its bar), and a
  gallery's bar "Borç" with its sum and "Stok değeri", the stock report's "Bağlı sermaye".
- An invoice's draft says that its customer is an "e-Fatura mükellefi" before it is issued (`isEInvoicePayer` of
  `billing.invoice.detail`); it stops nothing.
- A receipt and an invoice name the customer's phone and, when they are of one vehicle, its plate, make and model.
- A deposit given back out of a till that holds less is asked about like any other money going out.
- `dashboard.bar`: the figures of the shell's bottom bar, each counted by the list its tab opens (`BarFigure`,
  `BAR_FILTERS`); "Bugün dönecek" is a tab of Kiralamalar and "Stoktaki" of Stok araçlar while it is open. Bugün says
  the same numbers and opens the same lists.
- "Teslimi geri al" and "İadeyi geri al" on a rental (`rental.handover.reverse`): it stands as before the step, its
  debt goes off today so that the days before keep their figures, and the money taken stays with the rental. Refused
  with its reason once something was built on it: an invoice, a charge, a cut deposit, a repaired damage, another
  rental of the vehicle.
- "İptali geri al" on a cancelled rental, reservation (also "Gelmedi") and sale (`rental.contract.reopen`,
  `rental.reservation.reopen`, `deals.reopen`), while the vehicle is still free.
- Cancelling asks where the money taken went, "Geri verdim" or "Hesabında kalsın" (`giveBack`); given back, it comes
  from the till or the bank it was taken into.
- "Uzat" takes a sooner end too, and the paper says "kısaltıldı".
- "Teslim et" of a rental finishes in one place: missing company facts are written from it, and a vehicle is given without
  its class's deposit when the box says so (`isDepositSkipped`). A sale's delivery asks for the purchase paper
  (`purchaseDocument`), lists what the file lacks and goes on without the registration and the photograph
  (`arePapersSkipped`); the expert's report the law asks for is still required.
- A new vehicle's class is written on the spot, and an empty program offers its ready classes there.
- "Kirala" is the first button of a vehicle's page; "Bakıma al" is under "Diğer işlemler".
- "Tahsil et" and "Teslim et" of a sale are always at hand, with or without a deposit.
- "Araç al" asks how the vehicle was paid for (`paid_from`): the money goes out today, to the seller, in the same step.
  The seller's card, and the vehicle taken in part payment of a sale, are written on the spot.
- A phone that another customer has is said before the new card is saved, and that card can be taken instead.

### Changed

- The peers are app-kit 8.39.0, ui 4.35.1, electron 2.10.0 and domain-party 1.28.2. The notices stand in the bottom
  corner at the end of the window, every open tab has an edge of its own, and "Yeni kiralama", "Araç al", "Araç
  değerlendir", a handover and "Dosya yükle" have their name over their fields, not in the top bar.
- A vehicle's profit card, "Araç kârlılığı", is of this year until another period is chosen, and the statement's days
  are chosen by the same picker.
- An invoice writes its discount under its lines, not in them, and has no VAT column: VAT stands in the breakdown.
- The tables say all that tells a job apart: whose and what first, then the amounts with what is left standing out, then
  the days, the phone and the numbers. A table wider than its window scrolls with its first column in place. A list's
  columns on the screen are those of its record, by name and in order.
- The money that came and went is one tab, "Kasa", narrowed by Hepsi / Giren / Çıkan and with "Gün sonu" beside it. The
  routes `collections` and `payments` open it so narrowed.
- A total typed by hand stays when the days change and the list has no price for them; under it stands how many days it
  was typed for.
- "Ön ödeme al" of a reservation and "Tahsil et" of a fine propose what is left, not the whole.
- The schema has a second step: the discount's columns, a sale's parts, and the indexes a file first written by
  1.0.3–1.0.6 or a large file was made without. Every amount of an older file stays as it was.
- A column has one name on the screen and in the list's Excel file: a rental's "Alış", "Dönüş" and "Borç", a sought
  vehicle's "Eşleşen araç" and "Müşteri", a deposit's "Tutulan", a sale's "Alıcı", an appraisal's "Kimden". The
  reservation form says "Dönüş" where it said "İade".
- A rental vehicle's "Sahiplik" and a stock vehicle's "Fotoğraf klasörü" are asked no more; what was written stays, and a
  folder written before is still read on the vehicle's page.
- The moment of a handover and of a return stands in the form with the program's clock in it (`now` in the rental's
  detail), no more in "Diğer bilgiler"; so does "Alış günü" in "Araç al".
- One name for one field: "Alış günü" on a stock vehicle's page, "Kasa tipi" and "Ne için" on an appraisal,
  "Nereden geldi" for a reservation's channel (a file with "Kanal" is still read). "İlan no" is written once.
- A customer's account opens with every movement; its two days narrow it, and what came before is carried.
- No paper of a rental or a sale says the customer's older debt. One that an earlier version handed out prints as it was
  given.
- An invoice says its total once, a reservation without a payment ahead does not say "0,00 TL", and a long rental's
  contract says that its total is of the months so far.
- A reason is asked, not required, for a cancelling, a taking back, a longer rental and a price written by hand; one
  that is not written reads "Belirtilmedi". The same holds for sending a vehicle to maintenance, a km reading, a deposit's
  last step, a toll or fine given up, a search closed and an appraisal refused. A sale under its lowest price still needs its own.
- A rental's, a sale's and an invoice's paper says its own total, what was paid of it and what is left, and never the
  customer's other debts: a renter who owed 3.000 TL read "1.000 TL alacağınız". Papers printed before stay as they were.
- What was taken for a rental or a sale pays it first, an older debt after it. Money given back to a customer comes from
  what no open rental or sale holds, as far as that goes.
- No more is taken for a sale before its delivery than what is left of its price.
- The price of km over the limit stands beside the rent, and says that nothing is asked for them when it is empty; the
  return warns when it asks for them all the same.
- A list opened without a tab stands on its first tab, whatever is in the others.
- Where a consumer's rent may not be taken in cash, the form says why. An expense with neither a payment nor a supplier says
  that it is only added to the vehicle's cost.
- "Ödeme yap" proposes the way the last payment came. A price list with 0 TL in it is asked about once.
- A sale under what the vehicle cost says by how much. A sale without a deposit is "Satış açıldı".
- The size budgets are what was measured and about one percent: `sqlite` 169.2 kB for the steps taken back, discounts,
  the searches of large files, instalments, debts written by hand, the bar and the statement's full rows; `react`
  132.55 kB for their screens, the tabs and the cells typed in place; the root entry 36.4 kB.

### Fixed

- A record that money was taken for stays with the customer it was taken from: another one is refused on the form of the
  reservation, the rental and the sale, with whose money it is. It was saved before, and the vehicle could then not be
  given. A record an earlier version left so is put right by choosing that customer again.
- A discount cannot take the whole of a long rental's month: a month of nothing kept its vehicle from being given.
- "İadeyi geri al" brings back the reason a price was written by hand with, also when the return took off the rent on
  the day of the delivery.
- An appraisal without a value is not said to have one whose day is near.
- A guided tour opens its screen on the section its step is about; one left on another section passed the step over in
  silence (app-kit 8.38.0).
- The strip of figures at the bottom has its name for a screen reader (app-kit 8.38.0).
- The days of the statement's and the customers' Excel files are dates, sorted as days, and a phone that is no Turkish
  number is shown as it was typed (domain-party 1.28.2).
- A window closes on every way out of it: "Müsaitlik sor", "Rezervasyon yap", a charge's panel, a wanted vehicle's and
  "Aynı kişiyi birleştir". It no longer waits over the page in the tab behind, where a filled form could be saved a
  second time.
- A gallery's "Borcumuz olanlar" stays among the customers' tabs once the bar has opened it: the others do not move when
  one of them is pressed.
- An account's running balance is seen whole in a 1280 px window (app-kit 8.36.5).
- The till narrowed to "Giren" or "Çıkan" says so: "Süzgeci temizle" stands before its search box and takes the word and
  the kind off together (app-kit 8.36.6).
- Pressing the tab already on view of a record with something half written asked whether to drop it (app-kit 8.37.1).
- "Borçlular ve yaşlandırma" listed a hidden column "Hesap kodu" under "Sütunlar"; it is "Müşteri no".
- A file of hundreds of thousands of tolls and fines, tens of thousands of vehicles and years of rentals is searched,
  listed and reported in time: the top bar's search, the charges to be collected and those collected, their order by
  the last day to pay, the vehicles waited for, "Ceza ve geçiş" and "Araç kârlılığı". The numbers are the same.
- The header of a vehicle's page keeps its main button on "Hasar": it went into the menu there, and the tabs moved up.
  Only the sketch being drawn takes its place.
- A debt written by hand opens as it stands from every row of it in the statement, with its own day; a corrected one
  showed what it had been, or 0,00 TL. A deleted one opens nothing (`party.charge.get`).
- What is left to pay is seen whole in the list of sales of a 1280 px window: the vehicle's name stands after the money.
- The price list left open in its tab is read again when it comes back: after an import it kept the old prices under the
  words of the new draft, and "Yürürlüğe koy" would have put in force what was not on the screen.
- A press on the first cell of a list opens the record in Alım ve takas too; there it began typing the plate.
- The gallery's sample starts with money in the bank: its vehicles are paid for by transfer.
- A price list put right on the day it was published is in force at once; it had to wait for the next day.
- A cut taken back from a deposit goes on the customer's account today, not on the day of the cut: the statement of the
  days before, and what a later one carries over, stay as they were.
- The appraisals are found by the plate as it is written ("34 TKS 510") and by the customer, as their search box says.
- A sale whose delivery is taken back keeps what was collected for it: it stood on the buyer's account alone, the sale
  asked for it again, and its cancelling named the down payment only.
- The km of a vehicle for sale is put right, up or down, on its card and at its delivery (`isKmSure`).
- "1,500" is 1.500 TL in the price list and in a file of tolls and fines.
- "Yeni müşteri" inside "Satış aç" and "Yeni arayış" saves: the browser stops the submit of a form in another form.

## [1.0.8] - 2026-12-28

### Fixed

- A customer's new name and phone are written in the same step in the reservations that still wait, so Bugün, the
  search, the calendar, the lists and "Mesaj yaz" have them. What is written otherwise by hand stays, and an ended
  reservation says what it said.
- An invoice's draft follows its buyer's card (name, address, tax number) until it is issued; a return's draft is made
  out to the card as it is that day.
- Two customers made one: the waiting reservations and the drafts of the card that went take the name, the phone and the
  buyer of the one that stays. Taken back, each customer's have their own again, also when the card that stayed was
  renamed meanwhile; what was written by hand stays.
- A line whose VAT rate was made 0 by hand, on an extra's card or in the settings, no longer gets the exemption code 351
  by itself: "Faturayı kes" asks once why it has no VAT, and lines with different reasons take theirs beforehand
  (`billing.invoice.exemption`).
- A whole amount is written with its kuruş ("7.104,00 TL") in every sentence, refusal and paper, as on the screens; a unit
  price has two to four decimals. A paper already printed keeps its words.
- Money taken after a customer is renamed is written, and its receipt printed, with the new name.

## [1.0.7] - 2026-12-27

### Fixed

- An import's "Geri al" asks what "Sil" asks: a staff member a sale names stays, with the reason said. Every kind an
  import brings is held to it by a test.
- A customer named by a rental, a reservation, a sale, an appraisal, an expense, a deposit, a stock vehicle or a
  vehicle waited for is not removed, neither by "Sil" nor by an import's "Geri al". Who only asked about a vehicle
  still goes, and stays there by name.
- What uses a customer, a vehicle or a staff member is found by an index: an import of 1,000 customers is taken back in
  a second in a file of 60,000 expenses, rentals, deposits and sales, not in four minutes.
- "Sil" on a customer with movements no longer sends to a passive card, which no screen has, and its question no longer
  promises that the movements stay behind.
- A vehicle whose maintenance plan was taken away can be removed: what was done by that plan no longer keeps it.
- "Masraf ekle" said "Masraf eklendi." over an expense that was refused and not written, without a kind for one. The
  field that lacks is marked now. "Kartını aç" in a new rental says why a card is refused.
- A charges file that cannot be read, or has no rows, is told so instead of "İşlem yapılamadı".
- "Satış aç" is headed by the vehicle chosen in it, not by the one it was opened from.
- "Araç değiştir" shows a refusal of the vehicle, its km or its fuel only while that vehicle is the chosen one.
- A new rental says no "0 gün · Toplam 0,00 TL" before its class is chosen.
- The fields of a driver, and a charge's notice and its facts, no longer stand against each other.
- The sample's delivered sales have the cost they were shared out by: the expenses before the sale were left out.

## [1.0.6] - 2026-12-27

Takes `@handijitcom/app-kit` 8.27.0, `@handijitcom/domain-treasury` 3.18.3 and
`@handijitcom/domain-employee` 1.8.1 (a past month's account of a staff member stays as it was).

### Fixed

- What is chosen again no longer leaves what the choice before it had brought. A form saves only once what it is
  written from is read; what could not be read is said, with "Yeniden dene".
  - New rental: another class was saved with the vehicle, the km limit and the price of the class before it. The
    contract now also refuses a vehicle of another class than the one asked for.
  - New rental: with the renter changed, the one before stayed among the drivers; a driver whose card could not be
    read was written with the identity of the driver before.
  - "Tahsil et" and "Ödeme yap": the debt of the customer chosen before stayed in the amount.
  - A sale opened from a vehicle keeps up with the vehicle chosen in it: the list price is the new one's until it is
    typed over. Another trade-in asks its own value.
  - "Uzat", "Toplu değiştir", "Araç değiştir", a deposit's cut, a merge and the end of a reservation wait for their
    own numbers.
  - An expense was written without VAT when the VAT rate could not be read; a maintenance plan with the usual
    intervals instead of those in Kurallar.
  - A charges file chosen after another one showed the first one's count and columns.
- A page read again after a save opens no form over what it said before: an edit right after another was refused as
  changed elsewhere. An appraisal's page shows it as it was just saved; a listing is copied as it is written now.
- "Araç değiştir": a km that rose fast asked for the mark "Km doğru", which was never there to tick.
- What could not be read is said where nothing, or something wrong, was shown: Bugün, the settings, the calendar's
  classes, the damage sketch, the listing, an account before a collection, a message's customer, a linked charge. A
  consumer's reservation could offer cash.

## [1.0.5] - 2026-12-27

Takes `@handijitcom/app-kit` 8.25.2, `@handijitcom/ui` 4.26.1, `@handijitcom/engine-kit` 2.28.1,
`@handijitcom/report` 1.8.3, `@handijitcom/domain-commercial-document` 2.27.0 and
`@handijitcom/domain-treasury` 3.18.2.

### Fixed

- Lists and reports of a company with years of records answer in time; their rows are the same.
  - The invoices without an e-document's number are found by the query: every invoice was read one by one.
  - Tolls and fines by their last day, and those still owed or collected, are read from the open debts.
  - What customers look for, by its state: the stock is looked through only for those who still wait.
  - "Ceza ve geçiş" reads the open debts and the vehicles once, and a state or a kind asked for reads its own rows.
  - "Araç kârlılığı" adds up a vehicle's rents and charges before it looks for its card.
  - The day end of a till never counted reads the POS's own movements for the card total.
- A button that does its work by the press alone says it is at work until the answer and takes no second press: every
  "Yazdır" and Excel, "Müsait yap", "Kesinleştir", "Fatura hazırla", "Faturayı kes", "Taslağı sil", "Hepsini yansıt",
  "Yeniden eşleştir", "Dosya seç", "Km onayla", a damage opened again, a missing paper added, the ready classes, the
  listing's text copied. So does the row of a past day's count, which prints its report. On a slow computer nothing
  said that the press was taken.

## [1.0.4] - 2026-12-26

### Fixed

- The lines of Bugün stand by their day and hour among those as pressing, the oldest first, whichever module they are
  of; those of the same moment stay as they were. Missing papers stay on top, a maintenance over by its km alone comes
  after the late ones that say a day.

## [1.0.3] - 2026-12-26

Takes `@handijitcom/app-kit` 8.25.

### Changed

- A line of Bugün says by its day alone how pressing it is, in one place: "Gecikti" once its day or its km has passed,
  "Yaklaşıyor" while it is ahead, "Bekliyor" when it has none. Notices, unmatched tolls and a credit waited for or
  refused have none. The late ones and a vehicle's missing papers ("Eksik") stand first, those that only wait last.
- "Belgesi verilmeyen" among the rentals stands while its view is open, from Bugün's line; the other tabs fit the
  window without scrolling, "Kurallar" too.
- "Araç değerlendir" is one screen: the owner, the purpose, the vehicle and the two prices. The sketch opens by "Hasar
  ekle"; the chassis number, the body, the offer's last day and the note stand in a closed section. The summary and
  "Karar" steps are gone: it is decided on the appraisal's page, by "Stoğa al" or "Reddet". `APPRAISAL_STEPS` is
  `APPRAISAL_FORM` now.
- "Arayış" says that its state and its matches are today's, whatever period it is asked for.

### Fixed

- "Araç kârlılığı" and a vehicle's own page leave the days behind as they were when a rented vehicle is swapped. The
  rent stays the first vehicle's on the day it was owed; what goes to the other is taken from the one and given to the
  other on the day of the swap, and a late or early return, another end or another rent is told on its own day too. Both
  vehicles' shares were counted again over the past months before (`trip_rental_contract.share_json`).
- Bugün draws every line that waits: ten, then the rest by "Daha fazla". Those after the tenth could not be reached. Of
  more than two hundred the most pressing are drawn, with every line that opens a list.
- A customer's statement on the screen starts with what was owed before its first day, "Önceki dönemden devreden", as
  the printed one does.
- An appraisal's line on Bugün starts with the plate, as its page is headed and as a sale's line does.
- "Araçla dönenler" and "Araçla verilenler" read as the form's other labels, and the damages known stand beside
  "Hasar ekle" as a note.

## [1.0.2] - 2026-12-26

Takes `@handijitcom/app-kit` 8.24.

### Added

- `rental.handover.ungive`, "Verilmedi say" on the rental's page: a copy marked given by mistake is taken back, and the
  slip and the contract follow the record again. One signed on the screen, or one a charged damage rests on, stays.
- "Belgesi verilmeyen" among the rentals: those not closed yet whose renter has no copy of a slip.

### Changed

- A handover's or a return's slip that is printed or saved as a PDF is the renter's copy: it is marked given by itself,
  "Basılı" or "Elektronik". A cancelled or failed print marks nothing. How the copy was given is no longer asked for
  with a signature.
- Bugün waits for the copies of the rentals not closed yet alone, in one line that is never "Gecikti"; every slip ever
  written stood there on a line of its own, in red. A closed rental's page still says so.
- The rental sample opens with a morning's work on Bugün, not with ninety lines: its past rentals' papers were given.

### Fixed

- "Ceza ve geçiş" of a year asks for the open debt of the charged ones only: under 2 s with half a million charges,
  where it took 6 to 7. What it says is the same.
- With a fleet and a gallery in one program, Bugün's line for a stock vehicle's inspection opened "Kayıt bulunamadı":
  the line is of the fleet's vehicles alone, the stock's have their file.

## [1.0.1] - 2026-12-26

Takes `@handijitcom/app-kit` 8.23, `@handijitcom/domain-party` 1.24 and `@handijitcom/report` 1.8.1: ten thousand
tolls of one renter are charged in a third of the time.

### Fixed

- "Ceza ve geçiş" of a month reads that month's charges, where it read every charge ever, twice: 0.2 s with half a
  million charges, where it took 1 to 2. "Kiralama geliri" of a year takes 1 s, where it took 3. What they say is the same.
- Ctrl+N in a gallery presses the open list's own button, and answers again once its window was closed; it did nothing
  the second time. At the till it collects, in a rental company too, where it bought a vehicle or opened a rental.
- A rental with a toll or a fine on its invoice's draft is made longer, brought back or charged again: the draft
  that was let go of was still read for its lines, and the operation stopped with "Cannot destructure property
  'type'".
- A stock vehicle with a sale is not removed, a cancelled sale too: the sale's page could not be opened afterwards.
  The delivery of a sale is not taken back once the vehicle taken in part payment had a sale of its own.
- Only a vehicle nothing was ever written on is removed: one in the workshop, with a maintenance, a plan, a damage
  or a paper stays, as one with a rental, a booking, a toll or an expense did.

## [1.0.0] - 2026-12-25

### Added

- A past period's reports stay as they were: Doluluk counts a vehicle from the day it joined the fleet to the
  day it was sold (`trip_vehicle.sold_json`) and a rental from the hour the vehicle was fetched; a charge is
  income of the day it was written to the renter's account; a sale's cost is what the vehicle cost until its
  delivery, as its partners' shares are.
- What is changed or taken back on a later day is written on that day, in the reports, the accounts and the till
  alike: an extension, a rent cut, a long rental's early return (its month stands until then), a charge given up
  (`trip_chargeback.uncharged_on`), a delivery taken back (`trip_deal.taken_back_json`), an expense taken back, a
  purchase's price or seller corrected, and money taken back. The debt keeps its first day and its due date; what is
  taken back on its own day leaves no trace. Borçlular always says how things stand today.
- Kiralama geliri and Araç kârlılığı read their own period: among 100.000 rentals and 500.000 charges a month's
  income and a year's profit are added up in under a second, a year's income in under three. A charge keeps the day it was written to the renter's account (`trip_chargeback.charged_on`).
- The program answers at once while a day's year is half typed: no price is asked of over 1.000 days.
- A row whose cell was written stays in its place until the tab or the search changes, though it fits the tab no more.
- A total typed before the list's price is there stays; a list with nothing to choose from is closed and says why;
  what is taken off a rental's account at its closing is written without a sign.
- A read-only program opens no form: Ctrl+N, a help link or a notice says why, and the open screen stays.
- An extension's days are told when the list has no price for them: a total typed for other days goes, and a
  new one is asked for.
- A merge of two customers is taken back (`party.duplicates.merged`, `party.duplicates.unmerge`): each has its
  own rentals, deposits, sales, papers and account again, until something new is written for the one that stayed.
- A sale's money tells the down payment, the trade-in, what was collected after the delivery and what the buyer's
  account already had apart, and lists every payment. The preliminary protocol says the down payment alone, and
  one handed out is printed again as it was.
- A contract made of a reservation counts the place it holds as free in the list of classes.
- Bugün reads a large stock's missing papers in one query.
- The road's charges of a renter's name are found by one read of their rentals, not one for each word.
- domain-attachment 2: a paper written down without its file does not stand for a registration, a photograph, an
  expert's report on a rental or a value loss agreement; a gallery's expert report needs its number and day.
- A rental's typed total is of the days it was typed for: another number of days brings the list's price
  back, and the screen says both amounts before saving (new rental, edit, extension). An invoice's
  draft follows a contract saved again and an extension.
- A rent cut at the return prepares the invoice's draft anew, for the same recipient; an issued invoice
  stays as printed and `rental.return.close` answers what it is over by (`overInvoiced`). Rent paid ahead
  goes back in the same operation (`refund`).
- Hesabı kapat (`rental.return.close`): the return's differences, the deposit's cut and return and the
  collection in one operation. A returned rental closes by itself when nothing is owed or held; one
  back with no difference, debt or deposit is never asked about. `rental.contract.close` is gone.
- A new rental, a handover, a return and a vehicle bought are each one page (`NewRecordPage`); the
  notary's day is asked by the delivery alone.
- An issued invoice is cancelled alone (`billing.invoice.cancel`): the record, its debt and its payment stay, and a
  draft may be made out to another customer (`billing.invoice.recipient`).
- Ayarlar › Firma › "KDV oranı" (`vatRate` in the program's definition, %20 by default): what has no card's rate takes it.
- "Geri al" on a deposit of a rental, also after its till day was closed.
- `qa-screens.json`: what the engine's window tested in full, for its programs to leave out
  (`keepScreenList`); the window also types in every field.
- The engine's frame: its entries, the settings table, the shared operations (settings, first
  start, search, transfer, sample, reports, outputs), the program shell and the host.
- Customers with their identity, licence and risk; vehicles with their papers, km, expenses,
  damage sketch and maintenance plans; the price list with its seasons, draft and bulk rise.
- Rentals: the calendar, a booking with its availability and down payment, the contract with its
  terms, the delivery and the return with their sketch and signature, a swap, an extension, long
  rentals charged by the month, tolls and fines given to the renter of their minute, deposits, the
  closing and its invoice.
- The rules of the rental regulation held by tests that name their articles: the least km, the late
  fee, the papers before the delivery, the return of a deposit, no rent in cash and no casco
  deductible asked of a consumer.
- The gallery's stock: own, shared and consigned vehicles, their cost and days, who asked, the
  listing's text and file, the introduction card and the consignment slip; appraisals, purchases,
  part exchange, the preliminary sale record, sales on credit and the delivery after the notary.
- The till: receipts, debts, down payments, refunds, invoices and the day end.
- Reports and printouts, every import and its undo, files on the cards, reminders and ready messages.
- The guided tours: the general one and one for each main task; a program adds its own.
- A merge of two cards moves every row that names the one that goes, and a test proves it over the
  file's own tables (`auditPartyMerge`).
- Ayarlar › Belge seçenekleri: the logo, the phone, the signature boxes and a note, by a rule for each
  document (`lib/sqlite/document-rules.ts`); a contract always has its signatures and its parties.
- A paper is kept in the step that issues it, whole or not at all; one only looked at follows its
  record, and one printed or saved as a PDF stays as it was given (`outputs.keep`).
- "Örnek veriyi sil" is never refused: what the company built on stays, the rest goes.
- Requires @handijitcom/engine-kit ^2.28.0, @handijitcom/app-kit ^8.22.0, @handijitcom/data ^2.19.0,
  @handijitcom/doc-template ^1.8.0, @handijitcom/document-theme ^1.9.0, @handijitcom/electron ^2.7.0,
  @handijitcom/domain-attachment ^2.0.0, @handijitcom/domain-product ^4.0.1 and @handijitcom/ui ^4.25.0.

### Fixed

- A driver's box and a line's box keep the card's padding: their content stood closer to the frame than a card's does.
