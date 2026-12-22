/** A day or a moment as a person types it (`text`) and as a date cell of Excel keeps it. */
type Day = { readonly text: string; readonly at: Date };
const day = (iso: string): Day => {
  const [date = "", time] = iso.split("T");
  const text = date.split("-").reverse().join(".");
  return {
    text: time === undefined ? text : `${text} ${time}`,
    at: new Date(`${date}T${time ?? "00:00"}Z`),
  };
};
/** An amount as a person types it, and as a number cell. */
type Amount = { readonly text: string; readonly value: number };
const amount = (value: number): Amount => ({
  text: value.toLocaleString("tr"),
  value,
});
type ImportFile = {
  /** The kind as "Ne aktarılacak?" names it. */
  readonly label: string;
  readonly channel: string;
  /** The list it is seen in: its menu item, and its tab when it is not the first. */
  readonly menu: string;
  readonly tab?: RegExp;
  readonly headers: readonly string[];
  readonly row: readonly (string | Day | Amount)[];
  /** What the list shows of the row. */
  readonly seen: string;
  /** Some of the row as it is kept. */
  readonly kept: Readonly<Record<string, unknown>>;
};

/** A file of every kind the import takes, its columns named as offices name them. */
const IMPORT_FILES: readonly ImportFile[] = [
  {
    label: "Müşteriler",
    channel: "party.account",
    menu: "Müşteriler",
    headers: ["Ad soyad", "Cep telefonu", "Önceki borcu"],
    row: ["Ece Karaca", "0532 610 44 18", amount(1250.5)],
    seen: "Ece Karaca",
    kept: { name: "Ece Karaca", phone: "+905326104418" },
  },
  {
    label: "Araçlar",
    channel: "vehicles.vehicle",
    menu: "Araçlar",
    headers: ["Plaka", "Marka", "Model", "Yıl", "Sınıf", "Kilometre", "Kasko"],
    row: [
      "34 VUR 99",
      "Fiat",
      "Egea",
      "2023",
      "Ekonomi",
      amount(41_200),
      day("2027-12-20"),
    ],
    seen: "34 VUR 99",
    kept: { model_year: 2023, km: 41_200, casco_on: "2027-12-20" },
  },
  {
    label: "Masraflar",
    channel: "vehicles.expense",
    menu: "Araçlar",
    headers: ["Tarih", "Plaka", "Masraf türü", "Tutar", "KDV", "Açıklama"],
    row: [
      day("2026-12-20"),
      "34 ABC 123",
      "Lastik",
      amount(1250.5),
      amount(250.1),
      "Kışlık takım",
    ],
    seen: "Kışlık takım",
    kept: { spent_on: "2026-12-20", amount: 125_050, expense_kind: "tyre" },
  },
  {
    label: "Fiyat listesi",
    channel: "rates.price",
    menu: "Fiyatlar",
    headers: ["Araç sınıfı", "1–3 gün", "4–6 gün", "Hafta sonu"],
    row: ["Ekonomi", amount(1450), amount(1300.5), amount(100)],
    seen: "1.450,00 TL",
    kept: { days_1: 145_000, days_4: 130_050, weekend: 10_000 },
  },
  {
    label: "Rezervasyonlar",
    channel: "rental.reservation",
    menu: "Kiralamalar",
    tab: /^Rezervasyon/,
    headers: ["Müşteri", "Cep", "Segment", "Alış tarihi", "Dönüş"],
    row: [
      "Ece Karaca",
      "0532 610 44 18",
      "Ekonomi",
      day("2030-03-05T14:30"),
      day("2030-03-08T10:00"),
    ],
    seen: "Ece Karaca",
    kept: { pickup_at: "2030-03-05T14:30", return_at: "2030-03-08T10:00" },
  },
  {
    label: "Stok araçlar",
    channel: "stock.vehicle",
    menu: "Stok araçlar",
    headers: ["Plaka", "Marka", "Model", "Alış tarihi", "Alış", "Fiyat"],
    row: [
      "06 GLR 401",
      "Volkswagen",
      "Passat",
      day("2026-12-01"),
      amount(1_180_000),
      amount(1_365_000),
    ],
    seen: "06 GLR 401",
    kept: { acquired_on: "2026-12-01", list_price: 136_500_000 },
  },
  {
    label: "Personel",
    channel: "staff.employee",
    menu: "Personel",
    headers: ["Ad soyad", "Telefon"],
    row: ["Hakan Usta", "0533 214 56 78"],
    seen: "Hakan Usta",
    kept: { name: "Hakan Usta" },
  },
];

/** The row as a CSV file has it. */
const typedRow = ({ row }: ImportFile): string[] =>
  row.map((cell) => (typeof cell === "string" ? cell : cell.text));
/** The row as an Excel sheet has it: real dates and numbers. */
const excelRow = ({ row }: ImportFile): (string | number | Date)[] =>
  row.map((cell) =>
    typeof cell === "string" ? cell : "at" in cell ? cell.at : cell.value
  );

export type { ImportFile };
export { excelRow, IMPORT_FILES, typedRow };
