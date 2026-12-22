import { createTerms } from "@handijitcom/engine-kit";

/**
 * The engine's words by key: a record names itself with them (`terms`) and a sector may say one
 * its own way with all its forms (`plural`, `acc`).
 */
const ENGINE_TERMS = createTerms({
  customer: "Müşteri",
  "customer.plural": "Müşteriler",
  "customer.acc": "müşteriyi",
  vehicle: "Araç",
  "vehicle.plural": "Araçlar",
  "vehicle.acc": "aracı",
  vehicleClass: "Araç sınıfı",
  "vehicleClass.plural": "Araç sınıfları",
  "vehicleClass.acc": "araç sınıfını",
  expense: "Masraf",
  "expense.plural": "Masraflar",
  "expense.acc": "masrafı",
  extra: "Ek kalem",
  "extra.plural": "Ek kalemler",
  "extra.acc": "ek kalemi",
  price: "Fiyat satırı",
  "price.plural": "Fiyat listesi",
  "price.acc": "fiyat satırını",
  stockVehicle: "Stok araç",
  "stockVehicle.plural": "Stok araçlar",
  "stockVehicle.acc": "stok aracı",
  payment: "Tahsilat",
  "payment.plural": "Tahsilatlar ve ödemeler",
  "payment.acc": "tahsilatı",
  deposit: "Teminat",
  "deposit.plural": "Teminatlar",
  "deposit.acc": "teminatı",
  invoice: "Fatura",
  "invoice.plural": "Faturalar",
  "invoice.acc": "faturayı",
  chargeback: "Ceza ya da geçiş",
  "chargeback.plural": "Ceza ve geçişler",
  "chargeback.acc": "ceza ya da geçişi",
  reservation: "Rezervasyon",
  "reservation.plural": "Rezervasyonlar",
  "reservation.acc": "rezervasyonu",
  contract: "Kiralama",
  "contract.plural": "Kiralamalar",
  "contract.acc": "kiralamayı",
});

export { ENGINE_TERMS };
