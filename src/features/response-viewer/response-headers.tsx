import { Hint } from "@/components/ui/hint";
import type { ResponseHeader } from "@/lib/ipc/schemas/http";

/** Response headers in the order received; duplicates stay separate rows. */
export function ResponseHeaders({ headers }: { headers: ResponseHeader[] }) {
  if (headers.length === 0) {
    return <p className="p-3 text-xs text-muted-foreground">No headers.</p>;
  }
  return (
    <table aria-label="Response headers" className="w-full table-fixed text-xs">
      <tbody>
        {headers.map((header, index) => (
          <tr key={index} className="border-b border-border/70 align-top hover:bg-muted/40">
            <Hint content={header.key} whenTruncated delay={400}>
              <th
                scope="row"
                className="w-[30%] truncate px-3 py-1.5 text-left font-mono font-medium text-muted-foreground"
              >
                {header.key}
              </th>
            </Hint>
            <td className="px-3 py-1.5 font-mono break-all select-text">{header.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
