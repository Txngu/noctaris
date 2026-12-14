import { useEffect, useState } from "react";
import { supabase } from "./supabase";
import { useAuth } from "./auth";

// One check per signed-in user, shared by every component (tables can show it on many rows).
const cache = new Map<string, Promise<boolean>>();

/** True only for signed-in admins (checked against the database). */
export function useIsAdmin() {
  const { user } = useAuth();
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    if (!user || !supabase) return setAdmin(false);
    let alive = true;
    let p = cache.get(user.id);
    if (!p) {
      p = Promise.resolve(supabase.from("profiles").select("is_admin").eq("id", user.id).maybeSingle()).then(({ data }) => !!data?.is_admin, () => false);
      cache.set(user.id, p);
    }
    p.then((v) => alive && setAdmin(v));
    return () => { alive = false; };
  }, [user]);
  return admin;
}
