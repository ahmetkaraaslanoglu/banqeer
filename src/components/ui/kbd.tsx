import { cn } from "@/lib/utils";

/** A key combination, each key in its own box: ⌘ S. */
export function KeyCombo({ keys, className }: { keys: readonly string[]; className?: string }) {
  return (
    <span aria-label={keys.join(" + ")} className={cn("inline-flex items-center gap-1", className)}>
      {keys.map((key) => (
        <kbd
          key={key}
          aria-hidden
          className="inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-b-2 bg-muted/60 px-1.5 font-mono text-xs text-foreground"
        >
          {key}
        </kbd>
      ))}
    </span>
  );
}
