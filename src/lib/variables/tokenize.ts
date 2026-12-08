/**
 * `{{name}}` tokenizer for highlighting and hover previews only (ADR-0007).
 * Resolution happens only in Rust (`src-tauri/src/variables.rs`); this file
 * follows the same grammar:
 *
 * - `{{`, optional ASCII whitespace, a name of one or more `[A-Za-z0-9_.-]`
 *   characters, optional ASCII whitespace, `}}`; names are case-sensitive.
 * - Text that starts with `{{` but does not match stays literal.
 * - Left-to-right scan; when a `{{` does not start a reference, one `{` is
 *   literal and scanning continues after it (`{{{a}}}` → `{`, `a`, `}`).
 *
 * Offsets are UTF-16 code unit indexes into the input (what CodeMirror uses).
 */

export type VariableToken =
  | { kind: "text"; text: string }
  | { kind: "variable"; name: string; raw: string; start: number; end: number };

/** Rust's `u8::is_ascii_whitespace`: space, tab, line feed, form feed, carriage return. */
function isAsciiWhitespace(char: string | undefined): boolean {
  return char === " " || char === "\t" || char === "\n" || char === "\f" || char === "\r";
}

function isNameChar(char: string | undefined): boolean {
  return char !== undefined && /^[A-Za-z0-9_.-]$/.test(char);
}

/** If a reference starts at `start` (which holds `{{`), returns its name and end offset. */
function parseReference(input: string, start: number): { name: string; end: number } | null {
  let i = start + 2;
  while (isAsciiWhitespace(input[i])) i += 1;
  const nameStart = i;
  while (isNameChar(input[i])) i += 1;
  if (i === nameStart) return null;
  const name = input.slice(nameStart, i);
  while (isAsciiWhitespace(input[i])) i += 1;
  if (!input.startsWith("}}", i)) return null;
  return { name, end: i + 2 };
}

/** Splits `input` into text and variable tokens; adjacent text is merged. */
export function tokenize(input: string): VariableToken[] {
  const tokens: VariableToken[] = [];
  let text = "";
  const flushText = () => {
    if (text !== "") {
      tokens.push({ kind: "text", text });
      text = "";
    }
  };

  let i = 0;
  while (i < input.length) {
    const start = input.indexOf("{{", i);
    if (start === -1) {
      text += input.slice(i);
      break;
    }
    text += input.slice(i, start);
    const reference = parseReference(input, start);
    if (reference === null) {
      text += "{";
      i = start + 1;
      continue;
    }
    flushText();
    tokens.push({
      kind: "variable",
      name: reference.name,
      raw: input.slice(start, reference.end),
      start,
      end: reference.end,
    });
    i = reference.end;
  }
  flushText();
  return tokens;
}

/** Names referenced in `input`, each once, in order of first occurrence. */
export function variableNames(input: string): string[] {
  const names: string[] = [];
  for (const token of tokenize(input)) {
    if (token.kind === "variable" && !names.includes(token.name)) {
      names.push(token.name);
    }
  }
  return names;
}
