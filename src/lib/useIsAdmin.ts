import { useEffect, useState } from "react";
import { supabase } from "./supabase";
import { useAuth } from "./auth";

/** True only for signed-in admins (checked against the database). */
export function useIsAdmin() {
  const { user } = useAuth();
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    if (!user || !supabase) return setAdmin(false);
    let alive = true;
    supabase.from("profiles").select("is_admin").eq("id", user.id).maybeSingle().then(({ data }) => alive && setAdmin(!!data?.is_admin));
    return () => { alive = false; };
  }, [user]);
  return admin;
}
