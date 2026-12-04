import { defaultHighlightStyle, HighlightStyle, type TagStyle } from "@codemirror/language";

/**
 * Syntax colors from CSS variables (`--syntax-*` in `index.css`), so light
 * and dark themes work without rebuilding editors.
 *
 * The tags come from CodeMirror's default style (`@lezer/highlight` is not
 * a direct dependency); each default color is mapped to a variable.
 */
const COLOR_VARS: Record<string, string> = {
  "#404740": "var(--syntax-meta)",
  "#708": "var(--syntax-keyword)",
  "#219": "var(--syntax-atom)",
  "#164": "var(--syntax-number)",
  "#a11": "var(--syntax-string)",
  "#e40": "var(--syntax-escape)",
  "#00f": "var(--syntax-definition)",
  "#30a": "var(--syntax-definition)",
  "#085": "var(--syntax-type)",
  "#167": "var(--syntax-type)",
  "#256": "var(--syntax-type)",
  "#00c": "var(--syntax-property)",
  "#940": "var(--syntax-comment)",
  "#f00": "var(--destructive)",
};

type Tag = Exclude<TagStyle["tag"], readonly unknown[]>;

/** A tag (or one of its parents) used by the default style, by name. */
function findTag(name: string): Tag | undefined {
  for (const spec of defaultHighlightStyle.specs) {
    for (const tag of [spec.tag].flat()) {
      const found = tag.set.find((entry) => entry.toString() === name);
      if (found) return found;
    }
  }
  return undefined;
}

function themedSpecs(): TagStyle[] {
  const specs: TagStyle[] = defaultHighlightStyle.specs.map((spec) => {
    const color = typeof spec.color === "string" ? COLOR_VARS[spec.color] : undefined;
    return color ? { ...spec, color } : spec;
  });
  // JSON keys and XML / HTML attribute names use plain `propertyName`,
  // which the default style leaves uncolored.
  const propertyName = findTag("propertyName");
  if (propertyName) specs.push({ tag: propertyName, color: "var(--syntax-property)" });
  return specs;
}

export const themedHighlightStyle = HighlightStyle.define(themedSpecs());
