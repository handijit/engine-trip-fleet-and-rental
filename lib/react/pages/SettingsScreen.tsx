import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  BackupSettings,
  ExportSettings,
  ImportSettings,
  LICENSE_SECTION,
  LicenseSettingsSection,
  SampleSettings,
  useEngine,
  useMessageTextSettings,
} from "@handijitcom/app-kit/program-react";
import { SettingsPage, useNavigation } from "@handijitcom/app-kit/react";
import {
  ALL_RECORDS,
  isImported,
  MESSAGE_TEXTS,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type { FC } from "react";

import type { Route, SettingsSection } from "../routes";
import {
  ClassSettings,
  ExtraSettings,
  useFirmSettings,
  usePriceSettings,
  useRentalSettings,
  useStockSettings,
  useVehicleSettings,
} from "./settings-sections";

type SettingsScreenProps = {
  readonly bridge: ProgramBridge;
  readonly section?: SettingsSection;
};

const HAS_IMPORT = ALL_RECORDS.some(isImported);

/** The sample's rows carry names as a real firm's do: only their count is said. */
const SAMPLE_TEXTS = {
  some: (rows: number) => `${String(rows)} örnek kayıt var.`,
};

/** Ayarlar (TASARIM section 3): app-kit's sections, the engine's own above Yedekleme. */
const SettingsScreen: FC<SettingsScreenProps> = ({
  bridge,
  section = "company",
}) => {
  const navigation = useNavigation<Route>();
  const { has, term } = useEngine();
  const company = useFirmSettings();
  const prices = usePriceSettings();
  const rental = useRentalSettings();
  const vehicles = useVehicleSettings();
  const stock = useStockSettings();
  const messages = useMessageTextSettings({ texts: MESSAGE_TEXTS });
  return (
    <SettingsPage<SettingsSection>
      sections={[
        { id: "company", label: "Firma", ...company },
        ...(has("rates")
          ? [
              {
                id: "classes" as const,
                label: term("vehicleClass.plural"),
                description:
                  "Kiracının ayırttığı sınıf, sürücü koşulları ve depozitosu.",
                content: <ClassSettings />,
              },
              {
                id: "prices" as const,
                label: "Fiyatlar",
                description:
                  "Sezonu olan günlerin fiyatı ayrı yazılır; öteki günler sezon dışıdır.",
                ...prices,
              },
              {
                id: "extras" as const,
                label: term("extra.plural"),
                description:
                  "Ek sürücü, bebek koltuğu gibi kiralamaya eklenenler. Fiyatlar KDV dahildir.",
                content: <ExtraSettings />,
              },
              {
                id: "rental" as const,
                label: "Kiralama kuralları",
                ...rental,
              },
            ]
          : []),
        { id: "vehicles", label: "Evrak ve bakım", ...vehicles },
        ...(has("stock")
          ? [
              {
                id: "stock" as const,
                label: term("stockVehicle.plural"),
                ...stock,
              },
            ]
          : []),
        ...(MESSAGE_TEXTS.length === 0
          ? []
          : [
              {
                id: "messages" as const,
                label: "Mesaj metinleri",
                ...messages,
              },
            ]),
        {
          id: "import",
          label: HAS_IMPORT ? "İçe ve dışa aktarma" : "Dışa aktarma",
          content: (
            <>
              {HAS_IMPORT && (
                <ImportSettings
                  onStart={() => navigation.navigate({ view: "import" })}
                />
              )}
              <ExportSettings />
            </>
          ),
        },
        {
          id: "sample",
          label: "Örnek veri",
          content: <SampleSettings texts={SAMPLE_TEXTS} />,
        },
        {
          id: "backup",
          label: "Yedekleme",
          content: <BackupSettings bridge={bridge} />,
        },
        {
          id: LICENSE_SECTION,
          label: "Lisans",
          content: <LicenseSettingsSection />,
        },
      ]}
      current={section}
      onSelect={(next) =>
        navigation.replace({ view: "settings", section: next })
      }
    />
  );
};

export { SettingsScreen };
