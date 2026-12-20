import { MAX_EXAMPLE_BODY_BYTES } from "@/lib/ipc/schemas/example";
import type { HttpResponse } from "@/lib/ipc/schemas/http";

/** Why the response cannot be kept as an example, or `null` when it can. */
export function exampleBlocker(requestId: string | null, response: HttpResponse): string | null {
  if (requestId === null) return "Save the request first to keep examples with it.";
  if (response.body.kind !== "text") return "Binary responses can't be kept as examples.";
  if (response.body.truncated) return "The response is too large to keep as an example.";
  if (new TextEncoder().encode(response.body.text).length > MAX_EXAMPLE_BODY_BYTES) {
    return "The response is too large to keep as an example (1 MB at most).";
  }
  return null;
}
