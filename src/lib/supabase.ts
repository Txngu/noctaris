import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/**
 * null when the shop is not connected to Supabase yet.
 * Every data hook handles this and shows a clear "not connected" state
 * instead of fake data.
 */
export const supabase: SupabaseClient | null = url && key ? createClient(url, key) : null;
