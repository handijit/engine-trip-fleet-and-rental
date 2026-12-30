import { todayIso } from "@handijitcom/app-kit";
import {
  CalendarBoard,
  Page,
  useNavigation,
  useTabState,
} from "@handijitcom/app-kit/react";
import {
  readAll,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { VEHICLE_STATUSES } from "@handijitcom/engine-trip-fleet-and-rental";
import { Button, ChipGroup, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { useAskedWindow, useLanding, labelIn, plusDays } from "../kit";
import type { RentalStart, Route } from "../routes";
import { AskDialog } from "./ask";

type View = "month" | "twoWeeks";
/** `rental.availability.grid`. */
type Grid = {
  readonly vehicles: readonly {
    readonly id: string;
    readonly classId: string;
    readonly plate: string;
    readonly title: string;
  }[];
  readonly items: readonly {
    readonly id: string;
    readonly type: "contract" | "off" | "reservation";
    readonly record: string;
    readonly vehicle: string | null;
    readonly classId?: string;
    readonly startsAt: string;
    readonly endsAt: string;
    readonly status: string;
    readonly code: string;
    readonly name: string;
    readonly isLate: boolean;
  }[];
};
type Item = Grid["items"][number];

/** The first day on screen and how many: a week back, or the whole month with its edges. */
const spanOf = (view: View, date: string): { from: string; days: number } =>
  view === "month"
    ? { from: plusDays(`${date.slice(0, 8)}01`, -7), days: 45 }
    : { from: plusDays(date, -7), days: 28 };

const toneOf = ({
  isLate,
  status,
  type,
}: Item): "danger" | "info" | "success" | "warning" =>
  isLate
    ? "danger"
    : type === "reservation" || status === "reserved"
      ? "warning"
      : status === "returned"
        ? "success"
        : "info";

/** The row of the reservations of a class whose vehicle is not chosen yet. */
const unplaced = (classId: string): string => `class:${classId}`;

/** Takvim: every vehicle in a row, who has it on which day and when it is free. */
const CalendarPage = (): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const land = useLanding();
  const today = todayIso();
  const [date, setDate] = useTabState("date", today);
  const [view, setView] = useTabState<View>("view", "twoWeeks");
  const [vehicleClass, setClass] = useTabState<string | null>("class", null);
  const [isAsking, setAsking] = useAskedWindow("isAsking");
  const span = spanOf(view, date);
  const classes = useLoad(
    () =>
      readAll<{ id: string; name: string }>(call, "rates.vehicle-class:list", {
        filters: {
          active: true,
        },
      }),
    []
  );
  const load = useLoad(
    () => call<Grid>("rental.availability.grid", { ...span, vehicleClass }),
    [span.from, span.days, vehicleClass]
  );
  const nameOf = (id: string): string =>
    classes.data?.find((row) => row.id === id)?.name ?? "";
  const vehicles = load.data?.vehicles ?? [];
  const items = load.data?.items ?? [];
  const waiting = [
    ...new Set(
      items.flatMap(({ classId, type, vehicle }) =>
        type === "reservation" && vehicle === null && classId !== undefined
          ? [classId]
          : []
      )
    ),
  ];
  const rent = (start?: RentalStart): void =>
    navigation.navigate({
      view: "rental-new",
      ...(start === undefined ? {} : { start }),
    });
  const order = [
    ...new Set([...vehicles.map(({ classId }) => classId), ...waiting]),
  ].sort((one, other) => nameOf(one).localeCompare(nameOf(other), "tr"));
  return (
    <>
      <Page
        title="Takvim"
        layout="fill"
        actions={
          <Button
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={() => setAsking(true)}
          >
            Müsaitlik sor
          </Button>
        }
        toolbar={
          (classes.data?.length ?? 0) > 1 ? (
            <ChipGroup<string>
              label="Araç sınıfı"
              options={[
                { value: "", label: "Tüm sınıflar" },
                ...(classes.data ?? []).map(({ id, name }) => ({
                  value: id,
                  label: name,
                })),
              ]}
              value={vehicleClass ?? ""}
              onChange={(picked) => setClass(picked || null)}
            />
          ) : undefined
        }
        testId="calendar"
      >
        <CalendarBoard
          layout="timeline"
          label="Kiralama takvimi"
          view={view}
          onViewChange={setView}
          date={date}
          onDateChange={setDate}
          today={today}
          resources={order.flatMap((classId) => [
            ...(waiting.includes(classId)
              ? [
                  {
                    id: unplaced(classId),
                    label: "Plakasız",
                    detail: "Rezervasyon",
                    group: nameOf(classId),
                  },
                ]
              : []),
            ...vehicles
              .filter((vehicle) => vehicle.classId === classId)
              .map(({ id, plate, title }) => ({
                id,
                label: plate,
                detail: title,
                group: nameOf(classId),
              })),
          ])}
          events={items.map((item) => ({
            id: item.id,
            title:
              item.type === "off"
                ? (labelIn(VEHICLE_STATUSES, item.status) ?? "")
                : item.name,
            start: item.startsAt,
            end: item.endsAt,
            resourceId: item.vehicle ?? unplaced(item.classId as string),
            tone: item.type === "off" ? ("warning" as const) : toneOf(item),
            isLocked: true,
            isBackground: item.type === "off",
          }))}
          onEventOpen={(id) => {
            const item = items.find((each) => each.id === id);
            if (item !== undefined)
              navigation.navigate({
                view:
                  item.type === "contract"
                    ? "rental"
                    : item.type === "off"
                      ? "vehicle"
                      : "reservation",
                id: item.record,
              });
          }}
          onSlotSelect={({ start, resourceId }) => {
            const vehicle = vehicles.find(({ id }) => id === resourceId);
            const day = start.slice(0, 10);
            if (day < today) return;
            rent({
              startsAt: `${day}T10:00`,
              endsAt: `${plusDays(day, 1)}T10:00`,
              ...(vehicle === undefined
                ? {}
                : { vehicle: vehicle.id, vehicleClass: vehicle.classId }),
            });
          }}
          newAction={{ label: "Yeni kiralama", onSelect: () => rent() }}
          // A class's row holds several reservations at once: they do not clash.
          showConflicts={false}
          isLoading={load.data === null && load.error === null}
          error={load.error ?? classes.error}
          onRetry={() => {
            load.reload();
            classes.reload();
          }}
        />
      </Page>
      {isAsking && (
        <AskDialog
          onClose={() => setAsking(false)}
          onReserved={(id) => {
            setAsking(false);
            land({ view: "reservation", id });
          }}
          onRent={(start) => {
            setAsking(false);
            rent(start);
          }}
        />
      )}
    </>
  );
};

export { CalendarPage };
