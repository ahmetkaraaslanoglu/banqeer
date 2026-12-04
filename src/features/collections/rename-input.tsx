import { useEffect, useRef, useState } from "react";

type RenameInputProps = {
  initial: string;
  onCommit: (name: string) => void;
  onCancel: () => void;
};

/** Inline name editor: Enter or blur commits, Escape cancels. */
export function RenameInput({ initial, onCommit, onCancel }: RenameInputProps) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const finish = (commit: boolean) => {
    if (done.current) return;
    done.current = true;
    if (commit && value.trim() !== "") onCommit(value);
    else onCancel();
  };

  return (
    <input
      ref={ref}
      aria-label="Name"
      value={value}
      spellCheck={false}
      onChange={(event) => {
        setValue(event.target.value);
      }}
      onClick={(event) => {
        event.stopPropagation();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") finish(true);
        else if (event.key === "Escape") finish(false);
      }}
      onBlur={() => {
        finish(true);
      }}
      className="h-5 min-w-0 flex-1 rounded-sm border border-ring bg-background px-1 text-xs outline-none"
    />
  );
}
