import { useEffect, useState } from "react";

import { getAppInfo } from "@/lib/ipc/commands/app";
import type { AppInfo } from "@/lib/ipc/schemas/app";

/** `app_info` for components; `null` while loading or when it fails. */
export function useAppInfo(): AppInfo | null {
  const [info, setInfo] = useState<AppInfo | null>(null);

  useEffect(() => {
    let current = true;
    getAppInfo().then(
      (result) => {
        if (current) setInfo(result);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, []);

  return info;
}
