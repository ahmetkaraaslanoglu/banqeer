import { Tabs } from "radix-ui";
import { useState } from "react";

import { MarkdownField, type MarkdownMode } from "@/components/markdown/markdown-field";
import { ExamplesList } from "@/features/examples/examples-list";
import { useTabsStore, type Tab } from "@/features/tabs/store";
import type { RequestDraft } from "@/lib/ipc/schemas/request";
import { cn } from "@/lib/utils";

import { AuthSection } from "./auth-section";
import { BodySection } from "./body-section";
import { authTypeLabel, bodyTypeLabel } from "./body-types";
import { HeadersSection } from "./headers-section";
import { KeyValueTable } from "./key-value-table";

type Section = "params" | "headers" | "body" | "auth" | "docs";

function countRows(rows: RequestDraft["params"]): number {
  return rows.filter((row) => row.enabled && row.key !== "").length;
}

/** Params, Headers, Body, Auth, and Docs of the tab's draft. */
export function RequestEditor({ tab }: { tab: Tab }) {
  const updateDraft = useTabsStore((state) => state.updateDraft);
  // The open section per tab, in memory only.
  const [sections, setSections] = useState<Record<string, Section>>({});
  const section = sections[tab.id] ?? "params";
  // Write / Preview per tab; a described request opens in Preview.
  const [docModes, setDocModes] = useState<Record<string, MarkdownMode>>({});
  const { draft } = tab;
  const update = (patch: Partial<RequestDraft>) => {
    updateDraft(tab.id, { ...draft, ...patch });
  };

  const triggers: { value: Section; label: string; badge: string | null }[] = [
    { value: "params", label: "Params", badge: badgeCount(countRows(draft.params)) },
    { value: "headers", label: "Headers", badge: badgeCount(countRows(draft.headers)) },
    {
      value: "body",
      label: "Body",
      badge: draft.body.type === "none" ? null : bodyTypeLabel(draft.body.type),
    },
    {
      value: "auth",
      label: "Auth",
      badge: draft.auth.type === "none" ? null : authTypeLabel(draft.auth.type),
    },
    { value: "docs", label: "Docs", badge: null },
  ];
  const description = draft.description ?? "";

  return (
    <Tabs.Root
      value={section}
      onValueChange={(value) => {
        const next = triggers.find((entry) => entry.value === value)?.value;
        if (next) setSections({ ...sections, [tab.id]: next });
      }}
      className="flex min-h-0 flex-1 flex-col"
    >
      <Tabs.List
        aria-label="Request sections"
        className="flex h-8 shrink-0 items-stretch gap-4 border-b px-3"
      >
        {triggers.map((trigger) => (
          <Tabs.Trigger
            key={trigger.value}
            value={trigger.value}
            className={cn(
              "relative flex items-center gap-1.5 text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:text-foreground",
              "after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full data-[state=active]:text-foreground data-[state=active]:after:bg-foreground",
            )}
          >
            {trigger.label}
            {trigger.badge && (
              <span className="rounded-sm bg-muted px-1 text-[10px] font-semibold text-muted-foreground">
                {trigger.badge}
              </span>
            )}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      <Tabs.Content value="params" className="min-h-0 flex-1 overflow-auto p-3 outline-none">
        <KeyValueTable
          rows={draft.params}
          label="Param"
          onChange={(params) => {
            update({ params });
          }}
        />
      </Tabs.Content>
      <Tabs.Content value="headers" className="min-h-0 flex-1 overflow-auto p-3 outline-none">
        <HeadersSection
          draft={draft}
          onChange={(headers) => {
            update({ headers });
          }}
        />
      </Tabs.Content>
      <Tabs.Content
        value="body"
        className="flex min-h-0 flex-1 flex-col overflow-auto p-3 outline-none"
      >
        <BodySection
          body={draft.body}
          onChange={(body) => {
            update({ body });
          }}
        />
      </Tabs.Content>
      <Tabs.Content value="auth" className="min-h-0 flex-1 overflow-auto p-3 outline-none">
        <AuthSection
          auth={draft.auth}
          onChange={(auth) => {
            update({ auth });
          }}
        />
      </Tabs.Content>
      <Tabs.Content value="docs" className="flex min-h-0 flex-1 flex-col gap-3 p-3 outline-none">
        <MarkdownField
          label="Request description"
          placeholder="Describe what this request does, its parameters, and what it returns. Markdown is supported."
          value={description}
          mode={docModes[tab.id] ?? (description.trim() === "" ? "write" : "preview")}
          onModeChange={(mode) => {
            setDocModes({ ...docModes, [tab.id]: mode });
          }}
          onChange={(text) => {
            // An empty description is left out, like a request that never had one.
            updateDraft(tab.id, { ...draft, description: text === "" ? undefined : text });
          }}
        />
        <ExamplesList requestId={tab.requestId} />
      </Tabs.Content>
    </Tabs.Root>
  );
}

function badgeCount(count: number): string | null {
  return count === 0 ? null : String(count);
}
