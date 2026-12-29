import { useEffect, useState } from "react";
import { supabase } from "./supabase";
import { useAuth } from "./auth";

// One check per signed-in user, shared by every component (tables can show it on many rows).
const cache = new Map<string, Promise<boolean>>();

/** True only for signed-in admins (checked against the database). */
export function useIsAdmin() {
  return useIsAdminState() === true;
}
/** Like useIsAdmin, but null while it is not known yet (signing in / asking the database). */
export function useIsAdminState(): boolean | null {
  const { user, ready } = useAuth();
  const [admin, setAdmin] = useState<boolean | null>(null);
  useEffect(() => {
    if (!ready) return setAdmin(null);
    if (!user || !supabase) return setAdmin(false);
    setAdmin(null);
    let alive = true;
    let p = cache.get(user.id);
    if (!p) {
      p = Promise.resolve(supabase.from("profiles").select("is_admin").eq("id", user.id).maybeSingle()).then(({ data }) => !!data?.is_admin, () => false);
      cache.set(user.id, p);
    }
    p.then((v) => alive && setAdmin(v));
    return () => { alive = false; };
  }, [user, ready]);
  return admin;
}
