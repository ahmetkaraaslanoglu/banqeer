import { Check, ChevronDown } from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { cn } from "@/lib/utils";

type OptionMenuProps<T extends string> = {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  className?: string;
};

/** A compact menu button for picking one option (our own, not `<select>`). */
export function OptionMenu<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: OptionMenuProps<T>) {
  const current = options.find((option) => option.value === value);
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger
        aria-label={label}
        className={cn(
          "flex h-7 shrink-0 items-center gap-1.5 rounded-md border bg-muted/40 px-2.5 text-xs font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=open]:bg-muted",
          className,
        )}
      >
        {current?.label ?? value}
        <ChevronDown aria-hidden className="size-3 text-muted-foreground" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={4}
          className="z-50 min-w-40 rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
        >
          <DropdownMenu.RadioGroup
            value={value}
            onValueChange={(next) => {
              const option = options.find((entry) => entry.value === next);
              if (option) onChange(option.value);
            }}
          >
            {options.map((option) => (
              <DropdownMenu.RadioItem
                key={option.value}
                value={option.value}
                className="flex h-7 cursor-default items-center justify-between gap-3 rounded-sm px-2 text-xs outline-none select-none data-[highlighted]:bg-accent"
              >
                {option.label}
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
