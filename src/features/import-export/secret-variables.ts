import { lookupVariable } from "@/features/environments/variables";
import type { Environment, EnvironmentGroup } from "@/lib/ipc/schemas/environment";
import type { KeyValue, RequestDraft } from "@/lib/ipc/schemas/request";
import { variableNames } from "@/lib/variables/tokenize";

function rowTexts(rows: readonly KeyValue[]): string[] {
  return rows.filter((row) => row.enabled).flatMap((row) => [row.key, row.value]);
}

/** Every text of a draft that Rust resolves variables in (ADR-0007). */
export function resolvableTexts(draft: RequestDraft): string[] {
  const texts = [draft.url, ...rowTexts(draft.params), ...rowTexts(draft.headers)];
  const { body, auth } = draft;
  switch (body.type) {
    case "json":
    case "raw":
      texts.push(body.text);
      break;
    case "formUrlEncoded":
      texts.push(...rowTexts(body.fields));
      break;
    case "multipart":
      for (const part of body.parts) {
        if (!part.enabled) continue;
        texts.push(part.key);
        if (part.kind === "text") texts.push(part.value);
      }
      break;
    case "none":
    case "binary":
      break;
  }
  switch (auth.type) {
    case "basic":
      texts.push(auth.username, auth.password);
      break;
    case "bearer":
      texts.push(auth.token);
      break;
    case "apiKey":
      texts.push(auth.key, auth.value);
      break;
    case "none":
      break;
  }
  return texts;
}

/**
 * Names of the variables the draft uses that resolve to a secret value in
 * `environment` (or its `group`), each once, in order of first use. Only
 * names, never values (ADR-0008).
 */
export function secretVariablesUsed(
  draft: RequestDraft,
  environment: Environment | null,
  group: EnvironmentGroup | null,
): string[] {
  if (!environment) return [];
  const names: string[] = [];
  for (const text of resolvableTexts(draft)) {
    for (const name of variableNames(text)) {
      if (names.includes(name)) continue;
      const lookup = lookupVariable(name, environment, group);
      if (lookup.status === "resolved" && lookup.secret) names.push(name);
    }
  }
  return names;
}
