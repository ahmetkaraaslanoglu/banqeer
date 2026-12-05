import { Check, ChevronDown, Globe } from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { useNavigationStore } from "@/app/navigation";
import { cn } from "@/lib/utils";

import { selectActiveEnvironment, useEnvironmentsStore } from "./store";

const NONE = "none";
const ITEM =
  "flex h-7 cursor-default items-center justify-between gap-3 rounded-sm px-2 text-xs outline-none select-none data-[highlighted]:bg-accent";

/** The active environment, switched from the tab bar row. */
export function EnvironmentPicker() {
  const environments = useEnvironmentsStore((state) => state.environments);
  const active = useEnvironmentsStore(selectActiveEnvironment);
  const setActive = useEnvironmentsStore((state) => state.setActive);
  const showSection = () => {
    useNavigationStore.getState().select("environments");
  };

  const choose = async (id: string | null) => {
    // A failure is shown in the Environments section with the other errors.
    if (!(await setActive(id))) showSection();
  };

  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger
        aria-label="Environment"
        title="Environment"
        className={cn(
          "flex h-full max-w-48 shrink-0 items-center gap-1.5 border-l px-2.5 text-xs outline-none hover:bg-background/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[state=open]:bg-background/60",
          active ? "text-foreground" : "text-muted-foreground",
        )}
      >
        <Globe aria-hidden className="size-3.5 shrink-0" />
        <span className="truncate">{active?.name ?? "No environment"}</span>
        <ChevronDown aria-hidden className="size-3 shrink-0 text-muted-foreground" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="z-50 max-w-64 min-w-48 rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
        >
          <DropdownMenu.RadioGroup
            value={active?.id ?? NONE}
            onValueChange={(value) => void choose(value === NONE ? null : value)}
          >
            {[{ id: NONE, name: "No environment" }, ...environments].map((entry) => (
              <DropdownMenu.RadioItem key={entry.id} value={entry.id} className={ITEM}>
                <span className="truncate">{entry.name}</span>
                <DropdownMenu.ItemIndicator>
                  <Check aria-hidden className="size-3.5 text-muted-foreground" />
                </DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          <DropdownMenu.Item onSelect={showSection} className={ITEM}>
            Manage environments
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
