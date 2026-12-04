import { Folder, Library } from "lucide-react";

import { cn } from "@/lib/utils";

import { locationKey, type Location } from "./tree";

type LocationPickerProps = {
  options: Location[];
  value: string | null;
  onChange: (key: string) => void;
};

/** One selectable collection or folder, indented by depth. */
export function LocationPicker({ options, value, onChange }: LocationPickerProps) {
  return (
    <div
      role="listbox"
      aria-label="Location"
      className="max-h-56 overflow-auto rounded-md border p-1 text-xs"
    >
      {options.map((option) => {
        const key = locationKey(option);
        const selected = key === value;
        return (
          <div
            key={key}
            role="option"
            tabIndex={0}
            aria-selected={selected}
            onClick={() => {
              onChange(key);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onChange(key);
              }
            }}
            style={{ paddingLeft: `${String(option.depth * 14 + 8)}px` }}
            className={cn(
              "flex h-7 cursor-default items-center gap-1.5 rounded-sm pr-2 outline-none select-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring/50",
              selected && "bg-foreground/10 font-medium hover:bg-foreground/10",
            )}
          >
            {option.folderId === null ? (
              <Library aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            ) : (
              <Folder aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            )}
            <span className="truncate">{option.label}</span>
          </div>
        );
      })}
    </div>
  );
}
