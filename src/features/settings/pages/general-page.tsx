import { HttpSettings } from "../http-settings";
import { SettingsPage } from "../settings-layout";

export function GeneralPage() {
  return (
    <SettingsPage title="General" description="How Banqeer sends your requests.">
      <HttpSettings />
    </SettingsPage>
  );
}
