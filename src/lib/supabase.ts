import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/**
 * null when the shop is not connected to Supabase yet.
 * Every data hook handles this and shows a clear "not connected" state
 * instead of fake data.
 */
export const supabase: SupabaseClient | null =
  url && key
    ? createClient(url, key, {
        auth: {
          // PKCE: e-mail links carry a one-time code (in ?code=) that only works together with a secret kept
          // in the browser that asked for the e-mail. Our hash router needs the "#" for pages, so the old
          // "#access_token=…" links could not be read. The link is handled in lib/auth.tsx.
          flowType: "pkce",
          detectSessionInUrl: false,
          persistSession: true,
          autoRefreshToken: true,
        },
      })
    : null;
