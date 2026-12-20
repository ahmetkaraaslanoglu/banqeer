import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import { Hint } from "@/components/ui/hint";
import { cn } from "@/lib/utils";

/**
 * Links and images never load anything: the webview must not navigate away
 * or fetch from the network (ADR-0002, ADR-0017). A link shows its address
 * in a tooltip; an image shows its alt text.
 */
const components: Components = {
  a: ({ href, children }) => (
    <Hint content={href ?? ""}>
      <span className="cursor-default text-primary underline underline-offset-2">{children}</span>
    </Hint>
  ),
  img: ({ alt }) => <span className="text-muted-foreground italic">[image: {alt ?? ""}]</span>,
};

/**
 * Renders markdown (GitHub flavored) as the user's documentation. Raw HTML
 * is not rendered (react-markdown's default), so nothing in a description
 * can run.
 */
export function MarkdownView({ text, className }: { text: string; className?: string }) {
  return (
    <div
      data-testid="markdown-view"
      className={cn(
        "markdown-view text-sm leading-relaxed text-foreground select-text",
        "[&_h1]:mt-4 [&_h1]:mb-2 [&_h1]:text-xl [&_h1]:font-semibold [&_h1:first-child]:mt-0",
        "[&_h2]:mt-4 [&_h2]:mb-2 [&_h2]:text-base [&_h2]:font-semibold [&_h2:first-child]:mt-0",
        "[&_h3]:mt-3 [&_h3]:mb-1.5 [&_h3]:text-sm [&_h3]:font-semibold",
        "[&_p]:my-2 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5",
        "[&_li]:my-0.5 [&_blockquote]:my-2 [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground",
        "[&_code]:rounded-sm [&_code]:bg-muted [&_code]:px-1 [&_code]:py-px [&_code]:font-mono [&_code]:text-[12px]",
        "[&_pre]:my-2 [&_pre]:overflow-auto [&_pre]:rounded-md [&_pre]:bg-muted [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0",
        "[&_table]:my-2 [&_table]:border-collapse [&_td]:border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_th]:font-medium",
        "[&_hr]:my-4 [&_input]:mr-1.5",
        className,
      )}
    >
      <Markdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </Markdown>
    </div>
  );
}
