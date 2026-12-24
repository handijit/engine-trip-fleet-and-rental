import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  BackupSettings,
  ExportSettings,
  ImportSettings,
  LicenseSettingsSection,
  SampleSettings,
  useDocumentChoiceSettings,
  useMessageTextSettings,
} from "@handijitcom/app-kit/program-react";
import { SettingsPage, useNavigation } from "@handijitcom/app-kit/react";
import type { SettingsSectionId } from "@handijitcom/app-kit/react";
import {
  ALL_RECORDS,
  isImported,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type { FC } from "react";

import { useMessageTexts } from "../dialogs/message";
import type { Route } from "../routes";
import { useFirmSettings } from "./settings-sections";

type SettingsScreenProps = {
  readonly bridge: ProgramBridge;
  readonly section?: SettingsSectionId;
};

const HAS_IMPORT = ALL_RECORDS.some(isImported);

/** Ayarlar (TASARIM section 3): the program itself and nothing of the business's records or rules. */
const SettingsScreen: FC<SettingsScreenProps> = ({
  bridge,
  section = "company",
}) => {
  const navigation = useNavigation<Route>();
  const documents = useDocumentChoiceSettings();
  const company = useFirmSettings();
  const { commonMarks, texts } = useMessageTexts();
  const messages = useMessageTextSettings({ texts, commonMarks });
  return (
    <SettingsPage
      sections={[
        { id: "company", ...company },
        ...(texts.length === 0
          ? []
          : [
              {
                id: "messages" as const,
                ...messages,
              },
            ]),
        { id: "documents", ...documents },
        {
          id: "transfer",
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
          id: "backup",
          content: <BackupSettings bridge={bridge} />,
        },
        {
          id: "sample",
          content: <SampleSettings />,
        },
        {
          id: "license",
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
