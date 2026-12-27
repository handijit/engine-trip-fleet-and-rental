import { staffRecord } from "@handijitcom/domain-employee/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import { EMPLOYEE, tripError } from "@handijitcom/engine-trip-fleet-and-rental";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import type { TripWorld } from "../world";

/** `staff`: who works here; a sale names who made it. */
const staffModule = ({
  bridge,
  data,
  program,
  services: { employee, party },
}: TripWorld): OperationTable => {
  if (!program.isModuleOn("staff")) return {};
  const record = staffRecord(data, employee, {
    contacts: party.contacts,
  }) as RecordService;
  /** Asked by "Sil" and by an import's "Geri al" alike: a sale goes on naming who made it. */
  const checkUse = (staff: string): void => {
    const isNamed =
      data.db
        .prepare(
          "SELECT 1 FROM trip_deal WHERE salesperson_id = ? AND deleted_at IS NULL"
        )
        .get(staff) !== undefined;
    if (isNamed)
      throw tripError(
        "CONFLICT",
        "Satışta adı geçen personel silinmez; “Çalışıyor” işaretini kaldırın."
      );
  };
  return bridge(EMPLOYEE, {
    ...record,
    remove: (item, previous) => {
      checkUse(item.id);
      return record.remove(item, previous);
    },
    undoInsert: (item, previous) => {
      checkUse(item.id);
      return record.undoInsert?.(item, previous);
    },
  });
};

export { staffModule };
