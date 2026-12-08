import { HttpSettings } from "../http-settings";
import { SettingsPage } from "../settings-layout";

export function GeneralPage() {
  return (
    <SettingsPage title="General" description="How banqeer sends your requests.">
      <HttpSettings />
    </SettingsPage>
  );
}
