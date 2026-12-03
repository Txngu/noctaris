import { DEFAULT_SETTINGS, fetchSettings } from "./queries";
import { useQuery } from "./useQuery";
import type { ShopSettings } from "./types";

/** Shop rules edited in admin. Falls back to the starting values while loading. */
export function useSettings(): ShopSettings {
  const q = useQuery("settings", fetchSettings);
  return q.status === "ok" ? q.data : DEFAULT_SETTINGS;
}
