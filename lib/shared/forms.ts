/**
 * What each form of a record asks, in its order. Kept here, away from the screens, so that a test
 * holds every name against its record's definition: a form that names a field the record does not
 * have cannot be drawn.
 */
const FORM_FIELDS = Object.freeze({
  customerNew: [
    "kind",
    "name",
    "phone",
    "email",
    "tax_number",
    "address",
    "opening_balance",
  ],
  customerCard: [
    "kind",
    "name",
    "phone",
    "email",
    "birth_date",
    "tax_number",
    "tax_office",
    "e_invoice",
    "address",
    "district",
    "city",
    "opening_balance",
    "opening_payable",
  ],
  customerDriver: [
    "id_kind",
    "id_no",
    "passport_country",
    "licence_no",
    "licence_class",
    "licence_issued_on",
    "licence_valid_until",
  ],
  vehicleNew: [
    "plate",
    "vehicle_class",
    "make",
    "model",
    "model_year",
    "body",
    "km",
  ],
  vehicleCard: [
    "plate",
    "is_foreign_plate",
    "vehicle_class",
    "make",
    "model",
    "model_year",
    "vin",
    "color",
    "body",
    "fuel",
    "transmission",
    "ownership",
    "status",
    "hgs_tag_no",
  ],
  vehiclePapers: ["inspection_on", "insurance_on", "casco_on"],
  vehicleExpense: [
    "expense_kind",
    "spent_on",
    "amount",
    "vat_amount",
    "supplier",
    "paid_from",
    "km",
    "note",
  ],
  stockCard: [
    "plate",
    "is_foreign_plate",
    "make",
    "model",
    "trim_level",
    "model_year",
    "vin",
    "color",
    "body",
    "fuel",
    "transmission",
    "km",
    "inspection_on",
    "insurance_on",
    "casco_on",
    "vehicle_kind",
    "equipment",
    "location",
  ],
  stockTrade: [
    "ownership",
    "acquired_on",
    "purchase_price",
    "purchase_document",
    "seller",
    "shares",
    "consignor",
    "consignor_price",
    "consigned_until",
    "registration_no",
    "owner_statement",
  ],
  stockPrice: ["list_price", "min_price"],
  stockShown: ["damage_record", "restriction", "warranty_left"],
  stockListing: ["listing_no", "photo_folder", "listing_text"],
  vehicleFirst: ["plate", "make", "model", "model_year", "km"],
  reservationNew: [
    "contact_name",
    "phone",
    "vehicle_class",
    "vehicle",
    "pickup_at",
    "return_at",
    "channel",
    "note",
  ],
  reservation: [
    "contact_name",
    "phone",
    "customer",
    "contact_id_no",
    "contact_email",
    "additional_driver",
    "vehicle_class",
    "vehicle",
    "pickup_at",
    "return_at",
    "pickup_place",
    "return_place",
    "channel",
    "note",
  ],
  reservationPlate: ["vehicle"],
  charge: [
    "charge_kind",
    "vehicle",
    "occurred_at",
    "amount",
    "place",
    "document_no",
    "notified_on",
    "due_on",
    "note",
  ],
  dealNew: [
    "vehicle",
    "buyer",
    "price",
    "below_min_reason",
    "payment_way",
    "credit_bank",
    "credit_amount",
    "credit_status",
    "tradein",
    "tradein_value",
    "notary_on",
    "salesperson",
  ],
  deal: [
    "price",
    "below_min_reason",
    "payment_way",
    "credit_bank",
    "credit_amount",
    "credit_status",
    "tradein",
    "tradein_value",
    "notary_on",
    "salesperson",
    "note",
  ],
  wanted: [
    "customer",
    "make",
    "model",
    "year_min",
    "year_max",
    "km_max",
    "budget_max",
    "fuel",
    "transmission",
    "body",
    "expires_on",
    "note",
  ],
  staff: ["name", "title", "phone", "hired_on", "note", "active"],
} as const);

/** The record each form is of. */
const FORM_RECORDS: Readonly<Record<keyof typeof FORM_FIELDS, string>> =
  Object.freeze({
    customerNew: "customer",
    customerCard: "customer",
    customerDriver: "customer",
    vehicleNew: "vehicle",
    vehicleCard: "vehicle",
    vehiclePapers: "vehicle",
    vehicleExpense: "vehicle_expense",
    stockCard: "stock_vehicle",
    stockTrade: "stock_vehicle",
    stockPrice: "stock_vehicle",
    stockShown: "stock_vehicle",
    stockListing: "stock_vehicle",
    vehicleFirst: "vehicle",
    reservationNew: "reservation",
    reservation: "reservation",
    reservationPlate: "reservation",
    charge: "chargeback",
    dealNew: "deal",
    deal: "deal",
    wanted: "wanted",
    staff: "employee",
  });

/** What each step of an appraisal asks; the sketch between them is drawn, not typed. */
const APPRAISAL_STEPS = Object.freeze({
  vehicle: [
    "customer",
    "purpose",
    "plate",
    "vin",
    "make",
    "model",
    "model_year",
    "km",
    "body",
  ],
  price: ["asked_price", "offered_price", "valid_until", "note"],
} as const);

const OWNERSHIP_FIELDS: Readonly<Record<string, readonly string[]>> = {
  own: [],
  partnership: ["shares"],
  consignment: [
    "consignor",
    "consignor_price",
    "consigned_until",
    "registration_no",
    "owner_statement",
  ],
};

/** A step of a wizard and what it asks. */
type FormStep = {
  readonly id: string;
  readonly label: string;
  readonly fields: readonly string[];
};

/** What each step asks; a consigned vehicle is not bought. */
const stockStepsOf = (ownership: string): readonly FormStep[] => [
  {
    id: "vehicle",
    label: "Araç bilgisi",
    fields: ["plate", "vin", "make", "model", "model_year", "km", "body"],
  },
  {
    id: "ownership",
    label: "Sahiplik",
    fields: [
      "ownership",
      "acquired_on",
      ...(OWNERSHIP_FIELDS[ownership] ?? []),
    ],
  },
  {
    id: "price",
    label:
      ownership === "consignment" ? "Satış fiyatı" : "Alış ve satış fiyatı",
    fields: [
      ...(ownership === "consignment"
        ? []
        : ["purchase_price", "purchase_document", "seller"]),
      "list_price",
      "min_price",
      "location",
    ],
  },
];

export type { FormStep };
export { APPRAISAL_STEPS, FORM_FIELDS, FORM_RECORDS, stockStepsOf };
