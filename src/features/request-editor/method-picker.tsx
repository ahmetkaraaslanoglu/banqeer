import { Check, ChevronDown } from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { HTTP_METHODS, type HttpMethod } from "@/lib/ipc/schemas/request";
import { cn } from "@/lib/utils";

import { METHOD_COLOR } from "./method-style";

type MethodPickerProps = {
  value: HttpMethod;
  onChange: (method: HttpMethod) => void;
  className?: string;
};

/** The method menu of the request bar: our own menu, not the OS `<select>`. */
export function MethodPicker({ value, onChange, className }: MethodPickerProps) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger
        aria-label="Method"
        className={cn(
          "flex w-[5.5rem] shrink-0 items-center justify-between gap-1 px-2.5 font-mono text-xs font-semibold tracking-wide outline-none hover:bg-foreground/5 focus-visible:bg-foreground/5 data-[state=open]:bg-foreground/5",
          METHOD_COLOR[value],
          className,
        )}
      >
        {value}
        <ChevronDown aria-hidden className="size-3 text-muted-foreground" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={6}
          className="z-50 min-w-36 rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
        >
          <DropdownMenu.RadioGroup
            value={value}
            onValueChange={(next) => {
              const method = HTTP_METHODS.find((entry) => entry === next);
              if (method) onChange(method);
            }}
          >
            {HTTP_METHODS.map((method) => (
              <DropdownMenu.RadioItem
                key={method}
                value={method}
                className={cn(
                  "flex h-7 cursor-default items-center justify-between gap-3 rounded-sm px-2 font-mono text-xs font-semibold outline-none select-none data-[highlighted]:bg-accent",
                  METHOD_COLOR[method],
                )}
              >
                {method}
                <DropdownMenu.ItemIndicator>
                  <Check aria-hidden className="size-3.5 text-muted-foreground" />
                </DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
