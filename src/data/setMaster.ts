// Set master list: which of our card-database sets a product / Excel row belongs to.
// Rule (owner, 11 Dec 2026): the set CODE + LANGUAGE identify a set – never the name alone.
// Order: 1) PokéWallet set id (Excel "Sets" sheet, column "PokéWallet Set ID")
//        2) set code / saved alias within the same language group
//        3) set name – only within the same language group.
// A Japanese card is never linked to an English set or the other way round.
import type { SupabaseClient } from "@supabase/supabase-js";

export type LangGroup = "eng" | "jap" | "chn" | "kor" | "tha" | "ind";
const n = (s: unknown) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, "and").replace(/[^a-z0-9]/g, "");

/** Product / Excel language → language group. International prints (EN, DE, FR, IT, ES, PT, NL …) share the English sets. */
export function langGroup(lang: string | null | undefined): LangGroup {
  const v = String(lang ?? "").trim().toLowerCase();
  if (/^(jp|ja|jpn|jap|japanisch|japanese|japonais|japanisch)$/.test(v)) return "jap";
  if (/^(zh|zh-cn|zh-tw|ch|chn|chi|chinesisch|chinese|chinois|s-chinese|t-chinese)$/.test(v)) return "chn";
  if (/^(ko|kr|kor|koreanisch|korean|coreen)$/.test(v)) return "kor";
  if (/^(th|tha|thai)$/.test(v)) return "tha";
  if (/^(id|ind|indonesian|indonesisch)$/.test(v)) return "ind";
  return "eng";
}
/** Our catalogue set → language group (EU sets are the international/English print). */
export function setGroup(s: { region: string; lang: string }): LangGroup {
  if (s.region !== "as") return "eng";
  return s.lang === "ja" ? "jap" : s.lang.startsWith("zh") ? "chn" : s.lang === "ko" ? "kor" : s.lang === "th" ? "tha" : s.lang === "id" ? "ind" : "eng";
}
/** PokéWallet language field ("eng", "jap", "chn" …) → group. */
export const pwGroup = (l: string | null | undefined): LangGroup => langGroup(l === "eng" ? "en" : l);

/** "SV10: Destined Rivals", "XY - Evolutions", "SM - Burning Shadows" → "Destined Rivals" / "Evolutions" / "Burning Shadows". */
export const bareSetName = (s: string) => String(s ?? "").replace(/^[A-Za-z0-9.+\-]{1,12}:\s+/, "").replace(/^(XY|SM|SV|SWSH|ME|BW|DP|HGSS)\s+-\s+/, "").trim();

// ─── Caches filled by the import / card linking ───────────────────────────
type PwRow = { pw_set_id: string; set_code: string | null; name: string; language: string | null; set_id: number | null; match_status: string };
let PW: PwRow[] = [];
let SHEET = new Map<string, string>(); // `${group}|${code}` → PokéWallet set id (from the Excel "Sets" sheet)

export async function loadPwSets(db: SupabaseClient): Promise<PwRow[]> {
  const out: PwRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("pw_sets").select("pw_set_id,set_code,name,language,set_id,match_status").eq("game", "pokemon").range(from, from + 999);
    if (error) return PW; // before shop19.sql: no master list
    out.push(...((data ?? []) as PwRow[]));
    if ((data ?? []).length < 1000) break;
  }
  PW = out;
  return PW;
}
export const pwSetsLoaded = () => PW.length;

/** Our set for a PokéWallet set id (only matched / admin-confirmed rows). */
export function setIdForPw(pwSetId: string | null | undefined): number | null {
  if (!pwSetId) return null;
  return PW.find((p) => p.pw_set_id === String(pwSetId) && p.set_id != null && p.match_status !== "ambiguous")?.set_id ?? null;
}
/** Our sets whose PokéWallet code is this code, in this language group. */
export function setIdsForPwCode(code: string | null, lang: string | null): number[] {
  const k = n(code);
  if (!k) return [];
  const g = langGroup(lang);
  return [...new Set(PW.filter((p) => p.set_id != null && p.match_status !== "ambiguous" && n(p.set_code) === k && pwGroup(p.language) === g).map((p) => p.set_id!))];
}

/** Excel workbook → "Sets" sheet (Set-Code, Set-Name, Sprache, PokéWallet Set ID). */
export type SheetSet = { code: string; name: string; group: LangGroup; pwId: string | null; row: number };
export function readSetsSheet(sheets: { name: string; rows: unknown[][] }[]): SheetSet[] {
  const sh = sheets.find((s) => /^sets$/i.test(s.name.trim()));
  if (!sh) { SHEET = new Map(); return []; }
  const hi = sh.rows.findIndex((r) => r.some((c) => /^set-?code$/i.test(String(c ?? "").trim())));
  if (hi < 0) { SHEET = new Map(); return []; }
  const h = sh.rows[hi].map((c) => String(c ?? "").trim().toLowerCase());
  const col = (re: RegExp) => h.findIndex((x) => re.test(x));
  const cTcg = col(/^tcg|spiel|game/), cCode = col(/^set-?code$/), cName = col(/^set-?name$/), cLang = col(/^sprache|language/), cPw = col(/pok[eé]wallet set id/);
  const out: SheetSet[] = [];
  for (let i = hi + 1; i < sh.rows.length; i++) {
    const r = sh.rows[i];
    const code = String(r[cCode] ?? "").trim();
    if (!code || (cTcg >= 0 && !/pok/i.test(String(r[cTcg] ?? "")))) continue;
    const pw = cPw >= 0 && r[cPw] != null && String(r[cPw]).trim() !== "" ? String(r[cPw]).trim().replace(/\.0$/, "") : null;
    out.push({ code, name: String(r[cName] ?? "").trim(), group: langGroup(String(r[cLang] ?? "")), pwId: pw, row: i + 1 });
  }
  SHEET = new Map();
  for (const s of out) if (s.pwId && !SHEET.has(`${s.group}|${n(s.code)}`)) SHEET.set(`${s.group}|${n(s.code)}`, s.pwId);
  return out;
}
export function sheetPwId(code: string | null, lang: string | null): string | null {
  return code ? SHEET.get(`${langGroup(lang)}|${n(code)}`) ?? null : null;
}

// ─── PokéWallet set → our set (language-strict) ──────────────────────────
export type OurSet = { id: number; game: string; region: string; lang: string; code: string | null; external_id: string; name: string; name_noctaris?: string | null; names?: Record<string, string> | null };
export function matchPwSet(pw: { set_code: string | null; name: string; language: string | null; extraNames?: string[] }, ours: OurSet[]): { set_id: number | null; match_status: "matched" | "ambiguous" | "none" } {
  const g = pwGroup(pw.language);
  const pool = ours.filter((s) => s.game === "pokemon" && (g === "chn" ? s.region === "as" && s.lang.startsWith("zh") : setGroup(s) === g));
  const pick = (c: OurSet[]) => (c.length === 1 ? { set_id: c[0].id, match_status: "matched" as const } : c.length > 1 ? { set_id: null, match_status: "ambiguous" as const } : null);
  const code = n(pw.set_code);
  if (code && !/^\d+$/.test(code)) {
    const byCode = pool.filter((s) => n(s.code) === code || n(s.external_id) === code);
    // EN codes "SWSH10" ↔ our "swsh10"; JA "S10b" ↔ "S10b"; zh "CS2.5C" ↔ "CS2.5C"
    const r = pick(byCode.length > 1 ? byCode.filter((s) => [s.name, s.name_noctaris].some((x) => x && n(x) === n(bareSetName(pw.name)))) : byCode);
    if (r && r.set_id) return r;
  }
  const names = [bareSetName(pw.name), pw.name, ...(pw.extraNames ?? [])].map(n).filter(Boolean);
  const byName = pool.filter((s) => [s.name, s.name_noctaris, ...Object.values(s.names ?? {})].some((x) => x && names.includes(n(bareSetName(x)))));
  return pick(byName) ?? { set_id: null, match_status: "none" };
}

// ─── Import of the "noctaris-set-mapping" JSON (Set Mapper) ──────────────
export type MappingFile = {
  format: string; version: number; attribution?: string;
  mappings: { cardmarket_name: string; cardmarket_slug?: string | null; language: string; pokewallet_set_id: string; pokewallet_set_code: string | null; pokewallet_set_name: string; confidence?: number; decided_by?: string }[];
  aliases?: { alias: string; language: string | null; pokewallet_set_id: string; pokewallet_set_name?: string }[];
};
export type MappingReport = { sets: number; matched: number; ambiguous: number; none: number; kept: number; aliasesAdded: number; aliasesUpdated: number; problems: string[] };

export async function importMapping(db: SupabaseClient, file: MappingFile, ours: OurSet[]): Promise<MappingReport> {
  if (file?.format !== "noctaris-set-mapping" || !Array.isArray(file.mappings)) throw new Error("This is not a Noctaris set mapping file (format noctaris-set-mapping).");
  const rep: MappingReport = { sets: 0, matched: 0, ambiguous: 0, none: 0, kept: 0, aliasesAdded: 0, aliasesUpdated: 0, problems: [] };
  const { data: existing, error: e0 } = await db.from("pw_sets").select("pw_set_id,match_status,set_id").eq("game", "pokemon").limit(10000);
  if (e0) throw new Error(/pw_sets/.test(e0.message) ? "Run shop19.sql and shop20.sql in Supabase first." : e0.message);
  type Old = { pw_set_id: string; match_status: string; set_id: number | null };
  const old = new Map<string, Old>(((existing ?? []) as Old[]).map((r) => [r.pw_set_id, r]));
  // one row per PokéWallet set (several Cardmarket names can point to the same set)
  const bySet = new Map<string, { code: string | null; name: string; language: string; cm: string[] }>();
  for (const m of file.mappings) {
    if (!m.pokewallet_set_id || !/^-?\d+$/.test(String(m.pokewallet_set_id))) { rep.problems.push(`“${m.cardmarket_name}”: PokéWallet set id missing`); continue; }
    const k = String(m.pokewallet_set_id);
    const cur = bySet.get(k) ?? { code: m.pokewallet_set_code ?? null, name: m.pokewallet_set_name, language: m.language, cm: [] };
    if (m.cardmarket_name) cur.cm.push(m.cardmarket_name);
    bySet.set(k, cur);
  }
  const rows = [];
  for (const [id, s] of bySet) {
    const prev = old.get(id);
    const locked = prev?.match_status === "manual";
    const m = locked ? { set_id: prev!.set_id, match_status: "manual" as const } : matchPwSet({ set_code: s.code && !/^\d+$/.test(s.code) ? s.code : null, name: s.name, language: s.language, extraNames: s.cm }, ours);
    if (locked) rep.kept++; else if (m.set_id) rep.matched++; else if (m.match_status === "ambiguous") rep.ambiguous++; else rep.none++;
    rows.push({ game: "pokemon", pw_set_id: id, set_code: s.code && !/^\d+$/.test(s.code) ? s.code : null, name: s.name, language: s.language, set_id: m.set_id, match_status: m.match_status, checked_at: new Date().toISOString() });
  }
  for (let i = 0; i < rows.length; i += 300) {
    const { error } = await db.from("pw_sets").upsert(rows.slice(i, i + 300), { onConflict: "game,pw_set_id" });
    if (error) throw new Error(/permission|policy|42501/.test(error.message) ? "Run shop20.sql in Supabase first." : error.message);
  }
  rep.sets = rows.length;
  // aliases: every Cardmarket name and every extra alias → our set, per language group
  const setOf = new Map(rows.map((r) => [r.pw_set_id, r]));
  const wanted: { alias: string; lang: string | null; set_id: number }[] = [];
  for (const [id, s] of bySet) { const r = setOf.get(id); if (r?.set_id) for (const a of s.cm) wanted.push({ alias: a, lang: pwGroup(s.language), set_id: r.set_id }); }
  for (const a of file.aliases ?? []) { const r = setOf.get(String(a.pokewallet_set_id)); if (r?.set_id && a.alias) wanted.push({ alias: a.alias, lang: a.language ? pwGroup(a.language) : pwGroup(r.language), set_id: r.set_id }); }
  const { data: have } = await db.from("set_aliases").select("id,alias,alias_norm,lang,set_id").eq("game", "pokemon").limit(10000);
  type Have = { id: number; alias: string; alias_norm: string; lang: string | null; set_id: number };
  const haveMap = new Map<string, Have>(((have ?? []) as Have[]).map((h) => [`${n(h.alias)}|${h.lang ?? ""}`, h]));
  const seen = new Set<string>();
  for (const w of wanted) {
    const k = `${n(w.alias)}|${w.lang ?? ""}`;
    if (!n(w.alias) || seen.has(k)) continue;
    seen.add(k);
    const h = haveMap.get(k);
    if (h && h.set_id === w.set_id) continue;
    if (h) { await db.from("set_aliases").update({ set_id: w.set_id, note: "set mapping import" }).eq("id", h.id); rep.aliasesUpdated++; }
    else { const { error } = await db.from("set_aliases").insert({ game: "pokemon", alias: w.alias.slice(0, 80), lang: w.lang, set_id: w.set_id, note: "set mapping import" }); if (!error) rep.aliasesAdded++; }
  }
  await loadPwSets(db);
  return rep;
}

// ─── Excel check (report only – the Excel is never changed) ──────────────
export type SheetIssue = { sheet: string; row: number; card: string; problem: string };
/** Rows whose set code is not in the "Sets" sheet, or whose set name does not belong to the code (same language). */
export function sheetIssues(items: { sheet: string; rowNo: number; name: string | null; game: string | null; setCode: string | null; setName: string | null; language: string | null; number: string | null }[], sets: SheetSet[]): SheetIssue[] {
  if (!sets.length) return [];
  const out: SheetIssue[] = [];
  for (const it of items) {
    if (it.game !== "pokemon" || !it.setCode) continue;
    const g = langGroup(it.language);
    const same = sets.filter((s) => n(s.code) === n(it.setCode) && s.group === g);
    const card = `${it.name ?? "?"} · ${it.setName ?? ""} · ${it.setCode} · ${it.number ?? ""} · ${it.language ?? ""}`;
    if (!same.length) {
      const other = sets.filter((s) => n(s.code) === n(it.setCode));
      out.push({ sheet: it.sheet, row: it.rowNo, card, problem: other.length ? `Set code ${it.setCode} exists in the Sets sheet only for ${[...new Set(other.map((o) => o.group))].join("/")} – not for this card language` : `Set code ${it.setCode} is not in the Sets sheet` });
      continue;
    }
    if (it.setName && !same.some((s) => n(s.name) === n(it.setName) || n(bareSetName(s.name)) === n(it.setName))) {
      const byName = sets.filter((s) => s.group === g && n(s.name) === n(it.setName));
      out.push({ sheet: it.sheet, row: it.rowNo, card, problem: `Set name “${it.setName}” does not belong to code ${it.setCode} (that is “${same[0].name}”)${byName.length ? ` – “${it.setName}” has code ${byName.map((b) => b.code).join("/")}` : ""}` });
    }
    if (!same.some((s) => s.pwId)) out.push({ sheet: it.sheet, row: it.rowNo, card, problem: `No PokéWallet Set ID for ${it.setCode} in the Sets sheet` });
  }
  return out;
}
