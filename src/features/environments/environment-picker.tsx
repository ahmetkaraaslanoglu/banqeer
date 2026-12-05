import { Check, ChevronDown, Globe, Search } from "lucide-react";
import { Popover } from "radix-ui";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { Hint } from "@/components/ui/hint";
import { useNavigationStore } from "@/app/navigation";
import { cn } from "@/lib/utils";

import { buildTree } from "./filter";
import { selectActiveEnvironment, selectActiveGroup, useEnvironmentsStore } from "./store";

type Option = { id: string | null; label: string };
type Section = { heading: string | null; options: Option[] };

/** The active environment, switched from the tab bar row, with search. */
export function EnvironmentPicker() {
  const environments = useEnvironmentsStore((state) => state.environments);
  const groups = useEnvironmentsStore((state) => state.groups);
  const active = useEnvironmentsStore(selectActiveEnvironment);
  const activeGroup = useEnvironmentsStore(selectActiveGroup);
  const setActive = useEnvironmentsStore((state) => state.setActive);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const listId = useId();
  const listRef = useRef<HTMLDivElement>(null);

  const sections = useMemo<Section[]>(() => {
    const tree = buildTree(groups, environments, query);
    const result: Section[] = [];
    if (query.trim() === "") {
      result.push({ heading: null, options: [{ id: null, label: "No environment" }] });
    }
    for (const branch of tree.groups) {
      if (branch.environments.length === 0) continue;
      result.push({
        heading: branch.group.name,
        options: branch.environments.map((entry) => ({ id: entry.id, label: entry.name })),
      });
    }
    if (tree.ungrouped.length > 0) {
      result.push({
        heading: tree.groups.length > 0 ? "No group" : null,
        options: tree.ungrouped.map((entry) => ({ id: entry.id, label: entry.name })),
      });
    }
    return result;
  }, [groups, environments, query]);
  const options = sections.flatMap((section) => section.options);
  const optionId = (index: number) => `${listId}-${String(index)}`;

  useEffect(() => {
    listRef.current
      ?.querySelector(`[id="${optionId(highlight)}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  });

  const showSection = () => {
    setOpen(false);
    useNavigationStore.getState().select("environments");
  };

  const choose = async (id: string | null) => {
    setOpen(false);
    if (id === (active?.id ?? null)) return;
    // A failure is shown in the Environments section with the other errors.
    if (!(await setActive(id))) useNavigationStore.getState().select("environments");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setHighlight((current) => Math.min(Math.max(current + step, 0), options.length - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const option = options[highlight];
      if (option) void choose(option.id);
    }
  };

  const label = active
    ? activeGroup
      ? `${activeGroup.name} / ${active.name}`
      : active.name
    : "No environment";

  let index = -1;
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setQuery("");
          // Start on the active environment ("No environment" is first).
          const all = buildTree(groups, environments);
          const order = [
            null,
            ...all.groups.flatMap((branch) => branch.environments.map((entry) => entry.id)),
            ...all.ungrouped.map((entry) => entry.id),
          ];
          setHighlight(Math.max(order.indexOf(active?.id ?? null), 0));
        }
      }}
    >
      {/* The menu trigger outside, so its `data-state` (open) wins over the tooltip's. */}
      <Popover.Trigger asChild>
        <Hint content={`Environment: ${label}`}>
          <button
            type="button"
            aria-label="Environment"
            className={cn(
              "flex h-full max-w-64 shrink-0 items-center gap-1.5 border-l px-2.5 text-xs outline-none hover:bg-background/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[state=open]:bg-background/60",
              active ? "text-foreground" : "text-muted-foreground",
            )}
          >
            <Globe aria-hidden className="size-3.5 shrink-0" />
            <span className="truncate">{label}</span>
            <ChevronDown aria-hidden className="size-3 shrink-0 text-muted-foreground" />
          </button>
        </Hint>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={4}
          className="z-50 flex w-72 flex-col rounded-md border bg-popover text-popover-foreground shadow-md"
        >
          <div className="flex h-8 items-center gap-1.5 border-b px-2">
            <Search aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            <input
              role="combobox"
              aria-label="Search environments"
              aria-expanded
              aria-controls={listId}
              aria-activedescendant={options.length > 0 ? optionId(highlight) : undefined}
              placeholder="Search"
              value={query}
              spellCheck={false}
              autoFocus
              onChange={(event) => {
                setQuery(event.target.value);
                setHighlight(0);
              }}
              onKeyDown={onKeyDown}
              className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground/70"
            />
          </div>
          <div
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label="Environments"
            className="max-h-80 overflow-auto p-1"
          >
            {options.length === 0 && (
              <p className="px-2 py-1.5 text-xs text-muted-foreground">No matches.</p>
            )}
            {sections.map((section) => (
              <div
                key={section.heading ?? "none"}
                role="group"
                aria-label={section.heading ?? undefined}
              >
                {section.heading && (
                  <div
                    aria-hidden
                    className="truncate px-2 pt-1.5 pb-0.5 text-[11px] font-semibold text-muted-foreground"
                  >
                    {section.heading}
                  </div>
                )}
                {section.options.map((option) => {
                  index += 1;
                  const current = index;
                  const selected = option.id === (active?.id ?? null);
                  return (
                    <div
                      key={option.id ?? "none"}
                      id={optionId(current)}
                      role="option"
                      aria-selected={selected}
                      data-highlighted={current === highlight ? "" : undefined}
                      onMouseMove={() => {
                        if (current !== highlight) setHighlight(current);
                      }}
                      onClick={() => void choose(option.id)}
                      className={cn(
                        "flex h-7 cursor-default items-center justify-between gap-3 rounded-sm text-xs select-none data-[highlighted]:bg-accent",
                        section.heading ? "pr-2 pl-4" : "px-2",
                      )}
                    >
                      <span className="truncate">{option.label}</span>
                      {selected && (
                        <Check aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={showSection}
            className="flex h-8 items-center border-t px-3 text-left text-xs outline-none hover:bg-accent focus-visible:bg-accent"
          >
            Manage environments
          </button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
