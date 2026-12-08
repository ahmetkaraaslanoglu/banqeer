import { Check, Copy, Download, FolderOpen } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { Hint } from "@/components/ui/hint";
import { useTabsStore } from "@/features/tabs/store";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

type ResponseActionsProps = {
  tabId: string;
  /** The shown text; `null` hides Copy (binary body). */
  copyText: string | null;
  savedPath: string | null;
  /** A response recorded in history: no temporary body, so no save actions. */
  recorded?: boolean;
  /** Save to file / Show in Folder apply to the body only. */
  showSave?: boolean;
  /** What Copy copies, for its tooltip ("Copy body", "Copy headers"). */
  copyTitle?: string;
  disabled: boolean;
};

const COPIED_MS = 1500;

/** Copy, Save to file, and Show in Folder for the shown response. */
export function ResponseActions({
  tabId,
  copyText,
  savedPath,
  recorded = false,
  showSave = true,
  copyTitle,
  disabled,
}: ResponseActionsProps) {
  const saveBody = useTabsStore((state) => state.saveResponseBody);
  const reveal = useTabsStore((state) => state.revealSavedResponse);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => {
      setCopied(false);
    }, COPIED_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [copied]);

  /** Moves a failed action's store error into a notification with `title`. */
  const fail = (title: string) => {
    const message = useTabsStore.getState().error?.message ?? "Something went wrong.";
    useTabsStore.setState({ error: null });
    toast.error(title, message);
  };

  const copy = async () => {
    if (copyText === null) return;
    try {
      await navigator.clipboard.writeText(copyText);
      setCopied(true);
    } catch {
      toast.error("Couldn't copy", "The clipboard is not available.");
    }
  };

  const save = async () => {
    setSaving(true);
    useTabsStore.setState({ error: null });
    const saved = await saveBody(tabId);
    setSaving(false);
    // `null` without an error is a cancelled dialog.
    if (saved === null && useTabsStore.getState().error !== null) {
      fail("Couldn't save the response");
    } else if (saved) {
      toast.success("Response saved", saved.savedPath.split(/[\\/]/).pop() ?? saved.savedPath);
    }
  };

  const showInFolder = async () => {
    const ok = await reveal(tabId);
    if (!ok) fail("Couldn't show the file");
  };

  return (
    <div className="flex items-center gap-1">
      {copyText !== null && (
        <ActionButton
          label={copied ? "Copied" : "Copy"}
          title={copyTitle}
          disabled={disabled}
          onClick={() => void copy()}
        >
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
        </ActionButton>
      )}
      {showSave && !recorded && (
        <ActionButton
          label="Save to file"
          disabled={disabled || saving}
          onClick={() => void save()}
        >
          <Download aria-hidden />
        </ActionButton>
      )}
      {showSave && !recorded && savedPath !== null && (
        <ActionButton
          label="Show in Folder"
          title={savedPath}
          disabled={disabled}
          onClick={() => void showInFolder()}
        >
          <FolderOpen aria-hidden />
        </ActionButton>
      )}
    </div>
  );
}

type ActionButtonProps = {
  label: string;
  title?: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
};

function ActionButton({ label, title, disabled = false, onClick, children }: ActionButtonProps) {
  return (
    <Hint content={title}>
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        className={cn(
          "flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-muted-foreground outline-none",
          "hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
          "disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-3.5",
        )}
      >
        {children}
        {label}
      </button>
    </Hint>
  );
}
