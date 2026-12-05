import { supabase } from "../../../lib/supabase";
import { FUNCTIONS } from "../../../config";

export type RestockRun = { sent?: number; failed?: number; skipped?: number; not_configured?: boolean; pending?: number; error?: string };

/** Ask the backend to send waiting "back in stock" e-mails (does nothing if no mail service is set up). */
export async function runRestockMails(): Promise<RestockRun> {
  if (!supabase) return { error: "offline" };
  const { data, error } = await supabase.functions.invoke(FUNCTIONS.restockMail, { body: {} });
  if (error) return { error: error.message };
  return data as RestockRun;
}
