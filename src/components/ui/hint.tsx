import { Tooltip } from "radix-ui";
import {
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";

type HintProps = Omit<ComponentPropsWithoutRef<"button">, "content" | "children"> & {
  /** The tooltip text; no tooltip when empty. */
  content: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  /** Milliseconds before it opens; quick by default. */
  delay?: number;
  /**
   * Only open when the trigger's text is cut off (`scrollWidth >
   * clientWidth`), e.g. a truncated name in a list row.
   */
  whenTruncated?: boolean;
  /** One element (the trigger); it receives the hover and focus handlers. */
  children: ReactElement;
  ref?: Ref<HTMLButtonElement>;
};

export const HINT_DELAY_MS = 150;

/**
 * A tooltip in the app's style, instead of the slow native `title`. Extra
 * props and the ref are passed to the trigger element, so a Hint can sit
 * inside another `asChild` trigger (a context menu row, a menu button).
 */
export function Hint({
  content,
  side = "bottom",
  delay = HINT_DELAY_MS,
  whenTruncated = false,
  children,
  ref,
  ...rest
}: HintProps) {
  // Typed as a button for radix; with `asChild` it holds whatever element
  // `children` renders (span, div, th, button).
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const empty = content === null || content === undefined || content === "";

  const setRefs = (element: HTMLButtonElement | null) => {
    triggerRef.current = element;
    if (typeof ref === "function") ref(element);
    else if (ref) ref.current = element;
  };

  return (
    <Tooltip.Provider delayDuration={delay} skipDelayDuration={300}>
      <Tooltip.Root
        open={!empty && open}
        onOpenChange={(next) => {
          const element = triggerRef.current;
          if (next && whenTruncated && element && element.scrollWidth <= element.clientWidth) {
            return;
          }
          setOpen(next);
        }}
      >
        <Tooltip.Trigger asChild ref={setRefs} {...rest}>
          {children}
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            side={side}
            sideOffset={6}
            className="z-50 max-w-80 rounded-md bg-foreground px-2 py-1 text-xs break-all whitespace-pre-line text-background shadow-md"
          >
            {content}
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}
