import { lookupVariable, SECRET_MASK } from "@/features/environments/variables";
import type { Environment, EnvironmentGroup } from "@/lib/ipc/schemas/environment";
import { tokenize } from "@/lib/variables/tokenize";

/**
 * The address as banqeer would send it, for the request error card: each
 * `{{name}}` replaced by its value from the active environment (secret
 * values masked, unknown ones kept as written). A preview only: Rust
 * resolves what is sent (ADR-0007).
 */
export function attemptedAddress(
  url: string,
  environment: Environment | null,
  group: EnvironmentGroup | null,
): string {
  return tokenize(url)
    .map((token) => {
      if (token.kind === "text") return token.text;
      const lookup = lookupVariable(token.name, environment, group);
      if (lookup.status !== "resolved") return token.raw;
      return lookup.secret ? SECRET_MASK : lookup.value;
    })
    .join("");
}
