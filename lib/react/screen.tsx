import type { ProgramBridge } from "@handijitcom/app-kit";
import { ImportPage } from "@handijitcom/app-kit/program-react";
import { omit } from "@handijitcom/engine-trip-fleet-and-rental";
import type { ReactElement } from "react";

import { ChargesImportPage } from "./charges/import";
import { ChargesPage } from "./charges/page";
import { AppraisalPage, AppraisalsPage } from "./gallery/appraisal";
import { DealPage } from "./gallery/deal-page";
import { DealsPage } from "./gallery/deals";
import { WantedPage } from "./gallery/wanted";
import { CustomerPage } from "./pages/CustomerPage";
import { CustomersPage } from "./pages/CustomersPage";
import { DayEndPage, DayEndsPage } from "./pages/DayEndPage";
import { InvoicePage } from "./pages/InvoicePage";
import { PricesPage } from "./pages/PricesPage";
import { ReportDetailScreen, ReportsScreen } from "./pages/ReportsScreen";
import { SettingsScreen } from "./pages/SettingsScreen";
import { StaffPage } from "./pages/StaffPage";
import { StockNewPage } from "./pages/StockNewPage";
import { StockPage } from "./pages/StockPage";
import { StockVehiclePage } from "./pages/StockVehiclePage";
import { TillPage } from "./pages/TillPage";
import { TodayPage } from "./pages/TodayPage";
import { VehiclePage } from "./pages/VehiclePage";
import { VehiclesPage } from "./pages/VehiclesPage";
import { CalendarPage } from "./rental/calendar";
import { HandoverPage } from "./rental/handover";
import { RentalsPage } from "./rental/list";
import { RentalNewPage } from "./rental/new";
import { RentalPage } from "./rental/page";
import { ReservationPage } from "./rental/reservation";
import { ReturnPage } from "./rental/return";
import type { Route } from "./routes";

/** The screen of a route. */
const Screen = ({
  route,
  bridge,
}: {
  readonly route: Route;
  readonly bridge: ProgramBridge;
}): ReactElement => {
  switch (route.view) {
    case "today":
      return <TodayPage />;
    case "calendar":
      return (
        <CalendarPage
          key={String(route.isAsking ?? false)}
          {...omit(route, "view")}
        />
      );
    case "rentals":
      return <RentalsPage {...omit(route, "view")} />;
    case "rental-new":
      return (
        <RentalNewPage
          key={JSON.stringify([route.contract, route.reservation, route.start])}
          {...omit(route, "view")}
        />
      );
    case "rental":
      return <RentalPage key={route.id} {...omit(route, "view")} />;
    case "reservation":
      return <ReservationPage key={route.id} id={route.id} />;
    case "handover":
      return (
        <HandoverPage
          key={`${route.kind}:${route.id}`}
          {...omit(route, "view")}
        />
      );
    case "return":
      return <ReturnPage key={route.id} id={route.id} />;
    case "vehicles":
      return <VehiclesPage {...omit(route, "view")} />;
    case "vehicle":
      return <VehiclePage key={route.id} {...omit(route, "view")} />;
    case "charges":
      return <ChargesPage key={route.charge ?? ""} {...omit(route, "view")} />;
    case "charges-import":
      return <ChargesImportPage />;
    case "stock":
      return <StockPage {...omit(route, "view")} />;
    case "stock-new":
      return (
        <StockNewPage key={route.appraisal ?? ""} {...omit(route, "view")} />
      );
    case "stock-vehicle":
      return <StockVehiclePage key={route.id} {...omit(route, "view")} />;
    case "appraisals":
      return <AppraisalsPage {...omit(route, "view")} />;
    case "appraisal":
      // Its page is read anew after its form was saved.
      return (
        <AppraisalPage
          key={`${route.id ?? "new"}:${String(route.isEditing ?? false)}`}
          {...omit(route, "view")}
        />
      );
    case "deals":
      return (
        <DealsPage
          key={String(route.isAdding ?? false)}
          {...omit(route, "view")}
        />
      );
    case "deal":
      return <DealPage key={route.id} {...omit(route, "view")} />;
    case "wanted":
      return (
        <WantedPage
          key={String(route.isAdding ?? false)}
          {...omit(route, "view")}
        />
      );
    case "customers":
      return (
        <CustomersPage
          key={String(route.isAdding ?? false)}
          {...omit(route, "view")}
        />
      );
    case "customer":
      return <CustomerPage key={route.id} {...omit(route, "view")} />;
    case "till":
      return (
        <TillPage
          key={String(route.isAdding ?? false)}
          {...omit(route, "view")}
        />
      );
    case "invoice":
      return <InvoicePage key={route.id} id={route.id} />;
    case "day-end":
      return <DayEndPage />;
    case "day-ends":
      return <DayEndsPage />;
    case "prices":
      return <PricesPage {...omit(route, "view")} />;
    case "staff":
      return (
        <StaffPage
          key={String(route.isAdding ?? false)}
          {...omit(route, "view")}
        />
      );
    case "reports":
      return <ReportsScreen />;
    case "report":
      return <ReportDetailScreen key={route.id} id={route.id} />;
    case "import":
      return <ImportPage />;
    case "settings":
      // Not keyed by the section: a screen drawn anew would lose its unsaved fields.
      return <SettingsScreen bridge={bridge} {...omit(route, "view")} />;
  }
};

export { Screen };
