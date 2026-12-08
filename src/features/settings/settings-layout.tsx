import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** A settings page in the main area: title, description, then cards. */
export function SettingsPage({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    // Interface text, not content: not selectable (as in native settings).
    <div className="min-h-0 flex-1 overflow-auto select-none">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-6 py-8">
        <header className="flex flex-col gap-1">
          <h1 className="text-lg font-semibold">{title}</h1>
          <p className="text-sm text-muted-foreground">{description}</p>
        </header>
        {children}
      </div>
    </div>
  );
}

/** A titled group of settings rows, drawn as a card. */
export function SettingsCard({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          {title}
        </h2>
        {description && <p className="text-xs text-muted-foreground">{description}</p>}
      </div>
      <div className="divide-y rounded-lg border bg-card">{children}</div>
    </section>
  );
}

/**
 * One setting: label and description on the left, the control on the right,
 * optional content (e.g. a field and presets) under it.
 */
export function SettingRow({
  label,
  description,
  htmlFor,
  control,
  children,
  className,
}: {
  label: string;
  description?: ReactNode;
  /** The id of the control the label names. */
  htmlFor?: string;
  control?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-3 px-4 py-3", className)}>
      <div className="flex items-center justify-between gap-6">
        <div className="flex min-w-0 flex-col gap-0.5">
          <label htmlFor={htmlFor} className="text-sm font-medium">
            {label}
          </label>
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
        {control && <div className="shrink-0">{control}</div>}
      </div>
      {children}
    </div>
  );
}
