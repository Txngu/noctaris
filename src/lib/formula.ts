/**
 * Small Excel formula calculator (admin import only).
 * Used when a workbook was saved by a script (e.g. openpyxl) without calculated results:
 * SKU, Bestand and VK are then formulas with an empty value. We calculate them here,
 * the same way Excel would, so the import still gets prices, stock and SKUs.
 * Supports the functions our inventory workbooks use; anything else → "unsupported" (counted, not guessed).
 */

export type Cell = string | number | boolean | null;
type Err = { e: string };
type V = number | string | boolean | null | Err;
type Arr = V[][];
type Ref = { k: "ref"; s: number; r1: number; c1: number; r2: number; c2: number };
type X = V | Arr | Ref;

export type Book = {
  names: string[]; // sheet names, in order
  rows: Cell[][][]; // rows per sheet (0-based)
  formulas: Map<string, string>[]; // per sheet: "r,c" → formula text (without "=") for cells that need calculating
  defined?: Map<string, string>; // defined names (lower case) → formula text
  /** Excel tables ("tblEnglish"): for structured references like tblEnglish[[#This Row],[Card Name]]. */
  tables?: { name: string; sheet: number; r1: number; c1: number; r2: number; c2: number; headerRows: number; columns: string[] }[];
};

class Unsupported extends Error {}
const isErr = (v: unknown): v is Err => typeof v === "object" && v !== null && !Array.isArray(v) && "e" in (v as object);
const isRef = (v: unknown): v is Ref => typeof v === "object" && v !== null && (v as Ref).k === "ref";
const NA: Err = { e: "#N/A" };
const VALUE: Err = { e: "#VALUE!" };
const DIV0: Err = { e: "#DIV/0!" };
const REF: Err = { e: "#REF!" };

// ─── Tokens ────────────────────────────────────────────────────
type Tok = { t: "num" | "str" | "ref" | "name" | "fn" | "op" | "err" | "bool" | "sref"; v: string };
const CELL = /^(\$?)([A-Z]{1,3})(\$?)(\d+)/;
const COL = /^(\$?)([A-Z]{1,3})/;

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === " " || ch === "\n" || ch === "\r" || ch === "\t") { i++; continue; }
    if (ch === '"') {
      let s = "";
      i++;
      for (;;) {
        if (i >= src.length) throw new Unsupported("string");
        if (src[i] === '"') { if (src[i + 1] === '"') { s += '"'; i += 2; continue; } i++; break; }
        s += src[i++];
      }
      out.push({ t: "str", v: s });
      continue;
    }
    if (ch === "#") {
      const m = /^#(N\/A|VALUE!|REF!|DIV\/0!|NUM!|NAME\?|NULL!)/.exec(src.slice(i));
      if (!m) throw new Unsupported("err");
      out.push({ t: "err", v: m[0] });
      i += m[0].length;
      continue;
    }
    // Sheet prefix: 'Sheet name'!  or  Sheet!
    let sheet = "";
    let j = i;
    if (ch === "'") {
      let s = "";
      j++;
      for (;;) {
        if (j >= src.length) throw new Unsupported("sheet");
        if (src[j] === "'") { if (src[j + 1] === "'") { s += "'"; j += 2; continue; } j++; break; }
        s += src[j++];
      }
      if (src[j] !== "!") throw new Unsupported("sheet");
      sheet = s;
      j++;
    } else {
      const m = /^([^\s!:,;()+\-*/^&=<>{}"'%]+)!/.exec(src.slice(i));
      if (m) { sheet = m[1]; j = i + m[0].length; }
    }
    const rest = src.slice(j);
    const range = /^(\$?[A-Z]{1,3}\$?\d+)(?::(\$?[A-Z]{1,3}\$?\d+))?(?![A-Za-z0-9_(.])/.exec(rest)
      ?? /^(\$?[A-Z]{1,3}):(\$?[A-Z]{1,3})(?![A-Za-z0-9_(.])/.exec(rest);
    if (range && (sheet || !/^[A-Z]{1,3}\d+\(/.test(rest))) {
      out.push({ t: "ref", v: `${sheet}\u0000${range[0]}` });
      i = j + range[0].length;
      continue;
    }
    if (sheet) throw new Unsupported("sheet ref");
    const num = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i));
    if (num) { out.push({ t: "num", v: num[0] }); i += num[0].length; continue; }
    const id = /^[A-Za-z_\\][A-Za-z0-9_.\\]*/.exec(src.slice(i));
    if (id) {
      const word = id[0];
      i += word.length;
      // Structured reference: Table[...] with nested brackets ('-escaped characters inside)
      if (src[i] === "[") {
        let depth = 0, j = i;
        for (; j < src.length; j++) {
          const ch2 = src[j];
          if (ch2 === "'") { j++; continue; }
          if (ch2 === "[") depth++;
          else if (ch2 === "]") { depth--; if (depth === 0) break; }
        }
        if (depth !== 0) throw new Unsupported("structured ref");
        out.push({ t: "sref", v: `${word}\u0000${src.slice(i + 1, j)}` });
        i = j + 1;
        continue;
      }
      if (src[i] === "(") out.push({ t: "fn", v: word.toUpperCase().replace(/^_XLFN\.|^_XLWS\./, "") });
      else if (/^(TRUE|FALSE)$/i.test(word)) out.push({ t: "bool", v: word.toUpperCase() });
      else out.push({ t: "name", v: word.toLowerCase() });
      continue;
    }
    const two = src.slice(i, i + 2);
    if (two === "<>" || two === "<=" || two === ">=") { out.push({ t: "op", v: two }); i += 2; continue; }
    if ("+-*/^&=<>%(),;{}:".includes(ch)) { out.push({ t: "op", v: ch }); i++; continue; }
    throw new Unsupported(`char ${ch}`);
  }
  return out;
}

// ─── Parser → AST ──────────────────────────────────────────────
type Node =
  | { n: "lit"; v: V }
  | { n: "ref"; sheet: string; a: string }
  | { n: "name"; v: string }
  | { n: "sref"; table: string; spec: string }
  | { n: "fn"; f: string; args: Node[] }
  | { n: "un"; op: string; x: Node }
  | { n: "bin"; op: string; a: Node; b: Node }
  | { n: "arr"; rows: V[][] };

function parse(src: string): Node {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => toks[p]?.t === "op" && toks[p].v === v;
  const eat = (v: string) => { if (!isOp(v)) throw new Unsupported(`expected ${v}`); p++; };

  const cmp = (): Node => {
    let a = concat();
    while (peek()?.t === "op" && ["=", "<>", "<", ">", "<=", ">="].includes(peek().v)) { const op = toks[p++].v; a = { n: "bin", op, a, b: concat() }; }
    return a;
  };
  const concat = (): Node => { let a = add(); while (isOp("&")) { p++; a = { n: "bin", op: "&", a, b: add() }; } return a; };
  const add = (): Node => { let a = mul(); while (isOp("+") || isOp("-")) { const op = toks[p++].v; a = { n: "bin", op, a, b: mul() }; } return a; };
  const mul = (): Node => { let a = pow(); while (isOp("*") || isOp("/")) { const op = toks[p++].v; a = { n: "bin", op, a, b: pow() }; } return a; };
  const pow = (): Node => { let a = pct(); while (isOp("^")) { p++; a = { n: "bin", op: "^", a, b: pct() }; } return a; };
  const pct = (): Node => { let a = unary(); while (isOp("%")) { p++; a = { n: "un", op: "%", x: a }; } return a; };
  const unary = (): Node => {
    if (isOp("-") || isOp("+")) { const op = toks[p++].v; return { n: "un", op, x: unary() }; }
    return range();
  };
  const range = (): Node => {
    let a = primary();
    while (isOp(":")) { p++; a = { n: "bin", op: ":", a, b: primary() }; }
    return a;
  };
  const arrLit = (): Node => {
    const rows: V[][] = [[]];
    for (;;) {
      const t = toks[p++];
      if (!t) throw new Unsupported("array");
      let v: V;
      if (t.t === "num") v = Number(t.v);
      else if (t.t === "str") v = t.v;
      else if (t.t === "bool") v = t.v === "TRUE";
      else if (t.t === "op" && t.v === "-" && toks[p]?.t === "num") v = -Number(toks[p++].v);
      else throw new Unsupported("array item");
      rows[rows.length - 1].push(v);
      if (isOp(",")) { p++; continue; }
      if (isOp(";")) { p++; rows.push([]); continue; }
      eat("}");
      return { n: "arr", rows };
    }
  };
  const primary = (): Node => {
    const t = toks[p++];
    if (!t) throw new Unsupported("end");
    if (t.t === "num") return { n: "lit", v: Number(t.v) };
    if (t.t === "str") return { n: "lit", v: t.v };
    if (t.t === "bool") return { n: "lit", v: t.v === "TRUE" };
    if (t.t === "err") return { n: "lit", v: { e: t.v } };
    if (t.t === "ref") { const [sheet, a] = t.v.split("\u0000"); return { n: "ref", sheet, a }; }
    if (t.t === "name") return { n: "name", v: t.v };
    if (t.t === "sref") { const [table, spec] = t.v.split("\u0000"); return { n: "sref", table, spec }; }
    if (t.t === "fn") {
      eat("(");
      const args: Node[] = [];
      if (isOp(")")) { p++; return { n: "fn", f: t.v, args }; }
      for (;;) {
        if (isOp(",") || isOp(")")) args.push({ n: "lit", v: null }); // empty argument
        else args.push(cmp());
        if (isOp(",")) { p++; continue; }
        eat(")");
        return { n: "fn", f: t.v, args };
      }
    }
    if (t.t === "op" && t.v === "(") { const x = cmp(); eat(")"); return x; }
    if (t.t === "op" && t.v === "{") return arrLit();
    throw new Unsupported(`token ${t.v}`);
  };
  const root = cmp();
  if (p !== toks.length) throw new Unsupported("trailing");
  return root;
}

// ─── Helpers ───────────────────────────────────────────────────
const colNum = (s: string) => { let n = 0; for (const ch of s) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };

export function numText(n: number): string {
  if (!Number.isFinite(n)) return "#NUM!";
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n);
  return String(Number(n.toPrecision(15)));
}
function toNum(v: V): number | Err {
  if (isErr(v)) return v;
  if (v == null) return 0;
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  const s = v.trim().replace(",", ".");
  if (s === "" || !/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?%?$/.test(s)) return VALUE;
  return s.endsWith("%") ? Number(s.slice(0, -1)) / 100 : Number(s);
}
function toStr(v: V): string | Err {
  if (isErr(v)) return v;
  if (v == null) return "";
  if (typeof v === "number") return numText(v);
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  return v;
}
function toBool(v: V): boolean | Err {
  if (isErr(v)) return v;
  if (v == null) return false;
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  const s = v.toUpperCase();
  if (s === "TRUE") return true;
  if (s === "FALSE") return false;
  return VALUE;
}
/** Excel comparison: numbers < text < booleans; text compared case-insensitively; empty = 0 / "" / FALSE. */
function compare(a: V, b: V): number {
  if (a == null) a = typeof b === "string" ? "" : typeof b === "boolean" ? false : 0;
  if (b == null) b = typeof a === "string" ? "" : typeof a === "boolean" ? false : 0;
  const rank = (x: V) => (typeof x === "number" ? 0 : typeof x === "string" ? 1 : 2);
  const ra = rank(a), rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (typeof a === "string") { const x = a.toLowerCase(), y = (b as string).toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; }
  const x = Number(a), y = Number(b);
  return x < y ? -1 : x > y ? 1 : 0;
}
const wild = (pattern: string) =>
  new RegExp(`^${pattern.replace(/~([*?~])|([*?])|([.+^${}()|[\]\\/])/g, (_, esc, w, sp) => (esc ? `\\${esc}` : w === "*" ? "[\\s\\S]*" : w === "?" ? "[\\s\\S]" : `\\${sp}`))}$`, "i");

/** COUNTIF / SUMIF criteria ("?*", ">0", "<>", "abc", 5 …). */
function criteria(c: V): (v: V) => boolean {
  if (c == null) c = 0; // an empty criteria cell counts as 0 (Excel), not as "count the blanks"
  if (typeof c === "number" || typeof c === "boolean") return (v) => v != null && compare(v, c) === 0 && typeof v === typeof c;
  const s = c == null ? "" : isErr(c) ? "" : String(c);
  const m = /^(<>|<=|>=|=|<|>)?([\s\S]*)$/.exec(s)!;
  const op = m[1] ?? "=";
  const raw = m[2];
  const n = raw.trim() !== "" && !Number.isNaN(Number(raw)) ? Number(raw) : null;
  if (op === "=" || op === "<>") {
    let test: (v: V) => boolean;
    if (n != null) test = (v) => (typeof v === "number" && v === n) || (typeof v === "string" && v.trim() !== "" && Number(v) === n);
    else if (raw === "") test = (v) => v == null || v === "";
    else { const re = wild(raw); test = (v) => typeof v === "string" && re.test(v); }
    return op === "=" ? test : (v) => !test(v);
  }
  return (v) => {
    if (n != null) { if (typeof v !== "number") return false; return op === "<" ? v < n : op === ">" ? v > n : op === "<=" ? v <= n : v >= n; }
    if (typeof v !== "string") return false;
    const r = compare(v, raw);
    return op === "<" ? r < 0 : op === ">" ? r > 0 : op === "<=" ? r <= 0 : r >= 0;
  };
}

function shape(x: Arr) { return [x.length, x[0]?.length ?? 0]; }
function at(x: Arr, i: number, j: number): V {
  const [h, w] = shape(x);
  const r = h === 1 ? 0 : i, c = w === 1 ? 0 : j;
  return r < h && c < w ? x[r][c] : NA;
}
/** Elementwise over arrays with broadcasting (dynamic-array behaviour). */
function map2(a: V | Arr, b: V | Arr, f: (x: V, y: V) => V): V | Arr {
  if (!Array.isArray(a) && !Array.isArray(b)) return f(a, b);
  const A: Arr = Array.isArray(a) ? a : [[a]], B: Arr = Array.isArray(b) ? b : [[b]];
  const [ha, wa] = shape(A), [hb, wb] = shape(B);
  const h = Math.max(ha, hb), w = Math.max(wa, wb);
  return Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => f(at(A, i, j), at(B, i, j))));
}
const map1 = (a: V | Arr, f: (x: V) => V): V | Arr => (Array.isArray(a) ? a.map((r) => r.map(f)) : f(a));
const flat = (a: V | Arr): V[] => (Array.isArray(a) ? a.flat() : [a]);
const first = (a: V | Arr): V => (Array.isArray(a) ? a[0]?.[0] ?? null : a);

// ─── Evaluator ─────────────────────────────────────────────────
export type CalcResult = { calculated: number; unsupported: number; bySheet: number[]; examples: string[] };

/**
 * Calculates every formula in `book.formulas` and writes the result into `book.rows`
 * (empty text / errors → null). Returns how many could not be calculated.
 */
export function calculate(book: Book, maxMs = 60_000): CalcResult {
  const started = Date.now();
  const sheetIdx = new Map(book.names.map((n, i) => [n.toLowerCase(), i]));
  const memo = new Map<string, V>();
  const busy = new Set<string>();
  const asts = new Map<string, Node | Unsupported>();
  const nameAst = new Map<string, Node>();
  const res: CalcResult = { calculated: 0, unsupported: 0, bySheet: book.names.map(() => 0), examples: [] };

  const ast = (src: string): Node => {
    let a = asts.get(src);
    if (!a) { try { a = parse(src); } catch (e) { a = e instanceof Unsupported ? e : new Unsupported(String(e)); } asts.set(src, a); }
    if (a instanceof Unsupported) throw a;
    return a;
  };

  const cell = (s: number, r: number, c: number): V => {
    const key = `${r},${c}`;
    const f = book.formulas[s]?.get(key);
    if (f == null) {
      const v = book.rows[s]?.[r]?.[c];
      return v === undefined ? null : v;
    }
    const mk = `${s}|${key}`;
    if (memo.has(mk)) return memo.get(mk)!;
    if (busy.has(mk)) return REF; // circular
    if (Date.now() - started > maxMs) throw new Unsupported("time");
    busy.add(mk);
    let v: V;
    try { v = first(val(evaluate(ast(f), s, r, c))); }
    finally { busy.delete(mk); }
    memo.set(mk, v);
    return v;
  };

  const sheetRows = (s: number) => book.rows[s]?.length ?? 0;
  // The same column range is read by every row's formula (COUNTIF(tbl[Col], …)): build it once.
  const arrCache = new Map<string, Arr>();
  const refArr = (x: Ref): Arr => {
    const r2 = Math.min(x.r2, Math.max(x.r1, sheetRows(x.s) - 1));
    const key = `${x.s}|${x.r1}|${x.c1}|${r2}|${x.c2}`;
    const hit = arrCache.get(key);
    if (hit) return hit;
    const out: Arr = [];
    for (let r = x.r1; r <= r2; r++) { const row: V[] = []; for (let c = x.c1; c <= x.c2; c++) row.push(cell(x.s, r, c)); out.push(row); }
    arrCache.set(key, out);
    return out;
  };
  // Exact-match lookups (COUNTIF/SUMIF/COUNTIFS/MATCH with a plain value): value → positions, built once per range.
  const idxCache = new WeakMap<Arr, Map<string, number[]>>();
  const vkey = (v: V) => (typeof v === "number" ? `n${v}` : typeof v === "string" ? `s${v.toLowerCase()}` : typeof v === "boolean" ? `b${v}` : null);
  const indexOf = (A: Arr) => {
    let m = idxCache.get(A);
    if (m) return m;
    m = new Map();
    const w = A[0]?.length ?? 0;
    for (let i = 0; i < A.length; i++) for (let j = 0; j < w; j++) {
      const k = vkey(A[i][j]);
      if (k == null) continue;
      const l = m.get(k);
      if (l) l.push(i * w + j); else m.set(k, [i * w + j]);
    }
    idxCache.set(A, m);
    return m;
  };
  /** Positions matching a plain criteria value, or null when the criteria needs the slow path (>, <>, wildcards, blanks). */
  const exactHits = (A: Arr, c: V): number[] | null => {
    if (c == null) c = 0;
    if (isErr(c)) return null;
    const m = indexOf(A);
    if (typeof c === "number" || typeof c === "boolean") return m.get(vkey(c)!) ?? [];
    const raw = String(c);
    if (raw === "" || /^(<>|<=|>=|=|<|>)/.test(raw) || /[*?~]/.test(raw)) return null;
    const num = raw.trim() !== "" && !Number.isNaN(Number(raw)) ? Number(raw) : null;
    if (num != null) return [...(m.get(`n${num}`) ?? []), ...(m.get(`s${raw.toLowerCase()}`) ?? [])].sort((p, q) => p - q);
    return m.get(`s${raw.toLowerCase()}`) ?? [];
  };
  /** A reference → its value(s); a single cell → scalar. */
  const val = (x: X): V | Arr => {
    if (isRef(x)) return x.r1 === x.r2 && x.c1 === x.c2 ? cell(x.s, x.r1, x.c1) : refArr(x);
    return x;
  };

  const mkRef = (sheetName: string, a: string, s0: number): Ref => {
    const s = sheetName ? sheetIdx.get(sheetName.toLowerCase()) : s0;
    if (s == null) throw new Unsupported(`sheet ${sheetName}`);
    const [p, q = p] = a.split(":");
    const one = (t: string, end: boolean) => {
      const m = CELL.exec(t);
      if (m) return [Number(m[4]) - 1, colNum(m[2])];
      const k = COL.exec(t)!;
      return [end ? 1_048_575 : 0, colNum(k[2])];
    };
    const [r1, c1] = one(p, false), [r2, c2] = one(q, true);
    return { k: "ref", s, r1: Math.min(r1, r2), c1: Math.min(c1, c2), r2: Math.max(r1, r2), c2: Math.max(c1, c2) };
  };

  const tables = new Map((book.tables ?? []).map((t) => [t.name.toLowerCase(), t]));
  /** tbl[Col], tbl[[#This Row],[Col]], tbl[@Col], tbl[[#Headers],[Col]], tbl[[ColA]:[ColB]], tbl[#Data] … */
  const structured = (name: string, spec: string, r: number): X => {
    const t = tables.get(name.toLowerCase());
    if (!t) throw new Unsupported(`table ${name}`);
    const parts: string[] = [];
    let cur = "", depth = 0;
    for (let k = 0; k < spec.length; k++) {
      const ch = spec[k];
      if (ch === "'") { cur += spec[++k] ?? ""; continue; }
      if (ch === "[") { depth++; if (depth === 1) continue; }
      if (ch === "]") { depth--; if (depth === 0) continue; }
      if (ch === "," && depth === 0) { parts.push(cur.trim()); cur = ""; continue; }
      cur += ch;
    }
    if (cur.trim()) parts.push(cur.trim());
    let rows: "data" | "this" | "headers" | "all" = "data";
    let cols: string[] = [];
    for (let p of parts) {
      if (p.startsWith("@")) { rows = "this"; p = p.slice(1).replace(/^\[|\]$/g, ""); if (!p) continue; }
      const low = p.toLowerCase();
      if (low === "#this row") rows = "this";
      else if (low === "#headers") rows = "headers";
      else if (low === "#all") rows = "all";
      else if (low === "#data") rows = "data";
      else if (low === "#totals") throw new Unsupported("totals row");
      else cols = p.split(/\]\s*:\s*\[/).map((x) => x.replace(/^\[|\]$/g, ""));
    }
    const idx = (n: string) => { const k = t.columns.findIndex((x) => x.toLowerCase() === n.toLowerCase()); if (k < 0) throw new Unsupported(`column ${n}`); return t.c1 + k; };
    const c1 = cols.length ? idx(cols[0]) : t.c1, c2 = cols.length ? idx(cols[cols.length - 1]) : t.c2;
    const dataTop = t.r1 + t.headerRows;
    if (rows === "this") { if (r < dataTop || r > t.r2) return VALUE; return { k: "ref", s: t.sheet, r1: r, r2: r, c1, c2 }; }
    if (rows === "headers") return { k: "ref", s: t.sheet, r1: t.r1, r2: t.r1, c1, c2 };
    return { k: "ref", s: t.sheet, r1: rows === "all" ? t.r1 : dataTop, r2: t.r2, c1, c2 };
  };

  const evaluate = (nd: Node, s: number, r: number, c: number): X => {
    const ev = (x: Node) => evaluate(x, s, r, c);
    const ev1 = (x: Node) => val(ev(x));
    switch (nd.n) {
      case "lit": return nd.v;
      case "arr": return nd.rows;
      case "ref": return mkRef(nd.sheet, nd.a, s);
      case "sref": return structured(nd.table, nd.spec, r);
      case "name": {
        const src = book.defined?.get(nd.v);
        if (src == null) return { e: "#NAME?" };
        let a = nameAst.get(nd.v);
        if (!a) { a = ast(src); nameAst.set(nd.v, a); }
        return evaluate(a, s, r, c);
      }
      case "un": {
        const x = ev1(nd.x);
        if (nd.op === "%") return map1(x, (v) => { const n = toNum(v); return isErr(n) ? n : n / 100; });
        if (nd.op === "-") return map1(x, (v) => { const n = toNum(v); return isErr(n) ? n : -n; });
        return x;
      }
      case "bin": {
        if (nd.op === ":") {
          const a = ev(nd.a), b = ev(nd.b);
          if (!isRef(a) || !isRef(b) || a.s !== b.s) return REF;
          return { k: "ref", s: a.s, r1: Math.min(a.r1, b.r1), c1: Math.min(a.c1, b.c1), r2: Math.max(a.r2, b.r2), c2: Math.max(a.c2, b.c2) };
        }
        const a = ev1(nd.a), b = ev1(nd.b);
        const op = nd.op;
        return map2(a, b, (x, y) => {
          if (isErr(x)) return x;
          if (isErr(y)) return y;
          if (op === "&") { const p = toStr(x), q = toStr(y); return isErr(p) ? p : isErr(q) ? q : p + q; }
          if (["=", "<>", "<", ">", "<=", ">="].includes(op)) {
            const k = compare(x, y);
            return op === "=" ? k === 0 : op === "<>" ? k !== 0 : op === "<" ? k < 0 : op === ">" ? k > 0 : op === "<=" ? k <= 0 : k >= 0;
          }
          const p = toNum(x), q = toNum(y);
          if (isErr(p)) return p;
          if (isErr(q)) return q;
          if (op === "+") return p + q;
          if (op === "-") return p - q;
          if (op === "*") return p * q;
          if (op === "/") return q === 0 ? DIV0 : p / q;
          if (op === "^") return p ** q;
          return VALUE;
        });
      }
      case "fn": return call(nd.f, nd.args, s, r, c, ev, ev1);
    }
  };

  const call = (f: string, a: Node[], s: number, r: number, c: number, ev: (x: Node) => X, ev1: (x: Node) => V | Arr): X => {
    const sc = (i: number, d: V = null): V | Arr => (a[i] ? ev1(a[i]) : d);
    const lift = (fn: (...xs: V[]) => V, n = a.length): V | Arr => {
      const vals = Array.from({ length: n }, (_, i) => sc(i));
      const arrIdx = vals.findIndex((v) => Array.isArray(v));
      if (arrIdx < 0) return fn(...(vals as V[]));
      // broadcast over every array argument
      let h = 0, w = 0;
      for (const v of vals) if (Array.isArray(v)) { const [vh, vw] = shape(v); h = Math.max(h, vh); w = Math.max(w, vw); }
      return Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => fn(...vals.map((v) => (Array.isArray(v) ? at(v, i, j) : (v as V))))));
    };
    const num = (v: V) => toNum(v);
    switch (f) {
      case "IF": {
        const cond = sc(0);
        const pick = (b: V): X => {
          const t = toBool(b);
          if (isErr(t)) return t;
          return t ? (a[1] ? ev(a[1]) : true) : a[2] ? ev(a[2]) : false;
        };
        if (!Array.isArray(cond)) return pick(cond);
        const yes = a[1] ? ev1(a[1]) : true, no = a[2] ? ev1(a[2]) : false;
        const Y: Arr = Array.isArray(yes) ? yes : [[yes]], N: Arr = Array.isArray(no) ? no : [[no]];
        return cond.map((row, i) => row.map((x, j) => {
          const t = toBool(x);
          return isErr(t) ? t : t ? at(Y, i, j) : at(N, i, j);
        }));
      }
      case "IFERROR": { const v = sc(0); return map1(v, (x) => (isErr(x) ? first(sc(1, "")) : x)); }
      case "IFNA": { const v = sc(0); return map1(v, (x) => (isErr(x) && x.e === "#N/A" ? first(sc(1, "")) : x)); }
      case "ISNUMBER": return lift((x) => typeof x === "number", 1);
      case "ISTEXT": return lift((x) => typeof x === "string", 1);
      case "ISBLANK": return lift((x) => x == null, 1);
      case "ISERROR": return lift((x) => isErr(x), 1);
      case "ISNA": return lift((x) => isErr(x) && x.e === "#N/A", 1);
      case "ISERR": return lift((x) => isErr(x) && x.e !== "#N/A", 1);
      case "ISLOGICAL": return lift((x) => typeof x === "boolean", 1);
      case "NOT": return lift((x) => { const b = toBool(x); return isErr(b) ? b : !b; }, 1);
      case "AND": case "OR": {
        const all: V[] = a.flatMap((x) => flat(ev1(x))).filter((v) => v != null && typeof v !== "string");
        if (!all.length) return VALUE;
        let acc = f === "AND";
        for (const v of all) { const b = toBool(v); if (isErr(b)) return b; acc = f === "AND" ? acc && b : acc || b; }
        return acc;
      }
      case "N": { const v = first(sc(0)); return typeof v === "number" ? v : typeof v === "boolean" ? (v ? 1 : 0) : isErr(v) ? v : 0; }
      case "TRIM": return lift((x) => { const t = toStr(x); return isErr(t) ? t : t.replace(/ +/g, " ").trim(); }, 1);
      case "UPPER": case "LOWER": return lift((x) => { const t = toStr(x); return isErr(t) ? t : f === "UPPER" ? t.toUpperCase() : t.toLowerCase(); }, 1);
      case "LEN": return lift((x) => { const t = toStr(x); return isErr(t) ? t : t.length; }, 1);
      case "LEFT": case "RIGHT": return lift((x, n) => {
        const t = toStr(x), k = n == null ? 1 : num(n);
        if (isErr(t)) return t;
        if (isErr(k)) return k;
        if (k < 0) return VALUE;
        return f === "LEFT" ? t.slice(0, Math.floor(k)) : Math.floor(k) === 0 ? "" : t.slice(-Math.floor(k));
      }, 2);
      case "MID": return lift((x, st, n) => {
        const t = toStr(x), p = num(st), k = num(n);
        if (isErr(t)) return t;
        if (isErr(p)) return p;
        if (isErr(k)) return k;
        return p < 1 || k < 0 ? VALUE : t.substr(Math.floor(p) - 1, Math.floor(k));
      }, 3);
      case "FIND": case "SEARCH": return lift((needle, hay, st) => {
        const nd = toStr(needle), h = toStr(hay), p = st == null ? 1 : num(st);
        if (isErr(nd)) return nd;
        if (isErr(h)) return h;
        if (isErr(p)) return p;
        if (p < 1 || p > h.length + 1) return VALUE;
        let i: number;
        if (f === "FIND") i = h.indexOf(nd, p - 1);
        else {
          if (nd === "") return p;
          const re = new RegExp(wild(nd).source.slice(1, -1), "i");
          const m = re.exec(h.slice(p - 1));
          i = m ? m.index + p - 1 : -1;
        }
        return i < 0 ? VALUE : i + 1;
      }, 3);
      case "SUBSTITUTE": return lift((x, o, n, inst) => {
        const t = toStr(x), old = toStr(o), nw = toStr(n);
        if (isErr(t)) return t;
        if (isErr(old)) return old;
        if (isErr(nw)) return nw;
        if (old === "") return t;
        if (inst == null) return t.split(old).join(nw);
        const k = num(inst);
        if (isErr(k)) return k;
        let idx = -1;
        for (let i = 0; i < k; i++) { idx = t.indexOf(old, idx + 1); if (idx < 0) return t; }
        return t.slice(0, idx) + nw + t.slice(idx + old.length);
      }, a.length);
      case "REPT": return lift((x, n) => { const t = toStr(x), k = num(n); return isErr(t) ? t : isErr(k) ? k : t.repeat(Math.max(0, Math.floor(k))); }, 2);
      case "CHAR": return lift((x) => { const k = num(x); return isErr(k) ? k : String.fromCharCode(Math.floor(k)); }, 1);
      case "CONCATENATE": case "CONCAT": {
        let out = "";
        for (const x of a) for (const v of flat(ev1(x))) { const t = toStr(v); if (isErr(t)) return t; out += t; }
        return out;
      }
      case "TEXT": return lift((x, fmt) => {
        const n = num(x), fm = toStr(fmt);
        if (isErr(fm)) return fm;
        if (isErr(n)) return typeof x === "string" ? x : n;
        const m = /^(0+)(?:\.(0+))?$/.exec(fm);
        if (!m) { if (fm === "0" || fm === "" || /^general$/i.test(fm)) return numText(n); throw new Unsupported(`TEXT ${fm}`); }
        const dec = m[2]?.length ?? 0;
        const [i, d] = Math.abs(n).toFixed(dec).split(".");
        return (n < 0 ? "-" : "") + i.padStart(m[1].length, "0") + (d ? `.${d}` : "");
      }, 2);
      case "VALUE": return lift((x) => num(x), 1);
      case "INT": return lift((x) => { const n = num(x); return isErr(n) ? n : Math.floor(n); }, 1);
      case "ABS": return lift((x) => { const n = num(x); return isErr(n) ? n : Math.abs(n); }, 1);
      case "MOD": return lift((x, y) => { const p = num(x), q = num(y); if (isErr(p)) return p; if (isErr(q)) return q; return q === 0 ? DIV0 : p - q * Math.floor(p / q); }, 2);
      case "ROUND": case "ROUNDUP": case "ROUNDDOWN": return lift((x, d) => {
        const n = num(x), k = d == null ? 0 : num(d);
        if (isErr(n)) return n;
        if (isErr(k)) return k;
        const m = 10 ** Math.trunc(k);
        const v = Number((Math.abs(n) * m).toPrecision(15)); // 1.1*10 = 11.000000000000002 → 11
        const out = f === "ROUND" ? Math.round(v) : f === "ROUNDUP" ? Math.ceil(v) : Math.floor(v);
        return (Math.sign(n) * out) / m;
      }, 2);
      case "SUM": case "MAX": case "MIN": case "COUNT": case "COUNTA": case "AVERAGE": {
        const vals: V[] = [];
        for (const x of a) {
          const e = ev(x);
          const v = val(e);
          // Numbers typed directly count; text in cells is ignored (Excel rules).
          for (const y of flat(v)) vals.push(y);
        }
        if (f === "COUNTA") return vals.filter((v) => v != null && v !== "").length;
        const nums: number[] = [];
        for (const v of vals) { if (isErr(v)) return v; if (typeof v === "number") nums.push(v); }
        if (f === "COUNT") return nums.length;
        if (f === "SUM") return nums.reduce((p, q) => p + q, 0);
        if (f === "AVERAGE") return nums.length ? nums.reduce((p, q) => p + q, 0) / nums.length : DIV0;
        if (!nums.length) return 0;
        return f === "MAX" ? Math.max(...nums) : Math.min(...nums);
      }
      case "SUMPRODUCT": {
        const arrs = a.map((x) => { const v = ev1(x); return Array.isArray(v) ? v : [[v]]; });
        let total = 0;
        const [h, w] = shape(arrs[0]);
        for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) {
          let prod = 1;
          for (const A of arrs) { const v = at(A, i, j); if (isErr(v)) return v; prod *= typeof v === "number" ? v : typeof v === "boolean" ? 0 : 0; }
          total += prod;
        }
        return total;
      }
      case "COUNTIF": case "SUMIF": {
        const range = ev(a[0]);
        if (!isRef(range) && !Array.isArray(range)) return VALUE;
        const cv = first(sc(1));
        const crit = criteria(cv);
        const vals = isRef(range) ? refArr(range) : (range as Arr);
        let sumVals: Arr | null = null;
        if (f === "SUMIF") {
          const sr = a[2] ? ev(a[2]) : range;
          if (isRef(sr) && isRef(range)) sumVals = refArr({ ...sr, r2: sr.r1 + (range.r2 - range.r1), c2: sr.c1 + (range.c2 - range.c1) });
          else sumVals = Array.isArray(sr) ? (sr as Arr) : vals;
        }
        const fast = exactHits(vals, cv);
        if (fast) {
          if (f === "COUNTIF") return fast.length;
          const w = vals[0]?.length ?? 1;
          let t = 0;
          for (const pos of fast) { const v = sumVals?.[Math.floor(pos / w)]?.[pos % w]; if (typeof v === "number") t += v; }
          return t;
        }
        let n = 0;
        for (let i = 0; i < vals.length; i++) for (let j = 0; j < vals[i].length; j++) {
          if (!crit(vals[i][j])) continue;
          if (f === "COUNTIF") n++;
          else { const v = sumVals?.[i]?.[j]; if (typeof v === "number") n += v; }
        }
        return n;
      }
      case "COUNTIFS": case "SUMIFS": case "MAXIFS": case "MINIFS": {
        const off = f === "COUNTIFS" ? 0 : 1;
        const pairs: [Arr, (v: V) => boolean][] = [];
        let cands: number[] | null = null;
        for (let k = off; k + 1 < a.length; k += 2) {
          const rg = ev(a[k]);
          const A = isRef(rg) ? refArr(rg) : Array.isArray(rg) ? (rg as Arr) : [[rg as V]];
          const cv = first(sc(k + 1));
          pairs.push([A, criteria(cv)]);
          if (cands == null) cands = exactHits(A, cv); // narrow to the rows the first plain criteria hits
        }
        const sum = off ? (() => { const sr = ev(a[0]); return isRef(sr) ? refArr(sr) : (sr as Arr); })() : null;
        const [h, w] = shape(pairs[0][0]);
        let n = 0;
        const picked: number[] = [];
        const visit = (i: number, j: number) => {
          if (!pairs.every(([A, t]) => t(A[i]?.[j] ?? null))) return;
          if (!sum) n++;
          else { const v = sum[i]?.[j]; if (typeof v === "number") { n += v; picked.push(v); } }
        };
        if (cands) for (const pos of cands) visit(Math.floor(pos / w), pos % w);
        else for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) visit(i, j);
        if (f === "MAXIFS") return picked.length ? Math.max(...picked) : 0;
        if (f === "MINIFS") return picked.length ? Math.min(...picked) : 0;
        return n;
      }
      case "ROW": case "COLUMN": {
        if (!a.length) return f === "ROW" ? r + 1 : c + 1;
        const x = ev(a[0]);
        if (!isRef(x)) return VALUE;
        return f === "ROW" ? x.r1 + 1 : x.c1 + 1;
      }
      case "ROWS": case "COLUMNS": {
        const x = ev(a[0]);
        if (isRef(x)) return f === "ROWS" ? x.r2 - x.r1 + 1 : x.c2 - x.c1 + 1;
        const v = val(x);
        const [h, w] = Array.isArray(v) ? shape(v) : [1, 1];
        return f === "ROWS" ? h : w;
      }
      case "INDEX": {
        const src = ev(a[0]);
        const rn = a[1] ? toNum(first(sc(1))) : 0, cn = a[2] ? toNum(first(sc(2))) : 0;
        if (isErr(rn)) return rn;
        if (isErr(cn)) return cn;
        if (isRef(src)) {
          const h = src.r2 - src.r1 + 1, w = src.c2 - src.c1 + 1;
          let ri = Math.floor(rn), ci = Math.floor(cn);
          if (!a[2] && h === 1 && w > 1) { ci = ri; ri = 0; }
          if (ri < 0 || ci < 0 || ri > h || ci > w) return REF;
          return { k: "ref", s: src.s, r1: ri ? src.r1 + ri - 1 : src.r1, r2: ri ? src.r1 + ri - 1 : src.r2, c1: ci ? src.c1 + ci - 1 : src.c1, c2: ci ? src.c1 + ci - 1 : src.c2 };
        }
        const arr = Array.isArray(src) ? (src as Arr) : [[src as V]];
        const [h, w] = shape(arr);
        let ri = Math.floor(rn), ci = Math.floor(cn);
        if (!a[2] && h === 1 && w > 1) { ci = ri; ri = 0; }
        if (ri < 0 || ci < 0 || ri > h || ci > w) return REF;
        if (!ri && !ci) return arr;
        if (!ri) return arr.map((row) => [row[ci - 1]]);
        if (!ci) return w === 1 ? arr[ri - 1][0] : [arr[ri - 1]];
        return arr[ri - 1][ci - 1];
      }
      case "MATCH": {
        const look = first(sc(0));
        if (isErr(look)) return look;
        const lv = sc(1);
        const list = flat(lv);
        const type = a[2] ? toNum(first(sc(2))) : 1;
        if (isErr(type)) return type;
        if (type === 0) {
          const re = typeof look === "string" && /[*?~]/.test(look) ? wild(look) : null;
          if (!re && look != null && Array.isArray(lv)) {
            // plain value: first position from the index (same rules: same type, text case-insensitive)
            const hits = indexOf(lv).get(vkey(look) ?? "");
            return hits?.length ? hits[0] + 1 : NA;
          }
          for (let i = 0; i < list.length; i++) {
            const v = list[i];
            if (isErr(v)) continue;
            if (re ? typeof v === "string" && re.test(v) : v != null && typeof v === typeof look && compare(v, look) === 0) return i + 1;
          }
          return NA;
        }
        let best = -1;
        for (let i = 0; i < list.length; i++) {
          const v = list[i];
          if (v == null || isErr(v) || typeof v !== typeof look) continue;
          const k = compare(v, look);
          if (type > 0 ? k <= 0 : k >= 0) best = i; else break;
        }
        return best < 0 ? NA : best + 1;
      }
      case "OFFSET": {
        const base = ev(a[0]);
        if (!isRef(base)) return VALUE;
        const dr = toNum(first(sc(1, 0))), dc = toNum(first(sc(2, 0)));
        const hh = a[3] && !(a[3].n === "lit" && a[3].v == null) ? toNum(first(sc(3))) : base.r2 - base.r1 + 1;
        const ww = a[4] && !(a[4].n === "lit" && a[4].v == null) ? toNum(first(sc(4))) : base.c2 - base.c1 + 1;
        if ([dr, dc, hh, ww].some(isErr)) return VALUE;
        const r1 = base.r1 + (dr as number), c1 = base.c1 + (dc as number);
        if (r1 < 0 || c1 < 0 || (hh as number) < 1 || (ww as number) < 1) return REF;
        return { k: "ref", s: base.s, r1, c1, r2: r1 + (hh as number) - 1, c2: c1 + (ww as number) - 1 };
      }
      case "HYPERLINK": { const link = first(sc(0)); return a[1] ? first(sc(1)) : link; }
      case "TODAY": { const d = new Date(); return Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(1899, 11, 30)) / 86_400_000); }
      default: throw new Unsupported(`function ${f}`);
    }
  };

  for (let s = 0; s < book.formulas.length; s++) {
    const fm = book.formulas[s];
    if (!fm?.size) continue;
    const rows = book.rows[s];
    for (const key of fm.keys()) {
      const [r, c] = key.split(",").map(Number);
      let v: V;
      try { v = cell(s, r, c); res.calculated++; }
      catch (e) {
        if (!(e instanceof Unsupported)) throw e;
        res.unsupported++;
        res.bySheet[s]++;
        if (res.examples.length < 5) res.examples.push(`${book.names[s]}!${key}: ${e.message}`);
        memo.set(`${s}|${key}`, null);
        v = null;
      }
      const out: Cell = isErr(v) || v === "" ? null : (v as Cell);
      if (!rows[r]) rows[r] = [];
      rows[r][c] = out;
    }
  }
  return res;
}
