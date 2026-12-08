import { Appearance } from "../appearance";
import { SettingsPage } from "../settings-layout";

export function AppearancePage() {
  return (
    <SettingsPage title="Appearance" description="How Banqeer looks.">
      <Appearance />
    </SettingsPage>
  );
}
