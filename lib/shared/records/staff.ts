import { STAFF_FIELDS } from "@handijitcom/domain-employee";
import { defineRecord } from "@handijitcom/engine-kit";

/** Personel (`staff.employee`): domain-employee's card; a sale names who made it. */
const EMPLOYEE = defineRecord({
  id: "employee",
  module: "staff",
  class: "main",
  channel: "staff.employee",
  terms: { one: "staff", many: "staff.plural" },
  fields: {
    name: STAFF_FIELDS.name,
    title: STAFF_FIELDS.title,
    phone: STAFF_FIELDS.phone,
    hired_on: STAFF_FIELDS.hired_on,
    left_on: { ...STAFF_FIELDS.left_on, readOnly: true },
    note: STAFF_FIELDS.note,
    active: STAFF_FIELDS.active,
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "title", sortable: false },
      { field: "phone", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "active", label: "Çalışıyor", field: "active", kind: "boolean" },
    ],
  },
  import: {
    key: "name",
    headers: {
      name: ["personel", "çalışan", "ad soyad", "danışman"],
      title: ["görev", "unvan"],
      phone: ["telefon", "cep"],
      hired_on: ["işe giriş", "başlama tarihi"],
    },
  },
  export: {
    columns: ["name", "title", "phone", "hired_on", "left_on"],
  },
  print: false,
});

export { EMPLOYEE };
