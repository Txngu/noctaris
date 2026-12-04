import type { SupabaseClient } from "@supabase/supabase-js";

export type EventType = "release" | "prerelease" | "tournament" | "tradenight" | "league" | "convention" | "livestream" | "community";
export const EVENT_TYPES: EventType[] = ["release", "prerelease", "tournament", "tradenight", "convention", "livestream", "league", "community"];

export type ShopEvent = {
  id: string;
  slug: string;
  type: EventType;
  game: string | null;
  title_de: string;
  title_fr: string | null;
  title_en: string | null;
  description_de: string | null;
  description_fr: string | null;
  description_en: string | null;
  starts_at: string;
  ends_at: string | null;
  capacity: number | null;
  image_url: string | null;
  location_id: string | null;
  location: { id: string; name: string; city: string; address: string | null } | null;
};

export type Location = { id: string; name: string; city: string; address: string | null; country: string };

export type Convention = {
  id: string;
  name: string;
  city: string;
  country: string;
  region: string;
  starts_on: string;
  ends_on: string | null;
  tags: string[];
  url: string | null;
  image_url: string | null;
  lat: number | null;
  lng: number | null;
};

const EVENT_FIELDS = "id,slug,type,game,title_de,title_fr,title_en,description_de,description_fr,description_en,starts_at,ends_at,capacity,image_url,location_id,location:locations(id,name,city,address)";

/** Events between two dates (calendar month incl. overlap days). */
export async function fetchEvents(db: SupabaseClient, from: Date, to: Date): Promise<ShopEvent[]> {
  const { data, error } = await db.from("events").select(EVENT_FIELDS).eq("published", true).gte("starts_at", from.toISOString()).lt("starts_at", to.toISOString()).order("starts_at");
  if (error) throw error;
  return data as unknown as ShopEvent[];
}

export async function fetchUpcoming(db: SupabaseClient, limit = 5): Promise<ShopEvent[]> {
  const { data, error } = await db.from("events").select(EVENT_FIELDS).eq("published", true).gte("starts_at", new Date().toISOString()).order("starts_at").limit(limit);
  if (error) throw error;
  return data as unknown as ShopEvent[];
}

export async function fetchEvent(db: SupabaseClient, slug: string) {
  const { data, error } = await db.from("events").select(EVENT_FIELDS).eq("slug", slug).eq("published", true).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const ev = data as unknown as ShopEvent;
  const { data: taken } = await db.rpc("event_spots_taken", { e: ev.id });
  return { event: ev, taken: (taken as number) ?? 0 };
}

export async function fetchLocations(db: SupabaseClient): Promise<Location[]> {
  const { data, error } = await db.from("locations").select("*").order("sort");
  if (error) throw error;
  return data as Location[];
}

export async function fetchConventions(db: SupabaseClient, year: number): Promise<Convention[]> {
  const { data, error } = await db.from("conventions").select("*").eq("published", true).gte("starts_on", `${year}-01-01`).lte("starts_on", `${year}-12-31`).order("starts_on");
  if (error) throw error;
  return data as Convention[];
}

/** Sign up; returns "ok" | "already" | "full" | "error". */
export async function signUpForEvent(db: SupabaseClient, eventId: string, name: string, email: string) {
  const { error } = await db.from("event_signups").insert({ event_id: eventId, name: name.trim(), email: email.trim().toLowerCase() });
  if (!error) return "ok" as const;
  if (error.code === "23505") return "already" as const;
  if (/event_full/.test(error.message)) return "full" as const;
  return "error" as const;
}
