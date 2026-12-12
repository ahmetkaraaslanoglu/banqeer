import { Check, ChevronDown, type LucideIcon } from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { cn } from "@/lib/utils";

export type SelectOption<T extends string> = { value: T; label: string; icon?: LucideIcon };

type SelectMenuProps<T extends string> = {
  /** Accessible name of the button. */
  label: string;
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  className?: string;
};

/** Our own select: a button showing the choice (with its icon) and a radio menu. */
export function SelectMenu<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
  className,
}: SelectMenuProps<T>) {
  const current = options.find((option) => option.value === value);
  const CurrentIcon = current?.icon;
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger
        aria-label={label}
        disabled={disabled}
        className={cn(
          "flex h-8 min-w-36 items-center gap-2 rounded-md border bg-muted/40 px-2.5 text-sm outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 data-[state=open]:bg-muted",
          className,
        )}
      >
        {CurrentIcon && <CurrentIcon aria-hidden className="size-4 text-muted-foreground" />}
        <span className="min-w-0 flex-1 truncate text-left">{current?.label ?? value}</span>
        <ChevronDown aria-hidden className="size-3.5 text-muted-foreground" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="z-50 min-w-[var(--radix-dropdown-menu-trigger-width)] rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
        >
          <DropdownMenu.RadioGroup
            value={value}
            onValueChange={(next) => {
              const option = options.find((entry) => entry.value === next);
              if (option) onChange(option.value);
            }}
          >
            {options.map(({ value: optionValue, label: optionLabel, icon: Icon }) => (
              <DropdownMenu.RadioItem
                key={optionValue}
                value={optionValue}
                className="flex h-8 cursor-default items-center gap-2 rounded-sm px-2 text-sm outline-none select-none data-[highlighted]:bg-accent"
              >
                {Icon && <Icon aria-hidden className="size-4 text-muted-foreground" />}
                <span className="flex-1">{optionLabel}</span>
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
