import { useEffect, useMemo, useState } from "react";
import { langCode } from "../../../components/db/games";
import { LuCheck, LuLoaderCircle, LuPackage, LuTriangleAlert } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { button } from "../../../components/ui/Button";
import { cn } from "../../../lib/cn";
import { displaySetName } from "../../../lib/displayName";

/**
 * Sealed products → their expansion (set).
 * The shop's set filter is built from products.set_name, so a product only appears under its set once it has one.
 * Suggestions come from the card database (set names / codes) – an admin confirms each one; nothing is assigned
 * automatically and no "last used set" is ever taken over.
 */

type Product = { id: string; name_de: string; name_en: string | null; kind: string; game: string; set_name: string | null; set_code: string | null; status: string; stock: number };
export type SetRow = { id: number; game: string; region: string | null; lang: string | null; name: string; name_noctaris: string | null; code: string | null; external_id: string | null; release_date: string | null };
type Suggestion = { name: string; why: string; sure: boolean } | null;

const SEALED_EXCLUDE = ["single", "graded"];
const words = (s: unknown) => ` ${String(s ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim()} `;

/** The set's name as customers know it (Japanese sets: our English name). */
export const setLabel = (s: SetRow) => (s.region === "as" ? `${displaySetName(s)} (${langCode(s.lang)})` : displaySetName(s));

/** All sets of the given games (Pokémon: European + Japanese lists). */
export async function loadSets(games: string[]): Promise<SetRow[]> {
  if (!supabase || !games.length) return [];
  const out: SetRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("tcg_sets")
      .select("id,game,region,lang,name,name_noctaris,code,external_id,release_date")
      .in("game", games)
      .or("game.neq.pokemon,region.eq.eu,lang.eq.ja")
      .order("release_date", { ascending: false, nullsFirst: false })
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data as SetRow[]));
    if (data.length < 1000) break;
  }
  return out;
}

/** Best guess for a product: set name inside the product name, and/or set code = product set code. */
export function suggestSet(p: Pick<Product, "name_de" | "name_en" | "game" | "set_code">, sets: SetRow[]): Suggestion {
  const own = sets.filter((s) => s.game === p.game && s.region !== "as");
  const name = words(`${p.name_en ?? ""} ${p.name_de}`);
  const byName = own
    .map((s) => ({ s, n: words(s.name) }))
    .filter((x) => x.n.trim().length >= 4 && name.includes(x.n))
    .sort((a, b) => b.n.length - a.n.length);
  const top = byName[0];
  const nameHit = top && byName.filter((x) => x.n === top.n).length === 1 ? top.s : null;
  const code = p.set_code ? words(p.set_code) : null;
  const byCode = code ? own.filter((s) => [s.code, s.external_id].some((c) => c && words(c) === code)) : [];
  const codeHit = byCode.length === 1 ? byCode[0] : null;
  if (nameHit && codeHit && nameHit.id === codeHit.id) return { name: nameHit.name, why: "name + code", sure: true };
  if (nameHit && !codeHit) return { name: nameHit.name, why: `name contains “${nameHit.name}”`, sure: false };
  if (codeHit && !nameHit) return { name: codeHit.name, why: `set code ${p.set_code}`, sure: false };
  if (nameHit && codeHit) return { name: nameHit.name, why: `name says ${nameHit.name}, code says ${codeHit.name} – please check`, sure: false };
  return null;
}

export function SealedSets() {
  const [rows, setRows] = useState<Product[] | null>(null);
  const [sets, setSets] = useState<SetRow[]>([]);
  const [err, setErr] = useState("");
  const [onlyMissing, setOnlyMissing] = useState(true);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<Record<string, "busy" | "ok" | string>>({});

  useEffect(() => {
    (async () => {
      if (!supabase) return setErr("Not connected");
      const { data, error } = await supabase
        .from("products")
        .select("id,name_de,name_en,kind,game,set_name,set_code,status,stock")
        .not("kind", "in", `(${SEALED_EXCLUDE.join(",")})`)
        .neq("status", "archived")
        .order("game")
        .order("name_de")
        .limit(2000);
      if (error) return setErr(error.message);
      const list = data as Product[];
      setRows(list);
      try {
        setSets(await loadSets([...new Set(list.map((p) => p.game))]));
      } catch (e) {
        setErr(`Sets could not be loaded: ${(e as Error).message}`);
      }
    })();
  }, []);

  const sugg = useMemo(() => new Map((rows ?? []).map((p) => [p.id, suggestSet(p, sets)])), [rows, sets]);
  const shown = (rows ?? []).filter((p) => !onlyMissing || !p.set_name);
  const missing = (rows ?? []).filter((p) => !p.set_name).length;
  const sure = shown.filter((p) => !p.set_name && sugg.get(p.id)?.sure);
  const known = useMemo(() => new Set(sets.map((s) => s.name)), [sets]);

  const save = async (p: Product, value: string) => {
    if (!supabase) return;
    const v = value.trim() || null;
    setSaving((s) => ({ ...s, [p.id]: "busy" }));
    const { error } = await supabase.from("products").update({ set_name: v }).eq("id", p.id);
    if (error) return setSaving((s) => ({ ...s, [p.id]: error.message }));
    setRows((r) => r?.map((x) => (x.id === p.id ? { ...x, set_name: v } : x)) ?? null);
    setSaving((s) => ({ ...s, [p.id]: "ok" }));
  };
  const acceptSure = async () => {
    for (const p of sure) await save(p, sugg.get(p.id)!.name);
  };

  if (err) return <p className="rounded-[8px] bg-sale/10 px-3 py-2 text-[14px] text-sale">{err}</p>;
  if (!rows) return <div className="h-40 animate-pulse rounded-tile bg-sunken" />;

  return (
    <div className="space-y-4">
      <div className="rounded-tile border border-line bg-surface p-4 text-[14px] leading-relaxed">
        <p className="flex items-center gap-2 font-bold"><LuPackage className="size-[18px]" /> Sealed products and their set</p>
        <p className="mt-1 text-muted">
          The shop's <b>Set</b> filter lists every set that has products. A product only appears there once it has a set.
          Suggestions come from the card database – check them and save. Nothing is changed without you.
        </p>
        {missing > 0 ? (
          <p className="mt-2 flex items-center gap-2 font-semibold text-sale"><LuTriangleAlert className="size-4" /> {missing} sealed product{missing === 1 ? "" : "s"} without a set</p>
        ) : (
          <p className="mt-2 flex items-center gap-2 font-semibold text-ok"><LuCheck className="size-4" /> Every sealed product has a set</p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-[14px] font-semibold">
          <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} className="size-4 accent-[var(--color-brand)]" />
          Only products without a set
        </label>
        {sure.length > 0 && (
          <button onClick={acceptSure} className={button({ size: "sm" })}>
            Accept {sure.length} sure suggestion{sure.length === 1 ? "" : "s"} (name and code agree)
          </button>
        )}
      </div>

      <datalist id="noc-set-names">
        {sets.map((s) => <option key={s.id} value={s.region === "as" ? s.name_noctaris || s.name : s.name}>{`${s.game} · ${setLabel(s)}${s.release_date ? ` · ${s.release_date.slice(0, 4)}` : ""}`}</option>)}
      </datalist>

      <ul className="divide-y divide-line rounded-tile border border-line bg-surface">
        {shown.length === 0 && <li className="p-4 text-[14px] text-muted">Nothing to do here.</li>}
        {shown.map((p) => {
          const sg = sugg.get(p.id);
          const value = pick[p.id] ?? p.set_name ?? "";
          const st = saving[p.id];
          const unknown = value.trim() && sets.length > 0 && !known.has(value.trim()) && ![...sets].some((s) => s.name_noctaris === value.trim());
          return (
            <li key={p.id} className="grid gap-2 p-3 md:grid-cols-[1fr_1.3fr_auto] md:items-center">
              <div className="min-w-0 text-[14px]">
                <p className="truncate font-semibold">{p.name_de}</p>
                <p className="text-[12.5px] text-muted">{p.game} · {p.kind}{p.set_code ? ` · code ${p.set_code}` : ""} · stock {p.stock}{p.status !== "active" ? ` · ${p.status}` : ""}</p>
              </div>
              <div className="min-w-0">
                <input
                  list="noc-set-names"
                  value={value}
                  placeholder="Type to search a set…"
                  onChange={(e) => setPick((m) => ({ ...m, [p.id]: e.target.value }))}
                  className="h-10 w-full rounded-[8px] border border-line bg-surface px-3 text-[14px] outline-none focus:border-brand/60 focus:ring-4 focus:ring-brand/10"
                />
                {sg && !p.set_name && (
                  <button onClick={() => setPick((m) => ({ ...m, [p.id]: sg.name }))} className="mt-1 text-left text-[12.5px] font-semibold text-link hover:underline">
                    Suggestion: {sg.name} <span className="font-normal text-muted">({sg.why})</span>
                  </button>
                )}
                {unknown && <p className="mt-1 text-[12px] text-sale">Not a set from the card database – customers will see it exactly like this.</p>}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => save(p, value)}
                  disabled={st === "busy" || value.trim() === (p.set_name ?? "")}
                  className={cn(button({ size: "sm" }), "min-w-20")}
                >
                  {st === "busy" ? <LuLoaderCircle className="size-4 animate-spin" /> : "Save"}
                </button>
                {st === "ok" && <LuCheck className="size-5 text-ok" aria-label="Saved" />}
                {st && st !== "ok" && st !== "busy" && <span className="text-[12px] text-sale">{st}</span>}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const setCache = new Map<string, Promise<SetRow[]>>();
const setsOf = (game: string) => {
  if (!setCache.has(game)) setCache.set(game, loadSets([game]).catch(() => []));
  return setCache.get(game)!;
};

/** Product form: set names of the chosen game as suggestions + one-click guess from the product name. */
export function SetHint({ row, set }: { row: Record<string, unknown>; set: (patch: Record<string, unknown>) => void }) {
  const game = String(row.game ?? "");
  const [sets, setSets] = useState<SetRow[]>([]);
  useEffect(() => {
    if (!game) return setSets([]);
    let alive = true;
    setsOf(game).then((s) => alive && setSets(s));
    return () => { alive = false; };
  }, [game]);
  const sg = useMemo(
    () => (sets.length && !row.set_name && !["single", "graded"].includes(String(row.kind)) ? suggestSet({ name_de: String(row.name_de ?? ""), name_en: (row.name_en as string) ?? null, game, set_code: (row.set_code as string) ?? null }, sets) : null),
    [sets, row.set_name, row.name_de, row.name_en, row.set_code, row.kind, game],
  );
  return (
    <>
      <datalist id="noc-set-names-form">
        {sets.map((s) => <option key={s.id} value={s.region === "as" ? s.name_noctaris || s.name : s.name}>{`${setLabel(s)}${s.release_date ? ` · ${s.release_date.slice(0, 4)}` : ""}`}</option>)}
      </datalist>
      {sg && (
        <button type="button" onClick={() => set({ set_name: sg.name })} className="-mt-2 text-left text-[12.5px] font-semibold text-link hover:underline">
          Suggestion for the set: {sg.name} <span className="font-normal text-muted">({sg.why})</span>
        </button>
      )}
    </>
  );
}
