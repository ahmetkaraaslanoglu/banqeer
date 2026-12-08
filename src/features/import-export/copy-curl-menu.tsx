import { Check, Code } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useEffect, useState } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Hint } from "@/components/ui/hint";
import {
  selectActiveEnvironment,
  selectActiveGroup,
  useEnvironmentsStore,
} from "@/features/environments/store";
import { useTabsStore, type Tab } from "@/features/tabs/store";
import { toast } from "@/lib/toast";

import { secretVariablesUsed } from "./secret-variables";

const COPIED_MS = 1500;

/** The commands built when the menu opened; `null` while building or on failure. */
type Prepared = { plain: string | null; resolved: string | null };
const ITEM =
  "flex h-8 cursor-default items-center rounded-sm px-2 text-sm outline-none select-none data-[disabled]:opacity-50 data-[highlighted]:bg-accent";

/** "</>" next to Send: copy the tab's request as a cURL command. */
export function CopyCurlMenu({ tab }: { tab: Tab }) {
  const exportTabAsCurl = useTabsStore((state) => state.exportTabAsCurl);
  const environment = useEnvironmentsStore(selectActiveEnvironment);
  const group = useEnvironmentsStore(selectActiveGroup);
  const [copied, setCopied] = useState(false);
  const [secrets, setSecrets] = useState<string[] | null>(null);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => {
      setCopied(false);
    }, COPIED_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [copied]);

  // The commands are built while the menu opens. Writing to the clipboard
  // must happen right in the click: macOS (WebKit) refuses it once an
  // await (the IPC call) has passed, which showed "Could not copy.".
  const [prepared, setPrepared] = useState<Prepared>({ plain: null, resolved: null });

  const prepare = () => {
    setPrepared({ plain: null, resolved: null });
    void exportTabAsCurl(tab.id, false).then((plain) => {
      setPrepared((current) => ({ ...current, plain }));
    });
    if (environment) {
      void exportTabAsCurl(tab.id, true).then((resolved) => {
        setPrepared((current) => ({ ...current, resolved }));
      });
    }
  };

  const fail = (message: string) => {
    toast.error("Couldn't copy as cURL", message);
  };

  /** Writes `command` (synchronously in the click when it is ready). */
  const write = (command: string | null, resolveVariables: boolean) => {
    if (command === null) {
      // Not built yet (or failed): build it now; the clipboard may refuse.
      void exportTabAsCurl(tab.id, resolveVariables).then((built) => {
        if (built === null) {
          const message = useTabsStore.getState().error?.message ?? "Could not build the command.";
          useTabsStore.setState({ error: null });
          fail(message);
          return;
        }
        navigator.clipboard.writeText(built).then(
          () => {
            setCopied(true);
            toast.success("Copied as cURL");
          },
          () => {
            fail("The clipboard refused the command.");
          },
        );
      });
      return;
    }
    navigator.clipboard.writeText(command).then(
      () => {
        setCopied(true);
        toast.success("Copied as cURL");
      },
      () => {
        fail("The clipboard refused the command.");
      },
    );
  };

  const copyWithValues = () => {
    const names = secretVariablesUsed(tab.draft, environment, group);
    if (names.length > 0) setSecrets(names);
    else write(prepared.resolved, true);
  };

  return (
    <>
      <DropdownMenu.Root
        modal={false}
        onOpenChange={(open) => {
          if (open) prepare();
        }}
      >
        <DropdownMenu.Trigger asChild>
          <Hint content={copied ? "Copied" : "Copy as cURL"}>
            <button
              type="button"
              aria-label="Copy as cURL"
              className="flex size-8 shrink-0 items-center justify-center rounded-md border text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[state=open]:bg-muted"
            >
              {copied ? (
                <Check aria-hidden className="size-4" />
              ) : (
                <Code aria-hidden className="size-4" />
              )}
            </button>
          </Hint>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={4}
            className="z-50 min-w-52 rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
          >
            <DropdownMenu.Item
              className={ITEM}
              onSelect={() => {
                write(prepared.plain, false);
              }}
            >
              Copy as cURL
            </DropdownMenu.Item>
            <DropdownMenu.Item className={ITEM} disabled={!environment} onSelect={copyWithValues}>
              Copy with values
            </DropdownMenu.Item>
            {!environment && (
              <p className="px-2 pb-1 text-[11px] text-muted-foreground">
                Pick an environment to fill in variables.
              </p>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>

      <AlertDialog
        open={secrets !== null}
        onOpenChange={(open) => {
          if (!open) setSecrets(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Copy with secret values?</AlertDialogTitle>
            <AlertDialogDescription>
              The command will contain the values of: {secrets?.join(", ")}. Anyone who sees it can
              use them.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                write(prepared.resolved, true);
              }}
            >
              Copy
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
