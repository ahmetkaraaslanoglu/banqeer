import { ShieldOff } from "lucide-react";

import { useNavigationStore } from "@/app/navigation";

import { selectTlsVerificationDisabled, useSettingsStore } from "./store";

/**
 * The persistent warning while TLS certificate verification is off
 * (ADR-0006, `mvp.md`): not dismissible; it goes away when the setting is on.
 */
export function TlsBanner() {
  const disabled = useSettingsStore(selectTlsVerificationDisabled);
  const settings = useSettingsStore((state) => state.settings);
  const update = useSettingsStore((state) => state.update);
  const saving = useSettingsStore((state) => state.saving);
  if (!disabled || !settings) return null;

  return (
    <div
      role="alert"
      className="flex items-center gap-2 border-b border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs text-amber-800 dark:text-amber-300"
    >
      <ShieldOff aria-hidden className="size-3.5 shrink-0" />
      <p className="min-w-0 flex-1">
        <span className="font-semibold">TLS certificate verification is off.</span> Responses may
        come from a server that is not who it claims to be.
      </p>
      <button
        type="button"
        onClick={() => {
          useNavigationStore.getState().openSettings("general");
        }}
        className="h-6 shrink-0 rounded-md px-2 font-medium outline-none hover:bg-amber-500/20 focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        Settings
      </button>
      <button
        type="button"
        disabled={saving}
        onClick={() => void update({ ...settings, verifyTls: true })}
        className="h-6 shrink-0 rounded-md bg-amber-600 px-2 font-semibold text-white outline-none hover:bg-amber-600/90 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-60 dark:bg-amber-500 dark:text-black"
      >
        Turn on
      </button>
    </div>
  );
}
