import { Tooltip } from "radix-ui";
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  type ComponentProps,
  type MouseEvent,
} from "react";

import { tokenize } from "@/lib/variables/tokenize";
import { cn } from "@/lib/utils";

import { useVariables, VARIABLE_CLASS, type VariableResolver } from "./variables";

type VariableInputProps = Omit<ComponentProps<"input">, "value" | "children"> & {
  value: string;
  /** Layout classes for the wrapper (the input fills it). */
  containerClassName?: string;
  /** Overrides the resolver from `VariablesContext` (`null` turns highlighting off). */
  variables?: VariableResolver | null;
};

/**
 * An `<input>` that colors `{{name}}` tokens. A mirror layer on top draws
 * the text (the input's own text is transparent while it does), so the caret
 * and selection stay native. Password fields are never mirrored.
 */
export function VariableInput({
  value,
  className,
  containerClassName,
  variables,
  type,
  onScroll,
  ...rest
}: VariableInputProps) {
  const fromContext = useVariables();
  const resolve = variables === undefined ? fromContext : variables;
  const inputRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);

  const tokens = useMemo(() => {
    if (!resolve || type === "password" || !value.includes("{{")) return null;
    const parts = tokenize(value);
    return parts.some((part) => part.kind === "variable") ? parts : null;
  }, [resolve, type, value]);

  const sync = useCallback(() => {
    const input = inputRef.current;
    const text = textRef.current;
    if (input && text) text.style.transform = `translateX(${String(-input.scrollLeft)}px)`;
  }, []);

  // After every render: typing can scroll the input without a scroll event.
  useLayoutEffect(sync);

  const placeCaret = (event: MouseEvent<HTMLSpanElement>, start: number, end: number) => {
    event.preventDefault();
    const input = inputRef.current;
    if (!input) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const at = event.clientX < rect.left + rect.width / 2 ? start : end;
    input.focus();
    input.setSelectionRange(at, at);
    sync();
  };

  return (
    <div className={cn("relative flex min-w-0", containerClassName)}>
      <input
        ref={inputRef}
        type={type}
        value={value}
        onScroll={(event) => {
          sync();
          onScroll?.(event);
        }}
        onKeyUp={sync}
        onSelect={sync}
        className={cn(className, tokens && "text-transparent caret-foreground")}
        {...rest}
      />
      {tokens && resolve && (
        <Tooltip.Provider delayDuration={250}>
          <div
            aria-hidden
            className={cn(
              className,
              "pointer-events-none absolute inset-0 flex h-full w-full items-center overflow-hidden bg-transparent whitespace-pre focus:bg-transparent",
            )}
          >
            <span ref={textRef} data-testid="variable-mirror" className="inline-block">
              {tokens.map((token, index) =>
                token.kind === "text" ? (
                  <span key={index}>{token.text}</span>
                ) : (
                  <VariableToken
                    key={index}
                    raw={token.raw}
                    name={token.name}
                    resolve={resolve}
                    onMouseDown={(event) => {
                      placeCaret(event, token.start, token.end);
                    }}
                  />
                ),
              )}
            </span>
          </div>
        </Tooltip.Provider>
      )}
    </div>
  );
}

type VariableTokenProps = {
  raw: string;
  name: string;
  resolve: VariableResolver;
  onMouseDown: (event: MouseEvent<HTMLSpanElement>) => void;
};

function VariableToken({ raw, name, resolve, onMouseDown }: VariableTokenProps) {
  const info = resolve(name);
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>
        <span
          data-variable={info.status}
          onMouseDown={onMouseDown}
          className={cn("pointer-events-auto cursor-text", VARIABLE_CLASS[info.status])}
        >
          {raw}
        </span>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          side="bottom"
          align="start"
          sideOffset={6}
          className="z-50 max-w-80 rounded-md border bg-popover px-2 py-1 text-[11px] text-popover-foreground shadow-md"
        >
          <span className="block font-mono font-semibold">{`{{${name}}}`}</span>
          <span
            className={cn(
              "block break-all",
              info.status === "resolved"
                ? "font-mono text-muted-foreground"
                : VARIABLE_CLASS[info.status],
            )}
          >
            {info.preview}
          </span>
          {info.source && <span className="block text-muted-foreground">{info.source}</span>}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
