// Shared PokéWallet request manager (database side: supabase/shop19.sql → pw_reserve / pw_finish).
// Every PokéWallet request of every job goes through here: reserve first, log the result after.
// The endpoint is logged as a path only – never the key, never a query string.
import { db } from "../lib.mjs";

export function pwGate(purpose = "sync") {
  let missing = false;
  return {
    async reserve(path, kind = "json", game = null) {
      if (missing) return null;
      const { data, error } = await db.rpc("pw_reserve", { p_purpose: purpose, p_endpoint: String(path).slice(0, 120), p_game: game, p_kind: kind });
      if (error) {
        // Before shop19.sql there is no shared manager: refuse rather than risk going over the free plan.
        missing = /pw_reserve|does not exist|PGRST202/.test(error.message);
        console.warn(`  PokéWallet budget check failed: ${error.message}${missing ? " – run supabase/shop19.sql" : ""}`);
        return null;
      }
      return data ?? null;
    },
    async finish(id, status, ms, hourLeft, dayLeft, err) {
      if (id == null) return;
      await db.rpc("pw_finish", { p_id: id, p_status: status, p_ms: ms, p_hour_left: hourLeft, p_day_left: dayLeft, p_error: err ?? null });
    },
  };
}
