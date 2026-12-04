import { useAppInfo } from "@/app/use-app-info";
import type { KeyValue, RequestDraft } from "@/lib/ipc/schemas/request";

import { autoHeaders } from "./auto-headers";
import { KeyValueTable } from "./key-value-table";

type HeadersSectionProps = {
  draft: RequestDraft;
  onChange: (headers: KeyValue[]) => void;
};

/** Headers: the ones Banqeer adds first (read-only), then the user's. */
export function HeadersSection({ draft, onChange }: HeadersSectionProps) {
  const info = useAppInfo();
  const auto = autoHeaders(draft, info?.version ?? null);

  return (
    <KeyValueTable
      rows={draft.headers}
      onChange={onChange}
      label="Header"
      keyPlaceholder="Header"
      notes={auto.notes}
      fixedRows={auto.rows.map((row) => ({ key: row.name, value: row.value }))}
      fixedRowsLabel="Added by Banqeer"
    />
  );
}
